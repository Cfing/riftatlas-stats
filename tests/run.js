// Run with: node tests/run.js
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/core.js');
const A = require('../src/stats.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

/* ---------- fixtures (synthetic, shaped like gameHistory:list) ---------- */
const T0 = Date.now() - 2 * 3600 * 1000; // "now" matters for in-progress games (abandoned after 3h)
const min = 60_000;
function item(id, series, n, start, dur, winnerIsMe, myLegend, oppLegend, extra = {}) {
  return {
    id, seriesId: series, gameNumber: n, matchFormat: 'bo3', gameVariant: 'duel', status: 'completed',
    startedAt: start, endedAt: start + dur, winnerPlayerIds: [winnerIsMe ? `me_${id}` : `op_${id}`],
    seriesInProgress: false, players: [
      { playerId: `me_${id}`, name: 'Me', score: winnerIsMe ? 8 : 5, isYou: true, legend: { name: myLegend } },
      { playerId: `op_${id}`, name: extra.oppName || 'Opp', score: winnerIsMe ? 4 : 8, isYou: false, legend: { name: oppLegend } },
    ], ...extra.over,
  };
}
const live = (at, roomCode, iWentFirst, myLegend, extra = {}) => ({
  roomCode, at, firstPlayerId: iWentFirst ? 'a' : 'b', iWentFirst, iChose: null, myLegend, roomOrigin: 'matchmaking', consumed: null, ...extra,
});

/* ------------------------------ tests ------------------------------ */
test('normalizeGame: result, legend, ids', () => {
  const g = C.normalizeGame(item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett'));
  assert.equal(g.result, 'win');
  assert.equal(g.myLegend, 'Nasus');
  assert.equal(C.parseGameKey('ABCDE:1795454145106:3:1795454186342').roomCode, 'ABCDE');
  assert.equal(C.parseGameKey('-'), null);
  const ip = item('g3', 's3', 1, T0, 0, true, 'Nasus', 'Sett');
  ip.status = 'in_progress'; ip.winnerPlayerIds = [];
  assert.equal(C.normalizeGame(ip).result, null);
});

test('join: BO3 with three games resolves one-to-one by time', () => {
  const games = {};
  C.upsertGames(games, [
    item('g1', 's1', 1, T0, 10 * min, false, 'Nasus', 'Sett'),
    item('g2', 's1', 2, T0 + 11 * min, 9 * min, true, 'Nasus', 'Sett'),
    item('g3', 's1', 3, T0 + 21 * min, 8 * min, true, 'Nasus', 'Sett'),
  ]);
  // first-player events happen a little after each game start; g2 starts very soon after g1 ends
  const lv = [live(T0 + 20_000, 'R1', true, 'Nasus'), live(T0 + 11 * min + 30_000, 'R1', false, 'Nasus'), live(T0 + 21 * min + 15_000, 'R1', true, 'Nasus')];
  assert.equal(C.resolveFirsts(games, lv), 3);
  assert.deepEqual([games.g1.iWentFirst, games.g2.iWentFirst, games.g3.iWentFirst], [true, false, true]);
});

test('join: a live record of another series is never attached', () => {
  const games = {};
  C.upsertGames(games, [item('g1', 'series_A', 1, T0, 8 * min, true, 'Nasus', 'Sett')]);
  const other = live(T0 + 10_000, 'R1', true, 'Nasus', { seriesId: 'series_B' });
  assert.equal(C.resolveFirsts(games, [other]), 0);
  const same = live(T0 + 10_000, 'R1', true, 'Nasus', { seriesId: 'series_A' });
  assert.equal(C.resolveFirsts(games, [same]), 1);
});

test('join: reconnect duplicate does not steal the next game', () => {
  const games = {};
  C.upsertGames(games, [item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett')]);
  const lv = [live(T0 + 10_000, 'R1', true, 'Nasus'), live(T0 + 5 * min, 'R1', true, 'Nasus', { recovered: true })];
  C.resolveFirsts(games, lv);
  assert.equal(games.g1.iWentFirst, true);
  assert.ok(lv[1].consumed, 'duplicate must be absorbed');
});

test('join: opponent left after game 1 (series incomplete) still resolves', () => {
  const games = {};
  C.upsertGames(games, [item('g1', 's1', 1, T0, 7 * min, true, 'Nasus', 'Sett', { over: { seriesInProgress: false } })]);
  C.resolveFirsts(games, [live(T0 + 15_000, 'R9', false, 'Nasus')]);
  assert.equal(games.g1.iWentFirst, false);
  const s = A.deckReport(C.filterGames(games, {}));
  // series is over with no declared winner: I was ahead 1-0, so it counts as a win (flagged as inferred)
  assert.equal(s.matches.pending, 0);
  assert.equal(s.matches.w, 1);
  assert.equal(s.matches.inferred, 1);
  assert.equal(s.second.n, 1); // I went second in game 1
});

test('unfinished games/matches: tied or ahead = win, behind = loss; running ones stay open', () => {
  const now = Date.now();
  const mk = (id, status, me, opp, started, extra = {}) => {
    const g = item(id, extra.series || id, extra.n || 1, started, 0, true, 'Nasus', 'Sett');
    g.status = status; g.winnerPlayerIds = []; g.endedAt = undefined;
    g.players[0].score = me; g.players[1].score = opp;
    return Object.assign(g, extra.over || {});
  };
  // opponent left mid-game
  assert.equal(C.normalizeGame(mk('a', 'abandoned', 4, 4, now - 30 * min), now).result, 'win'); // tied -> win
  assert.equal(C.normalizeGame(mk('b', 'abandoned', 5, 3, now - 30 * min), now).result, 'win'); // ahead -> win
  const behind = C.normalizeGame(mk('c', 'abandoned', 2, 6, now - 30 * min), now);
  assert.equal(behind.result, 'loss');
  assert.equal(behind.inferred, true);
  // still being played, or just started: left open
  assert.equal(C.normalizeGame(mk('d', 'in_progress', 3, 1, now - 20 * min), now).result, null);
  // "in progress" for 4 hours = abandoned
  assert.equal(C.normalizeGame(mk('e', 'in_progress', 1, 5, now - 4 * 3600e3), now).result, 'loss');
  // a normal reported result is never touched
  assert.equal(C.normalizeGame(item('f', 's', 1, now - 30 * min, 9 * min, false, 'Nasus', 'Sett'), now).inferred, false);

  // match level: opponent leaves after one game each (1-1 tie) -> win; 0-1 -> loss; fresh in-progress -> pending
  const G = (id, n, won, ago, prog) => {
    const g = C.normalizeGame(item(id, 'sx', n, now - ago, 8 * min, won, 'Nasus', 'Sett'), now);
    g.seriesInProgress = prog; return g;
  };
  assert.deepEqual(C.matchOutcome([G('1', 1, true, 5 * 3600e3, false), G('2', 2, false, 4.8 * 3600e3, false)], now), { result: 'win', inferred: true });
  assert.deepEqual(C.matchOutcome([G('1', 1, false, 5 * 3600e3, false)], now), { result: 'loss', inferred: true });
  assert.deepEqual(C.matchOutcome([G('1', 1, true, 20 * min, true)], now), { result: 'pending', inferred: false });
  assert.deepEqual(C.matchOutcome([G('1', 1, true, 5 * 3600e3, true)], now), { result: 'win', inferred: true }); // stale "in progress"
});

test('join: a live record of the wrong legend is ignored', () => {
  const games = {};
  C.upsertGames(games, [item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett')]);
  assert.equal(C.resolveFirsts(games, [live(T0 + 6000, 'R2', true, 'Akali')]), 0);
  assert.equal(games.g1.iWentFirst, null);
  assert.equal(C.resolveFirsts(games, [live(T0 + 5000, 'R1', true, 'Nasus')]), 1);
  assert.equal(games.g1.iWentFirst, true);
});

test('join: the history gameKey names the live room (exact, ignores clocks and legend text)', () => {
  const games = {};
  const it1 = item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett');
  it1.replay = { gameKey: 'ROOM1:' + T0 + ':1:' + T0 };
  C.upsertGames(games, [it1]);
  assert.equal(games.g1.roomCode, 'ROOM1');
  const far = live(T0 + 5 * 3600e3, 'OTHER', false, 'Nasus'); // a decoy that only the clock would match
  const lv = [far, live(T0 + 3 * 3600e3, 'ROOM1', true, 'x')];
  assert.equal(C.resolveFirsts(games, lv), 1);
  assert.equal(games.g1.iWentFirst, true);
  assert.equal(lv[1].consumed, 'g1');
});

test('history refresh keeps live-derived play order', () => {
  const games = {};
  C.upsertGames(games, [item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett')]);
  C.resolveFirsts(games, [live(T0 + 1000, 'R1', true, 'Nasus')]);
  C.upsertGames(games, [item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett')]);
  assert.equal(games.g1.iWentFirst, true);
  assert.equal(games.g1.firstSource, 'live');
});

test('late: in-progress game gets order, then result arrives on same id', () => {
  const games = {};
  const ip = item('g1', 's1', 1, T0, 0, true, 'Nasus', 'Sett');
  ip.status = 'in_progress'; ip.winnerPlayerIds = []; ip.endedAt = undefined;
  C.upsertGames(games, [ip]);
  C.resolveFirsts(games, [live(T0 + 20_000, 'R1', true, 'Nasus')]);
  assert.equal(games.g1.iWentFirst, true);
  C.upsertGames(games, [item('g1', 's1', 1, T0, 10 * min, true, 'Nasus', 'Sett')]);
  assert.equal(games.g1.result, 'win');
  assert.equal(games.g1.iWentFirst, true);
});

test('deckReport: first/second split, BO3 metrics, per-opponent, wilson', () => {
  const games = {};
  C.upsertGames(games, [
    item('a1', 'sA', 1, T0, 9 * min, false, 'Nasus', 'Sett'),
    item('a2', 'sA', 2, T0 + 10 * min, 9 * min, true, 'Nasus', 'Sett'),
    item('a3', 'sA', 3, T0 + 20 * min, 9 * min, true, 'Nasus', 'Sett'),
    item('b1', 'sB', 1, T0 + 40 * min, 9 * min, true, 'Nasus', 'Ornn'),
    item('b2', 'sB', 2, T0 + 50 * min, 9 * min, true, 'Nasus', 'Ornn'),
  ]);
  for (const g of Object.values(games)) { g.seriesResult = g.seriesId === 'sA' ? 'win' : 'win'; }
  games.a1.iWentFirst = true; games.a2.iWentFirst = true; games.a3.iWentFirst = false;
  games.b1.iWentFirst = false; games.b2.iWentFirst = true;
  const list = C.filterGames(games, { legend: 'Nasus' });
  const s = A.deckReport(list);
  assert.equal(s.first.n, 3); assert.equal(s.first.w, 2); // play order is per game: a1 L, a2 W, b2 W
  assert.equal(s.second.n, 2); assert.equal(s.second.w, 2); // a3 W, b1 W
  assert.equal(s.matches.w, 2);
  assert.equal(s.matches.n, 2);
  assert.equal(s.bo3.comeback.n, 1); assert.equal(s.bo3.comeback.w, 1);
  assert.equal(s.bo3.choice.n, 1); assert.equal(s.bo3.choice.playFirst, 1); // lost a1 -> chose first in a2
  const opp = C.byOpponent(list);
  assert.equal(opp[0].legend, 'Sett');
  assert.equal(opp[0].all.n, 3);
  const [lo, hi] = C.wilson(8, 10);
  assert.ok(lo > 0.49 && lo < 0.5 && hi > 0.9 && hi < 0.95, `${lo} ${hi}`);
  assert.equal(C.wilson(0, 0), null);
});

test('deck filter selects one legend; csv escapes', () => {
  const games = {};
  C.upsertGames(games, [
    item('p1', 'sP', 1, T0, min, true, 'Nasus', 'Ornn'),
    item('x1', 'sX', 1, T0 + 5 * min, min, true, 'Akali', 'Sett'),
    item('n1', 'sN', 1, T0 + 9 * min, min, true, 'Nasus', 'Sett', { oppName: 'A,"B"' }),
  ]);
  assert.equal(C.filterGames(games, { legend: 'Nasus' }).length, 2);
  assert.equal(C.filterGames(games, { legend: 'Akali' }).length, 1);
  assert.match(C.toCSV(games), /"A,""B"""/);
});

test('join: exact history start time (historyStartedAt) beats local capture time', () => {
  const games = {};
  C.upsertGames(games, [
    item('g1', 's1', 1, T0, 8 * min, true, 'Nasus', 'Sett'),
    item('g2', 's1', 2, T0 + 9 * min, 8 * min, true, 'Nasus', 'Sett'),
  ]);
  // g1's event was captured late (client lag) and is nearer g2 in wall-clock terms,
  // but its exact start time says it belongs to g1.
  const a = live(T0 + 9 * min + 5_000, 'R1', true, 'Nasus', { historyStartedAt: T0 + 100 });
  const b = live(T0 + 9 * min + 30_000, 'R1', false, 'Nasus', { historyStartedAt: T0 + 9 * min + 100 });
  C.resolveFirsts(games, [a, b]);
  assert.equal(games.g1.iWentFirst, true);
  assert.equal(games.g2.iWentFirst, false);
});

test('stale unmatched live records (room never finished) age out and are not "waiting"', () => {
  const now = Date.now();
  const lv = [
    live(now - 10 * min, 'R1', true, 'Nasus'),
    live(now - 5 * 3600 * 1000, 'R2', true, 'Nasus'), // opponent left, never resolved
    live(now - 5 * 24 * 3600 * 1000, 'R3', true, 'Nasus'),
    live(now - 3 * 24 * 3600 * 1000 + 1000, 'R4', true, 'Nasus', { consumed: 'g' }),
  ];
  assert.equal(C.countWaiting(lv, now), 1);
  assert.deepEqual(C.pruneLive(lv, now).map((l) => l.roomCode), ['R1', 'R2']);
});

test('join: reconnect-recovered record never beats a real event for the same game', () => {
  const games = {};
  C.upsertGames(games, [item('g2', 's1', 2, T0 + 11 * min, 9 * min, true, 'Nasus', 'Sett')]);
  const stale = live(T0 + 11 * min + 1000, 'R1', true, 'Nasus', { recovered: true }); // closest in time, wrong
  const real = live(T0 + 11 * min + 40_000, 'R1', false, 'Nasus');
  C.resolveFirsts(games, [stale, real]);
  assert.equal(games.g2.iWentFirst, false);
});

/* ------------------------- card plays + rewinds ------------------------- */
const { createTracker, parseEntry } = require('../src/plays.js');
const ME = 'plr_me', OP = 'plr_op';
let seq = 0;
const E = (author, text, turn = 1) => ({ id: 'e' + ++seq, text, authorPlayerId: author, turnNumber: turn });
const commit = (type, entries = [], ops = []) => ({
  type: 'authoritative_patch_commit', sequence: ++seq, action: { type },
  patch: { operations: [...ops, ...(entries.length ? [{ op: 'log_insert', entries }] : [])] },
});

test('plays: parses every play form, ignores discards/moves', () => {
  assert.deepEqual(parseEntry(E(OP, 'Bob played Sprite Fountain from hand to base.', 3), ME),
    { turn: 3, by: 'opp', how: 'board', card: 'Sprite Fountain', to: 'base' });
  assert.equal(parseEntry(E(ME, 'Played Defy from hand.'), ME).how, 'spell');
  assert.equal(parseEntry(E(OP, 'Bob played Sprite token to base.'), ME).how, 'token');
  assert.equal(parseEntry(E(ME, "Alice put a hidden card to Vilemaw's Lair."), ME).how, 'hidden');
  assert.equal(parseEntry(E(OP, 'Bob moved Reckless Innovator from hand to trash.'), ME), null);
  assert.equal(parseEntry(E(ME, 'Alice paid 2E / 1P'), ME), null);
});

test('plays: rewind removes the rewinder’s last action, forward restores it', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(commit('move_card', [E(ME, 'Alice played Trifarian Captain from hand to base.', 2)]));
  t.commit(commit('payment_batch', [E(OP, 'Bob paid 2E.', 2)]));
  t.commit(commit('move_card', [E(OP, 'Bob played Sprite Fountain from hand to base.', 2)]));
  assert.equal(t.plays().length, 2);
  // opponent rewinds their last action: the Sprite Fountain play disappears (log line stays in the real log)
  t.commit(commit('rewind_last_action', [E(OP, 'Bob rewound to before their last action.')]));
  assert.deepEqual(t.plays().map((p) => p[3]), ['Trifarian Captain']);
  // a second rewind undoes the payment (no play involved)
  t.commit(commit('rewind_last_action', [E(OP, 'Bob rewound to before their last action.')]));
  assert.equal(t.plays().length, 1);
  assert.equal(t.info().rewinds, 2);
  // forward brings back the payment first (last undone)
  t.commit(commit('forward_last_rewind', [E(OP, 'Bob moved forward.')]));
  t.commit(commit('forward_last_rewind', [E(OP, 'Bob moved forward.')]));
  assert.deepEqual(t.plays().map((p) => p[3]), ['Trifarian Captain', 'Sprite Fountain']);
});

test('plays: replaying after a rewind counts once; new action clears redo', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(commit('move_card', [E(ME, 'Alice played Defy from hand to base.')]));
  t.commit(commit('rewind_last_action', [E(ME, 'Alice rewound to before their last action.')]));
  t.commit(commit('move_card', [E(ME, 'Alice played Defy from hand to base.')]));
  assert.equal(t.plays().length, 1);
  t.commit(commit('forward_last_rewind', [E(ME, 'Alice moved forward.')])); // nothing to redo any more
  assert.equal(t.plays().length, 1);
});

test('plays: actions without log lines are still rewind targets (actor from ops)', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(commit('move_card', [E(ME, 'Alice played Defy from hand to base.')]));
  t.commit(commit('toggle_exhausted', [], [{ op: 'patch_card_fields', playerId: OP }])); // opponent, no log
  // I rewind: the latest step is the opponent's, so mine (the play) is targeted
  t.commit(commit('rewind_last_action', [E(ME, 'Alice rewound to before their last action.')]));
  assert.equal(t.plays().length, 0);
});

/* hand tracking, shaped like the captured game (deal 4, mulligan 2, turn-1 draw, later draws, rewound draw) */
const card = (id, name, code, source = 'mainDeck') => ({ id, name, cardCode: code, source, isPlaceholder: false });
const handIn = (cards, playerId = ME) => ({ op: 'zone_insert', playerId, zone: 'hand', cards });
const handOut = (ids, playerId = ME) => ({ op: 'zone_remove', playerId, zone: 'hand', cardIds: ids });

test('hands: opening = kept hand after mulligan, returned cards excluded, later draws counted once', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(commit('choose_first_player', [], [handIn([card('a', 'Defy', 'OGN-045'), card('b', 'Defy', 'OGN-045'), card('c', 'Cleave', 'VEN-1'), card('d', 'Stupefy', 'OGN-095')])]));
  t.commit(commit('submit_mulligan', [], [
    { op: 'set_room_fields', fields: { mulliganPlaybackByPlayerId: { [ME]: { draws: [{ cardId: 'e', kind: 'refill' }, { cardId: 'f', kind: 'refill' }, { cardId: 'g', kind: 'opening' }], redrawCount: 2 } } } },
    handOut(['b', 'c']), handIn([card('e', 'Retreat', 'OGN-104'), card('f', 'Defy', 'OGN-045')]),
  ]));
  t.commit(commit('submit_mulligan', [], [handIn([card('g', 'Stupefy', 'OGN-095')])])); // turn-1 draw, same commit type
  t.commit(commit('draw_cards', [E(ME, 'Alice drew 1 card.', 2)], [handIn([card('h', 'Defy', 'OGN-045')])]));
  t.commit(commit('move_card', [E(ME, 'Alice played Defy from hand to base.', 2)], [handOut(['h'])]));
  t.commit(commit('move_card', [E(ME, 'Alice moved Defy to hand.', 2)], [handIn([card('h', 'Defy', 'OGN-045')])])); // bounce: not a new draw
  const h = t.hands();
  assert.equal(h.mulligan, 2);
  assert.equal(JSON.stringify(h.opening.map((x) => x[1]).sort()), JSON.stringify(['Defy', 'Defy', 'Retreat', 'Stupefy'].sort()));
  assert.equal(h.opening.length, 4);
  assert.equal(h.drawn.length, 2); // turn-1 Stupefy (g) + Defy (h) once
  assert.equal(h.drawn[0][2], 1);
});

test('hands: a rewound draw is not counted; non-deck cards and the opponent are ignored', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(commit('choose_first_player', [], [handIn([card('a', 'Defy', 'OGN-045')])]));
  t.commit(commit('draw_cards', [E(ME, 'Alice drew 1 card.', 1)], [handIn([card('x', 'Gust', 'OGN-169')])]));
  t.commit(commit('rewind_last_action', [E(ME, 'Alice rewound to before their last action.')]));
  t.commit(commit('draw_cards', [E(OP, 'Bob drew 1 card.', 1)], [handIn([card('y', 'Hidden', null)], OP)]));
  t.commit(commit('create_token', [E(ME, 'Alice played Recruit token to base.', 2)], [handIn([card('z', 'Recruit', 'T-1', 'token')])]));
  const h = t.hands();
  assert.equal(h.drawn.length, 0);
  assert.equal(h.opening.length, 1);
});

/* opponent hand reveals (shape taken from a captured game: log entry actionType set_hand_reveal + revealedToOpponent cards) */
const revealEntry = (author, turn = 5) => ({ ...E(author, 'Bob revealed their hand: Pyke, Returned, Stupefy, Reckless Innovator.', turn), actionType: 'set_hand_reveal', actionKind: 'inspect' });
const shown = (id, name, code, owner = OP) => ({ id, name, cardCode: code, isPlaceholder: false, revealedToOpponent: true, ownerPlayerId: owner, source: 'mainDeck' });
const revealCommit = (author, cards) => commit('set_hand_reveal', [revealEntry(author)], [{ op: 'zone_replace', playerId: author, zone: 'hand', cards }]);

test('reveals: the opponent\'s shown cards come from the card objects (names with commas stay whole)', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Pyke, Returned', 'OGN-1'), shown('b', 'Stupefy', 'OGN-2'), shown('c', 'Reckless Innovator', 'OGN-3')]));
  assert.deepEqual(t.reveals(), [{ turn: 5, cards: [['OGN-1', 'Pyke, Returned', 'a'], ['OGN-2', 'Stupefy', 'b'], ['OGN-3', 'Reckless Innovator', 'c']] }]);
  assert.equal(t.knownHand().cards.length, 3);
});

test('reveals: a reveal without card objects is recorded as unknown, never guessed from the log text', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(commit('set_hand_reveal', [revealEntry(OP)]));
  assert.deepEqual(t.reveals(), [{ turn: 5, cards: null }]);
  assert.equal(t.knownHand().cards, null);
});

test('reveals: my own reveal and placeholders are ignored', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(ME, [shown('a', 'Defy', 'OGN-45', ME)]));
  t.commit(commit('set_hand_reveal', [revealEntry(OP)], [{ op: 'zone_replace', playerId: OP, zone: 'hand', cards: [{ id: 'p', name: null, isPlaceholder: true }] }]));
  assert.deepEqual(t.reveals(), [{ turn: 5, cards: null }]);
});

test('reveals: cards the opponent is seen playing leave the known hand; hidden plays are counted, not guessed', () => {
  seq = 0;
  const t = createTracker(ME);
  assert.equal(t.commit(revealCommit(OP, [shown('a', 'Stupefy', 'OGN-2'), shown('b', 'Reckless Innovator', 'OGN-3'), shown('c', 'Reckless Innovator', 'OGN-3')])), true, 'a reveal changes the known hand');
  assert.equal(t.commit(commit('draw_cards', [E(OP, 'Bob drew 1 card.', 6)])), false, 'an unrelated action does not');
  assert.equal(t.commit(commit('move_card', [E(OP, 'Bob played Reckless Innovator from hand to base.', 6)])), true);
  assert.equal(t.commit(commit('move_card', [E(OP, 'Bob played Sprite token to base.', 6)])), false, 'tokens never come from the hand');
  t.commit(commit('move_card', [E(OP, 'Bob put a hidden card to Academy.', 6)]));
  const k = t.knownHand();
  assert.deepEqual(k.cards.map((c) => c[1]).sort(), ['Reckless Innovator', 'Stupefy']);
  assert.deepEqual(k.played, ['Reckless Innovator']);
  assert.equal(k.hiddenPlays, 1);
  // my own plays never touch the opponent's hand
  t.commit(commit('move_card', [E(ME, 'Alice played Stupefy from hand to base.', 6)]));
  assert.equal(t.knownHand().cards.length, 2);
});

test('reveals: a rewind of the reveal (or of a play since) restores the earlier knowledge', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Stupefy', 'OGN-2')]));
  t.commit(commit('move_card', [E(OP, 'Bob played Stupefy from hand to base.', 6)]));
  assert.equal(t.knownHand().cards.length, 0);
  assert.equal(t.commit(commit('rewind_last_action', [E(OP, 'Bob rewound to before their last action.')])), true);
  assert.equal(t.knownHand().cards.length, 1);
  t.commit(commit('rewind_last_action', [E(OP, 'Bob rewound to before their last action.')]));
  assert.equal(t.knownHand(), null);
  assert.deepEqual(t.reveals(), []);
});

