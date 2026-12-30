import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHex, randomHex, sha256Hex, toHex } from '../../src/shared/bytes.js';
import { afterFee, CHAIN_KEYS, CHAINS, START_BALANCES, TESTNET_KEYS } from '../../src/shared/chains.js';
import { seal } from '../../src/shared/seal.js';

test('hex and SHA-256', async () => {
  assert.equal(toHex(fromHex('00ff10')), '00ff10');
  assert.equal(randomHex(32).length, 64);
  // the SHA-256 of an empty input is well known
  assert.equal(
    await sha256Hex(new Uint8Array()),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
});

test('the fee is one thousandth, rounded in favour of the receiver', () => {
  assert.equal(afterFee(1_000_000), 999_000);
  assert.equal(afterFee(1999), 1998);
  assert.equal(afterFee(999), 999);
});

test('the list of chains is complete and consistent', () => {
  assert.equal(CHAIN_KEYS.length, 9);
  assert.equal(new Set(TESTNET_KEYS.map((key) => CHAINS[key].test.id)).size, TESTNET_KEYS.length);
  for (const key of CHAIN_KEYS) {
    const { name, coin, icon, secs, color } = CHAINS[key];
    assert.ok(name && coin && icon && secs > 0);
    assert.match(color, /^#[0-9A-F]{6}$/);
  }
  for (const key of TESTNET_KEYS) assert.match(CHAINS[key].test.rpc, /^https:/);
  for (const key of Object.keys(START_BALANCES)) assert.ok(CHAINS[key]);
});

test('a seal has one square per bit, large when the bit is set', async () => {
  const picture = seal(`f${'0'.repeat(63)}`);
  assert.equal(picture.match(/<path/g).length, 256);
  assert.equal(picture.match(/h8\.4/g).length, 4);
});
