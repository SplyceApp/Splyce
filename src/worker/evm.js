import { bytecode, deployedBytecode, selectors, topics } from '../../contracts/SplyceLock.json';
import { CHAINS } from '../shared/chains.js';
import { all } from './db.js';
import { check, HttpError } from './http.js';

/** Reads the lock contract on EVM testnets. The Worker holds no key and never sends a transaction. */

export const LOCK = {
  creationCode: bytecode,
  runtimeCode: deployedBytecode,
  lockedTopic: topics.Locked,
  claimedTopic: topics.Claimed,
  locksSelector: selectors.locks,
};

/** States stored by the contract. */
export const LOCK_STATE = { none: 0, locked: 1, claimed: 2, refunded: 3 };

export async function rpc(env, chain, method, params) {
  const url = env[`RPC_${chain.toUpperCase()}`] || CHAINS[chain].test.rpc;
  let answer;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(8000),
    });
    answer = await response.json();
  } catch {
    answer = {};
  }
  if (answer.error || !('result' in answer)) {
    throw new HttpError(`${CHAINS[chain].test.name} did not answer. Try again in a moment.`, 502);
  }
  return answer.result;
}

/** The i-th 32-byte word of ABI-encoded data, as hex without 0x. */
export const word = (data, i) => data.slice(2 + i * 64, 66 + i * 64);
const uint = (hex) => BigInt('0x' + hex);
const address = (hex) => '0x' + hex.slice(24);

export const microToWei = (micro) => BigInt(micro) * 10n ** 12n;
export const weiToMicro = (wei) => Number(BigInt(wei) / 10n ** 12n);

/** Address of the lock contract on every testnet where it is deployed. */
export async function contractsByChain(db) {
  const rows = await all(db, `SELECT chain,addr FROM hw_contracts`);
  return Object.fromEntries(rows.map((row) => [row.chain, row.addr]));
}

/**
 * Checks that a transaction locked exactly what this leg promised: same swap, same hash, same people,
 * same amount, same deadline.
 *
 * @returns {Promise<{lockId: string, block: number} | null>} null while the transaction is not confirmed
 */
export async function readLock(env, contractAddress, ring, leg, tx) {
  const receipt = await rpc(env, leg.chain, 'eth_getTransactionReceipt', [tx]);
  if (!receipt) return null;
  check(receipt.status === '0x1', 'That transaction failed onchain. Nothing was locked.');

  const log = receipt.logs.find(
    (entry) =>
      entry.address.toLowerCase() === contractAddress &&
      entry.topics[0] === LOCK.lockedTopic &&
      entry.topics[2] === '0x' + ring.id.padEnd(64, '0') &&
      entry.topics[3] === '0x' + ring.hash,
  );
  check(log, 'That transaction is not a lock for this swap.');
  check(
    address(word(log.data, 0)) === leg.addr &&
      address(word(log.data, 1)) === leg.to_addr &&
      uint(word(log.data, 2)) === microToWei(leg.amt) &&
      Number(uint(word(log.data, 3))) === leg.deadline,
    'The lock does not match the agreed amount, address or deadline.',
  );

  const block = Number(receipt.blockNumber);
  const tip = Number(await rpc(env, leg.chain, 'eth_blockNumber', []));
  return tip - block < CHAINS[leg.chain].test.conf ? null : { lockId: log.topics[1], block };
}

/** Current state of a lock, read from its own chain. */
export async function lockState(env, contractAddress, leg) {
  const data = LOCK.locksSelector + leg.lock_id.slice(2);
  const result = await rpc(env, leg.chain, 'eth_call', [{ to: contractAddress, data }, 'latest']);
  return Number(uint(word(result, 2)));
}

/** The transaction that collected a lock, and the secret it made public. */
export async function readClaim(env, contractAddress, leg) {
  const [log] = await rpc(env, leg.chain, 'eth_getLogs', [
    {
      address: contractAddress,
      topics: [LOCK.claimedTopic, leg.lock_id],
      fromBlock: '0x' + leg.due.toString(16),
      toBlock: 'latest',
    },
  ]);
  return log ? { tx: log.transactionHash, secret: word(log.data, 0) } : null;
}