const near1 = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' ' + a + ' !~ ' + b);
const hideEntry = (author, turn = 6) => ({ ...E(author, 'Bob hid their hand: Pyke, Returned, Stupefy.', turn), actionType: 'set_hand_reveal', actionKind: 'inspect' });
const hideCommit = (author) => commit('set_hand_reveal', [hideEntry(author)]);

test('hide: the known hand turns face-down, keeps its cards, and a new reveal replaces them', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Pyke, Returned', 'OGN-1'), shown('b', 'Stupefy', 'OGN-2')]));
  assert.equal(t.knownHand().faceDown, false);
  assert.equal(t.commit(hideCommit(OP)), true, 'hiding changes what can be shown');
  const k = t.knownHand();
  assert.equal(k.faceDown, true);
  assert.deepEqual(k.cards.map((c) => c[1]), ['Pyke, Returned', 'Stupefy'], 'the hide carries no cards: the reveal still says what he holds');
  assert.equal(t.reveals().length, 1, 'a hide is not a reveal');
  // cards played while hidden still leave the list
  t.commit(commit('move_card', [E(OP, 'Bob played Stupefy from hand to base.', 7)]));
  assert.deepEqual(t.knownHand().cards.map((c) => c[1]), ['Pyke, Returned']);
  assert.equal(t.knownHand().faceDown, true);
  // revealing again: face-up, and only the new reveal counts
  t.commit(revealCommit(OP, [shown('c', 'Void Seeker', 'OGN-9')]));
  const again = t.knownHand();
  assert.equal(again.faceDown, false);
  assert.deepEqual(again.cards, [['OGN-9', 'Void Seeker', 'c']]);
  assert.equal(t.reveals().length, 2);
});

