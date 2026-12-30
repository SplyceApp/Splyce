import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { afterFee, CHAIN_KEYS } from '../../src/shared/chains.js';
import { startLocal } from '../../scripts/local.js';
import { Client } from '../helpers/client.js';

/** The practice network through the API: the real Worker, the real database, bots as makers. */

let local;
before(async () => {
  local = await startLocal();
});
after(() => local.stop());

const swap = { give: 'btc', want: 'sol', amt: 0.01 };
const status = (code) => (error) => error.status === code;

test('every pair of chains has a full route', async () => {
  const visitor = new Client(local.url);
  for (const give of CHAIN_KEYS) {
    for (const want of CHAIN_KEYS) {
      if (give === want) continue;
      const { prices } = await visitor.state();
      const coin = { btc: 'BTC', sol: 'SOL', bnb: 'BNB', avax: 'AVAX', sui: 'SUI' }[give] || 'ETH';
      const { rings } = await visitor.get('quote', { give, want, amt: 200 / prices[coin] });
      assert.ok(rings[0]?.fill > 0.99, `${give} to ${want}`);
      assert.ok(rings.every((ring) => ring.n >= 2 && ring.n <= 4));
    }
  }
});

test('a swap settles: the coins given leave, the coins received arrive, minus the fee', async () => {
  const me = await Client.create(local.url);
  const { balances } = (await me.state()).me;
  const { ring, secret, hash } = await me.start(swap);
  assert.equal(ring.state, 'locking');
  assert.equal(ring.hash, hash);
  assert.equal(ring.secret, null);

  await me.post('ring/lock', { ring: ring.id });
  await me.until(ring.id, 'ready');
  await me.post('ring/collect', { ring: ring.id, secret });
  const done = await me.until(ring.id, 'done');
  assert.equal(done.secret, secret);
  assert.ok(done.legs.every((leg) => leg.state === 'claimed'));

  const after = (await me.state()).me.balances;
  const received = afterFee(done.legs.at(-1).amt);
  assert.equal(after.btc, balances.btc - 10_000);
  assert.equal(after.sol, balances.sol + received);

  const receipt = await fetch(`${local.url}/receipt/${ring.id}.svg`);
  assert.equal(receipt.status, 200);
  assert.match(await receipt.text(), new RegExp(secret.slice(0, 32)));
});

test('when someone never locks, everyone gets their coins back', async () => {
  const me = await Client.create(local.url);
  const { balances } = (await me.state()).me;
  const { rings } = await me.get('quote', swap);
  const hash = 'ab'.repeat(32);
  const ring = await me.post('ring', { ...swap, key: rings[0].key, hash, noshow: true });
  await me.post('ring/lock', { ring: ring.id });
  const end = await me.until(ring.id, 'refunded');
  assert.equal(end.secret, null);
  assert.equal(end.legs[0].state, 'refunded');
  assert.deepEqual((await me.state()).me.balances, balances);
});

test('the secret must match, and collecting twice pays once', async () => {
  const me = await Client.create(local.url);
  const { balances } = (await me.state()).me;
  const { ring, secret } = await me.start(swap);
  await me.post('ring/lock', { ring: ring.id });
  await me.until(ring.id, 'ready');
  await assert.rejects(me.post('ring/collect', { ring: ring.id, secret: 'cd'.repeat(32) }), status(400));

  const attempts = await Promise.allSettled(
    Array.from({ length: 6 }, () => me.post('ring/collect', { ring: ring.id, secret })),
  );
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  const done = await me.until(ring.id, 'done');
  assert.equal((await me.state()).me.balances.sol, balances.sol + afterFee(done.legs.at(-1).amt));
});

test('two people swap with each other', async () => {
  const ana = await Client.create(local.url);
  const bob = await Client.create(local.url);
  const { id } = await ana.post('offer', { give: 'sol', want: 'btc', amt: 20 });
  const order = { give: 'btc', want: 'sol', amt: 0.02, prefer: id };
  const { ring, secret } = await bob.start(order, (rings) => rings.find((route) => route.key === id));
  assert.equal(ring.legs[1].name, ana.name);

  await assert.rejects(ana.post('ring/lock', { ring: ring.id }), status(409), 'the leader locks first');
  await bob.post('ring/lock', { ring: ring.id });
  await ana.post('ring/lock', { ring: ring.id });
  await bob.until(ring.id, 'ready');
  await assert.rejects(ana.post('ring/collect', { ring: ring.id, secret }), status(409));
  await bob.post('ring/collect', { ring: ring.id, secret });
  const done = await ana.until(ring.id, 'done');

  const balances = (await ana.state()).me.balances;
  assert.equal(balances.btc, 120_000 + afterFee(done.legs[0].amt));
  assert.equal(balances.sol, 60_000_000 - done.legs[1].amt);
});

