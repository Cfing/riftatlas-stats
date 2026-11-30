/*
 * RiftAtlas Stats+ - content script (isolated world).
 * Receives facts from hook.js, keeps them in chrome.storage.local and joins
 * live records (play order, card plays) with the results the site reports.
 */
(function () {
  'use strict';
  const C = globalThis.RAStats;
  const SRC = 'riftatlas-stats';
  const LIVE_MAX = 500;
  const FIX_WINDOW_MS = 60 * 1000; // choose first player, rewind, choose again
  const DISCARD_AFTER_MS = 10 * 60 * 1000; // grace period before an incomplete game is dropped

  // Serialise all read-modify-write cycles on storage. Each caller names the keys it touches: only those are
  // read and written back (a plays flush must not rewrite the whole game history).
  const DEFAULTS = { games: () => ({}), live: () => [], decks: () => ({}), meta: () => ({ discarded: 0 }) };
  let chain = Promise.resolve();
  const update = (keys, fn) => {
    chain = chain.then(async () => {
      const d = await chrome.storage.local.get([...keys, 'settings']);
      const state = { settings: d.settings || {} };
      for (const key of keys) state[key] = d[key] || DEFAULTS[key]();
      const changed = fn(state);
      if (changed !== false) {
        if (state.live) state.live = C.pruneLive(state.live).slice(-LIVE_MAX);
        const toSave = {};
        for (const key of keys) toSave[key] = state[key]; // settings are written by the UI only
        await chrome.storage.local.set(toSave);
      }
    }).catch((e) => console.warn('[RiftAtlas Stats+] storage error', e));
    return chain;
  };

  function onFirst(p) {
    return update(['games', 'live'], (s) => {
      if (!p || typeof p.at !== 'number') return false;
      const rec = {
        roomCode: p.roomCode, at: p.at, firstPlayerId: p.firstPlayerId,
        iWentFirst: !!p.iWentFirst, iChose: p.iChose, myLegend: p.myLegend,
        oppName: p.oppName, historyStartedAt: p.historyStartedAt || null, seriesId: p.seriesId || null,
        matchFormat: p.matchFormat,
        recovered: !!p.recovered, consumed: null,
      };
      // A game has its own room, so a second live "first player" in the same room within a minute is a
      // correction (choose, rewind, choose again): the latest choice replaces the earlier one.
      const prev = !rec.recovered && s.live.slice().reverse().find((l) =>
        l.roomCode === rec.roomCode && !l.recovered && rec.at - l.at >= 0 && rec.at - l.at < FIX_WINDOW_MS);
      if (prev) {
        Object.assign(prev, { at: rec.at, firstPlayerId: rec.firstPlayerId, iWentFirst: rec.iWentFirst, iChose: rec.iChose });
        if (prev.consumed && s.games[prev.consumed]) {
          s.games[prev.consumed].iWentFirst = rec.iWentFirst;
          s.games[prev.consumed].iChose = rec.iChose;
        }
      } else s.live.push(rec);
      C.resolveFirsts(s.games, s.live);
    });
  }

  // Card plays (rewinds already removed by the page hook). Latest snapshot wins.
  function onPlays(p) {
    return update(['games', 'live'], (s) => {
      if (!p || !Array.isArray(p.plays)) return false;
      let l = null;
      for (let i = s.live.length - 1; i >= 0; i--) {
        if (s.live[i].roomCode === p.roomCode) { l = s.live[i]; break; }
      }
      if (!l) return false;
      l.plays = p.plays;
      l.playsPartial = !!(p.info && p.info.partial);
      l.rewinds = (p.info && p.info.rewinds) || 0;
      // Card data only counts when the whole game was seen (not a late reconnect).
      l.turns = (p.info && p.info.turns) || null;
      l.hand = p.hand && !(p.info && p.info.partial) ? p.hand : null;
      l.deck = Array.isArray(p.deck) ? p.deck : null;
      l.reveals = Array.isArray(p.reveals) && p.reveals.length ? p.reveals : null;
      l.known = p.known || null;
      const g = l.consumed && s.games[l.consumed];
      if (g) C.attachLive(g, l);
    });
  }

  // The site's own deck list: deck id -> legend, so the panel can follow the deck selected in the lobby.
  function onDecks(p) {
    return update(['decks'], (s) => {
      if (!p || !Array.isArray(p.decks) || !p.decks.length) return false;
      s.decks = {};
      for (const d of p.decks) s.decks[d.id] = { name: d.name, legend: d.legend };
    });
  }

  // The game's exact start time arrives shortly after the first-player choice.
  function onStarted(p) {
    return update(['games', 'live'], (s) => {
      if (!p || typeof p.historyStartedAt !== 'number') return false;
      for (let i = s.live.length - 1; i >= 0; i--) {
        const l = s.live[i];
        if (l.roomCode === p.roomCode && !l.historyStartedAt && p.at - l.at >= 0 && p.at - l.at < 10 * 60 * 1000) {
          l.historyStartedAt = p.historyStartedAt;
          break;
        }
      }
      C.resolveFirsts(s.games, s.live);
    });
  }

  // Solo rooms (you play both seats) are not games against anyone: the hook names them once and they are skipped for good,
  // including the history entry the site adds for them later.
  const IGNORED_MAX = 1000;
  function onIgnore(p) {
    return update(['games', 'live', 'meta'], (s) => {
      const code = p && typeof p.roomCode === 'string' ? p.roomCode : '';
      if (!code) return false;
      s.meta.ignored = s.meta.ignored || {};
      if (s.meta.ignored[code]) return false;
      s.meta.ignored[code] = 1;
      const all = Object.keys(s.meta.ignored);
      for (const k of all.slice(0, Math.max(0, all.length - IGNORED_MAX))) delete s.meta.ignored[k];
      purgeRoom(s, code);
    });
  }

  /** Forgets everything stored for one room. */
  function purgeRoom(s, code) {
    s.live = s.live.filter((l) => l.roomCode !== code);
    for (const id of Object.keys(s.games)) if (roomOf(s.games[id]) === code) delete s.games[id];
  }
  const roomOf = (g) => (g && g.roomCode) || null;

  // Versions before 0.4 stored solo games with a `practice` flag. Remove them once and remember their rooms.
  function purgeLegacyPractice() {
    return update(['games', 'live', 'meta'], (s) => {
      const rooms = new Set();
      for (const l of s.live) if (l.practice && l.roomCode) rooms.add(l.roomCode);
      for (const g of Object.values(s.games)) if (g.practice && g.roomCode) rooms.add(g.roomCode);
      const legacyGames = Object.keys(s.games).filter((id) => s.games[id].practice);
      if (!rooms.size && !legacyGames.length && !s.live.some((l) => l.practice)) return false;
      s.meta.ignored = s.meta.ignored || {};
      for (const code of rooms) { s.meta.ignored[code] = 1; purgeRoom(s, code); }
      for (const id of legacyGames) delete s.games[id]; // those without a room code on record
      s.live = s.live.filter((l) => !l.practice);
    });
  }
  purgeLegacyPractice();

  const DROPPED_MAX = 5000;
  function rememberDropped(meta, ids) {
    meta.dropped = meta.dropped || {};
    for (const id of ids) meta.dropped[id] = 1;
    const all = Object.keys(meta.dropped);
    for (const id of all.slice(0, Math.max(0, all.length - DROPPED_MAX))) delete meta.dropped[id];
    meta.discarded = Object.keys(meta.dropped).length; // distinct games
  }

  // The hook saw a game start without being able to record it (see hook.js checkHealth). Shown as a banner.
  function onHealth(p) {
    return update(['meta'], (s) => {
      if (!p || typeof p.at !== 'number') return false;
      s.meta.issues = (s.meta.issues || []).concat([{ at: p.at, roomCode: String(p.roomCode || ''), reason: String(p.reason || ''), role: p.role == null ? null : String(p.role), seated: !!p.seated, phase: p.phase == null ? null : String(p.phase) }]).slice(-20);
    });
  }

  function onHistory(p) {
    return update(['games', 'live', 'meta'], (s) => {
      s.meta.dropped = s.meta.dropped || {};
      // Games already dropped for lack of play order are not imported again (and so not counted again).
      const ignored = s.meta.ignored || {};
      const items = (Array.isArray(p.page) ? p.page : []).filter((it) => {
        if (!it || s.meta.dropped[it.id]) return false;
        const key = C.parseGameKey(it.replay && it.replay.gameKey);
        return !(key && ignored[key.roomCode]);
      });
      C.upsertGames(s.games, items);
      C.resolveFirsts(s.games, s.live);
      // Only games with full data are kept (play order known). Finished games that never got it are dropped.
      if (s.settings.keepIncomplete !== true) {
        rememberDropped(s.meta, C.discardIncomplete(s.games, DISCARD_AFTER_MS));
      }
    });
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const m = ev.data;
    if (!m || m.source !== SRC) return;
    // The opponent overlay is fed straight from the page's events (it is about this game, not about stored history).
    const overlay = globalThis.RAOverlay;
    if (m.type === 'first') { if (overlay) overlay.reset(); onFirst(m.payload); }
    else if (m.type === 'plays') { onPlays(m.payload); if (overlay && m.payload) overlay.set(m.payload.roomCode, m.payload.known); }
    else if (m.type === 'started') onStarted(m.payload);
    else if (m.type === 'decks') onDecks(m.payload);
    else if (m.type === 'health') onHealth(m.payload);
    else if (m.type === 'ignore') onIgnore(m.payload);
    else if (m.type === 'history') onHistory(m.payload);
  });

  // API for ui.js
  globalThis.RAStatsStore = {
    async read() {
      const d = await chrome.storage.local.get(['games', 'live', 'decks', 'settings', 'meta']);
      return {
        games: d.games || {}, live: d.live || [], decks: d.decks || {},
        settings: d.settings || {}, meta: d.meta || { discarded: 0 },
      };
    },
    async saveSettings(settings) {
      await chrome.storage.local.set({ settings });
    },
    async discardNow() {
      let n = 0;
      await update(['games', 'meta'], (s) => { const ids = C.discardIncomplete(s.games, 0); n = ids.length; rememberDropped(s.meta, ids); });
      return n;
    },
    /** Removes games (and the live records that produced them) and remembers them so a history reload does not bring them back. */
    async removeGames(ids) {
      const gone = new Set(ids);
      await update(['games', 'live', 'meta'], (s) => {
        const dropped = [];
        for (const id of gone) if (s.games[id]) { delete s.games[id]; dropped.push(id); }
        s.live = s.live.filter((l) => !gone.has(l.consumed));
        rememberDropped(s.meta, dropped);
        return dropped.length ? undefined : false;
      });
      return gone.size;
    },
    async ackHealth() {
      await update(['meta'], (s) => { s.meta.issues = []; });
    },
    async clearAll() {
      // the list of ignored (solo) rooms is kept: those games must not come back from the site's history
      await update(['games', 'live', 'meta'], (s) => { s.games = {}; s.live = []; s.meta = { discarded: 0, ignored: s.meta.ignored || {} }; });
    },
    onChange(cb) {
      chrome.storage.onChanged.addListener((_c, area) => { if (area === 'local') cb(); });
    },
  };
})();
