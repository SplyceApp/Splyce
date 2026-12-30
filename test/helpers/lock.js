import { readFile } from 'node:fs/promises';
import { rpc } from '../../scripts/local.js';

/** Sends lock contract transactions from the unlocked accounts of a local chain. */

export const artifact = JSON.parse(
  await readFile(new URL('../../contracts/SplyceLock.json', import.meta.url)),
);
const { selectors } = artifact;

export const word = (value) =>
  (typeof value === 'string' ? value.replace('0x', '') : BigInt(value).toString(16)).padStart(64, '0');

export async function send(url, transaction) {
  const tx = await rpc(url, 'eth_sendTransaction', [{ gas: '0x4c4b40', ...transaction }]);
  for (;;) {
    const receipt = await rpc(url, 'eth_getTransactionReceipt', [tx]);
    if (receipt) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export const deploy = async (url, from) =>
  (await send(url, { from, data: artifact.bytecode })).contractAddress;

export const lockData = ({ ring, hash, to, deadline }) =>
  selectors.lock + ring.padEnd(64, '0') + hash + word(to) + word(deadline);
export const claimData = (id, secret) => selectors.claim + word(id) + secret;
export const refundData = (id) => selectors.refund + word(id);

/** Locks what a leg of a swap promises. */
export const lockLeg = (url, contract, ring, leg, changes = {}) =>
  send(url, {
    from: leg.addr,
    to: contract,
    value: `0x${(BigInt(leg.amt) * 10n ** 12n).toString(16)}`,
    data: lockData({ ring: ring.id, hash: ring.hash, to: leg.to_addr, deadline: leg.deadline }),
    ...changes,
  });
