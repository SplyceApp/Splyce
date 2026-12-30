import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startLocal } from '../../scripts/local.js';
import { Client } from '../helpers/client.js';
import { evmKey, solanaKey } from '../helpers/keys.js';

/** Wallet sign-in: a free signature links an account to a wallet, and brings it back elsewhere. */

let local;
before(async () => {
  local = await startLocal();
});
after(() => local.stop());

const status = (code) => (error) => error.status === code;

async function signIn(client, wallet) {
  const { nonce, message } = await client.post('wallet/challenge', wallet);
  return client.post('wallet/verify', { nonce, signature: wallet.sign(message) });
}

for (const [name, createKey] of [
  ['Ethereum', evmKey],
  ['Solana', solanaKey],
]) {
  test(`${name}: an account linked on one device opens on another`, async () => {
    const wallet = createKey();
    const first = await Client.create(local.url);
    assert.deepEqual(await signIn(first, wallet), { token: null, name: first.name, restored: false });
    await first.post('offer', { give: 'eth', want: 'sol', amt: 0.5 });

    const second = new Client(local.url);
    const session = await signIn(second, wallet);
    assert.equal(session.restored, true);
    assert.equal(session.name, first.name);

    second.token = session.token;
    const { me } = await second.state();
    assert.equal(me.name, first.name);
    assert.equal(me.session, true);
    assert.equal(me.offers.length, 1);
    assert.equal(me.wallets[0].addr, wallet.address);

    await second.post('session/end');
    assert.equal((await second.state()).me, undefined);
    assert.equal((await first.state()).me.name, first.name);
  });
}

test('signing in without an account creates one', async () => {
  const visitor = new Client(local.url);
  const { token, restored } = await signIn(visitor, evmKey());
  assert.equal(restored, false);
  visitor.token = token;
  assert.equal((await visitor.state()).me.balances.btc, 120_000);
});

test('the message names the site, the address and an expiry', async () => {
  const wallet = evmKey();
  const { nonce, message } = await new Client(local.url).post('wallet/challenge', wallet);
  const { host } = new URL(local.url);
  assert.ok(message.startsWith(`${host} wants you to sign in with your Ethereum account:\n0x`));
  assert.ok(message.toLowerCase().includes(wallet.address));
  assert.match(message, new RegExp(`Nonce: ${nonce}`));
  assert.match(message, /Expiration Time: \d{4}-/);
});

test('a signature works once, and only for the wallet that made it', async () => {
  const wallet = evmKey();
  const client = await Client.create(local.url);
  const first = await client.post('wallet/challenge', wallet);
  const signature = wallet.sign(first.message);
  await client.post('wallet/verify', { nonce: first.nonce, signature });
  await assert.rejects(client.post('wallet/verify', { nonce: first.nonce, signature }), status(410));

  const other = await client.post('wallet/challenge', wallet);
  const forged = evmKey().sign(other.message);
  await assert.rejects(client.post('wallet/verify', { nonce: other.nonce, signature: forged }), status(401));
  await assert.rejects(client.post('wallet/verify', { nonce: 'made-up', signature }), status(410));
});

test('a wallet cannot be moved to another account', async () => {
  const wallet = evmKey();
  const owner = await Client.create(local.url);
  await signIn(owner, wallet);
  const other = await Client.create(local.url);
  // signing in from another account opens the linked one instead
  assert.equal((await signIn(other, wallet)).name, owner.name);
});

test('addresses are checked', async () => {
  const client = new Client(local.url);
  const refused = [
    { kind: 'evm', address: '0x123' },
    { kind: 'solana', address: 'not base58 at all!' },
    { kind: 'bitcoin', address: 'bc1' },
    {},
  ];
  for (const wallet of refused) await assert.rejects(client.post('wallet/challenge', wallet), status(400));
});
