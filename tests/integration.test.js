// End-to-end of the extension's data path: page-hook messages -> content script -> storage -> analytics.
// content.js runs unmodified inside a vm with a fake window and an in-memory chrome.storage.
// Run with: node tests/integration.test.js  (also run by `npm test`)
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

function boot(initial = {}) {
  const mem = { ...initial };
  const listeners = [];
  const win = {};
  const ctx = {
    window: win, location: { origin: 'https://play.riftatlas.com', pathname: '/' },
    console, JSON, Date, Promise, Object, Array, Math, setTimeout,
    chrome: {
      storage: {
        local: {
          get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in mem).map((k) => [k, JSON.parse(JSON.stringify(mem[k]))])),
          set: async (obj) => { for (const k of Object.keys(obj)) mem[k] = JSON.parse(JSON.stringify(obj[k])); },
        },
        onChanged: { addListener() {} },
      },
    },
  };
  win.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn); };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['core.js', 'stats.js', 'content.js']) vm.runInContext(read(f), ctx, { filename: f });
  return {
    mem, ctx, win, listeners,
    // what hook.js does: window.postMessage({source, type, payload}) -> the content script's listener
    post: async (type, payload) => {
      for (const fn of listeners) fn({ source: win, origin: 'https://play.riftatlas.com', data: { source: 'riftatlas-stats', type, payload } });
      await new Promise((r) => setTimeout(r, 15)); // let the serialised storage chain settle
    },
  };
}

const NOW = Date.now();
const MIN = 60000;
const hist = (id, n, start, won, extra = {}) => ({
  id, seriesId: 'series_S1', gameNumber: n, matchFormat: 'bo3', gameVariant: 'duel', status: 'completed',
  startedAt: start, endedAt: start + 9 * MIN, winnerPlayerIds: [won ? 'me' : 'op'], seriesWinnerPlayerIds: n === 2 ? ['me'] : [],
  seriesInProgress: n !== 2, players: [
    { playerId: 'me', name: 'Alice', score: won ? 8 : 5, isYou: true, legend: { name: 'Nasus, Curator of the Sands', cardCode: 'VEN-145' } },
    { playerId: 'op', name: 'Bob', score: won ? 4 : 8, isYou: false, legend: { name: 'Diana, Scorn of the Moon', cardCode: 'OGN-190' } },
  ], ...extra,
});
const DECK = [['OGN-045', 'Defy', 3], ['OGN-047', 'Find Your Center', 3]];
const first = (room, at, iWentFirst, extra = {}) => ({
  roomCode: room, at, firstPlayerId: iWentFirst ? 'me' : 'op', iWentFirst, iChose: null, myLegend: 'Nasus, Curator of the Sands',
  oppName: 'Bob', roomOrigin: 'matchmaking', matchFormat: 'bo3', seriesId: 'series_S1', recovered: false, hints: {}, ...extra,
});

