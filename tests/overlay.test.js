// The opponent hand overlay: which known card goes on which slot. (The DOM side is checked against the live site.)
const assert = require('node:assert/strict');
const { plan, arrange, without } = require('../src/ui/overlay.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };
const known = (cards, faceDown = true) => ({ cards, faceDown });
const down = (n) => Array.from({ length: n }, () => ({ faceDown: true }));
const names = (p) => p.map((c) => (c ? c.name : null));

test('known cards fill the face-down slots from the left', () => {
  assert.deepEqual(names(plan(known([['A-1', 'A'], ['B-1', 'B']]), down(4))), ['A', 'B', null, null]);
});

test('nothing is drawn unless the hand is face-down', () => {
  assert.deepEqual(names(plan(known([['A-1', 'A']], false), down(3))), [null, null, null], 'revealed: the site shows the cards itself');
  assert.deepEqual(names(plan(null, down(3))), [null, null, null]);
  assert.deepEqual(names(plan({ faceDown: true, cards: null }, down(3))), [null, null, null], 'a reveal whose cards were never seen');
});

test('a slot the site already shows face-up is never covered', () => {
  const slots = [{ faceDown: false }, { faceDown: true }, { faceDown: true }];
  assert.deepEqual(names(plan(known([['A-1', 'A'], ['B-1', 'B']]), slots)), [null, 'A', 'B']);
});

test('more known cards than slots: the extra ones are not drawn', () => {
  assert.deepEqual(names(plan(known([['A-1', 'A'], ['B-1', 'B'], ['C-1', 'C']]), down(2))), ['A', 'B']);
  assert.deepEqual(plan(known([['A-1', 'A']]), []), []);
});

test('dismissed cards are taken off the known hand, one copy per dismissal, order kept', () => {
  const k = known([['A-1', 'A'], ['B-1', 'B'], ['A-1', 'A'], ['C-1', 'C']]);
  assert.deepEqual(without(k, new Map([['A', 1]])).cards.map((c) => c[1]), ['B', 'A', 'C'], 'the first copy goes');
  assert.deepEqual(without(k, new Map([['A', 2], ['C', 1]])).cards.map((c) => c[1]), ['B']);
  assert.equal(without(k, new Map([['Z', 1]])).cards.length, 4, 'a name that is not there changes nothing');
  assert.equal(without(k, new Map()), k);
  assert.equal(without(null, new Map([['A', 1]])), null);
  assert.equal(without(k, new Map([['A', 1]])).faceDown, true, 'the rest of the record is kept');
});

test('fewer face-down cards than known ones: the ones that do not fit are listed, none are dropped', () => {
  const k = known([['A-1', 'A'], ['B-1', 'B'], ['C-1', 'C'], ['D-1', 'D']]);
  const v = arrange(k, down(2));
  assert.deepEqual(names(v.plan), ['A', 'B'], 'the slots are filled as before');
  assert.deepEqual(v.extra.map((c) => c.name), ['C', 'D'], 'the rest are known but not shown');
  assert.deepEqual(v.extra[0], { code: 'C-1', name: 'C' });
  // the user removes one he knows is gone: the next known card takes its place on the slots
  const after = arrange(without(k, new Map([['A', 1]])), down(2));
  assert.deepEqual(names(after.plan), ['B', 'C']);
  assert.deepEqual(after.extra.map((c) => c.name), ['D']);
  // counts agree again: no list
  assert.deepEqual(arrange(without(k, new Map([['A', 1], ['B', 1]])), down(2)).extra, []);
  // equal counts, extra unknown draws, a face-up hand, no hand at all: nothing listed
  assert.deepEqual(arrange(known([['A-1', 'A'], ['B-1', 'B']]), down(2)).extra, []);
  assert.deepEqual(arrange(known([['A-1', 'A']]), down(4)).extra, []);
  assert.deepEqual(arrange(known([['A-1', 'A'], ['B-1', 'B']], false), down(1)).extra, [], 'revealed: the site shows the cards');
  assert.deepEqual(arrange(k, []).extra, [], 'no face-down cards: nothing to compare with');
  // face-up slots do not count as held face-down cards
  assert.deepEqual(arrange(k, [{ faceDown: false }, { faceDown: true }, { faceDown: true }, { faceDown: true }]).extra.map((c) => c.name), ['D']);
});

test('a card that fits on a slot stays on it, however many cards left or came in', () => {
  const cards = [['A-1', 'A'], ['B-1', 'B'], ['C-1', 'C']];
  // the same number of face-down cards as known cards: all on their slots, nothing listed
  const v = arrange({ cards, faceDown: true }, down(3));
  assert.deepEqual(names(v.plan), ['A', 'B', 'C']);
  assert.deepEqual(v.extra, []);
  // more face-down cards than known ones (he drew more): still all on their slots
  assert.deepEqual(names(arrange({ cards, faceDown: true }, down(7)).plan), ['A', 'B', 'C', null, null, null, null]);
});

console.log(`\n${passed} overlay tests passed`);