test('buyers who race for one offer never take more than it holds', async () => {
  const ana = await Client.create(local.url);
  const { id } = await ana.post('offer', { give: 'sol', want: 'btc', amt: 40 });
  const buyers = await Promise.all([1, 2, 3].map(() => Client.create(local.url)));
  const order = { give: 'btc', want: 'sol', amt: 0.045, prefer: id };
  const results = await Promise.allSettled(
    buyers.map((buyer) => buyer.start(order, (rings) => rings.find((route) => route.key === id))),
  );
  const started = results.filter((result) => result.status === 'fulfilled').map(({ value }) => value.ring);
  const taken = started.reduce((sum, ring) => sum + ring.legs[1].amt, 0);
  assert.ok(started.length >= 1);
  assert.ok(taken <= 40_000_000);
});

test('an offer looks for a match by itself, and can be cancelled', async () => {
  const me = await Client.create(local.url);
  const { id } = await me.post('offer', { give: 'eth', want: 'sui', amt: 0.5 });
  let offer;
  for (let tries = 0; tries < 60 && !offer?.match; tries++) {
    [offer] = (await me.state()).me.offers;
    assert.equal(offer.id, id);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.ok(offer.match.n >= 2);
  await me.post('offer/cancel', { id });
  assert.deepEqual((await me.state()).me.offers, []);
  await assert.rejects(me.post('offer/cancel', { id }), status(409));
});

test('a swap can be cancelled only before the first lock', async () => {
  const me = await Client.create(local.url);
  const first = await me.start(swap);
  assert.equal((await me.post('ring/cancel', { ring: first.ring.id })).state, 'cancelled');
  const second = await me.start(swap);
  await me.post('ring/lock', { ring: second.ring.id });
  await assert.rejects(me.post('ring/cancel', { ring: second.ring.id }), status(409));
});

test('nobody else can act on your swap or your offers', async () => {
  const me = await Client.create(local.url);
  const stranger = await Client.create(local.url);
  const { ring } = await me.start(swap);
  await assert.rejects(stranger.post('ring/lock', { ring: ring.id }), status(403));
  const { id } = await me.post('offer', { give: 'eth', want: 'sol', amt: 0.5 });
  await assert.rejects(stranger.post('offer/cancel', { id }), status(409));
  assert.equal((await stranger.get(`ring/${ring.id}`)).you, -1);
});

test('bad requests get a clear answer', async () => {
  const me = await Client.create(local.url);
  const visitor = new Client(local.url);
  const refused = [
    [() => me.get('quote', { give: 'btc', want: 'btc', amt: 1 }), 400],
    [() => me.get('quote', { give: 'btc', want: 'doge', amt: 1 }), 400],
    [() => me.get('quote', { give: 'btc', want: 'sol', amt: 'many' }), 400],
    [() => me.get('quote', { give: 'btc', want: 'sol', amt: 1e-5 }), 400],
    [() => me.post('offer', { give: 'btc', want: 'sol', amt: 5 }), 400], // more than the balance
    [() => me.post('ring', { ...swap, key: 'x', hash: 'ab'.repeat(32) }), 400],
    [() => me.post('ring', { ...swap, key: '0'.repeat(12), hash: 'short' }), 400],
    [() => me.post('ring', { ...swap, key: '0'.repeat(12), hash: 'ef'.repeat(32) }), 409], // offer already gone
    [() => visitor.post('offer', { give: 'btc', want: 'sol', amt: 0.01 }), 401],
    [() => visitor.get(`ring/${'0'.repeat(32)}`), 404],
    [() => visitor.get('constructor'), 404],
    [() => visitor.call('account', { method: 'POST', body: 'not json' }), 400],
    [() => visitor.call('account', { method: 'POST', body: ' '.repeat(30_000) }), 413],
  ];
  for (const [attempt, code] of refused) await assert.rejects(attempt, status(code));
});

test('a used hash cannot start a second swap', async () => {
  const me = await Client.create(local.url);
  const { hash } = await me.start(swap);
  const { rings } = await me.get('quote', swap);
  await assert.rejects(me.post('ring', { ...swap, key: rings[0].key, hash }), status(400));
});
