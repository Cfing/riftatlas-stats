/*
 * RiftAtlas Stats+ - core logic (pure functions, no browser APIs).
 * Loaded as a classic content script (exposes globalThis.RAStats) and
 * required directly by the node tests.
 */
(function (root) {
  'use strict';

  // Tolerance between our local clock and the server's startedAt/endedAt.
  const JOIN_SLACK_MS = 45 * 1000;
  const LIVE_USED_TTL_MS = 2 * 24 * 3600 * 1000;
  const LIVE_UNMATCHED_TTL_MS = 3 * 24 * 3600 * 1000; // rooms that never produced a result
  const LIVE_WAITING_MS = 2 * 3600 * 1000; // younger than this still "waiting" for the history
  const STALE_MS = 3 * 3600 * 1000; // a game / series with no activity for this long was abandoned

  /* ------------------------------------------------------------------ *
   * History API -> game records
   * ------------------------------------------------------------------ */

  /** replay.gameKey = '<roomCode>:<seriesStartedAt>:<gameNumber>:<gameStartedAt>' (same room code the live match uses). */
  function parseGameKey(key) {
    const m = typeof key === 'string' ? /^([A-Za-z0-9]+):(\d+):(\d+):(\d+)$/.exec(key) : null;
    return m ? { roomCode: m[1], seriesStartedAt: +m[2], gameNumber: +m[3], startedAt: +m[4] } : null;
  }

  /** Turns one item of gameHistory:list / listBrief into our own record. */
  function normalizeGame(it, now = Date.now()) {
    if (!it || !Array.isArray(it.players)) return null;
    const me = it.players.find((p) => p.isYou);
    const opp = it.players.find((p) => !p.isYou);
    if (!me || !opp || !it.id) return null;

    const winners = it.winnerPlayerIds || [];
    let result = null;
    if (winners.includes(me.playerId)) result = 'win';
    else if (winners.includes(opp.playerId)) result = 'loss';

    // Unfinished game (opponent left, never reported): decided by the standing when it stopped.
    // Tied or ahead = win, behind = loss. Games still being played are left open.
    let inferred = false;
    const stale = it.status === 'in_progress' && it.startedAt && now - it.startedAt > STALE_MS;
    if (result === null && (it.status !== 'in_progress' || stale) &&
        typeof me.score === 'number' && typeof opp.score === 'number') {
      result = me.score >= opp.score ? 'win' : 'loss';
      inferred = true;
    }

    const key = parseGameKey(it.replay && it.replay.gameKey);
    const sw = it.seriesWinnerPlayerIds || [];
    let seriesResult = null;
    if (sw.includes(me.playerId)) seriesResult = 'win';
    else if (sw.includes(opp.playerId)) seriesResult = 'loss';

    return {
      id: it.id,
      seriesId: it.seriesId || it.id,
      roomCode: key ? key.roomCode : null, // exact link to the live match
      gameNumber: it.gameNumber || 1,
      matchFormat: it.matchFormat || 'bo1',
      gameVariant: it.gameVariant || 'duel',
      startedAt: it.startedAt || null,
      endedAt: it.endedAt || null,
      status: it.status || null,
      result,
      inferred, // result decided by the standing, not reported by the players
      seriesResult,
      seriesInProgress: !!it.seriesInProgress,
      myLegend: (me.legend && me.legend.name) || null,
      myLegendCode: (me.legend && me.legend.cardCode) || null,
      oppLegend: (opp.legend && opp.legend.name) || null,
      oppLegendCode: (opp.legend && opp.legend.cardCode) || null,
      oppName: opp.name || null,
      myScore: typeof me.score === 'number' ? me.score : null,
      oppScore: typeof opp.score === 'number' ? opp.score : null,
      iWentFirst: null, // true | false | null (unknown)
      firstSource: null, // 'live' | null
      iChose: null, // did I pick the turn order (true) or my opponent (false)
      plays: null, // [[turn, 'me'|'opp', how, card, to], ...] rewinds removed; null = not captured
      playsPartial: false, // joined mid-game, early plays are missing
      rewinds: 0,
      hand: null, // { opening:[[code,name]], drawn:[[code,name,turn]], mulligan:n } cards I held, rewinds removed
      deck: null, // [[code, name, copies]] main deck as played this game
      turns: null, // last turn number reached
      reveals: null, // [{ turn, cards: [[code, name]] | null }] times the opponent showed their hand; null = never
    };
  }

  /** Copies what the live capture knows about a game onto its history record. */
  function attachLive(g, l) {
    g.iWentFirst = !!l.iWentFirst;
    g.iChose = l.iChose === undefined ? null : l.iChose;
    g.firstSource = 'live';
    if (Array.isArray(l.plays)) {
      g.plays = l.plays;
      g.playsPartial = !!l.playsPartial;
      g.rewinds = l.rewinds || 0;
    }
    if (l.hand) g.hand = l.hand;
    if (l.deck) g.deck = l.deck;
    if (l.turns) g.turns = l.turns;
    if (l.reveals) g.reveals = l.reveals;
  }

  /**
   * Drops finished games that never got play order ("not the full data we want").
   * In-progress games and games younger than graceMs are kept so the live record can still arrive.
   * Returns the ids it dropped (the caller remembers them so the same game is neither re-imported nor re-counted).
   */
  function discardIncomplete(games, graceMs, now = Date.now()) {
    const dropped = [];
    for (const id of Object.keys(games)) {
      const g = games[id];
      if (g.result === null || g.iWentFirst !== null) continue;
      const end = g.endedAt || g.startedAt || 0;
      if (now - end < graceMs) continue;
      delete games[id];
      dropped.push(id);
    }
    return dropped;
  }

  /** Inserts/updates games keeping whatever play-order data we already have. */
  function upsertGames(games, items) {
    let changed = 0;
    for (const it of items) {
      const g = normalizeGame(it);
      if (!g) continue;
      const old = games[g.id];
      if (old) {
        g.iWentFirst = old.iWentFirst;
        g.firstSource = old.firstSource;
        g.iChose = old.iChose;
        g.plays = old.plays === undefined ? null : old.plays;
        g.playsPartial = !!old.playsPartial;
        g.rewinds = old.rewinds || 0;
        g.hand = old.hand || null;
        g.deck = old.deck || null;
        g.turns = old.turns || null;
        g.reveals = old.reveals || null;
        if (Object.keys(g).every((k) => g[k] === old[k])) continue;
      }
      games[g.id] = g;
      changed++;
    }
    return changed;
  }

  /* ------------------------------------------------------------------ *
   * Live capture <-> history joining
   * ------------------------------------------------------------------ */

  /**
   * Attaches live play-order records to history games.
   * Exact join: the history item's gameKey names the live room (roomCode). Older records without it fall back
   * to series id + the announced start time, then to legend + time window (closest start time first). Duplicate live records of the
   * same game (reconnects) are absorbed.
   * Mutates games and live; returns number of games resolved.
   */
  function resolveFirsts(games, live) {
    const open = Object.values(games).filter(
      (g) => g.iWentFirst === null && g.startedAt
    );
    const free = live.filter((l) => !l.consumed);
    const pairs = [];
    for (const g of open) {
      const end = g.endedAt || Date.now();
      for (const l of free) {
        // Exact: the history item names the room it was played in.
        if (g.roomCode && l.roomCode === g.roomCode && (!l.historyStartedAt || l.historyStartedAt === g.startedAt)) {
          pairs.push({ g, l, d: -1 });
          continue;
        }
        if (l.myLegend && g.myLegend && l.myLegend !== g.myLegend) continue;
        if (l.seriesId && g.seriesId && l.seriesId !== g.seriesId) continue; // verified: same id in match and history
        // The match announces the game's history start time: when present it is
        // exact and replaces our local capture time for both window and distance.
        if (l.historyStartedAt) {
          const dx = Math.abs(l.historyStartedAt - g.startedAt);
          if (dx <= JOIN_SLACK_MS) { pairs.push({ g, l, d: dx }); continue; }
          // Not equal to the history's value (unverified assumption): fall back to the time window.
        }
        if (l.at < g.startedAt - JOIN_SLACK_MS || l.at > end + JOIN_SLACK_MS) continue;
        pairs.push({ g, l, d: Math.abs(l.at - g.startedAt) });
      }
    }
    // Exact room matches first, then real "choose first player" events before reconnect-recovered ones, then closest in time.
    pairs.sort((a, b) => (b.d < 0) - (a.d < 0) || (a.l.recovered ? 1 : 0) - (b.l.recovered ? 1 : 0) || a.d - b.d);
    let resolved = 0;
    const usedG = new Set();
    const usedL = new Set();
    for (const { g, l } of pairs) {
      if (usedG.has(g.id) || usedL.has(l)) continue;
      usedG.add(g.id);
      usedL.add(l);
      attachLive(g, l);
      l.consumed = g.id;
      resolved++;
    }
    // Absorb duplicates (same room, same answer, inside a resolved game's window).
    const twinOf = new Map();
    for (const x of live) if (x.consumed && !twinOf.has(x.consumed)) twinOf.set(x.consumed, x);
    for (const l of free) {
      if (l.consumed) continue;
      for (const gid of usedG) {
        const g = games[gid];
        const twin = twinOf.get(gid);
        if (
          twin && twin.roomCode === l.roomCode && twin.firstPlayerId === l.firstPlayerId &&
          l.at >= g.startedAt - JOIN_SLACK_MS && l.at <= (g.endedAt || Date.now()) + JOIN_SLACK_MS
        ) { l.consumed = gid; break; }
      }
    }
    return resolved;
  }

  function pruneLive(live, now = Date.now()) {
    return live.filter((l) => now - l.at < (l.consumed ? LIVE_USED_TTL_MS : LIVE_UNMATCHED_TTL_MS));
  }

  /**
   * Live records still plausibly waiting for their result. Older unmatched ones
   * belong to rooms that never finished (opponent left during setup) and are not
   * counted, they just age out.
   */
  function countWaiting(live, now = Date.now()) {
    return live.filter((l) => isWaiting(l, now)).length;
  }
  const isWaiting = (l, now = Date.now()) => !l.consumed && now - l.at < LIVE_WAITING_MS;

  /* ------------------------------------------------------------------ *
   * Statistics
   * ------------------------------------------------------------------ */

  /** Wilson score interval for a win rate. Returns [lo, hi] or null. */
  function wilson(w, n, z = 1.96) {
    if (!n) return null;
    const p = w / n;
    const d = 1 + (z * z) / n;
    const c = p + (z * z) / (2 * n);
    const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
    return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
  }

  function rec(list) {
    let w = 0, l = 0;
    for (const g of list) { if (g.result === 'win') w++; else if (g.result === 'loss') l++; }
    const n = w + l;
    return { w, l, n, wr: n ? w / n : null, ci: wilson(w, n) };
  }

  const finished = (g) => g.result === 'win' || g.result === 'loss';

  /**
   * opts: { legend, oppLegend, richOnly, since }
   * Everything is game-level unless stated otherwise.
   */
  function filterGames(allGames, opts = {}) {
    return Object.values(allGames).filter((g) => {
      if (!finished(g)) return false;
      if (opts.richOnly && g.iWentFirst === null) return false;
      if (opts.legend && g.myLegend !== opts.legend) return false;
      if (opts.oppLegend && g.oppLegend !== opts.oppLegend) return false;
      if (opts.since && (g.startedAt || 0) < opts.since) return false;
      return true;
    }).sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  }

  function groupSeries(list) {
    const m = new Map();
    for (const g of list) {
      if (!m.has(g.seriesId)) m.set(g.seriesId, []);
      m.get(g.seriesId).push(g);
    }
    return [...m.values()].map((gs) => gs.sort((a, b) => a.gameNumber - b.gameNumber));
  }

  /**
   * Outcome of a match from its (finished) games.
   *   - the site's declared winner always wins
   *   - 2 game wins decide a BO3
   *   - otherwise, if the match is over (no game running / nothing for STALE_MS) it was left unfinished:
   *     decided by the standing, tied or ahead = win, behind = loss ("inferred")
   *   - otherwise it is still being played ('pending')
   */
  function matchOutcome(gs, now = Date.now()) {
    const last = gs[gs.length - 1];
    const declared = gs.map((g) => g.seriesResult).find(Boolean);
    if (declared) return { result: declared, inferred: false };
    if (last.matchFormat === 'bo1') return { result: last.result, inferred: !!last.inferred };
    const w = gs.filter((g) => g.result === 'win').length;
    const l = gs.filter((g) => g.result === 'loss').length;
    if (w >= 2) return { result: 'win', inferred: false };
    if (l >= 2) return { result: 'loss', inferred: false };
    const lastEnd = gs.reduce((m, g) => Math.max(m, g.endedAt || g.startedAt || 0), 0);
    const over = !last.seriesInProgress || now - lastEnd > STALE_MS;
    if (!over) return { result: 'pending', inferred: false };
    return { result: w >= l ? 'win' : 'loss', inferred: true };
  }
  const matchResult = (gs, now) => matchOutcome(gs, now).result;

  /** One row per opponent legend for a given selection of games. */
  function byOpponent(list) {
    const m = new Map();
    for (const g of list) {
      const k = g.oppLegend || 'Unknown';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(g);
    }
    return [...m.entries()].map(([legend, gs]) => {
      const f = gs.filter((g) => g.iWentFirst === true);
      const s = gs.filter((g) => g.iWentFirst === false);
      return { legend, all: rec(gs), first: rec(f), second: rec(s) };
    }).sort((a, b) => b.all.n - a.all.n || a.legend.localeCompare(b.legend));
  }

  function toCSV(games) {
    const cols = ['id', 'seriesId', 'gameNumber', 'matchFormat', 'startedAt', 'endedAt', 'result',
      'myLegend', 'oppLegend', 'oppName', 'myScore', 'oppScore', 'iWentFirst', 'iChose'];
    const esc = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const rows = Object.values(games).sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0))
      .map((g) => cols.map((c) => esc(c.endsWith('At') && g[c] ? new Date(g[c]).toISOString() : g[c])).join(','));
    return [cols.join(','), ...rows].join('\n');
  }

  const api = {
    normalizeGame, parseGameKey, upsertGames, resolveFirsts, pruneLive, countWaiting, isWaiting, attachLive, discardIncomplete,
    wilson, filterGames, byOpponent, groupSeries, matchResult, matchOutcome, rec, toCSV,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RAStats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
