import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeRing, findRings, formsRing, respectsLimit } from '../../src/worker/matching.js';

const PRICES = { BTC: 50000, ETH: 2000, SOL: 100, BNB: 500, AVAX: 10, SUI: 1 };
const SMALLEST = 20;

let nextId = 1;
const offer = (acct, give, want, left, more = {}) => ({
  id: String(nextId++).padStart(12, '0'),
  acct,
  name: acct,
  give,
  want,
  left,
  min: 0,
  ...more,
});
const order = (more = {}) => ({ acct: 'me', give: 'btc', want: 'sol', amt: 100_000, min: 0, ...more }); // 0.1 BTC, $5000
const find = (book, mine = order()) => findRings(mine, book, PRICES, SMALLEST);
const route = (ring) => ring.offers.map((x) => x.acct).join('>');

test('a direct counterparty makes a ring of two', () => {
  const [ring] = find([offer('ana', 'sol', 'btc', 60e6)]);
  assert.equal(route(ring), 'ana');
  assert.equal(ring.fill, 1);
});

test('three and four people can close a ring nobody could close alone', () => {
  const three = [offer('ana', 'eth', 'btc', 5e6), offer('bob', 'sol', 'eth', 60e6)];
  assert.equal(route(find(three)[0]), 'ana>bob');

  const four = [
    offer('ana', 'eth', 'btc', 5e6),
    offer('bob', 'bnb', 'eth', 20e6),
    offer('cat', 'sol', 'bnb', 60e6),
  ];
  assert.equal(route(find(four)[0]), 'ana>bob>cat');
});

test('a ring never needs five people', () => {
  const five = [
    offer('ana', 'eth', 'btc', 5e6),
    offer('bob', 'bnb', 'eth', 20e6),
    offer('cat', 'avax', 'bnb', 900e6),
    offer('dan', 'sol', 'avax', 60e6),
  ];
  assert.deepEqual(find(five), []);
});

test('one person cannot appear twice in a ring', () => {
  const book = [offer('ana', 'eth', 'btc', 5e6), offer('ana', 'sol', 'eth', 60e6)];
  assert.deepEqual(find(book), []);
});

test('your own offers and dust are ignored', () => {
  assert.deepEqual(find([offer('me', 'sol', 'btc', 60e6)]), []);
  assert.deepEqual(find([offer('ana', 'sol', 'btc', 1e5)]), []); // worth $10
});

test('a fuller route comes before a shorter one', () => {
  const book = [
    offer('small', 'sol', 'btc', 25e6), // direct, covers half
    offer('ana', 'eth', 'btc', 5e6),
    offer('bob', 'sol', 'eth', 60e6),
  ];
  const rings = find(book);
  assert.equal(route(rings[0]), 'ana>bob');
  assert.equal(route(rings[1]), 'small');
  assert.equal(rings[1].fill, 0.5);
});

test('an offer picked by hand comes first', () => {
  const small = offer('small', 'sol', 'btc', 25e6);
  const large = offer('large', 'sol', 'btc', 60e6);
  assert.equal(route(find([small, large])[0]), 'large');
  assert.equal(route(find([small, large], order({ prefer: small.id }))[0]), 'small');
});

test('limits are respected on every side', () => {
  // 1 BTC is worth 500 SOL, 499.5 after the fee
  assert.equal(respectsLimit(order({ min: 499 }), PRICES), true);
  assert.equal(respectsLimit(order({ min: 500 }), PRICES), false);
  assert.deepEqual(find([offer('ana', 'sol', 'btc', 60e6)], order({ min: 500 })), []);
  assert.deepEqual(find([offer('ana', 'sol', 'btc', 60e6, { min: 0.0021 })]), []);
});

test('every payment of a ring has the same value and never exceeds an offer', () => {
  const book = [offer('ana', 'eth', 'btc', 5e6), offer('bob', 'sol', 'eth', 30e6)];
  const [ring] = find(book);
  const { n, legs, fill } = describeRing(order(), ring, PRICES);
  assert.equal(n, 3);
  assert.equal(fill, 0.6);
  assert.deepEqual(
    legs.map((leg) => [leg.chain, leg.amt, leg.name, leg.to]),
    [
      ['btc', 60_000, 'You', 'ana'],
      ['eth', 1_500_000, 'ana', 'bob'],
      ['sol', 30_000_000, 'bob', 'You'],
    ],
  );
});

test('a ring is checked again before a swap starts', () => {
  const ana = offer('ana', 'eth', 'btc', 5e6);
  const bob = offer('bob', 'sol', 'eth', 60e6);
  assert.equal(formsRing([order(), ana, bob], PRICES), true);
  assert.equal(formsRing([order(), bob, ana], PRICES), false);
  assert.equal(formsRing([order(), { ...ana, acct: 'bob' }, bob], PRICES), false);
});
