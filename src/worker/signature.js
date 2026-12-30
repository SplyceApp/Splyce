import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { fromHex, toHex } from '../shared/bytes.js';

/** Wallet signatures: Ethereum personal_sign (EIP-191) and Solana signMessage (Ed25519). */

const text = new TextEncoder();
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export const isEvmAddress = (value) => /^0x[0-9a-fA-F]{40}$/.test(value);

export const isSolanaAddress = (value) => {
  try {
    return typeof value === 'string' && value.length <= 44 && decodeBase58(value).length === 32;
  } catch {
    return false;
  }
};

/** @returns {Uint8Array} */
export function decodeBase58(value) {
  const bytes = [];
  for (const char of value) {
    let carry = BASE58.indexOf(char);
    if (carry < 0) throw new Error('Not base58.');
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const char of value) {
    if (char !== '1') break;
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

/** Mixed-case checksum (EIP-55), which EIP-4361 messages require. */
export function checksumAddress(address) {
  const plain = address.slice(2).toLowerCase();
  const hash = toHex(keccak_256(text.encode(plain)));
  return '0x' + [...plain].map((c, i) => (parseInt(hash[i], 16) > 7 ? c.toUpperCase() : c)).join('');
}

/** The address that signed an EIP-191 message, or null when the signature is malformed. */
export function recoverEvmAddress(message, signature) {
  const bytes = fromHex(signature.replace(/^0x/, ''));
  if (bytes.length !== 65) return null;
  const recovery = bytes[64] >= 27 ? bytes[64] - 27 : bytes[64];
  if (recovery > 1) return null;

  const body = text.encode(message);
  const prefix = text.encode(`\x19Ethereum Signed Message:\n${body.length}`);
  const digest = keccak_256(new Uint8Array([...prefix, ...body]));
  try {
    const publicKey = secp256k1.Signature.fromBytes(bytes.slice(0, 64), 'compact')
      .addRecoveryBit(recovery)
      .recoverPublicKey(digest)
      .toBytes(false);
    return '0x' + toHex(keccak_256(publicKey.slice(1)).slice(-20));
  } catch {
    return null;
  }
}

/** Checks an Ed25519 signature made by a Solana address over a text message. */
export async function verifySolana(message, signature, address) {
  try {
    const key = await crypto.subtle.importKey('raw', decodeBase58(address), 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, fromHex(signature), text.encode(message));
  } catch {
    return false;
  }
}

/** Did this wallet sign this message? */
export async function verifyWallet({ kind, address, message, signature }) {
  if (!/^(0x)?([0-9a-f]{2})+$/i.test(signature)) return false;
  return kind === 'evm'
    ? recoverEvmAddress(message, signature) === address.toLowerCase()
    : verifySolana(message, signature, address);
}
