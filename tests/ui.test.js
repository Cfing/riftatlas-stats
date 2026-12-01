// Render smoke tests: every view with realistic and with degenerate data must produce clean HTML.
// Run with: node tests/ui.test.js  (also run by `npm test`)
const assert = require('node:assert/strict');

// The UI files are browser scripts that share globalThis; wire them up the way the extension does.
globalThis.RAStats = require('../src/core.js');
globalThis.RAStats.analytics = require('../src/stats.js');
require('../src/ui/base.js');
require('../src/ui/panel.js');
require('../src/ui/dashboard.js');
const fixture = require('../dev/fixture.js');
const C = globalThis.RAStats;
const U = globalThis.RAUI;

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };
const clean = (html, where) => {
  for (const bad of ['undefined', 'NaN', 'Infinity', '[object', 'null%', 'nullx']) {
    assert.ok(!html.includes(bad), `${where}: output contains "${bad}": ...${html.slice(Math.max(0, html.indexOf(bad) - 80), html.indexOf(bad) + 60)}`);
  }
  assert.ok(html.length > 20, where + ': empty output');
};

const Ctx = require('../src/ui/context.js');
/** The same context builder the extension uses (src/ui/context.js). */
function ctxFor(games, ui, settings = {}, meta = { discarded: 3 }, detected = null) {
  return Ctx.buildContext({ games, live: [], settings, meta, decks: {} }, ui, detected, Ctx.createMemo());
}
const UI = (o = {}) => ({ mode: 'dash', tab: 'overview', deck: null, panelDeck: null, opp: null, period: 'all', cardSort: { k: 'iwd', dir: -1 }, cardMin: 1, openCard: null, page: 1, ...o });

const games = fixture.build();

test('simple panel renders with real-shaped data', () => {
  const ctx = ctxFor(games, UI({ mode: 'panel' }));
  const html = U.renderPanel({ ...ctx, deck: ctx.panelDeck });
  clean(html, 'panel');
  assert.match(html, /On the play/);
  assert.match(html, /Best matchups/);
});

test('panel best and toughest matchups are match records', () => {
  const ctx = ctxFor(games, UI({ mode: 'panel' }));
  const r = C.analytics.deckReport(ctx.deckList, ctx.now);
  const html = U.renderPanel({ ...ctx, deck: ctx.panelDeck });
  const best = r.matchups.filter((m) => (m.matches.n >= 3 || (m.matches.n === 2 && m.matches.w === 2)) && m.matches.wr > 0.5).sort((a, b) => b.matches.wr - a.matches.wr || b.matches.n - a.matches.n)[0];
  assert.ok(best, 'the fixture has a winning matchup');
  const row = html.split('<div class="row" style="margin:6px 0">').find((s) => s.includes('>' + U.esc(U.shortLegend(best.legend)) + '</div>'));
  assert.ok(row && row.includes('<span class="faint nowrap">' + U.rc(best.matches) + '</span>'), 'listed with its match record');
});

test('every dashboard tab renders cleanly (all decks, one deck, one opponent)', () => {
  for (const tab of ['overview', 'cards', 'matchups', 'history', 'data']) {
    for (const extra of [{}, { deck: '*' }, { deck: '*', opp: 'Sett, The Boss' }, { deck: 'Nasus, Curator of the Sands' }, { opp: 'Sett, The Boss' }, { period: '7' }, { deck: 'Akali, Rogue Assassin', opp: 'Riven, The Exile' }]) {
      const ctx = ctxFor(games, UI({ tab, ...extra }));
      clean(U.renderDashBody(ctx), `${tab} ${JSON.stringify(extra)}`);
    }
  }
});

test('cards tab: sorting keys, min filter, expanded card', () => {
  const first = ctxFor(games, UI({ tab: 'cards' }));
  const cr = C.analytics.cardReport(first.list);
  assert.ok(cr.rows.length > 5);
  for (const k of ['name', 'n', 'seen', 'gih', 'gns', 'iwd']) {
    for (const dir of [1, -1]) clean(U.renderDashBody(ctxFor(games, UI({ tab: 'cards', cardSort: { k, dir } }))), 'sort ' + k);
  }
  const open = U.renderDashBody(ctxFor(games, UI({ tab: 'cards', openCard: cr.rows[0].name })));
  clean(open, 'expanded');
  assert.match(open, /By copies seen/);
  assert.match(open, /Against each opponent legend/);
  const strict = U.renderDashBody(ctxFor(games, UI({ tab: 'cards', cardMin: 20, deck: 'Akali, Rogue Assassin' })));
  clean(strict, 'strict');
});

