/*
 * RiftAtlas Stats+ - analytics (pure functions). Definitions: docs/statistics.md
 * Input is always a list of game records (already filtered, chronological), see core.js.
 */
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.RAStats;
  const { rec, wilson } = C;

  /* ------------------------------ helpers ------------------------------ */

  const isWin = (g) => g.result === 'win';
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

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

  const byKey = (list, key) => {
    const m = new Map();
    for (const g of list) {
      const k = key(g) || 'Unknown';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(g);
    }
    return m;
  };
  const splitOrder = (gs) => ({
    first: rec(gs.filter((g) => g.iWentFirst === true)),
    second: rec(gs.filter((g) => g.iWentFirst === false)),
  });
  const delta = (a, b) => (a.wr !== null && b.wr !== null ? a.wr - b.wr : null);

  /* ------------------------------- decks ------------------------------- */

  /** One row per own legend. */
  function deckTable(list) {
    const total = list.length;
    return [...byKey(list, (g) => g.myLegend).entries()].map(([legend, gs]) => {
      const o = splitOrder(gs);
      const m = matches(gs);
      return {
        legend, code: (gs.find((g) => g.myLegendCode) || {}).myLegendCode || null,
        games: rec(gs), ...o, delta: delta(o.first, o.second), matches: m,
        share: total ? gs.length / total : 0,
        lastPlayed: gs.reduce((m, g) => Math.max(m, g.startedAt || 0), 0),
      };
    }).sort((a, b) => b.lastPlayed - a.lastPlayed);
  }

  function matches(list, now = Date.now()) {
    let w = 0, l = 0, pending = 0, inferred = 0;
    const outcomes = [];
    for (const gs of C.groupSeries(list)) {
      const o = C.matchOutcome(gs, now);
      outcomes.push({ gs, ...o });
      if (o.result === 'win') w++; else if (o.result === 'loss') l++; else pending++;
      if (o.inferred && o.result !== 'pending') inferred++;
    }
    return { w, l, n: w + l, wr: w + l ? w / (w + l) : null, ci: wilson(w, w + l), pending, inferred, outcomes };
  }

  /** Rolling win rate over the last `win` games, plus running total. Points: { i, wr, n, total }. */
  function trend(list, win = 20, minShown = 5) {
    const out = [];
    let w = 0;
    list.forEach((g, i) => {
      if (isWin(g)) w++;
      const slice = list.slice(Math.max(0, i - win + 1), i + 1);
      const r = rec(slice);
      // Lines only start once there are a few games: 1 win from 1 game is not "100%".
      const show = i + 1 >= Math.min(minShown, list.length);
      out.push({ i: i + 1, wr: show ? r.wr : null, n: r.n, total: show ? w / (i + 1) : null, at: g.startedAt, result: g.result });
    });
    return out;
  }

  /** Everything about one deck (list = games already filtered to that legend). */
  function deckReport(list, now = Date.now()) {
    const o = splitOrder(list);
    const m = matches(list, now);
    const bo3 = C.groupSeries(list).filter((gs) => gs[0].matchFormat === 'bo3');

    const g1 = rec(list.filter((g) => g.matchFormat === 'bo3' && g.gameNumber === 1));
    const post = rec(list.filter((g) => g.matchFormat === 'bo3' && g.gameNumber > 1));
    let cw = 0, cn = 0, xw = 0, xn = 0;
    for (const gs of bo3) {
      const first = gs.find((g) => g.gameNumber === 1);
      if (!first) continue;
      const out = C.matchOutcome(gs, now);
      if (out.result !== 'win' && out.result !== 'loss') continue;
      if (first.result === 'loss') { cn++; if (out.result === 'win') cw++; }
      else { xn++; if (out.result === 'win') xw++; }
    }
    // After a loss the loser (me) chooses the turn order of the next game.
    const chose = [];
    for (const gs of bo3) {
      for (let i = 1; i < gs.length; i++) if (gs[i - 1].result === 'loss' && gs[i].iWentFirst !== null) chose.push(gs[i].iWentFirst);
    }

    const withHand = list.filter((g) => g.hand && typeof g.hand.mulligan === 'number');
    const mull = [0, 1, 2].map((k) => ({ cards: k, ...rec(withHand.filter((g) => g.hand.mulligan === k)) }));

    const mins = (res) => mean(list.filter((g) => g.result === res && g.startedAt && g.endedAt).map((g) => (g.endedAt - g.startedAt) / 60000));
    const turns = (res) => mean(list.filter((g) => g.result === res && g.turns).map((g) => g.turns));
    let streak = { type: null, n: 0 };
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i].result;
      if (!streak.type) streak = { type: r, n: 1 }; else if (streak.type === r) streak.n++; else break;
    }
    const played = list.filter((g) => Array.isArray(g.plays));
    const share = (rows) => rows.map((r) => ({
      ...r, share: list.length ? r.all.n / list.length : 0,
      matches: matches(list.filter((g) => (g.oppLegend || 'Unknown') === r.legend), now),
      code: (list.find((g) => g.oppLegend === r.legend && g.oppLegendCode) || {}).oppLegendCode || null,
    }));

    return {
      games: rec(list), ...o, delta: delta(o.first, o.second), unknownOrder: list.filter((g) => g.iWentFirst === null).length,
      matches: m,
      bo3: {
        game1: g1, postBoard: post,
        comeback: { w: cw, n: cn, wr: cn ? cw / cn : null },
        closeout: { w: xw, n: xn, wr: xn ? xw / xn : null },
        choice: { n: chose.length, playFirst: chose.filter(Boolean).length, pct: chose.length ? chose.filter(Boolean).length / chose.length : null },
      },
      matchups: share(C.byOpponent(list)),
      trend: trend(list),
      mulligans: mull,
      length: { minWin: mins('win'), minLoss: mins('loss'), turnsWin: turns('win'), turnsLoss: turns('loss') },
      rewindsPerGame: played.length ? mean(played.map((g) => g.rewinds || 0)) : null,
      form: { last10: rec(list.slice(-10)), last20: rec(list.slice(-20)), streak },
      inferredGames: list.filter((g) => g.inferred).length,
    };
  }

  /* ------------------------------- cards ------------------------------- */

  /** Games usable for card statistics: hand and decklist captured for the whole game. */
  const cardGames = (list) => list.filter((g) => g.hand && Array.isArray(g.deck) && g.deck.length);

  /**
   * Per-card performance, one row per card name in the decks played.
   * opts.oppLegend restricts to games against one opponent legend.
   */
  function cardReport(list, opts = {}) {
    const games = cardGames(list).filter((g) => !opts.oppLegend || g.oppLegend === opts.oppLegend);
    const cards = new Map();
    for (const g of games) {
      const seen = new Map(); // name -> { open, drawn, turns[] }
      const bump = (name, k, turn) => {
        if (!seen.has(name)) seen.set(name, { open: 0, drawn: 0, turns: [] });
        const s = seen.get(name);
        s[k]++;
        if (k === 'drawn' && turn != null) s.turns.push(turn);
      };
      for (const [, name] of g.hand.opening) bump(name, 'open');
      for (const [, name, turn] of g.hand.drawn) bump(name, 'drawn', turn);
      for (const [code, name, copies] of g.deck) {
        if (!cards.has(name)) cards.set(name, { name, code, copies: 0, rows: [] });
        const c = cards.get(name);
        c.copies = Math.max(c.copies, copies);
        const s = seen.get(name) || { open: 0, drawn: 0, turns: [] };
        c.rows.push({ g, seen: s.open + s.drawn, open: s.open, drawn: s.drawn, turns: s.turns });
      }
    }
    const rows = [...cards.values()].map((c) => {
      const R = (pred) => rec(c.rows.filter(pred).map((r) => r.g));
      const gih = R((r) => r.seen >= 1);
      const oh = R((r) => r.open >= 1);
      const gd = R((r) => r.open === 0 && r.drawn >= 1);
      const gns = R((r) => r.seen === 0);
      const t = twoProp(gd.w, gd.n, gns.w, gns.n);
      const firstDraw = c.rows.filter((r) => r.open === 0 && r.turns.length).map((r) => Math.min(...r.turns));
      return {
        name: c.name, code: c.code, copies: c.copies, n: c.rows.length,
        seenPct: c.rows.length ? gih.n / c.rows.length : null,
        gih, oh, gd, gns,
        iwd: t ? { diff: t.diff, p: t.p, significant: t.p < 0.05 } : null,
        byCopies: [0, 1, 2, 3].map((k) => ({ copies: k, ...R((r) => (k === 3 ? r.seen >= 3 : r.seen === k)) })),
        avgFirstDrawTurn: mean(firstDraw),
      };
    });
    return { games: games.length, rows };
  }

  /**
   * Cards ranked by how the games went when a copy was in hand versus when it never was (win rate in hand minus not
   * seen). Needs `minSide` games on each side; narrow selections (one deck against one opponent) have few games, so the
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

  /** One card against each opponent legend (games in hand vs not seen). */
  function cardVsLegend(list, cardName) {
    const out = [];
    for (const [legend, gs] of byKey(cardGames(list), (g) => g.oppLegend).entries()) {
      const inDeck = gs.filter((g) => g.deck.some((d) => d[1] === cardName));
      if (!inDeck.length) continue;
      const seenIn = (g) => g.hand.opening.some((h) => h[1] === cardName) || g.hand.drawn.some((h) => h[1] === cardName);
      out.push({ legend, n: inDeck.length, gih: rec(inDeck.filter(seenIn)), gns: rec(inDeck.filter((g) => !seenIn(g))) });
    }
    return out.sort((a, b) => b.n - a.n);
  }

  /** Cards the opponent played (public information): per game seen, my record in those games. */
  function opponentCards(list, oppLegend) {
    const games = list.filter((g) => Array.isArray(g.plays) && (!oppLegend || g.oppLegend === oppLegend));
    const m = new Map();
    for (const g of games) {
      const names = new Set(g.plays.filter((p) => p[1] === 'opp' && (p[2] === 'board' || p[2] === 'spell') && p[3]).map((p) => p[3]));
      for (const name of names) {
        if (!m.has(name)) m.set(name, []);
        m.get(name).push(g);
      }
    }
    return {
      games: games.length,
      rows: [...m.entries()].map(([name, gs]) => ({ name, seen: gs.length, share: games.length ? gs.length / games.length : 0, mine: rec(gs) }))
        .sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name)),
    };
  }

  /* ----------------------------- matrix / log ----------------------------- */

  /** My legends (rows) x opponent legends (columns), cell = match record (a best-of-three counts once). */
  function matrix(list, now = Date.now()) {
    const mine = [...byKey(list, (g) => g.myLegend).keys()];
    const opp = [...byKey(list, (g) => g.oppLegend).entries()].sort((a, b) => b[1].length - a[1].length).map(([k]) => k);
    const cells = {};
    for (const g of list) {
      const k = (g.myLegend || 'Unknown') + '\u0001' + (g.oppLegend || 'Unknown');
      (cells[k] = cells[k] || []).push(g);
    }
    return {
      mine, opp,
      cell: (a, b) => matches(cells[a + '\u0001' + b] || [], now),
    };
  }

  /** Newest first. */
  function gameLog(list) {
    return list.slice().sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)).map((g) => ({
      id: g.id, at: g.startedAt, myLegend: g.myLegend, oppLegend: g.oppLegend, oppName: g.oppName,
      result: g.result, inferred: !!g.inferred, first: g.iWentFirst, gameNumber: g.gameNumber, matchFormat: g.matchFormat,
      minutes: g.startedAt && g.endedAt ? (g.endedAt - g.startedAt) / 60000 : null,
      turns: g.turns || null, mulligan: g.hand ? g.hand.mulligan : null, rewinds: g.rewinds || 0,
      score: g.myScore !== null && g.oppScore !== null ? g.myScore + '–' + g.oppScore : null,
    }));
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
  const deckReportCached = memoByList(deckReport, (now) => Math.floor((now || Date.now()) / 60000));
  const cardReportCached = memoByList(cardReport, (o) => (o && o.oppLegend) || '');

  const api = { twoProp, phi, deckTable, deckReport: deckReportCached, matches, trend, cardReport: cardReportCached, cardImpact, cardVsLegend, cardGames, opponentCards, matrix, gameLog };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RAStats.analytics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
