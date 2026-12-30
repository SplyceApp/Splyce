import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checksumAddress,
  decodeBase58,
  isSolanaAddress,
  recoverEvmAddress,
  verifyWallet,
} from '../../src/worker/signature.js';
import { evmKey, solanaKey } from '../helpers/keys.js';

test('checksum addresses follow the examples of EIP-55', () => {
  for (const address of [
    '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
  ]) {
    assert.equal(checksumAddress(address.toLowerCase()), address);
  }
});

test('an Ethereum signature gives back the address that made it', async () => {
  const key = evmKey();
  const message = 'Sign in to Splyce.\nNonce: é42';
  const signature = key.sign(message);
  assert.equal(recoverEvmAddress(message, signature), key.address);

  const wallet = { kind: 'evm', address: checksumAddress(key.address), signature };
  assert.equal(await verifyWallet({ ...wallet, message }), true);
  assert.equal(await verifyWallet({ ...wallet, message: `${message}!` }), false);
  assert.equal(await verifyWallet({ ...wallet, message, address: evmKey().address }), false);
});

test('malformed Ethereum signatures are refused, not thrown', async () => {
  for (const signature of [
    '',
    '0x',
    '0x1234',
    `0x${'00'.repeat(65)}`,
    `0x${'ff'.repeat(65)}`,
    'zz'.repeat(65),
  ]) {
    const wallet = { kind: 'evm', message: 'x', address: `0x${'11'.repeat(20)}`, signature };
    assert.equal(await verifyWallet(wallet), false, signature);
  }
});

test('a Solana signature is checked against the address', async () => {
  const { address, sign } = solanaKey();
  const message = 'Sign in to Splyce.';
  const wallet = { kind: 'solana', address, message, signature: sign(message) };
  assert.equal(await verifyWallet(wallet), true);
  assert.equal(await verifyWallet({ ...wallet, message: 'Something else' }), false);
  assert.equal(await verifyWallet({ ...wallet, signature: 'ab'.repeat(64) }), false);
  assert.equal(await verifyWallet({ ...wallet, address: solanaKey().address }), false);
});

test('Solana addresses are 32 bytes of base58', () => {
  assert.equal(isSolanaAddress('11111111111111111111111111111111'), true);
  assert.equal(isSolanaAddress('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'), true);
  assert.equal(isSolanaAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'), false);
  assert.equal(isSolanaAddress(''), false);
  assert.equal(isSolanaAddress(undefined), false);
  assert.deepEqual([...decodeBase58('2g')], [0x61]);
});
