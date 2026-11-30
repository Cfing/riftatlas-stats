/*
 * RiftAtlas Stats+ - page hook (runs in the page's own JS world, document_start).
 *
 * It only OBSERVES traffic the site already makes:
 *   1. the live match WebSocket  -> who goes first in each game
 *   2. gameHistory:list/listBrief responses -> game results
 * It never reads request bodies, headers, cookies or the login token, never
 * sends anything itself, and only forwards small derived facts to the
 * extension's content script via window.postMessage.
 */
(function () {
  'use strict';
  if (window.__raStatsHooked) return;
  window.__raStatsHooked = true;

  const SRC = 'riftatlas-stats';
  const post = (type, payload) => {
    try { window.postMessage({ source: SRC, type, payload }, location.origin); } catch (_) { /* ignore */ }
  };

  /* ----------------------------- history ----------------------------- */

  const nativeFetch = window.fetch;
  window.fetch = function (input) {
    const p = nativeFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : input && input.url;
      const m = url && /riftatlas-workers\.com\/rpc\/(gameHistory:(?:list|listBrief)|savedDecks:listSavedDeckSummaries)(?:[/?]|$)/.exec(url);
      if (m) {
        p.then((r) => r.clone().json())
          .then((j) => {
            const rows = (j && (j.page || j)) || [];
            if (m[1] === 'savedDecks:listSavedDeckSummaries') post('decks', { decks: deckSummaries(rows) });
            else post('history', { proc: m[1], page: rows });
          })
          .catch(() => {});
      }
    } catch (_) { /* never break the site */ }
    return p;
  };

  /** Saved-deck summaries -> [{ id, name, legend }]. `identity` reads "Legend name · champion". */
  function deckSummaries(rows) {
    const out = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || typeof r.id !== 'string' || typeof r.identity !== 'string') continue;
      out.push({ id: r.id, name: typeof r.name === 'string' ? r.name : null, legend: r.identity.split(' · ')[0].trim() });
    }
    return out;
  }

  /* ------------------------------ live ------------------------------- */

  function legendOf(decklistRaw) {
    const m = /Legend:\s*\n\s*\d+\s+([^\[\n]+?)\s*(?:\[|\n|$)/.exec(decklistRaw || '');
    return m ? m[1].trim() : null;
  }

  function newState(url) {
    const u = new URL(url);
    return {
      roomCode: u.searchParams.get('roomCode') || u.pathname.split('/').pop(),
      myId: u.searchParams.get('playerId'),
      healthChecked: false,
      soloNoted: false,
      recorded: false, // a first-player event was actually sent for this connection
      seated: false, // selfPlayer in the room document is me
      viewerRole: null, // announced by the room ('player', or a spectator role); only seated players are recorded
      f: {}, // merged room fields (scalars only)
      players: {}, // id -> {name, legend}
      emittedForConnection: false,
      lastEmit: 0,
      lastEmitFirst: null,
      // Card plays with rewinds filtered out (see plays.js).
      tracker: typeof RAPlays !== 'undefined' ? RAPlays.createTracker(u.searchParams.get('playerId')) : null,
      playsDirty: false,
      deckRaw: null, // my current decklist text (changes when sideboarding)
    };
  }

  /** A solo room: you play both seats, there is no opponent. Never recorded. */
  const isSolo = (st) => st.f.roomOrigin === 'solo' || st.f.roomMode === 'single_player';

  /** Spectators, solo rooms and anything not announced as a seated player never produce data. */
  // The room announces the viewer's role; if it ever stops doing so, owning a seat (selfPlayer) decides.
  const isPlayer = (st) => !isSolo(st) && (st.viewerRole ? st.viewerRole === 'player' : st.seated);

  /** Tells the extension once that this room is to be ignored, so the matching history entry is skipped too. */
  function noteSolo(st) {
    if (st.soloNoted || !isSolo(st)) return;
    st.soloNoted = true;
    post('ignore', { roomCode: st.roomCode });
  }

  /** Sends the current play list (rewinds already removed). Cheap, a few KB. */
  function flushPlays(st) {
    if (!st.tracker || !st.playsDirty || !isPlayer(st)) return;
    st.playsDirty = false;
    post('plays', {
      roomCode: st.roomCode, at: Date.now(), seriesId: st.f.seriesId || null,
      plays: st.tracker.plays(), info: st.tracker.info(),
      hand: st.tracker.hands(), // cards I held: opening (after mulligan) + drawn, rewinds removed
      deck: RAPlays.parseMainDeck(st.deckRaw), // [[code, name, copies]] as played this game
      reveals: st.tracker.reveals(), // times the opponent showed their hand
      known: st.tracker.knownHand(), // what that leaves them holding, as far as is known
    });
  }

  function mergeScalars(target, obj) {
    for (const k in obj) {
      const v = obj[k];
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) target[k] = v;
    }
  }

  function takePlayers(st, arr) {
    for (const p of arr || []) {
      if (!p || !p.id) continue;
      const cur = st.players[p.id] || {};
      if (p.id === st.myId) st.seated = true; // a spectator's own id is never in the player list
      cur.name = p.name || cur.name;
      cur.legend = legendOf(p.decklistRaw) || cur.legend;
      st.players[p.id] = cur;
      if (p.id === st.myId && typeof p.decklistRaw === 'string') st.deckRaw = p.decklistRaw;
    }
  }

  function emit(st, source) {
    const now = Date.now();
    if (st.f.firstPlayerId == null || !isPlayer(st)) return;
    // Same action echoed twice. A *different* player right after (choose, rewind, choose again) must go through.
    if (now - st.lastEmit < 4000 && st.lastEmitFirst === st.f.firstPlayerId) return;
    st.lastEmit = now;
    st.lastEmitFirst = st.f.firstPlayerId;
    const me = st.players[st.myId] || {};
    const oppId = Object.keys(st.players).find((id) => id !== st.myId);
    st.recorded = true;
    post('first', {
      roomCode: st.roomCode,
      at: now,
      firstPlayerId: st.f.firstPlayerId,
      myPlayerId: st.myId,
      iWentFirst: st.f.firstPlayerId === st.myId,
      iChose: st.f.firstPlayerChooserId ? st.f.firstPlayerChooserId === st.myId : null,
      myLegend: me.legend || null,
      oppName: oppId ? (st.players[oppId] || {}).name || null : null,
      phase: st.f.phase || null,
      seriesId: st.f.seriesId || null, // same id the history uses for the whole BO3
      // Only trustworthy on a mid-game reconnect; for a live choice it is announced later ('started').
      historyStartedAt: source === 'snapshot' && st.f.phase === 'in_game' && typeof st.f.gameHistoryStartedAt === 'number'
        ? st.f.gameHistoryStartedAt : null,
      matchFormat: st.f.matchFormat || null,
      recovered: source === 'snapshot',
    });
  }

  /**
   * A game I am seated in reached play without anything being recorded for it: the site changed something we rely on.
   * Surfaced to the user instead of failing silently. Spectators are not an error.
   */
  function checkHealth(st) {
    if (st.healthChecked || st.f.phase !== 'in_game' || st.recorded || isSolo(st)) return;
    if (st.viewerRole && st.viewerRole !== 'player') return;
    st.healthChecked = true;
    post('health', { roomCode: st.roomCode, at: Date.now(), reason: isPlayer(st) ? 'no-first-player' : 'role-unknown', role: st.viewerRole, seated: st.seated, phase: st.f.phase || null });
  }

  function onMessage(st, msg) {
    switch (msg.type) {
      case 'room_shell_sync': {
        const d = msg.sessionDoc || msg.sessDoc || {}; // the live site calls it sessionDoc (sessDoc: older shape)
        mergeScalars(st.f, d);
        noteSolo(st);
        if (d.viewer && typeof d.viewer.role === 'string') st.viewerRole = d.viewer.role;
        takePlayers(st, [d.selfPlayer].concat(d.publicPlayers || []));
        break;
      }
      case 'authoritative_snapshot': {
        const s = msg.snapshot || {};
        mergeScalars(st.f, s);
        noteSolo(st);
        takePlayers(st, s.players);
        // Joined/reconnected while a game is already underway. In earlier phases
        // firstPlayerId is stale (left over from the previous game).
        if (st.f.firstPlayerId != null && !st.emittedForConnection &&
            (st.f.phase === 'mulligan' || st.f.phase === 'in_game')) {
          st.emittedForConnection = true;
          emit(st, 'snapshot');
        }
        checkHealth(st);
        break;
      }
      case 'authoritative_patch_commit': {
        const ops = (msg.patch && msg.patch.operations) || [];
        for (const op of ops) {
          if (op.op !== 'set_room_fields' || !op.fields) continue;
          const hadFirst = 'firstPlayerId' in op.fields;
          mergeScalars(st.f, op.fields);
          noteSolo(st);
          if (op.fields.winnerPlayerId) flushPlays(st); // both players agreed on the result
          // Sent when the game actually starts (after mulligans), i.e. AFTER the
          // first-player choice: the exact start time the history will report.
          if (typeof op.fields.gameHistoryStartedAt === 'number' && isPlayer(st)) {
            post('started', { roomCode: st.roomCode, at: Date.now(), historyStartedAt: op.fields.gameHistoryStartedAt });
          }
          if (hadFirst) {
            st.emittedForConnection = true;
            emit(st, 'patch');
          }
          if (op.fields.phase) checkHealth(st);
        }
        break;
      }
      default:
    }
  }

  // No timers: unsent plays are flushed when the game result is agreed, when the socket closes, and when the tab is hidden/closed.
  const openStates = new Set();
  const flushAll = () => { for (const st of openStates) flushPlays(st); };
  if (window.addEventListener) {
    window.addEventListener('visibilitychange', () => { if (window.document && window.document.visibilityState === 'hidden') flushAll(); }, true);
    window.addEventListener('pagehide', flushAll);
  }

  // Same-document navigation (pushState/replaceState) is invisible to the isolated world; announce it with a bare event.
  // Only used by browsers without the Navigation API (the UI listens to that one directly).
  try {
    if (window.history && !window.navigation) {
      for (const m of ['pushState', 'replaceState']) {
        const orig = window.history[m];
        window.history[m] = function () { const r = orig.apply(this, arguments); try { window.dispatchEvent(new Event('ra:route')); } catch (_) { /* ignore */ } return r; };
      }
    }
  } catch (_) { /* never break the site */ }

  const NativeWS = window.WebSocket;
  window.WebSocket = new Proxy(NativeWS, {
    construct(target, args, newTarget) {
      const ws = Reflect.construct(target, args, newTarget);
      try {
        const url = String(args[0]);
        if (/realtime\.riftatlas-workers\.com\/parties\/match\//.test(url)) {
          const st = newState(url);
          openStates.add(st);
          ws.addEventListener('close', () => { flushPlays(st); openStates.delete(st); });
          ws.addEventListener('message', (ev) => {
            const d = ev.data;
            if (typeof d !== 'string') return;
            // Keep this near-free: most messages are presence pings and chat.
            const head = d.slice(0, 48);
            if (head.indexOf('authoritative_patch_commit') !== -1) {
              // Every committed action is needed to follow rewinds correctly.
              let msg;
              try { msg = JSON.parse(d); } catch (_) { return; }
              if (st.tracker && isPlayer(st)) {
                try {
                  // A reveal (or a later play that changes the known hand) is sent at once so the panel can show it mid-game.
                  const handChanged = st.tracker.commit(msg);
                  st.playsDirty = true;
                  if (handChanged) flushPlays(st);
                } catch (_) { /* never break the site */ }
              }
              // Sideboarding rewrites my decklist through a player-field patch.
              for (const op of (msg.patch && msg.patch.operations) || []) {
                if (op.op === 'set_player_fields' && op.playerId === st.myId && op.fields && typeof op.fields.decklistRaw === 'string') {
                  st.deckRaw = op.fields.decklistRaw;
                }
              }
              if (d.indexOf('set_room_fields') !== -1) onMessage(st, msg); // room-level change
              return;
            } else if (head.indexOf('authoritative_snapshot') !== -1 || head.indexOf('room_shell_sync') !== -1) {
              if (st.emittedForConnection) return; // state we need is already known
            } else return;
            try { onMessage(st, JSON.parse(d)); } catch (_) { /* ignore malformed */ }
          });
        }
      } catch (_) { /* never break the site */ }
      return ws;
    },
  });

  post('ready', { v: 1 });
})();