test('hide: the exact commits the live site sends (captured Dec 2026) keep the cards drawn', () => {
  // reveal: zone_remove of his positional placeholders ("hand:0"...), then one zone_insert per shown card with its real id.
  // hide:   zone_remove of those real ids, then one zone_insert of a positional placeholder per card.
  seq = 0;
  const t = createTracker(ME);
  const ins = (card) => ({ op: 'zone_insert', playerId: OP, zone: 'hand', cards: [card] });
  const names = ['Sabotage', 'Retreat', 'Cloud Drake'];
  const real = names.map((n, i) => shown('id' + i, n, 'OGN-' + i));
  t.commit(commit('set_hand_reveal', [revealEntry(OP)], [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['hand:0', 'hand:1', 'hand:2'] }, ...real.map(ins)]));
  assert.deepEqual(t.knownHand().cards.map((c) => c[1]), names);
  t.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: Sabotage, Retreat, Cloud Drake.', 6), actionType: 'set_hand_reveal', actionKind: 'inspect' }],
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['id0', 'id1', 'id2'] }, ...[0, 1, 2].map((i) => ins({ id: 'hand:' + i, isPlaceholder: true }))]));
  const k = t.knownHand();
  assert.equal(k.faceDown, true);
  assert.deepEqual(k.cards.map((c) => c[1]), names, 'all three are still known after the hide');
  assert.deepEqual(k.played, []);
});

