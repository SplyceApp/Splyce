import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rpc, startLocal } from '../../scripts/local.js';
import { Client } from '../helpers/client.js';
import { claimData, deploy, lockLeg, refundData, send } from '../helpers/lock.js';

/** The testnet network through the API, with the real contract on two local chains. */

const STEP = 8; // seconds between two deadlines, half an hour in production
let local;
let contracts;
let ana;
let bob;

const balance = async (key, address) =>
  BigInt(await rpc(local.rpc[key], 'eth_getBalance', [address, 'latest']));
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const status = (code) => (error) => error.status === code;

const admin = (path, body) => new Client(local.url).post(`admin/${path}`, body, { 'x-admin-key': 'local' });

/** Retries while the server waits for confirmations. */
async function report(client, ring, tx) {
  for (let tries = 0; tries < 20; tries++) {
    const answer = await client.post('ring/lock', { ring: ring.id, tx });
    if (!answer.pending) return answer;
    await wait(0.5);
  }
  throw new Error('The lock was never confirmed.');
}

/** Ana offers ETH on Arbitrum for ETH on Base, and Bob starts the swap. */
async function matched() {
  const { id } = await ana.post('offer', { give: 'arb', want: 'base', amt: 0.5, addr: ana.address });
  const order = { give: 'base', want: 'arb', amt: 0.5, addr: bob.address, prefer: id };
  return bob.start(order, (rings) => rings.find((route) => route.key === id));
}

before(async () => {
  local = await startLocal({ step: STEP, chains: ['base', 'arb'] });
  const [owner, first, second] = await rpc(local.rpc.base, 'eth_accounts');
  contracts = { base: await deploy(local.rpc.base, owner), arb: await deploy(local.rpc.arb, owner) };
  ana = Object.assign(await Client.create(local.url, { net: 'testnet' }), { address: first });
  bob = Object.assign(await Client.create(local.url, { net: 'testnet' }), { address: second });
});
after(() => local.stop());

test('testnet stays closed until its contracts are registered, and only the real lock is accepted', async () => {
  await assert.rejects(bob.get('quote', { give: 'base', want: 'arb', amt: 1 }), status(400));
  const impostor = `0x${'12'.repeat(20)}`;
  await assert.rejects(admin('contract', { chain: 'base', addr: impostor }), status(400));
  for (const [chain, addr] of Object.entries(contracts)) await admin('contract', { chain, addr });
  assert.deepEqual(Object.keys((await bob.state()).contracts).sort(), ['arb', 'base']);
});

test('the balances of a wallet are read from each chain', async () => {
  const { balances } = await bob.get('wallet/balances', { address: bob.address });
  assert.deepEqual(Object.keys(balances).sort(), ['arb', 'base']);
  assert.ok(balances.base > 1e6);
});

test('two wallets swap native coins across two chains', async () => {
  const { ring, secret } = await matched();
  const [mine, theirs] = ring.legs;
  assert.ok(mine.deadline > theirs.deadline, 'the leader waits the longest');

  const first = await lockLeg(local.rpc.base, contracts.base, ring, mine);
  await report(bob, ring, first.transactionHash);
  const second = await lockLeg(local.rpc.arb, contracts.arb, ring, theirs);
  const ready = await report(ana, ring, second.transactionHash);
  assert.equal(ready.state, 'ready');

  // collecting publishes the secret on Arbitrum. Ana sends it, so that Bob pays no gas and the amount is exact
  const bobBefore = await balance('arb', bob.address);
  await send(local.rpc.arb, {
    from: ana.address,
    to: contracts.arb,
    data: claimData(ready.legs[1].lock_id, secret),
  });
  assert.equal((await balance('arb', bob.address)) - bobBefore, 499_500n * 10n ** 12n);

  // the server finds the secret on the chain, and Ana can collect in turn
  const claiming = await ana.post('ring/sync', { ring: ring.id });
  assert.equal(claiming.state, 'claiming');
  assert.equal(claiming.secret, secret);
  const anaBefore = await balance('base', ana.address);
  await send(local.rpc.base, {
    from: bob.address,
    to: contracts.base,
    data: claimData(claiming.legs[0].lock_id, claiming.secret),
  });
  assert.equal((await balance('base', ana.address)) - anaBefore, 499_500n * 10n ** 12n);
  assert.equal((await ana.post('ring/sync', { ring: ring.id })).state, 'done');
});

test('a lock that breaks the deal is refused', async () => {
  const { ring } = await matched();
  const [mine] = ring.legs;
  const short = await lockLeg(local.rpc.base, contracts.base, ring, mine, { value: '0x1' });
  await assert.rejects(
    bob.post('ring/lock', { ring: ring.id, tx: short.transactionHash }),
    /does not match the agreed amount/,
  );
  const unrelated = await send(local.rpc.base, { from: bob.address, to: ana.address, value: '0x1' });
  await assert.rejects(
    bob.post('ring/lock', { ring: ring.id, tx: unrelated.transactionHash }),
    /not a lock for this swap/,
  );
});

test('when the other side never locks, the contract returns the coins', async () => {
  const { ring } = await matched();
  const [mine] = ring.legs;
  const receipt = await lockLeg(local.rpc.base, contracts.base, ring, mine);
  const locked = await report(bob, ring, receipt.transactionHash);
  await bob.until(ring.id, 'refunding', STEP * 3);

  await wait(Math.max(0, mine.deadline - Date.now() / 1000) + 2);
  const before = await balance('base', bob.address);
  await send(local.rpc.base, {
    from: ana.address, // anyone can trigger it, the coins only go back to Bob
    to: contracts.base,
    data: refundData(locked.legs[0].lock_id),
  });
  assert.equal((await balance('base', bob.address)) - before, 500_000n * 10n ** 12n);
  assert.equal((await bob.post('ring/sync', { ring: ring.id })).state, 'refunded');
});
