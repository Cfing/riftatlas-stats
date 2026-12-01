// Run with: node tests/stats.test.js  (also run by `npm test`)
const assert = require('node:assert/strict');
const A = require('../src/stats.js');
const C = require('../src/core.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

const NOW = Date.now();
const MIN = 60000;
let n = 0;
/** Builds a finished game record in the shape core.normalizeGame produces. */
function G(o) {
  n++;
  const base = {
    id: 'g' + n, seriesId: o.series || 's' + n, gameNumber: o.gameNumber || 1, matchFormat: o.fmt || 'bo3',
    startedAt: NOW - (1000 - n) * 10 * MIN, endedAt: NOW - (1000 - n) * 10 * MIN + 12 * MIN,
    status: 'completed', result: o.result, inferred: false, seriesResult: o.seriesResult || null, seriesInProgress: false,
    myLegend: o.my || 'Nasus', myLegendCode: 'VEN-145', oppLegend: o.opp || 'Sett', oppLegendCode: 'OGN-1', oppName: 'x',
    myScore: 8, oppScore: 5, iWentFirst: o.first === undefined ? true : o.first, iChose: null,
    plays: o.plays || null, rewinds: o.rewinds || 0, hand: o.hand || null, deck: o.deck || null, turns: o.turns || null,
  };
  return base;
}
const DECK = [['A-1', 'Alpha', 3], ['B-1', 'Beta', 2], ['C-1', 'Gamma', 1]];
const hand = (open, drawn, mull = 0) => ({ opening: open.map((x) => ['x', x]), drawn: drawn.map((x) => ['x', x, 3]), mulligan: mull });

test('twoProp / phi: known values', () => {
  near(A.phi(0), 0.5);
  near(A.phi(1.96), 0.975, 1e-3);
  const t = A.twoProp(60, 100, 40, 100);
  near(t.diff, 0.2);
  near(t.z, 2.828, 1e-3);
  near(t.p, 0.0047, 5e-4);
  assert.equal(A.twoProp(1, 0, 1, 5), null);
});

test('cardReport: GIH / OH / GD / GNS / copies buckets / IWD on a hand-checked set', () => {
  // Alpha: 3 copies in deck. 8 games.
  const games = [
    G({ result: 'win', hand: hand(['Alpha'], []), deck: DECK }), //          open 1 -> OH, GIH, bucket1
    G({ result: 'win', hand: hand(['Alpha', 'Alpha'], []), deck: DECK }), //  open 2 -> OH, GIH, bucket2
    G({ result: 'loss', hand: hand([], ['Alpha']), deck: DECK }), //          drawn 1 -> GD, GIH, bucket1
    G({ result: 'win', hand: hand([], ['Alpha']), deck: DECK }), //           GD
    G({ result: 'win', hand: hand(['Alpha'], ['Alpha', 'Alpha']), deck: DECK }), // 3 seen -> bucket3+, OH
    G({ result: 'loss', hand: hand([], []), deck: DECK }), //                 GNS
    G({ result: 'loss', hand: hand([], []), deck: DECK }), //                 GNS
    G({ result: 'win', hand: hand([], []), deck: DECK }), //                  GNS
  ];
  const { rows, matches: used } = A.cardReport(games);
  assert.equal(used, 8);
  const a = rows.find((r) => r.name === 'Alpha');
  assert.equal(a.n, 8);
  assert.equal(a.copies, 3);
  // GIH = games 1-5 -> 4W 1L
  assert.deepEqual([a.gih.w, a.gih.l], [4, 1]);
  // OH = games 1,2,5 -> 3W
  assert.deepEqual([a.oh.w, a.oh.l], [3, 0]);
  // GD = first copy after the opening hand = games 3,4 -> 1W 1L (OH + GD partition GIH)
  assert.deepEqual([a.gd.w, a.gd.l], [1, 1]);
  assert.equal(a.oh.n + a.gd.n, a.gih.n);
  // GNS = games 6,7,8 -> 1W 2L
  assert.deepEqual([a.gns.w, a.gns.l], [1, 2]);
  // IWD = GD wr (0.5) - GNS wr (1/3)
  near(a.iwd.diff, 0.5 - 1 / 3);
  assert.equal(a.iwd.significant, false);
  // copies seen: 0 -> 3 games, 1 -> games 1,3,4, 2 -> game 2, 3+ -> game 5
  assert.deepEqual(a.byCopies.map((b) => b.n), [3, 3, 1, 1]);
  near(a.seenPct, 5 / 8);
  // a card never seen has no GIH and a null IWD
  const c = rows.find((r) => r.name === 'Gamma');
  assert.equal(c.gih.n, 0);
  assert.equal(c.iwd, null);
});

test('cardReport: only games with BOTH hand and decklist count; opponent filter works', () => {
  const games = [
    G({ result: 'win', hand: hand(['Alpha'], []), deck: DECK, opp: 'Sett' }),
    G({ result: 'loss', hand: hand([], []), deck: DECK, opp: 'Ornn' }),
    G({ result: 'win', hand: null, deck: DECK }), // no hand -> ignored
    G({ result: 'win', hand: hand(['Alpha'], []), deck: null }), // no deck -> ignored
  ];
  assert.equal(A.cardReport(games).matches, 2);
  assert.equal(A.cardReport(games, { oppLegend: 'Ornn' }).matches, 1);
  const rows = A.cardVsLegend(games, 'Alpha');
  assert.equal(rows.length, 2);
  const sett = rows.find((r) => r.legend === 'Sett');
  assert.deepEqual([sett.gih.w, sett.gih.l, sett.gns.n], [1, 0, 0]);
});

test('IWD flags a real effect as significant with enough games', () => {
  const games = [];
  for (let i = 0; i < 60; i++) games.push(G({ result: i < 42 ? 'win' : 'loss', hand: hand([], ['Beta']), deck: DECK })); // GD 70%
  for (let i = 0; i < 60; i++) games.push(G({ result: i < 30 ? 'win' : 'loss', hand: hand([], []), deck: DECK })); // GNS 50%
  const b = A.cardReport(games).rows.find((r) => r.name === 'Beta');
  near(b.iwd.diff, 0.2);
  assert.equal(b.iwd.significant, true);
});

test('deckReport: play/draw, BO3 metrics, mulligans, matchups, trend (hand-built series set)', () => {
  const g = [
    G({ series: 'A', gameNumber: 1, result: 'loss', first: false, opp: 'Sett', hand: hand([], [], 0), deck: DECK, seriesResult: 'win' }),
    G({ series: 'A', gameNumber: 2, result: 'win', first: true, opp: 'Sett', hand: hand([], [], 1), deck: DECK, seriesResult: 'win' }),
    G({ series: 'A', gameNumber: 3, result: 'win', first: false, opp: 'Sett', hand: hand([], [], 2), deck: DECK, seriesResult: 'win' }),
    G({ series: 'B', gameNumber: 1, result: 'win', first: true, opp: 'Ornn', hand: hand([], [], 0), deck: DECK, seriesResult: 'win' }),
    G({ series: 'B', gameNumber: 2, result: 'win', first: false, opp: 'Ornn', hand: hand([], [], 0), deck: DECK, seriesResult: 'win' }),
    G({ series: 'C', gameNumber: 1, result: 'win', first: true, opp: 'Sett', hand: hand([], [], 0), deck: DECK, seriesResult: 'loss' }),
    G({ series: 'C', gameNumber: 2, result: 'loss', first: true, opp: 'Sett', hand: hand([], [], 0), deck: DECK, seriesResult: 'loss' }),
    G({ series: 'C', gameNumber: 3, result: 'loss', first: false, opp: 'Sett', hand: hand([], [], 0), deck: DECK, seriesResult: 'loss' }),
  ];
  const r = A.deckReport(g, NOW);
  assert.deepEqual([r.matches.w, r.matches.l], [2, 1]);
  // play order is the order of game 1: B and C started on the play (B won, C lost), A on the draw (won)
  assert.deepEqual([r.first.w, r.first.l, r.second.w, r.second.l], [1, 1, 1, 0]);
  near(r.delta, 0.5 - 1);
  // score of each best-of-three: A 2-1, B 2-0, C 1-2
  assert.deepEqual(r.bo3.scores.map((s) => s.n), [1, 1, 1, 0]);
  assert.deepEqual([r.bo3.comeback.w, r.bo3.comeback.n], [1, 1]); // A
  assert.deepEqual([r.bo3.closeout.w, r.bo3.closeout.n], [1, 2]); // B won, C lost
  // I lost A1 (then went first in A2) and C2 (then went second in C3): 2 choices, 1 "play first"
  assert.deepEqual([r.bo3.choice.n, r.bo3.choice.playFirst], [2, 1]);
  // mulligans are the game 1 hand of each match: all three kept everything
  assert.deepEqual(r.mulligans.map((m) => [m.w, m.l]), [[2, 1], [0, 0], [0, 0]]);
  const sett = r.matchups.find((m) => m.legend === 'Sett');
  assert.deepEqual([sett.matches.w, sett.matches.l], [1, 1]);
  near(sett.share, 2 / 3);
  assert.equal(r.trend.length, 3);
  near(r.trend.at(-1).total, 2 / 3);
  assert.equal(r.form.streak.type, 'loss');
  assert.equal(r.form.streak.n, 1);
});

test('opponentCards: seen per match once, ignores tokens/hidden, shows my record', () => {
  const play = (by, how, card) => [1, by, how, card, null];
  const games = [
    G({ result: 'win', opp: 'Vex', plays: [play('opp', 'board', 'Sprite'), play('opp', 'board', 'Sprite'), play('opp', 'token', 'Gold'), play('me', 'board', 'Mine')] }),
    G({ result: 'loss', opp: 'Vex', plays: [play('opp', 'spell', 'Sprite'), play('opp', 'hidden', null)] }),
    G({ result: 'win', opp: 'Ornn', plays: [play('opp', 'board', 'Anvil')] }),
    G({ result: 'win', opp: 'Vex', plays: null }),
  ];
  const v = A.opponentCards(games, 'Vex');
  assert.equal(v.matches, 2);
  const s = v.rows.find((r) => r.name === 'Sprite');
  assert.equal(s.seen, 2);
  assert.deepEqual([s.mine.w, s.mine.l], [1, 1]);
  assert.equal(v.rows.find((r) => r.name === 'Gold'), undefined);
  assert.equal(A.opponentCards(games).matches, 3);
});

test('cardImpact: in hand minus not seen, needs games on both sides, ranks both ends', () => {
  const g = (result, open) => G({ result, deck: DECK, hand: hand(open, []) });
  const games = [
    g('win', ['Alpha']), g('win', ['Alpha']), g('loss', ['Alpha']), // Alpha in hand: 2-1
    g('loss', []), g('loss', []), g('win', []),                     // Alpha not seen: 1-2
    g('win', ['Beta']), g('win', ['Beta']),                          // Beta in hand: 2-0, not seen: 1-2... (from the rows above)
  ];
  const r = A.cardImpact(A.cardReport(games), { minSide: 2 });
  const alpha = r.best.find((c) => c.name === 'Alpha');
  assert.ok(alpha);
  near(alpha.diff, alpha.gih.wr - alpha.gns.wr);
  assert.ok(alpha.diff > 0 && alpha.gih.n >= 2 && alpha.gns.n >= 2);
  assert.equal(A.cardImpact(A.cardReport(games), { minSide: 99 }).eligible, 0);
  assert.ok(r.best.every((c) => c.diff > 0) && r.worst.every((c) => c.diff < 0));
});

test('deckReport matchups carry the match record per opponent', () => {
  const games = [
    G({ result: 'win', series: 'A', gameNumber: 1, opp: 'X', seriesResult: 'win' }), G({ result: 'loss', series: 'A', gameNumber: 2, opp: 'X', seriesResult: 'win' }), G({ result: 'win', series: 'A', gameNumber: 3, opp: 'X', seriesResult: 'win' }),
    G({ result: 'loss', series: 'B', gameNumber: 1, opp: 'Y', seriesResult: 'loss' }), G({ result: 'loss', series: 'B', gameNumber: 2, opp: 'Y', seriesResult: 'loss' }),
  ];
  const r = A.deckReport(games);
  const x = r.matchups.find((m) => m.legend === 'X');
  assert.equal(x.matches.n, 1);
  assert.deepEqual([x.matches.w, x.matches.l, x.matches.n], [1, 0, 1]);
  const y = r.matchups.find((m) => m.legend === 'Y');
  assert.deepEqual([y.matches.w, y.matches.l], [0, 1]);
  assert.deepEqual([A.matrix(games).cell('Nasus', 'X').n, A.matrix(games).cell('Nasus', 'Y').n], [1, 1]);
});

test('the unit is the match: losing every best-of-three 1-2 is a 0% win rate, not 33%', () => {
  const games = [];
  for (const id of ['A', 'B', 'C']) {
    games.push(G({ series: id, gameNumber: 1, result: 'win', seriesResult: 'loss' }), G({ series: id, gameNumber: 2, result: 'loss', seriesResult: 'loss' }), G({ series: id, gameNumber: 3, result: 'loss', seriesResult: 'loss' }));
  }
  const r = A.deckReport(games, NOW);
  assert.deepEqual([r.matches.w, r.matches.l, r.matches.wr], [0, 3, 0]);
  assert.equal(r.trend.length, 3, 'the trend has a point per match');
  assert.equal(r.recent.length, 3);
  assert.deepEqual(r.bo3.scores.map((x) => x.n), [0, 0, 3, 0]);
  assert.equal(A.matches(games, NOW).n, 3);
});

test('match records: play order is game 1, unfinished matches are left out, a missing game 1 has no order', () => {
  const games = [
    G({ series: 'A', gameNumber: 1, result: 'win', first: false, seriesResult: 'win' }), G({ series: 'A', gameNumber: 2, result: 'win', first: true, seriesResult: 'win' }),
    G({ series: 'B', gameNumber: 2, result: 'win', first: true, seriesResult: 'win' }), // game 1 was never recorded
  ];
  const open = G({ series: 'P', gameNumber: 1, result: 'win', first: true });
  open.seriesInProgress = true; open.startedAt = NOW - 60000; open.endedAt = NOW - 30000; // still being played, game 1 just ended
  const M = A.matchRecords([...games, open], NOW);
  assert.equal(M.done.length, 2);
  assert.equal(M.pending, 1);
  const a = M.done.find((m) => m.games[0].seriesId === 'A');
  assert.equal(a.first, false, 'game 1 decides, not the later games');
  assert.deepEqual([a.gamesWon, a.gamesLost, a.complete], [2, 0, true]);
  const b = M.done.find((m) => m.games[0].seriesId === 'B');
  assert.equal(b.first, null);
  assert.equal(b.complete, false);
});

test('cards by match: seen in any game of the match, and only games with card data are used', () => {
  const m1 = [
    G({ series: 'A', gameNumber: 1, result: 'loss', seriesResult: 'win', hand: hand([], []), deck: DECK }), // Alpha not seen in game 1
    G({ series: 'A', gameNumber: 2, result: 'win', seriesResult: 'win', hand: hand(['Alpha'], []), deck: DECK }), // seen in game 2 (opening hand)
    G({ series: 'A', gameNumber: 3, result: 'win', seriesResult: 'win', hand: hand([], ['Alpha']), deck: DECK }),
  ];
  const m2 = [
    G({ series: 'B', gameNumber: 1, result: 'loss', seriesResult: 'loss', hand: hand([], []), deck: DECK }),
    G({ series: 'B', gameNumber: 2, result: 'loss', seriesResult: 'loss', hand: null, deck: null }), // no card data: ignored
  ];
  const r = A.cardReport([...m1, ...m2], { now: NOW });
  assert.equal(r.matches, 2, 'two matches, not five games');
  const a = r.rows.find((x) => x.name === 'Alpha');
  assert.equal(a.n, 2);
  assert.deepEqual([a.gih.w, a.gih.l], [1, 0], 'match A had it in hand in some game');
  assert.deepEqual([a.gns.w, a.gns.l], [0, 1], 'match B never did');
  assert.deepEqual([a.oh.n, a.gd.n], [1, 0], 'opening hand in some game puts the match in OH, not in GD');
  assert.equal(a.oh.n + a.gd.n, a.gih.n);
});

test('matrix and deckTable aggregate by legend', () => {
  const games = [G({ result: 'win', my: 'A', opp: 'X' }), G({ result: 'loss', my: 'A', opp: 'X' }), G({ result: 'win', my: 'B', opp: 'X' })];
  const m = A.matrix(games);
  assert.deepEqual(m.mine.sort(), ['A', 'B']);
  assert.deepEqual([m.cell('A', 'X').w, m.cell('A', 'X').l], [1, 1]);
  assert.equal(m.cell('B', 'Z').n, 0);
  const t = A.deckTable(games);
  assert.equal(t.length, 2);
  near(t.find((r) => r.legend === 'A').share, 2 / 3);
  assert.equal(A.matchLog(games)[0].id, games[2].id); // newest first
});

console.log(`\n${passed} stats tests passed`);