(async () => {
  await test('a full BO3: first-player events, exact start times, plays/hands/deck, then the history', async () => {
    const t = boot();
    const g1 = NOW - 60 * MIN, g2 = NOW - 40 * MIN;
    // game 1 in room R1, game 2 in room R2 (a new room per game)
    await t.post('first', first('R1', g1 + 20000, true));
    await t.post('started', { roomCode: 'R1', at: g1 + 40000, historyStartedAt: g1 });
    await t.post('plays', { roomCode: 'R1', at: g1 + 9 * MIN, plays: [[1, 'me', 'board', 'Mech', 'base'], [2, 'opp', 'spell', 'Gust', null]], info: { rewinds: 1, turns: 12, partial: false }, hand: { opening: [['OGN-045', 'Defy']], drawn: [['OGN-047', 'Find Your Center', 3]], mulligan: 1 }, deck: DECK });
    await t.post('first', first('R2', g2 + 20000, false));
    await t.post('started', { roomCode: 'R2', at: g2 + 40000, historyStartedAt: g2 });
    await t.post('plays', { roomCode: 'R2', at: g2 + 9 * MIN, plays: [], info: { rewinds: 0, turns: 9, partial: false }, hand: { opening: [], drawn: [], mulligan: 0 }, deck: DECK });
    // the lobby then loads the history (listBrief)
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, false), hist('H2', 2, g2, true)] });

    const games = t.mem.games;
    assert.equal(Object.keys(games).length, 2);
    assert.equal(games.H1.iWentFirst, true);
    assert.equal(games.H2.iWentFirst, false);
    assert.equal(games.H1.result, 'loss');
    assert.equal(games.H1.turns, 12);
    assert.equal(games.H1.rewinds, 1);
    assert.equal(games.H1.hand.opening[0][1], 'Defy');
    assert.equal(games.H1.hand.mulligan, 1);
    assert.equal(games.H1.deck.length, 2);
    assert.equal(games.H1.plays.length, 2);
    assert.equal(games.H1.myLegendCode, 'VEN-145');
    // and the analytics see them
    const C = t.ctx.RAStats;
    const list = C.filterGames(games, { richOnly: true });
    assert.equal(list.length, 2);
    const cards = t.ctx.RAStats.analytics.cardReport(list);
    assert.equal(cards.matches, 1, 'two games of one best-of-three are one match');
    const defy = cards.rows.find((r) => r.name === 'Defy');
    assert.deepEqual([defy.oh.n, defy.gns.n], [1, 0], 'seen in game 1, so seen in the match');
  });

  await test('order of arrival does not matter: the game is listed as in progress first, live data after', async () => {
    const t = boot();
    const g1 = NOW - 5 * MIN;
    const running = { ...hist('H1', 1, g1, true), status: 'in_progress', winnerPlayerIds: [], endedAt: undefined };
    await t.post('history', { proc: 'gameHistory:listBrief', page: [running] });
    assert.equal(t.mem.games.H1.iWentFirst, null);
    assert.equal(t.mem.games.H1.result, null); // still being played: left open, not inferred
    await t.post('first', first('R1', g1 + 20000, false));
    await t.post('started', { roomCode: 'R1', at: g1 + 30000, historyStartedAt: g1 });
    assert.equal(t.mem.games.H1.iWentFirst, false);
    await t.post('plays', { roomCode: 'R1', at: g1 + 4 * MIN, plays: [], info: { turns: 8 }, hand: { opening: [['OGN-045', 'Defy']], drawn: [], mulligan: 0 }, deck: DECK });
    assert.equal(t.mem.games.H1.hand.opening.length, 1); // plays that arrive after the join still attach
    // the game then finishes: the later history load keeps everything we recorded
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true)] });
    assert.equal(t.mem.games.H1.result, 'win');
    assert.equal(t.mem.games.H1.iWentFirst, false);
    assert.equal(t.mem.games.H1.hand.opening.length, 1);
  });

  await test('choose first player, rewind, choose again: the last choice wins (also after the join)', async () => {
    const t = boot();
    const g1 = NOW - 30 * MIN;
    await t.post('first', first('R1', g1 + 20000, true));
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true)] });
    assert.equal(t.mem.games.H1.iWentFirst, true);
    await t.post('first', first('R1', g1 + 26000, false)); // changed their mind within a minute
    assert.equal(t.mem.games.H1.iWentFirst, false);
    assert.equal(t.mem.live.filter((l) => l.roomCode === 'R1').length, 1);
  });

  await test('games without play order are dropped after the grace period, in-progress and fresh ones are kept', async () => {
    const t = boot();
    await t.post('history', { proc: 'gameHistory:listBrief', page: [
      hist('OLD', 1, NOW - 5 * 3600e3, true), // finished long ago, never recorded live -> dropped
      hist('FRESH', 1, NOW - 12 * MIN, true), // ended 3 minutes ago -> kept (live record may still arrive)
      { ...hist('RUN', 1, NOW - 3 * MIN, true), status: 'in_progress', winnerPlayerIds: [], endedAt: undefined },
    ] });
    assert.deepEqual(Object.keys(t.mem.games).sort(), ['FRESH', 'RUN']);
    assert.equal(t.mem.meta.discarded, 1);
  });

  await test('a dropped game is not imported or counted again on the next history load', async () => {
    const t = boot();
    const page = [hist('OLD', 1, NOW - 5 * 3600e3, true)];
    await t.post('history', { proc: 'gameHistory:listBrief', page });
    await t.post('history', { proc: 'gameHistory:listBrief', page });
    await t.post('history', { proc: 'gameHistory:listBrief', page });
    assert.equal(t.mem.meta.discarded, 1);
    assert.deepEqual(Object.keys(t.mem.games), []);
  });

  await test('capture problems reported by the hook are stored and can be acknowledged', async () => {
    const t = boot();
    await t.post('health', { roomCode: 'R9', at: NOW, reason: 'no-first-player' });
    assert.equal(t.mem.meta.issues.length, 1);
    assert.equal(t.mem.meta.issues[0].reason, 'no-first-player');
    await t.ctx.RAStatsStore.ackHealth();
    assert.equal(t.mem.meta.issues.length, 0);
  });

  await test('removing a game deletes it and its live record, and a history reload does not bring it back', async () => {
    const t = boot();
    const g1 = NOW - 30 * MIN;
    await t.post('first', first('R1', g1 + 20000, true));
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true), hist('H2', 2, g1 + 20 * MIN, false)] });
    assert.ok(t.mem.games.H1 && t.mem.games.H1.iWentFirst === true);
    await t.ctx.RAStatsStore.removeGames(['H1']);
    assert.equal(t.mem.games.H1, undefined);
    assert.equal(t.mem.live.filter((l) => l.consumed === 'H1').length, 0);
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true)] });
    assert.equal(t.mem.games.H1, undefined, 'not imported again');
    assert.equal(t.mem.meta.discarded >= 1, true);
  });

  await test('keepIncomplete setting keeps everything', async () => {
    const t = boot({ settings: { keepIncomplete: true } });
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('OLD', 1, NOW - 5 * 3600e3, true)] });
    assert.deepEqual(Object.keys(t.mem.games), ['OLD']);
  });

  await test('partial (late-joined) card data never pollutes card statistics', async () => {
    const t = boot();
    const g1 = NOW - 30 * MIN;
    await t.post('first', first('R1', g1 + 20000, true));
    await t.post('plays', { roomCode: 'R1', at: g1 + MIN, plays: [], info: { turns: 5, partial: true }, hand: { opening: [['OGN-045', 'Defy']], drawn: [], mulligan: 0 }, deck: DECK });
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true)] });
    assert.equal(t.mem.games.H1.iWentFirst, true); // play order is still valid
    assert.equal(t.mem.games.H1.hand, null); // but the hand is incomplete, so it is not used
  });

  await test('a solo room is ignored for good: nothing stored, and its history entry is skipped (also after a reset)', async () => {
    const g1 = NOW - 30 * MIN;
    const soloGame = (id) => hist(id, 1, g1, true, { replay: { gameKey: `SOLO1:${g1}:1:${g1}` } });
    // data stored by an older version that kept solo games with a flag: purged when the extension starts
    const t = boot({
      games: { OLD: { id: 'OLD', roomCode: 'LEGACY', practice: true, result: 'win' }, KEEP: { id: 'KEEP', roomCode: 'R9', result: 'win', iWentFirst: true } },
      live: [{ roomCode: 'LEGACY', at: g1, practice: true, consumed: 'OLD' }],
    });
    await new Promise((r) => setTimeout(r, 30));
    await t.post('ignore', { roomCode: 'SOLO1' });
    const hs = g1 - 3600e3;
    await t.post('first', first('R1', hs + 20000, true));
    await t.post('started', { roomCode: 'R1', at: hs + 40000, historyStartedAt: hs });
    await t.post('history', { proc: 'gameHistory:listBrief', page: [soloGame('S1'), hist('H1', 1, hs, true, { replay: { gameKey: `R1:${hs}:1:${hs}` } })] });
    assert.ok(!t.mem.games.S1, 'the solo game is not imported');
    assert.ok(t.mem.games.H1, 'a normal game is');
    assert.equal(t.mem.meta.discarded || 0, 0, 'and it is not counted as a dropped game either');
    await t.post('ignore', { roomCode: 'SOLO1' }); // the same room announced again changes nothing
    assert.deepEqual(Object.keys(t.mem.meta.ignored).sort(), ['LEGACY', 'SOLO1']);
    assert.ok(!t.mem.games.OLD && t.mem.games.KEEP && !t.mem.live.some((l) => l.roomCode === 'LEGACY'), 'legacy practice data is purged, the rest stays');
    // the ignore list survives "delete all data"
    await t.ctx.RAStatsStore.clearAll();
    await t.post('history', { proc: 'gameHistory:listBrief', page: [soloGame('S1')] });
    assert.ok(!t.mem.games.S1);
  });

  await test('an opponent hand reveal is kept on the live record, then on the game once the result arrives', async () => {
    const t = boot();
    const g1 = NOW - 30 * MIN;
    await t.post('first', first('R1', g1 + 20000, true));
    await t.post('started', { roomCode: 'R1', at: g1 + 40000, historyStartedAt: g1 });
    const reveals = [{ turn: 5, cards: [['OGN-1', 'Pyke, Returned'], ['OGN-2', 'Stupefy']] }];
    const known = { turn: 5, cards: [['OGN-2', 'Stupefy']], played: ['Pyke, Returned'], hiddenPlays: 0 };
    await t.post('plays', { roomCode: 'R1', at: g1 + 4 * MIN, plays: [], info: { turns: 6 }, hand: { opening: [], drawn: [], mulligan: 0 }, deck: DECK, reveals, known });
    assert.deepEqual(t.mem.live[0].known, known); // available to the panel mid-game
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true)] });
    assert.deepEqual(t.mem.games.H1.reveals, reveals); // kept with the finished game
    await t.post('history', { proc: 'gameHistory:listBrief', page: [hist('H1', 1, g1, true)] });
    assert.deepEqual(t.mem.games.H1.reveals, reveals); // and survives a history reload
  });

  await test('a hostile page message is ignored (wrong origin / source)', async () => {
    const t = boot();
    const payload = first('EVIL', NOW, true);
    const send = (ev) => { for (const fn of t.listeners) fn(ev); };
    send({ source: {}, origin: 'https://play.riftatlas.com', data: { source: 'riftatlas-stats', type: 'first', payload } }); // not from this window (iframe)
    send({ source: t.win, origin: 'https://evil.example', data: { source: 'riftatlas-stats', type: 'first', payload } }); // wrong origin
    send({ source: t.win, origin: 'https://play.riftatlas.com', data: { source: 'something-else', type: 'first', payload } }); // wrong tag
    send({ source: t.win, origin: 'https://play.riftatlas.com', data: 'a string' });
    send({ source: t.win, origin: 'https://play.riftatlas.com', data: null });
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(Object.keys(t.mem), []); // nothing was stored
    // malformed but correctly tagged payloads must not throw or corrupt state
    await t.post('first', null);
    await t.post('plays', { roomCode: 'X', plays: 'nope' });
    await t.post('history', { page: 'nope' });
    await t.post('started', {});
    assert.ok(!t.mem.games || Object.keys(t.mem.games).length === 0);
  });

  console.log(`\n${passed} integration tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