test('degenerate data: nothing, one game, no card data, no play order', () => {
  const none = ctxFor({}, UI({ tab: 'overview' }));
  clean(U.renderPanel({ ...none, deck: none.panelDeck }), 'empty panel');
  for (const tab of ['overview', 'cards', 'matchups', 'history', 'data']) clean(U.renderDashBody(ctxFor({}, UI({ tab }))), 'empty ' + tab);

  const one = Object.values(games).slice(0, 1);
  const g1 = Object.fromEntries(one.map((g) => [g.id, { ...g, hand: null, deck: null, plays: null, turns: null }]));
  for (const tab of ['overview', 'cards', 'matchups', 'history', 'data']) clean(U.renderDashBody(ctxFor(g1, UI({ tab }))), 'one game ' + tab);
  clean(U.renderPanel({ ...ctxFor(g1, UI({ mode: 'panel' })), deck: Object.values(g1)[0].myLegend }), 'one game panel');

  // games without play order are not shown (richOnly) -> same as empty
  const noOrder = Object.fromEntries(Object.values(games).slice(0, 30).map((g) => [g.id, { ...g, iWentFirst: null }]));
  assert.equal(ctxFor(noOrder, UI()).base.length, 0);
});

test('inferred (unfinished) matches are marked', () => {
  const src = Object.values(games)[0];
  // a best-of-three the opponent left after game 1, with no declared winner: decided by the standing
  const left = { ...src, id: 'left-1', seriesId: 'left', gameNumber: 1, matchFormat: 'bo3', result: 'win', seriesResult: null, seriesInProgress: false, startedAt: Date.now() - 3 * 3600000, endedAt: Date.now() - 3 * 3600000 + 600000 };
  const log = U.renderDashBody(ctxFor({ ...games, [left.id]: left }, UI({ tab: 'history', deck: '*' })));
  assert.match(log, /Win ~/);
  assert.match(log, /remove-match/);
});

test('html escaping: a hostile legend / card name cannot inject markup', () => {
  const g = Object.values(games).slice(0, 12).map((x) => ({
    ...x, myLegend: '<img src=x onerror=alert(1)>', oppLegend: '"><script>1</script>',
    deck: x.deck.map((d, i) => (i === 0 ? [d[0], '<b>evil</b>', d[2]] : d)),
    hand: { ...x.hand, opening: x.hand.opening.map((h, i) => (i === 0 ? [h[0], '<b>evil</b>'] : h)) },
  }));
  const hostile = Object.fromEntries(g.map((x) => [x.id, x]));
  for (const tab of ['overview', 'cards', 'matchups', 'history']) {
    const html = U.renderDashBody(ctxFor(hostile, UI({ tab, openCard: '<b>evil</b>' })));
    assert.ok(!/<img src=x/.test(html) && !/<script>/.test(html) && !/<b>evil<\/b>/.test(html), 'unescaped markup in ' + tab);
  }
});

test('context: deck follows the lobby selection, falls back to the first deck, ignores unknown legends', () => {
  const names = ctxFor(games, UI()).decks.map((d) => d.legend);
  assert.ok(names.length >= 2);
  assert.equal(ctxFor(games, UI(), {}, {}, names[1]).panelDeck, names[1]);
  assert.equal(ctxFor(games, UI(), {}, {}, 'Not A Legend').panelDeck, names[0]);
  assert.equal(ctxFor(games, UI({ panelDeck: names[1] }), {}, {}, names[0]).panelDeck, names[1], 'an explicit choice beats detection');
  assert.equal(ctxFor(games, UI()).deck, names[0], 'the dashboard opens on a deck, not on all decks');
  assert.equal(ctxFor(games, UI(), {}, {}, names[1]).deck, names[1], 'the dashboard follows the lobby deck');
  assert.equal(ctxFor(games, UI({ deck: names[0] }), {}, {}, names[1]).deck, names[0], 'an explicit choice beats detection');
  assert.equal(ctxFor(games, UI({ deck: '*' }), {}, {}, names[1]).deck, null, 'All decks is an explicit choice');
});

test('context: lists keep their identity between renders and change with data or filters', () => {
  const memo = Ctx.createMemo();
  const data = { games, live: [], settings: {}, meta: {}, decks: {} };
  const ui = UI();
  const a = Ctx.buildContext(data, ui, null, memo);
  const b = Ctx.buildContext(data, ui, null, memo);
  assert.equal(a.list, b.list);
  assert.equal(a.base, b.base);
  assert.notEqual(Ctx.buildContext({ ...data }, ui, null, memo).base, a.base, 'new stored data rebuilds');
  assert.notEqual(Ctx.buildContext(data, UI({ period: '7' }), null, memo).base, a.base, 'a new period rebuilds');
});

test('selection bar and context count matches, not games', () => {
  const ctx = ctxFor(games, UI());
  const d = ctx.decks.find((x) => x.legend === ctx.deck);
  const nGames = ctx.list.length;
  assert.ok(d.matches.n < nGames, 'the fixture has best-of-threes, so matches are fewer than games');
  const bar = U.renderFilters(ctx).split('<span class="sp">')[0]; // the selectors; the right-hand summary shows both
  assert.match(bar, new RegExp(U.esc(U.shortLegend(ctx.deck)) + ' · ' + d.matches.n + ' match'));
  assert.ok(!/game/i.test(bar), 'no game counts in the selectors');
  assert.deepEqual(ctx.count, { matches: ctx.deckMatches });
  assert.equal(ctx.count.matches, C.analytics.matches(ctx.list, ctx.now).n);
  assert.equal(ctx.opponents.reduce((s, o) => s + o.matches, 0), ctx.deckMatches, 'opponent counts add up to the deck');
  assert.equal(U.renderFilters(ctxFor(games, UI({ tab: 'data' }))), '', 'no selection on the data tab');
});

