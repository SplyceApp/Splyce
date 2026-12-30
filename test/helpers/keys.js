import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { toHex } from '../../src/shared/bytes.js';

/** Throwaway keys that sign the way wallets do. */

const text = new TextEncoder();
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function encodeBase58(bytes) {
  let value = BigInt(`0x${toHex(bytes)}`);
  let out = '';
  for (; value > 0n; value /= 58n) out = BASE58[Number(value % 58n)] + out;
  return '1'.repeat(bytes.findIndex((byte) => byte !== 0)) + out;
}

export function evmKey() {
  const key = secp256k1.utils.randomSecretKey();
  const publicKey = secp256k1.getPublicKey(key, false).slice(1);
  return {
    kind: 'evm',
    address: `0x${toHex(keccak_256(publicKey).slice(-20))}`,
    /** personal_sign, as in EIP-191 */
    sign(message) {
      const body = text.encode(message);
      const prefix = text.encode(`\x19Ethereum Signed Message:\n${body.length}`);
      const digest = keccak_256(new Uint8Array([...prefix, ...body]));
      const [recovery, ...signature] = secp256k1.sign(digest, key, { prehash: false, format: 'recovered' });
      return `0x${toHex(signature)}${(27 + recovery).toString(16)}`;
    },
  };
}

export function solanaKey() {
  const key = ed25519.utils.randomSecretKey();
  return {
    kind: 'solana',
    address: encodeBase58(ed25519.getPublicKey(key)),
    sign: (message) => toHex(ed25519.sign(text.encode(message), key)),
  };
}
