/*
 * RiftAtlas Stats+ - analytics (pure functions). Definitions: docs/statistics.md
 * Input is always a list of game records (already filtered, chronological), see core.js.
 * The unit of every statistic is the MATCH (a best-of-three counts once, whatever its number of games): games are only
 * the raw material a match is built from.
 */
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.RAStats;
  const { rec, wilson } = C;

  /* ------------------------------ helpers ------------------------------ */

  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const minuteOf = (now) => Math.floor((now || Date.now()) / 60000); // matches still in progress are decided by the clock

  // Standard normal CDF (Abramowitz-Stegun 7.1.26 on erf), good to ~1e-7.
  function phi(x) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
    return 0.5 * (1 + (x >= 0 ? y : -y));
  }

  /** Two-proportion z-test. Returns { diff, z, p } (diff = p1 - p2) or null when a side is empty. */
  function twoProp(w1, n1, w2, n2) {
    if (!n1 || !n2) return null;
    const p1 = w1 / n1, p2 = w2 / n2;
    const pool = (w1 + w2) / (n1 + n2);
    const se = Math.sqrt(pool * (1 - pool) * (1 / n1 + 1 / n2));
    if (!se) return { diff: p1 - p2, z: 0, p: 1 };
    const z = (p1 - p2) / se;
    return { diff: p1 - p2, z, p: 2 * (1 - phi(Math.abs(z))) };
  }

  // Reports are pure functions of a list; the UI keeps list identities stable between renders, so repeated renders
  // (tab switch, sort, expand a row) reuse them. WeakMap: entries vanish with the list.
  function memoByList(fn, extraKey) {
    const cache = new WeakMap();
    return function (list, opt) {
      const k = extraKey(opt);
      let per = cache.get(list);
      if (!per) cache.set(list, (per = new Map()));
      if (!per.has(k)) per.set(k, fn.apply(null, arguments));
      return per.get(k);
    };
  }

  /* ------------------------------- matches ------------------------------ */

  /**
   * The finished matches of a list of games, oldest first. One record per match:
   *   id, ids (its games), games, result ('win' | 'loss'), inferred, startedAt, endedAt, format, myLegend/oppLegend (+codes), oppName,
   *   first (did I start on the play: game 1's order, null when game 1 was not recorded), gamesWon / gamesLost, complete
   *   (every game from 1 on recorded), mulligan (game 1), turns / minutes (whole match, null when a game lacks them), rewinds.
   * Matches still being played are counted in `pending`, not listed.
   */
  function matchRecordsOf(list, now = Date.now()) {
    const done = [];
    let pending = 0;
    for (const gs of C.groupSeries(list)) {
      const o = C.matchOutcome(gs, now);
      if (o.result !== 'win' && o.result !== 'loss') { pending++; continue; }
      const g1 = gs[0];
      const hasG1 = g1.gameNumber === 1;
      const times = gs.map((g) => (g.startedAt && g.endedAt ? (g.endedAt - g.startedAt) / 60000 : null));
      done.push({
        id: g1.id, ids: gs.map((g) => g.id), games: gs, result: o.result, inferred: !!o.inferred,
        startedAt: g1.startedAt || 0, endedAt: gs.reduce((m, g) => Math.max(m, g.endedAt || 0), 0) || null,
        format: g1.matchFormat, myLegend: g1.myLegend, myLegendCode: g1.myLegendCode, oppLegend: g1.oppLegend, oppLegendCode: g1.oppLegendCode, oppName: g1.oppName,
        first: hasG1 && typeof g1.iWentFirst === 'boolean' ? g1.iWentFirst : null,
        gamesWon: gs.filter((g) => g.result === 'win').length, gamesLost: gs.filter((g) => g.result === 'loss').length,
        complete: gs.every((g, i) => g.gameNumber === i + 1),
        mulligan: hasG1 && g1.hand && typeof g1.hand.mulligan === 'number' ? g1.hand.mulligan : null,
        turns: gs.every((g) => typeof g.turns === 'number') ? sum(gs.map((g) => g.turns)) : null,
        minutes: times.every((t) => t !== null) ? sum(times) : null,
        rewinds: sum(gs.map((g) => g.rewinds || 0)), tracked: gs.every((g) => Array.isArray(g.plays)),
      });
    }
    done.sort((a, b) => a.startedAt - b.startedAt);
    return { done, pending };
  }
  const matchRecords = memoByList(matchRecordsOf, (now) => minuteOf(now));

  /** Win/loss record of a list of match records, with the number decided by the standing (unfinished). */
  const recM = (ms) => ({ ...rec(ms), inferred: ms.filter((m) => m.inferred).length });

  /** Match record of a list of games: { w, l, n, wr, ci, inferred, pending }. */
  function matches(list, now = Date.now()) {
    const M = matchRecords(list, now);
    return { ...recM(M.done), pending: M.pending };
  }

  const splitOrder = (ms) => ({
    first: rec(ms.filter((m) => m.first === true)),
    second: rec(ms.filter((m) => m.first === false)),
  });
  const delta = (a, b) => (a.wr !== null && b.wr !== null ? a.wr - b.wr : null);

  const byKey = (items, key) => {
    const m = new Map();
    for (const it of items) {
      const k = key(it) || 'Unknown';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(it);
    }
    return m;
  };

  /* ------------------------------- decks ------------------------------- */

  /** One row per own legend. */
  function deckTable(list, now = Date.now()) {
    const total = matchRecords(list, now).done.length;
    return [...byKey(list, (g) => g.myLegend).entries()].map(([legend, gs]) => {
      const M = matchRecords(gs, now);
      const o = splitOrder(M.done);
      return {
        legend, code: (gs.find((g) => g.myLegendCode) || {}).myLegendCode || null,
        matches: { ...recM(M.done), pending: M.pending }, ...o, delta: delta(o.first, o.second),
        share: total ? M.done.length / total : 0,
        lastPlayed: gs.reduce((m, g) => Math.max(m, g.startedAt || 0), 0),
      };
    }).sort((a, b) => b.lastPlayed - a.lastPlayed);
  }

  /** Rolling win rate over the last `win` matches, plus running total. Points: { i, wr, n, total }. */
  function trend(ms, win = 20, minShown = 5) {
    const out = [];
    let w = 0;
    ms.forEach((m, i) => {
      if (m.result === 'win') w++;
      const r = rec(ms.slice(Math.max(0, i - win + 1), i + 1));
      // Lines only start once there are a few matches: 1 win from 1 match is not "100%".
      const show = i + 1 >= Math.min(minShown, ms.length);
      out.push({ i: i + 1, wr: show ? r.wr : null, n: r.n, total: show ? w / (i + 1) : null, at: m.startedAt, result: m.result });
    });
    return out;
  }

  /** Everything about one deck (list = games already filtered to that legend). */
  function deckReport(list, now = Date.now()) {
    const M = matchRecords(list, now);
    const ms = M.done;
    const o = splitOrder(ms);
    const bo3 = ms.filter((m) => m.format === 'bo3' && m.games[0].gameNumber === 1);

    let cw = 0, cn = 0, xw = 0, xn = 0;
    for (const m of bo3) { // lost / won game 1, then the match
      if (m.games[0].result === 'loss') { cn++; if (m.result === 'win') cw++; }
      else if (m.games[0].result === 'win') { xn++; if (m.result === 'win') xw++; }
    }
    // The score of finished best-of-threes whose games are all recorded: how close my matches are.
    const exact = bo3.filter((m) => m.complete && m.games.length === m.gamesWon + m.gamesLost && Math.max(m.gamesWon, m.gamesLost) === 2);
    const scores = ['2-0', '2-1', '1-2', '0-2'].map((s) => ({ score: s.replace('-', '–'), n: exact.filter((m) => m.gamesWon + '-' + m.gamesLost === s).length }));
    // After a loss the loser (me) chooses the turn order of the next game.
    const chose = [];
    for (const m of bo3) {
      for (let i = 1; i < m.games.length; i++) if (m.games[i - 1].result === 'loss' && typeof m.games[i].iWentFirst === 'boolean') chose.push(m.games[i].iWentFirst);
    }

    const mull = [0, 1, 2].map((k) => ({ cards: k, ...rec(ms.filter((m) => m.mulligan === k)) }));
    const avg = (res, key) => mean(ms.filter((m) => m.result === res && m[key] !== null).map((m) => m[key]));
    let streak = { type: null, n: 0 };
    for (let i = ms.length - 1; i >= 0; i--) {
      const r = ms[i].result;
      if (!streak.type) streak = { type: r, n: 1 }; else if (streak.type === r) streak.n++; else break;
    }
    const tracked = ms.filter((m) => m.tracked);

    return {
      matches: { ...recM(ms), pending: M.pending }, ...o, delta: delta(o.first, o.second), unknownOrder: ms.filter((m) => m.first === null).length,
      bo3: {
        comeback: { w: cw, n: cn, wr: cn ? cw / cn : null },
        closeout: { w: xw, n: xn, wr: xn ? xw / xn : null },
        scores,
        choice: { n: chose.length, playFirst: chose.filter(Boolean).length, pct: chose.length ? chose.filter(Boolean).length / chose.length : null },
      },
      matchups: matchups(ms),
      trend: trend(ms),
      recent: ms,
      mulligans: mull,
      length: { minWin: avg('win', 'minutes'), minLoss: avg('loss', 'minutes'), turnsWin: avg('win', 'turns'), turnsLoss: avg('loss', 'turns') },
      rewindsPerMatch: tracked.length ? mean(tracked.map((m) => m.rewinds)) : null,
      form: { last10: rec(ms.slice(-10)), last20: rec(ms.slice(-20)), streak },
      inferred: ms.filter((m) => m.inferred).length,
    };
  }

  /** One row per opponent legend (match records in, most matches first). */
  function matchups(ms) {
    const total = ms.length;
    return [...byKey(ms, (m) => m.oppLegend).entries()].map(([legend, rows]) => ({
      legend, matches: recM(rows), ...splitOrder(rows), share: total ? rows.length / total : 0,
      code: (rows.find((m) => m.oppLegendCode) || {}).oppLegendCode || null,
    })).sort((a, b) => b.matches.n - a.matches.n || a.legend.localeCompare(b.legend));
  }

  /* ------------------------------- cards ------------------------------- */

  /** Games usable for card statistics: hand and decklist captured for the whole game. */
  const cardGames = (list) => list.filter((g) => g.hand && Array.isArray(g.deck) && g.deck.length);

  /**
   * Per-card performance, one row per card name in the decks played. The unit is the match: a card is "seen" in a
   * match when a copy reached my hand in any recorded game of it, "in the opening hand" when it was in the kept opening
   * hand of any game; a match counts for a card when the card was in my deck for a game with card data.
   * opts.oppLegend restricts to matches against one opponent legend; opts.now decides which matches are still open.
   */
  function cardReport(list, opts = {}) {
    const used = matchRecords(list, opts.now).done.filter((m) => (!opts.oppLegend || m.oppLegend === opts.oppLegend) && cardGames(m.games).length);
    const cards = new Map();
    for (const m of used) {
      const per = new Map(); // name -> { code, copies, seen (most copies in hand in one game), open, drawn, turns[] }
      for (const g of cardGames(m.games)) {
        const inHand = new Map(); // name -> { open, drawn, turns[] }
        const bump = (name, k, turn) => {
          if (!inHand.has(name)) inHand.set(name, { open: 0, drawn: 0, turns: [] });
          const s = inHand.get(name);
          s[k]++;
          if (k === 'drawn' && turn != null) s.turns.push(turn);
        };
        for (const [, name] of g.hand.opening) bump(name, 'open');
        for (const [, name, turn] of g.hand.drawn) bump(name, 'drawn', turn);
        for (const [code, name, copies] of g.deck) {
          if (!per.has(name)) per.set(name, { code, copies: 0, seen: 0, open: false, drawn: false, turns: [] });
          const p = per.get(name);
          const s = inHand.get(name) || { open: 0, drawn: 0, turns: [] };
          p.copies = Math.max(p.copies, copies);
          p.seen = Math.max(p.seen, s.open + s.drawn);
          p.open = p.open || s.open > 0;
          p.drawn = p.drawn || s.drawn > 0;
          p.turns.push(...s.turns);
        }
      }
      for (const [name, p] of per) {
        if (!cards.has(name)) cards.set(name, { name, code: p.code, copies: 0, rows: [] });
        const c = cards.get(name);
        c.copies = Math.max(c.copies, p.copies);
        c.rows.push({ m, seen: p.seen, open: p.open, drawn: p.drawn, turns: p.turns });
      }
    }
    const rows = [...cards.values()].map((c) => {
      const R = (pred) => rec(c.rows.filter(pred).map((r) => r.m));
      const gih = R((r) => r.seen >= 1);
      const oh = R((r) => r.open);
      const gd = R((r) => !r.open && r.drawn);
      const gns = R((r) => r.seen === 0);
      const t = twoProp(gd.w, gd.n, gns.w, gns.n);
      const firstDraw = c.rows.filter((r) => !r.open && r.turns.length).map((r) => Math.min(...r.turns));
      return {
        name: c.name, code: c.code, copies: c.copies, n: c.rows.length,
        seenPct: c.rows.length ? gih.n / c.rows.length : null,
        gih, oh, gd, gns,
        iwd: t ? { diff: t.diff, p: t.p, significant: t.p < 0.05 } : null,
        byCopies: [0, 1, 2, 3].map((k) => ({ copies: k, ...R((r) => (k === 3 ? r.seen >= 3 : r.seen === k)) })),
        avgFirstDrawTurn: mean(firstDraw),
      };
    });
    return { matches: used.length, rows };
  }
  const cardReportCached = memoByList(cardReport, (o) => ((o && o.oppLegend) || '') + '|' + minuteOf(o && o.now));

  /**
   * Cards ranked by how the matches went when a copy was in hand versus when it never was (win rate in hand minus not
   * seen). Needs `minSide` matches on each side; narrow selections (one deck against one opponent) have few matches, so the
   * sample sizes travel with every row and nothing is called significant here. Returns { best, worst } (up to `top` each).
   */
  function cardImpact(report, { minSide = 2, top = 5 } = {}) {
    const rows = report.rows
      .filter((r) => r.gih.n >= minSide && r.gns.n >= minSide)
      .map((r) => ({ name: r.name, code: r.code, gih: r.gih, gns: r.gns, diff: r.gih.wr - r.gns.wr }));
    const size = (r) => r.gih.n + r.gns.n;
    return {
      best: rows.filter((r) => r.diff > 0).sort((a, b) => b.diff - a.diff || size(b) - size(a) || a.name.localeCompare(b.name)).slice(0, top),
      worst: rows.filter((r) => r.diff < 0).sort((a, b) => a.diff - b.diff || size(b) - size(a) || a.name.localeCompare(b.name)).slice(0, top),
      eligible: rows.length,
    };
  }

  /** One card against each opponent legend (matches with it in hand vs not seen). */
  function cardVsLegend(list, cardName, now) {
    const out = [];
    const legends = new Set(matchRecords(list, now).done.map((m) => m.oppLegend));
    for (const legend of legends) {
      const row = cardReportCached(list, { oppLegend: legend, now }).rows.find((r) => r.name === cardName);
      if (row) out.push({ legend, n: row.n, gih: row.gih, gns: row.gns });
    }
    return out.sort((a, b) => b.n - a.n);
  }

  /** Cards the opponent played (public information): per match seen, my record in those matches. */
  function opponentCards(list, oppLegend, now) {
    const used = matchRecords(list, now).done.filter((m) => m.tracked && (!oppLegend || m.oppLegend === oppLegend));
    const seen = new Map();
    for (const m of used) {
      const names = new Set();
      for (const g of m.games) for (const p of g.plays) if (p[1] === 'opp' && (p[2] === 'board' || p[2] === 'spell') && p[3]) names.add(p[3]);
      for (const name of names) {
        if (!seen.has(name)) seen.set(name, []);
        seen.get(name).push(m);
      }
    }
    return {
      matches: used.length,
      rows: [...seen.entries()].map(([name, ms]) => ({ name, seen: ms.length, share: used.length ? ms.length / used.length : 0, mine: rec(ms) }))
        .sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name)),
    };
  }

  /* ----------------------------- matrix / log ----------------------------- */

  /** My legends (rows) x opponent legends (columns), cell = match record. */
  function matrix(list, now = Date.now()) {
    const ms = matchRecords(list, now).done;
    const mine = [...byKey(ms, (m) => m.myLegend).keys()];
    const opp = [...byKey(ms, (m) => m.oppLegend).entries()].sort((a, b) => b[1].length - a[1].length).map(([k]) => k);
    const cells = {};
    for (const m of ms) {
      const k = (m.myLegend || 'Unknown') + '\u0001' + (m.oppLegend || 'Unknown');
      (cells[k] = cells[k] || []).push(m);
    }
    return { mine, opp, cell: (a, b) => recM(cells[a + '\u0001' + b] || []) };
  }

  /** One row per finished match, newest first. */
  function matchLog(list, now = Date.now()) {
    return matchRecords(list, now).done.slice().reverse().map((m) => ({
      id: m.id, ids: m.ids, at: m.startedAt, myLegend: m.myLegend, oppLegend: m.oppLegend, oppName: m.oppName,
      result: m.result, inferred: m.inferred, first: m.first, format: m.format,
      score: m.complete && m.games.length === m.gamesWon + m.gamesLost ? m.gamesWon + '–' + m.gamesLost : null,
      minutes: m.minutes, turns: m.turns, mulligan: m.mulligan, rewinds: m.tracked ? m.rewinds : null,
    }));
  }

  const deckReportCached = memoByList(deckReport, (now) => minuteOf(now));

  const api = {
    twoProp, phi, matchRecords, deckTable, deckReport: deckReportCached, matches, matchups, trend,
    cardReport: cardReportCached, cardImpact, cardVsLegend, cardGames, opponentCards, matrix, matchLog,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RAStats.analytics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
