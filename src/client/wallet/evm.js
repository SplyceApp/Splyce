import { selectors } from '../../../contracts/SplyceLock.json';
import { CHAINS } from '../../shared/chains.js';
import { evmAddress } from '../store.js';
import { currentProvider } from './connect.js';

/** The three transactions a person can send: lock, claim and refund. The wallet shows and signs each of them. */

const UNKNOWN_CHAIN = 4902; // EIP-3085: the wallet does not have this network yet

const word = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
const microToWei = (micro) => `0x${(BigInt(micro) * 10n ** 12n).toString(16)}`;

async function switchNetwork(provider, key) {
  const { coin, test } = CHAINS[key];
  const chainId = `0x${test.id.toString(16)}`;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  } catch (error) {
    const code = error.data?.originalError?.code ?? error.code;
    if (code !== UNKNOWN_CHAIN) throw error;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId,
          chainName: test.name,
          rpcUrls: [test.rpc],
          blockExplorerUrls: [test.scan],
          nativeCurrency: { name: coin, symbol: coin, decimals: 18 },
        },
      ],
    });
  }
}

async function send(key, to, data, micro = 0) {
  const provider = currentProvider();
  const from = evmAddress();
  if (!provider || !from) throw new Error('Connect an Ethereum wallet first.');
  await switchNetwork(provider, key);
  return provider.request({
    method: 'eth_sendTransaction',
    params: [{ from, to, data, value: microToWei(micro) }],
  });
}

/** lock(bytes32 ring, bytes32 hash, address to, uint64 deadline) */
export const lockCoins = (contract, ring, leg) =>
  send(
    leg.chain,
    contract,
    selectors.lock +
      ring.id.padEnd(64, '0') +
      ring.hash +
      word(leg.to_addr) +
      word(leg.deadline.toString(16)),
    leg.amt,
  );

/** claim(bytes32 id, bytes32 secret) */
export const claimCoins = (contract, leg, secret) =>
  send(leg.chain, contract, selectors.claim + word(leg.lock_id) + secret);

/** refund(bytes32 id) */
export const refundCoins = (contract, leg) => send(leg.chain, contract, selectors.refund + word(leg.lock_id));