test('after a hide: a known card that appears at its destination leaves the list, a recycled one is not assumed', () => {
  // Live capture (Dec 2026), hand hidden: positional ids in zone_remove, the real card (real id, name) inserted at the destination.
  seq = 0;
  const t = createTracker(ME);
  const ins = (zone, card) => ({ op: 'zone_insert', playerId: OP, zone, cards: [card] });
  const names = ['Cloud Drake', 'Show of Strength', 'Dune Drake', 'Platewyrm Egg'];
  const real = names.map((n, i) => shown('id' + i, n, 'OGN-' + i));
  t.commit(commit('set_hand_reveal', [revealEntry(OP)], real.map((c) => ins('hand', c))));
  t.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: ' + names.join(', ') + '.', 6), actionType: 'set_hand_reveal', actionKind: 'inspect' }],
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['id0', 'id1', 'id2', 'id3'] }, ...[0, 1, 2, 3].map((i) => ins('hand', { id: 'hand:' + i, isPlaceholder: true }))]));
  const left = () => t.knownHand().cards.map((c) => c[1]);
  // discarded: out of hand:3 (a position that is not where the card was revealed), the real card lands in the trash
  t.commit(commit('move_cards_to_trash_batch', [E(OP, 'Bob moved Show of Strength from hand to trash.', 7)],
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['hand:3'] }, ins('trash', { id: 'id1', name: 'Show of Strength', isPlaceholder: false })]));
  assert.deepEqual(left(), ['Cloud Drake', 'Dune Drake', 'Platewyrm Egg']);
  // recycled: only a hidden placeholder reaches the deck, so which card it was is unknown and nothing is removed
  t.commit(commit('send_to_deck', [E(OP, 'Bob moved a card into deck (bottom).', 7)],
    [{ op: 'zone_insert', playerId: OP, zone: 'deck', cards: [{ id: 'deck:32', isPlaceholder: true }] }, { op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['hand:2'] }]));
  assert.deepEqual(left(), ['Cloud Drake', 'Dune Drake', 'Platewyrm Egg']);
  // played: the real card lands on the base; the log's "played" line must not remove a second copy
  t.commit(commit('move_card', [E(OP, 'Bob played Dune Drake from hand to base.', 7)],
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['hand:1'] }, ins('base', { id: 'id2', name: 'Dune Drake', isPlaceholder: false })]));
  assert.deepEqual(left(), ['Cloud Drake', 'Platewyrm Egg']);
  assert.deepEqual(t.knownHand().played, ['Show of Strength', 'Dune Drake']);
  assert.equal(t.knownHand().faceDown, true);
});

