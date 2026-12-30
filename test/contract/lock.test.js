import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomHex, sha256Hex, fromHex } from '../../src/shared/bytes.js';
import { rpc, startChain } from '../../scripts/local.js';
import { artifact, claimData, deploy, lockData, refundData, send as sendTo, word } from '../helpers/lock.js';

/** SplyceLock on a real EVM. Every rule the site promises has its test here. */

const { selectors, topics } = artifact;
const ONE = 10n ** 18n;
const ZERO = `0x${'0'.repeat(40)}`;

let chain;
let contract;
let alice;
let bob;
let owner;

const ask = (method, ...params) => rpc(chain.url, method, params);
const balance = async (address) => BigInt(await ask('eth_getBalance', address, 'latest'));
const chainTime = async () => Number((await ask('eth_getBlockByNumber', 'latest', false)).timestamp);

const send = (transaction) => sendTo(chain.url, transaction);

/** The call must revert, for the reason given. */
async function refused(transaction, reason) {
  await assert.rejects(ask('eth_call', { gas: '0x4c4b40', ...transaction }, 'latest'), new RegExp(reason));
}

/** Alice locks one coin for Bob. */
async function lockOne({ seconds = 3600 } = {}) {
  const secret = randomHex(32);
  const hash = await sha256Hex(fromHex(secret));
  const deadline = (await chainTime()) + seconds;
  const data = lockData({ ring: randomHex(32), hash, to: bob, deadline });
  const receipt = await send({ from: alice, to: contract, value: `0x${ONE.toString(16)}`, data });
  return { id: receipt.logs[0].topics[1], secret, hash, deadline, data, log: receipt.logs[0] };
}

before(async () => {
  chain = await startChain({ id: 31337, port: 8699 });
  [alice, bob, owner] = await ask('eth_accounts');
  contract = await deploy(chain.url, owner);
});
after(() => chain.stop());

test('the deployed code is the published code', async () => {
  assert.equal(await ask('eth_getCode', contract, 'latest'), artifact.deployedBytecode);
});

test('a lock records who pays, who receives, how much and until when', async () => {
  const { hash, deadline, log } = await lockOne();
  assert.equal(log.topics[0], topics.Locked);
  assert.equal(log.topics[3], `0x${hash}`);
  assert.equal(log.data, `0x${word(alice)}${word(bob)}${word(ONE)}${word(deadline)}`);
});

test('the secret pays the receiver, minus 0.1%, whoever sends it', async () => {
  const { id, secret } = await lockOne();
  const before = await balance(bob);
  const receipt = await send({ from: owner, to: contract, data: claimData(id, secret) });
  assert.equal(receipt.logs[0].topics[0], topics.Claimed);
  assert.equal(receipt.logs[0].data, `0x${secret}`);
  assert.equal((await balance(bob)) - before, ONE - ONE / 1000n);
});

test('a wrong secret opens nothing', async () => {
  const { id } = await lockOne();
  await refused({ from: bob, to: contract, data: claimData(id, randomHex(32)) }, 'secret');
});

test('a lock can be claimed only once, and never refunded after', async () => {
  const { id, secret } = await lockOne();
  await send({ from: bob, to: contract, data: claimData(id, secret) });
  await refused({ from: bob, to: contract, data: claimData(id, secret) }, 'state');
  await refused({ from: alice, to: contract, data: refundData(id) }, 'state');
});

test('the sender cannot take the coins back before the deadline', async () => {
  const { id } = await lockOne();
  await refused({ from: alice, to: contract, data: refundData(id) }, 'early');
});

test('the same lock cannot be made twice', async () => {
  const { data } = await lockOne();
  await refused({ from: alice, to: contract, value: `0x${ONE.toString(16)}`, data }, 'exists');
});

test('empty, late, endless and lost locks are refused', async () => {
  const hash = randomHex(32);
  const time = await chainTime();
  const attempt = (changes, value = '0x1') => ({
    from: alice,
    to: contract,
    value,
    data: lockData({ ring: randomHex(32), hash, to: bob, deadline: time + 3600, ...changes }),
  });
  await refused(attempt({}, '0x0'), 'amount');
  await refused(attempt({ deadline: time - 5 }), 'deadline');
  await refused(attempt({ deadline: time + 3 * 86400 }), 'deadline');
  await refused(attempt({ to: ZERO }), 'to');
});

test('fees can be collected by anyone, and only reach the owner', async () => {
  const fees = BigInt(await ask('eth_call', { to: contract, data: selectors.fees }, 'latest'));
  assert.ok(fees > 0n);
  const before = await balance(owner);
  await send({ from: bob, to: contract, data: selectors.collect });
  assert.equal((await balance(owner)) - before, fees);
});

// last: it moves the clock of the chain
test('after the deadline the coins go back to the sender, in full, and the secret is useless', async () => {
  const { id, secret } = await lockOne({ seconds: 600 });
  await ask('evm_increaseTime', 700);
  await ask('evm_mine');
  await refused({ from: bob, to: contract, data: claimData(id, secret) }, 'late');
  const before = await balance(alice);
  const receipt = await send({ from: owner, to: contract, data: refundData(id) });
  assert.equal(receipt.logs[0].topics[0], topics.Refunded);
  assert.equal((await balance(alice)) - before, ONE);
  await refused({ from: owner, to: contract, data: refundData(id) }, 'state');
});
