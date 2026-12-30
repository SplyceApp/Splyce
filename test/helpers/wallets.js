import { CHAINS } from '../../src/shared/chains.js';
import { rpc } from '../../scripts/local.js';
import { solanaKey } from './keys.js';

/** Wallets for the browser tests. They announce themselves exactly like real ones, and approve everything. */

/**
 * An Ethereum wallet, found through EIP-6963, backed by an unlocked account of the local chains.
 *
 * @param {Record<string, string>} urls RPC endpoint of each local chain
 * @param {string} address
 */
export const evmWallet = (urls, address) => async (page) => {
  const byId = Object.fromEntries(Object.entries(urls).map(([key, url]) => [CHAINS[key].test.id, url]));
  let current = Number(Object.keys(byId)[0]);

  await page.exposeFunction('testEvmRequest', async (method, params) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
    if (method === 'wallet_switchEthereumChain') {
      const id = Number(params[0].chainId);
      if (!byId[id]) return { error: { code: 4902, message: 'Unknown chain.' } };
      current = id;
      return null;
    }
    if (method === 'eth_sendTransaction')
      return rpc(byId[current], method, [{ gas: '0x4c4b40', ...params[0] }]);
    return rpc(byId[current], method, params);
  });
  await page.addInitScript(() => {
    const provider = {
      on() {},
      async request({ method, params = [] }) {
        const answer = await window.testEvmRequest(method, params);
        if (answer?.error) throw answer.error;
        return answer;
      },
    };
    const detail = Object.freeze({
      info: { uuid: 'test', name: 'Test Wallet', icon: 'data:image/svg+xml,<svg/>', rdns: 'test.wallet' },
      provider,
    });
    const announce = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
    addEventListener('eip6963:requestProvider', announce);
    announce();
    window.ethereum = provider;
  });
};

/** A Solana wallet, found through the Wallet Standard. */
export const solanaWallet =
  (key = solanaKey()) =>
  async (page) => {
    await page.exposeFunction('testSolanaSign', (message) => key.sign(message));
    await page.addInitScript((address) => {
      const account = { address, publicKey: new Uint8Array(32), chains: ['solana:mainnet'], features: [] };
      const wallet = {
        version: '1.0.0',
        name: 'Test Solana',
        icon: 'data:image/svg+xml,<svg/>',
        chains: ['solana:mainnet'],
        accounts: [],
        features: {
          'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
          'solana:signMessage': {
            version: '1.0.0',
            async signMessage({ message }) {
              const hex = await window.testSolanaSign(new TextDecoder().decode(message));
              return [{ signature: Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16)) }];
            },
          },
        },
      };
      const register = ({ register: add }) => add(wallet);
      dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
      addEventListener('wallet-standard:app-ready', ({ detail }) => register(detail));
    }, key.address);
  };