test('presence: anonymous removals make the known cards less likely to be there, draws do not bring them back', () => {
  seq = 0;
  const t = createTracker(ME);
  const ins = (zone, card) => ({ op: 'zone_insert', playerId: OP, zone, cards: [card] });
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const real = names.map((n, i) => shown('r' + i, n, 'OGN-' + i));
  t.commit(commit('set_hand_reveal', [revealEntry(OP)], real.map((c) => ins('hand', c))));
  t.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: ' + names.join(', ') + '.', 6), actionType: 'set_hand_reveal', actionKind: 'inspect' }],
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: real.map((c) => c.id) }, ...names.map((_, i) => ins('hand', { id: 'hand:' + i, isPlaceholder: true }))]));
  assert.equal(t.knownHand().presence, 1);
  assert.equal(t.knownHand().handSize, 7, 'the hide put seven placeholders back');
  const recycle = (i) => commit('send_to_deck', [E(OP, 'Bob moved a card into deck (bottom).', 7)], [ins('deck', { id: 'deck:' + i, isPlaceholder: true }), { op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['hand:0'] }]);
  const draw = () => commit('draw', [E(OP, 'Bob drew 1 card.', 7)], [ins('hand', { id: 'hand:9', isPlaceholder: true })]);
  t.commit(recycle(1));
  near1(t.knownHand().presence, 6 / 7);
  assert.equal(t.knownHand().handSize, 6);
  for (let i = 2; i <= 5; i++) t.commit(recycle(i));
  near1(t.knownHand().presence, 2 / 7, 'five anonymous removals from a hand of seven');
  for (let i = 0; i < 5; i++) t.commit(draw());
  near1(t.knownHand().presence, 2 / 7, 'new unknown cards do not make the old known ones likelier');
  assert.equal(t.knownHand().handSize, 7, 'the hand is back to seven cards');
  assert.equal(t.knownHand().cards.length, 7, 'nothing was identified, so nothing is removed from the list');
  // an identified removal does not lower it: the known card that left is simply gone
  seq = 0;
  const u = createTracker(ME);
  u.commit(commit('set_hand_reveal', [revealEntry(OP)], real.map((c) => ins('hand', c))));
  u.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: ' + names.join(', ') + '.', 6), actionType: 'set_hand_reveal', actionKind: 'inspect' }],
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: real.map((c) => c.id) }, ...names.map((_, i) => ins('hand', { id: 'hand:' + i, isPlaceholder: true }))]));
  u.commit(commit('move_cards_to_trash_batch', [E(OP, 'Bob moved C from hand to trash.', 7)], [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['hand:3'] }, ins('trash', { id: 'r2', name: 'C', isPlaceholder: false })]));
  assert.equal(u.knownHand().presence, 1);
  assert.equal(u.knownHand().handSize, 6);
  assert.equal(u.knownHand().cards.length, 6);
  // revealing again starts over
  u.commit(revealCommit(OP, [shown('x', 'Z', 'OGN-9')]));
  assert.equal(u.knownHand().presence, 1);
});

test('hide: the card swaps a hide commit carries are not cards leaving his hand', () => {
  // Live capture: the hide committed removals of the very cards the reveal had shown (the site swaps them for hidden ones).
  // Counting those as cards leaving his hand emptied the overlay the moment he hid it.
  for (const swap of [
    [{ op: 'zone_remove', playerId: OP, zone: 'hand', cardIds: ['a', 'b'] }],
    [{ op: 'zone_move', cardId: 'a', from: { playerId: OP, zone: 'hand' }, to: { playerId: OP, zone: 'hand', index: 0 } }, { op: 'zone_move', cardId: 'b', from: { playerId: OP, zone: 'hand' }, to: { playerId: OP, zone: 'hand', index: 1 } }],
  ]) {
    seq = 0;
    const t = createTracker(ME);
    t.commit(revealCommit(OP, [shown('a', 'Pyke, Returned', 'OGN-1'), shown('b', 'Stupefy', 'OGN-2')]));
    t.commit(commit('set_hand_reveal', [hideEntry(OP)], swap));
    const k = t.knownHand();
    assert.equal(k.faceDown, true);
    assert.deepEqual(k.cards.map((c) => c[1]), ['Pyke, Returned', 'Stupefy'], 'still drawn after the hide');
    assert.deepEqual(k.played, []);
    // and a card that really leaves his hand afterwards is still removed by its id
    t.commit(commit('move_cards_to_trash_batch', [E(OP, 'Bob moved Stupefy from hand to trash.', 7)], [{ op: 'zone_move', cardId: 'b', from: { playerId: OP, zone: 'hand' }, to: { playerId: OP, zone: 'trash', index: 0 } }]));
    assert.deepEqual(t.knownHand().cards.map((c) => c[1]), ['Pyke, Returned']);
  }
});

