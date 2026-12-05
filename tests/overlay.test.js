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

test('fewer face-down cards than known ones: one row of every known card, not slots that might be wrong', () => {
  const k = known([['A-1', 'A'], ['B-1', 'B'], ['C-1', 'C']]);
  const v = arrange(k, down(2));
  assert.equal(v.mode, 'row');
  assert.deepEqual(v.cards.map((c) => c.name), ['A', 'B', 'C'], 'all of them, none dropped');
  assert.equal(v.inHand, 2);
  // the counts agree again (one was dismissed): back to one card per slot
  const back = arrange(without(k, new Map([['B', 1]])), down(2));
  assert.equal(back.mode, 'slots');
  assert.deepEqual(names(back.plan), ['A', 'C']);
  // equal counts, extra unknown draws, a hand that is face-up, no hand at all: slots (or nothing), never a row
  assert.equal(arrange(known([['A-1', 'A'], ['B-1', 'B']]), down(2)).mode, 'slots');
  assert.equal(arrange(known([['A-1', 'A']]), down(4)).mode, 'slots');
  assert.equal(arrange(known([['A-1', 'A'], ['B-1', 'B']], false), down(1)).mode, 'slots', 'revealed: the site shows the cards');
  assert.equal(arrange(k, []).mode, 'slots');
  // face-up slots do not count as held-face-down cards
  assert.equal(arrange(k, [{ faceDown: false }, { faceDown: true }, { faceDown: true }, { faceDown: true }]).mode, 'slots');
});

console.log(`\n${passed} overlay tests passed`);