test('context: an opponent this deck never met is not a valid selection', () => {
  const ctx = ctxFor(games, UI());
  const other = ctxFor(games, UI({ deck: '*' })).opponents.map((o) => o.legend).find((l) => !ctx.opponents.some((o) => o.legend === l));
  const target = other || 'Nobody, Nowhere';
  assert.equal(ctxFor(games, UI({ opp: target })).opp, null);
  const real = ctx.opponents[0].legend;
  const c2 = ctxFor(games, UI({ opp: real }));
  assert.equal(c2.opp, real);
  assert.ok(c2.list.length > 0 && c2.list.every((g) => g.oppLegend === real && g.myLegend === c2.deck));
});

test('overview: a deck shows its opponents; an opponent adds card impact against it', () => {
  const deckOnly = U.renderDashBody(ctxFor(games, UI()));
  assert.match(deckOnly, /Against each opponent legend/);
  assert.match(deckOnly, /data-a="goto-opp"/);
  assert.doesNotMatch(deckOnly, /Your cards against/);
  const base = ctxFor(games, UI());
  const vs = U.renderDashBody(ctxFor(games, UI({ opp: base.opponents[0].legend })));
  clean(vs, 'deck vs opponent');
  assert.match(vs, /Your cards against/);
  assert.match(vs, /Match win rate/);
  assert.doesNotMatch(vs, /Against each opponent legend/);
  const all = U.renderDashBody(ctxFor(games, UI({ deck: '*' })));
  assert.match(all, /click a deck for details/);
});

test('matchup grid counts matches and opens the matchup', () => {
  const html = U.renderDashBody(ctxFor(games, UI({ tab: 'matchups' })));
  assert.match(html, /data-a="goto-matchup"/);
  assert.match(html, /\d+ match/);
  assert.doesNotMatch(html, /\d+ games\)/);
});

test('activeDeckLegend reads the lobby selection through the saved-deck list', () => {
  const store = (v) => ({ getItem: (k) => (k === 'riftbound_simulator_active_constructed_deck' ? v : null) });
  const decks = { d1: { name: 'x', legend: 'Mordekaiser, Iron Revenant' } };
  assert.equal(Ctx.activeDeckLegend(store(JSON.stringify({ kind: 'saved', savedDeckId: 'd1' })), decks), 'Mordekaiser, Iron Revenant');
  assert.equal(Ctx.activeDeckLegend(store(JSON.stringify({ kind: 'saved', savedDeckId: 'zzz' })), decks), null);
  assert.equal(Ctx.activeDeckLegend(store(JSON.stringify({ kind: 'imported' })), decks), null);
  assert.equal(Ctx.activeDeckLegend(store('not json'), decks), null);
  assert.equal(Ctx.activeDeckLegend(store(null), undefined), null);
});

test('capture problems show a dismissible banner in both views, and nothing when healthy', () => {
  const issues = [{ at: 1, roomCode: 'R', reason: 'no-first-player' }];
  const ctx = ctxFor(games, UI({ mode: 'panel' }), {}, { issues });
  assert.equal(ctx.issues.length, 1);
  assert.match(U.healthBanner(ctx.issues), /Capture problem.*no-first-player.*ack-health/);
  assert.match(U.renderPanel({ ...ctx, deck: ctx.panelDeck }), /ack-health/);
  assert.equal(U.healthBanner([]), '');
  assert.doesNotMatch(U.renderPanel({ ...ctxFor(games, UI({ mode: 'panel' })), deck: ctxFor(games, UI()).panelDeck }), /ack-health/);
});

test('capture-problem banner: GitHub link only when the project URL is known, carries no personal data', () => {
  const issues = [{ at: 1, roomCode: 'SECRETROOM', reason: 'no-first-player', role: 'player', seated: true, phase: 'in_game' }];
  assert.doesNotMatch(U.healthBanner(issues, { repo: '', version: '0.3.0' }), /Report on GitHub/);
  const env = { repo: 'https://github.com/example/riftatlas-stats/', version: '0.3.0', userAgent: 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36' };
  const html = U.healthBanner(issues, env);
  assert.match(html, /Report on GitHub/);
  const url = U.issueUrl(issues, env);
  assert.ok(url.startsWith('https://github.com/example/riftatlas-stats/issues/new?labels=capture-problem'));
  const text = decodeURIComponent(url);
  assert.ok(text.includes('Extension version:** 0.3.0'));
  assert.ok(text.includes('Chrome/131'));
  assert.match(text, /no-first-player/);
  assert.ok(!url.includes('SECRETROOM') && !text.includes('SECRETROOM'), 'room codes stay out of the report');
});

console.log(`\n${passed} ui tests passed`);