test('hide: a card that left his hand after the reveal (sabotage) is no longer drawn', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Pyke, Returned', 'OGN-1'), shown('b', 'Stupefy', 'OGN-2'), shown('c', 'Reckless Innovator', 'OGN-3')]));
  // Stupefy was discarded from his hand (no play was logged); the hide line lists what he really held
  t.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: Pyke, Returned, Reckless Innovator.', 6), actionType: 'set_hand_reveal', actionKind: 'inspect' }]));
  const k = t.knownHand();
  assert.equal(k.faceDown, true);
  assert.deepEqual(k.cards.map((c) => c[1]), ['Pyke, Returned', 'Reckless Innovator'], 'names with commas stay whole; the discarded card is gone');
  assert.deepEqual(k.cards[0], ['OGN-1', 'Pyke, Returned', 'a'], 'codes and ids are kept');
});

test('hide: copies are counted and unknown pieces are ignored, never guessed', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Stupefy', 'OGN-2'), shown('b', 'Stupefy', 'OGN-2'), shown('c', 'Void Seeker', 'OGN-9')]));
  t.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: Stupefy, Mystery Card, Void Seeker.', 6), actionType: 'set_hand_reveal' }]));
  assert.deepEqual(t.knownHand().cards.map((c) => c[1]), ['Stupefy', 'Void Seeker'], 'one copy left, an unknown card is not invented');
});

const leaves = (author, cardId, to = 'trash') => commit('move_cards_to_trash_batch', [E(author, 'Bob moved Stupefy from hand to ' + to + '.', 6)], [{ op: 'zone_move', cardId, from: { playerId: author, zone: 'hand' }, to: { playerId: author, zone: to, index: 0 } }]);

test('leaving his hand: a card moved out of it by id (discard, sabotage) is removed, whatever the log says', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Stupefy', 'OGN-2'), shown('b', 'Stupefy', 'OGN-2'), shown('c', 'Void Seeker', 'OGN-9')]));
  t.commit(commit('set_hand_reveal', [{ ...E(OP, 'Bob hid their hand: Stupefy, Stupefy, Void Seeker.', 6), actionType: 'set_hand_reveal' }]));
  assert.equal(t.commit(leaves(OP, 'b')), true, 'a card left the known hand');
  assert.deepEqual(t.knownHand().cards.map((c) => c[2]), ['a', 'c'], 'exactly the copy that moved');
  // someone else's hand, or a card we never saw, changes nothing
  assert.equal(t.commit(leaves(ME, 'a')), false, 'my own hand is not his');
  t.commit(leaves(OP, 'zzz')); // a card we never saw leaves his hand: no known card is removed, but each is a little less likely to be there
  assert.equal(t.knownHand().cards.length, 2);
  assert.ok(t.knownHand().presence < 1);
});

test('leaving his hand: a card removed by id is not removed a second time by the log line about the same play', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(revealCommit(OP, [shown('a', 'Stupefy', 'OGN-2'), shown('b', 'Stupefy', 'OGN-2')]));
  t.commit(commit('move_card', [E(OP, 'Bob played Stupefy from hand to base.', 6)], [{ op: 'zone_move', cardId: 'b', from: { playerId: OP, zone: 'hand' }, to: { playerId: OP, zone: 'base' } }]));
  assert.deepEqual(t.knownHand().cards.map((c) => c[2]), ['a'], 'one copy left, not zero');
});

test('hide: without a reveal there is nothing known; my own hide and a rewound hide change nothing', () => {
  seq = 0;
  const t = createTracker(ME);
  t.commit(hideCommit(OP));
  assert.equal(t.knownHand(), null, 'joined late: the reveal was never seen');
  t.commit(revealCommit(OP, [shown('a', 'Stupefy', 'OGN-2')]));
  t.commit(hideCommit(ME));
  assert.equal(t.knownHand().faceDown, false, 'my own hide is not his');
  t.commit(hideCommit(OP));
  assert.equal(t.knownHand().faceDown, true);
  t.commit(commit('rewind_last_action', [E(OP, 'Bob rewound to before their last action.')]));
  assert.equal(t.knownHand().faceDown, false, 'a rewound hide leaves the hand face-up');
});

test('parseMainDeck reads the main deck section only', () => {
  const raw = 'Legend:\n1 Nasus, Curator of the Sands [VEN-145]\n\nChampion:\n1 Nasus, Ascended [VEN-046]\n\nMainDeck:\n3 Defy [OGN-045]\n2 The Empyrean [RAD-060]\n1 Charm [OGN-043]\n\nBattlefields:\n1 Vilemaw\'s Lair [OGN-295]\n\nSideboard:\n2 Singularity [OGN-105]';
  const d = require('../src/plays.js').parseMainDeck(raw);
  assert.equal(JSON.stringify(d), JSON.stringify([['OGN-045', 'Defy', 3], ['RAD-060', 'The Empyrean', 2], ['OGN-043', 'Charm', 1]]));
  assert.equal(require('../src/plays.js').parseMainDeck('nonsense'), null);
});

test('plays: joining mid-game is flagged partial', () => {
  seq = 40;
  const t = createTracker(ME);
  t.commit(commit('move_card', [E(ME, 'Alice played Defy from hand to base.')]));
  assert.equal(t.info().partial, true);
});

test('discardIncomplete drops finished games without play order only', () => {
  const now = Date.now();
  const games = {};
  C.upsertGames(games, [
    item('old', 's1', 1, now - 5 * 3600e3, 9 * min, true, 'Nasus', 'Sett'), // finished, no order -> dropped
    item('recent', 's2', 1, now - 12 * min, 9 * min, true, 'Nasus', 'Sett'), // ended 3 min ago -> grace
    item('rich', 's3', 1, now - 6 * 3600e3, 9 * min, true, 'Nasus', 'Sett'),
  ]);
  const ip = item('ip', 's4', 1, now - 3 * min, 0, true, 'Nasus', 'Sett');
  ip.status = 'in_progress'; ip.winnerPlayerIds = []; ip.endedAt = undefined;
  C.upsertGames(games, [ip]);
  C.attachLive(games.rich, live(0, 'R', true, 'Nasus', { plays: [[1, 'me', 'board', 'X', 'base']], rewinds: 2 }));
  assert.deepEqual(C.discardIncomplete(games, 10 * min, now), ['old']);
  assert.deepEqual(Object.keys(games).sort(), ['ip', 'recent', 'rich']);
  assert.equal(games.rich.plays.length, 1);
  assert.equal(games.rich.rewinds, 2);
  assert.equal(C.filterGames(games, { richOnly: true }).length, 1);
  // a history refresh keeps the attached plays
  C.upsertGames(games, [item('rich', 's3', 1, now - 6 * 3600e3, 9 * min, true, 'Nasus', 'Sett')]);
  assert.equal(games.rich.plays.length, 1);
});

