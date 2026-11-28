// The opponent hand overlay: which known card goes on which slot. (The DOM side is checked against the live site.)
const assert = require('node:assert/strict');
const { plan } = require('../src/ui/overlay.js');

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

console.log(`\n${passed} overlay tests passed`);