test('hook: saved-deck list becomes deck id -> legend (identity is "Legend · champion")', () => { (async () => {
  const posted = [];
  const rows = [{ id: 'deck1', name: 'Mord', identity: 'Mordekaiser, Iron Revenant · Mordekaiser', status: 'ready' }, { id: 'bad' }, null];
  const win = { fetch: () => Promise.resolve({ clone: () => ({ json: async () => rows }) }), WebSocket: function () {}, postMessage: (m) => posted.push(m) };
  const ctx = { window: win, location: { origin: 'https://play.riftatlas.com' }, URL, Proxy, Reflect, Date, JSON, Promise };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/hook.js'), 'utf8'), ctx);
  await win.fetch('https://data.riftatlas-workers.com/rpc/savedDecks:listSavedDeckSummaries');
  await new Promise((r) => setTimeout(r, 10));
  const d = posted.find((m) => m.type === 'decks');
  assert.equal(JSON.stringify(d.payload.decks), '[{"id":"deck1","name":"Mord","legend":"Mordekaiser, Iron Revenant"}]');
  console.log('ok - (async) saved-deck list parsed');
})().catch((e) => { console.error(e); process.exit(1); }); });

/* ---------- hook.js state machine, driven with REAL message shapes ---------- */
test('hook: emits first-player from patches; spectators record nothing; no emit without field', () => {
  const posted = [];
  class FakeWS {
    constructor(url) { this.url = url; this.l = {}; FakeWS.last = this; }
    addEventListener(t, f) { this.l[t] = f; }
    emit(obj) { this.l.message({ data: JSON.stringify(obj) }); }
  }
  const win = {
    fetch: () => Promise.resolve({ clone: () => ({ json: async () => ({}) }) }),
    WebSocket: FakeWS, postMessage: (m) => posted.push(m),
  };
  const ctx = {
    window: win, location: { origin: 'https://play.riftatlas.com' }, URL, Proxy, Reflect, Date, JSON,
    setInterval: () => 1, clearInterval: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/plays.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/hook.js'), 'utf8'), ctx);
  const WS = win.WebSocket;
  const ws = new WS('wss://realtime.riftatlas-workers.com/parties/match/ABC12?_pk=x&playerId=plr_me&roomCode=ABC12');
  const deck = 'Legend:\n1 Nasus, Curator of the Sands [VEN-145]\n\nChampion:\n1 Nasus, Ascended [VEN-046]';
  ws.emit({ type: 'room_shell_sync', sessionDoc: { roomCode: 'ABC12', matchFormat: 'bo3', phase: 'battlefield_pick', roomOrigin: 'matchmaking', roomMode: 'multiplayer', selfPlayer: { id: 'plr_me', name: 'Alice', decklistRaw: deck }, publicPlayers: [{ id: 'plr_op', name: 'Carol' }] } });
  ws.emit({ type: 'authoritative_snapshot', snapshot: { phase: 'battlefield_pick', players: [{ id: 'plr_me', name: 'Alice', decklistRaw: deck }, { id: 'plr_op', name: 'Carol' }] } });
  ws.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'first_player_choice', firstPlayerChooserId: 'plr_op' } }] } });
  assert.equal(posted.filter((m) => m.type === 'first').length, 0, 'nothing before the choice');
  ws.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'sideboarding', firstPlayerId: 'plr_op' } }, { op: 'zone_remove' }] } });
  const ev = posted.filter((m) => m.type === 'first');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].payload.iWentFirst, false);
  assert.equal(ev[0].payload.iChose, false);
  assert.equal(ev[0].payload.myLegend, 'Nasus, Curator of the Sands');
  assert.equal(ev[0].payload.oppName, 'Carol');
  assert.equal(ev[0].payload.roomCode, 'ABC12');
  // reconnect: snapshot that already carries firstPlayerId on a NEW connection => recovered event
  const ws2 = new WS('wss://realtime.riftatlas-workers.com/parties/match/ABC12?playerId=plr_me&roomCode=ABC12');
  ws2.emit({ type: 'authoritative_snapshot', snapshot: { phase: 'in_game', firstPlayerId: 'plr_me', players: [{ id: 'plr_me', name: 'Alice', decklistRaw: deck }] } });
  const ev2 = posted.filter((m) => m.type === 'first');
  assert.equal(ev2.length, 2);
  assert.equal(ev2[1].payload.recovered, true);
  assert.equal(ev2[1].payload.iWentFirst, true);
  // game start time is announced AFTER the choice, as its own event
  ws.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'in_game', gameHistoryStartedAt: 1234567 } }] } });
  const st = posted.filter((m) => m.type === 'started');
  assert.equal(st.length, 1);
  assert.equal(st[0].payload.historyStartedAt, 1234567);
  assert.equal(st[0].payload.roomCode, 'ABC12');
  // the opponent shows their hand: sent at once (not only when the game ends), then again only when it changes
  const plays = () => posted.filter((m) => m.type === 'plays');
  const before = plays().length;
  ws.emit({ type: 'authoritative_patch_commit', sequence: 90, action: { type: 'set_hand_reveal' }, patch: { operations: [
    { op: 'zone_replace', playerId: 'plr_op', zone: 'hand', cards: [{ id: 'k1', name: 'Pyke, Returned', cardCode: 'OGN-1', isPlaceholder: false, revealedToOpponent: true, ownerPlayerId: 'plr_op' }] },
    { op: 'log_insert', entries: [{ id: 'l1', text: 'Carol revealed their hand: Pyke, Returned.', authorPlayerId: 'plr_op', actionType: 'set_hand_reveal', turnNumber: 3 }] }] } });
  assert.equal(plays().length, before + 1);
  assert.deepEqual(JSON.parse(JSON.stringify(plays()[before].payload.known)), { turn: 3, cards: [['OGN-1', 'Pyke, Returned', 'k1']], played: [], hiddenPlays: 0, faceDown: false, handSize: null, presence: 1 });
  ws.emit({ type: 'authoritative_patch_commit', sequence: 91, action: { type: 'draw_cards' }, patch: { operations: [{ op: 'log_insert', entries: [{ id: 'l2', text: 'Carol drew 1 card.', authorPlayerId: 'plr_op', turnNumber: 4 }] }] } });
  assert.equal(plays().length, before + 1, 'nothing changed about the known hand');
  ws.emit({ type: 'authoritative_patch_commit', sequence: 92, action: { type: 'move_card' }, patch: { operations: [{ op: 'log_insert', entries: [{ id: 'l3', text: 'Carol played Pyke, Returned from hand to base.', authorPlayerId: 'plr_op', turnNumber: 4 }] }] } });
  assert.equal(plays().length, before + 2);
  assert.equal(plays()[before + 1].payload.known.cards.length, 0);
  ws.emit({ type: 'authoritative_patch_commit', sequence: 93, action: { type: 'set_hand_reveal' }, patch: { operations: [{ op: 'log_insert', entries: [{ id: 'l4', text: 'Carol hid their hand: Pyke, Returned.', authorPlayerId: 'plr_op', actionType: 'set_hand_reveal', turnNumber: 5 }] }] } });
  assert.equal(plays().length, before + 3, 'hiding the hand is sent at once');
  assert.equal(plays()[before + 2].payload.known.faceDown, true);
  // stale firstPlayerId from the previous game while the new one is still in setup => no event
  const ws3 = new WS('wss://realtime.riftatlas-workers.com/parties/match/ABC12?playerId=plr_me&roomCode=ABC12');
  ws3.emit({ type: 'authoritative_snapshot', snapshot: { phase: 'battlefield_pick', firstPlayerId: 'plr_op', players: [] } });
  assert.equal(posted.filter((m) => m.type === 'first').length, 2);
  // opponent quits during setup: no firstPlayerId ever set => nothing is recorded
  const ws4 = new WS('wss://realtime.riftatlas-workers.com/parties/match/QUIT1?playerId=plr_me&roomCode=QUIT1');
  ws4.emit({ type: 'room_shell_sync', sessionDoc: { roomCode: 'QUIT1', phase: 'battlefield_pick', selfPlayer: { id: 'plr_me', decklistRaw: deck } } });
  ws4.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'log_insert', entries: [] }] } });
  assert.equal(posted.filter((m) => m.type === 'first').length, 2);
  // card plays (rewinds filtered) are flushed when the connection closes
  const wsP = new WS('wss://realtime.riftatlas-workers.com/parties/match/PLAY1?playerId=plr_me&roomCode=PLAY1');
  wsP.emit({ type: 'room_shell_sync', sessionDoc: { roomCode: 'PLAY1', viewer: { role: 'player', playerId: 'plr_me' }, selfPlayer: { id: 'plr_me' } } });
  const mk = (sequence, type, entries) => ({ type: 'authoritative_patch_commit', sequence, action: { type }, patch: { operations: [{ op: 'log_insert', entries }] } });
  wsP.emit(mk(1, 'move_card', [{ id: 'a', text: 'Alice played Defy from hand to base.', authorPlayerId: 'plr_me', turnNumber: 1 }]));
  wsP.emit(mk(2, 'move_card', [{ id: 'b', text: 'Bob played Gust from hand to base.', authorPlayerId: 'plr_op', turnNumber: 1 }]));
  wsP.emit(mk(3, 'rewind_last_action', [{ id: 'c', text: 'Bob rewound to before their last action.', authorPlayerId: 'plr_op', turnNumber: 1 }]));
  wsP.l.close();
  const pl = posted.filter((m) => m.type === 'plays' && m.payload.roomCode === 'PLAY1');
  assert.equal(pl.length, 1);
  assert.equal(JSON.stringify(pl[0].payload.plays), '[[1,"me","board","Defy","base"]]');
  assert.equal(pl[0].payload.info.rewinds, 1);
  // a solo room (you play both seats) is named once and otherwise produces nothing
  const nSolo = posted.length;
  const wsO = new WS('wss://realtime.riftatlas-workers.com/parties/match/SOLO1?playerId=plr_me&roomCode=SOLO1');
  wsO.emit({ type: 'room_shell_sync', sessionDoc: { roomCode: 'SOLO1', roomOrigin: 'solo', roomMode: 'single_player', viewer: { role: 'player', playerId: 'plr_me' }, selfPlayer: { id: 'plr_me', decklistRaw: deck } } });
  wsO.emit({ type: 'authoritative_snapshot', snapshot: { phase: 'in_game', firstPlayerId: 'plr_me', players: [{ id: 'plr_me', name: 'Alice', decklistRaw: deck }, { id: 'plr_x', name: 'Alice' }] } });
  wsO.emit({ type: 'authoritative_patch_commit', sequence: 1, action: { type: 'move_card' }, patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'in_game', gameHistoryStartedAt: 99 } }, { op: 'log_insert', entries: [{ id: 'z', text: 'Alice played Defy from hand to base.', authorPlayerId: 'plr_me', turnNumber: 1 }] }] } });
  wsO.l.close();
  assert.deepEqual(posted.slice(nSolo).map((m) => m.type + ':' + m.payload.roomCode), ['ignore:SOLO1']);
  // a spectator of someone else's game records nothing, even though the room runs the full flow
  const firstsBefore = posted.filter((m) => m.type === 'first').length;
  const wsS = new WS('wss://realtime.riftatlas-workers.com/parties/match/SPEC1?playerId=plr_spec&roomCode=SPEC1');
  wsS.emit({ type: 'room_shell_sync', sessionDoc: { roomCode: 'SPEC1', phase: 'in_game', viewer: { role: 'spectator', playerId: 'plr_spec' }, publicPlayers: [{ id: 'plr_a', name: 'A' }, { id: 'plr_b', name: 'B' }] } });
  wsS.emit({ type: 'authoritative_snapshot', snapshot: { phase: 'in_game', firstPlayerId: 'plr_a', players: [{ id: 'plr_a', name: 'A' }, { id: 'plr_b', name: 'B' }] } });
  wsS.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'in_game', firstPlayerId: 'plr_b', gameHistoryStartedAt: 99 } }] } });
  wsS.emit(mk(1, 'move_card', [{ id: 'z', text: 'A played Defy from hand to base.', authorPlayerId: 'plr_a', turnNumber: 1 }]));
  wsS.l.close();
  assert.equal(posted.filter((m) => m.type === 'first').length, firstsBefore);
  assert.ok(posted.filter((m) => m.type === 'plays').every((m) => m.payload.roomCode !== 'SPEC1'), 'a spectator connection never flushes plays');
  assert.equal(posted.filter((m) => m.type === 'plays' && m.payload.roomCode === 'PLAY1').length, 1, 'the player connection flushed its plays once');
  assert.equal(posted.filter((m) => m.type === 'started').length, 1);
  // health: a seated player whose game starts without anything recorded is reported, once; a spectator is not
  const wsH = new WS('wss://realtime.riftatlas-workers.com/parties/match/HEALTH1?playerId=plr_me&roomCode=HEALTH1');
  wsH.emit({ type: 'room_shell_sync', sessionDoc: { roomCode: 'HEALTH1', phase: 'battlefield_pick', viewer: { role: 'player', playerId: 'plr_me' }, selfPlayer: { id: 'plr_me' } } });
  wsH.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'in_game' } }] } });
  wsH.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'in_game' } }] } });
  const hl = posted.filter((m) => m.type === 'health');
  assert.equal(hl.length, 1);
  assert.equal(hl[0].payload.reason, 'no-first-player');
  assert.equal(posted.filter((m) => m.type === 'health' && m.payload.roomCode === 'SPEC1').length, 0);
  // the room document used to be called sessDoc: both names are understood
  const wsL = new WS('wss://realtime.riftatlas-workers.com/parties/match/LEGACY1?playerId=plr_me&roomCode=LEGACY1');
  wsL.emit({ type: 'room_shell_sync', sessDoc: { roomCode: 'LEGACY1', viewer: { role: 'spectator', playerId: 'plr_me' }, selfPlayer: { id: 'plr_me' } } });
  wsL.emit({ type: 'authoritative_patch_commit', patch: { operations: [{ op: 'set_room_fields', fields: { phase: 'in_game' } }] } });
  assert.equal(posted.filter((m) => m.type === 'health' && m.payload.roomCode === 'LEGACY1').length, 0, 'role read from the legacy key: a spectator is not an error');
  // other websockets are untouched
  new WS('wss://example.com/other');
  assert.equal(posted.filter((m) => m.type === 'first').length, 2);
});

console.log(`\n${passed} tests passed`);
