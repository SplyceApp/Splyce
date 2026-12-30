import { toHex } from '../../shared/bytes.js';
import { call, useToken } from '../api.js';
import { emit, evmAddress, S, storage } from '../store.js';
import { discoverWallets, wallets } from './discover.js';

/**
 * Connecting a wallet is optional in practice mode. It does two things: it signs testnet transactions, and it can
 * carry a practice account from one device to another by signing a free message.
 */

/** The provider behind the connected wallet. Kept out of S because it is not plain data. */
let provider = null;
/** Solana only: the account object the wallet expects back when it signs. */
let solanaAccount = null;

export const currentProvider = () => provider;

async function askAddress(wallet, silent) {
  if (wallet.kind === 'evm') {
    const method = silent ? 'eth_accounts' : 'eth_requestAccounts';
    const [address] = await wallet.provider.request({ method });
    return address?.toLowerCase();
  }
  const { accounts } = await wallet.provider.features['standard:connect'].connect({ silent });
  solanaAccount = accounts[0] || null;
  return solanaAccount?.address;
}

function setWallet(wallet, address) {
  provider = wallet.provider;
  S.wallet = { id: wallet.id, kind: wallet.kind, name: wallet.name, icon: wallet.icon, address };
  storage.set('wallet', wallet.id);
  emit('wallet');
  refreshWalletBalances();
}

/** EVM wallets tell when the visitor switches account or disconnects from their side. */
function followAccount(wallet) {
  wallet.provider.on?.('accountsChanged', ([address]) => {
    if (S.wallet?.id !== wallet.id) return;
    if (address) setWallet(wallet, address.toLowerCase());
    else disconnectWallet();
  });
}

const followed = new Set();

export async function connectWallet(id, { silent = false } = {}) {
  const wallet = wallets.get(id);
  const address = await askAddress(wallet, silent);
  if (!address) {
    if (silent) return;
    throw new Error('The wallet did not share an address.');
  }
  setWallet(wallet, address);
  if (wallet.kind === 'evm' && !followed.has(id)) {
    followed.add(id);
    followAccount(wallet);
  }
}

export function disconnectWallet() {
  if (S.wallet?.kind === 'solana') {
    provider.features['standard:disconnect']?.disconnect().catch(() => {});
  }
  provider = null;
  solanaAccount = null;
  S.wallet = null;
  S.walletBalances = {};
  storage.set('wallet', null);
  emit('wallet');
}

async function signMessage(message) {
  const bytes = new TextEncoder().encode(message);
  if (S.wallet.kind === 'evm') {
    return provider.request({ method: 'personal_sign', params: [`0x${toHex(bytes)}`, S.wallet.address] });
  }
  const [{ signature }] = await provider.features['solana:signMessage'].signMessage({
    account: solanaAccount,
    message: bytes,
  });
  return toHex(signature);
}

/**
 * Signs in with the connected wallet: links it to the current practice account, or opens the account it is already
 * linked to.
 *
 * @returns {Promise<{name: string, restored: boolean}>}
 */
export async function signIn() {
  const { kind, address } = S.wallet;
  const { nonce, message } = await call('wallet/challenge', { kind, address });
  const signature = await signMessage(message);
  const { token, name, restored } = await call('wallet/verify', { nonce, signature });
  if (token) useToken(token);
  return { name, restored };
}

export async function signOut() {
  await call('session/end', {}).catch(() => {});
  useToken(null);
}

export const isLinked = () => !!S.server?.me?.wallets.some(({ addr }) => addr === S.wallet?.address);

/** Coins the connected address holds on the testnets that are open, read through the Worker. */
export async function refreshWalletBalances() {
  const address = evmAddress();
  if (!address) return;
  try {
    const { balances } = await call(`wallet/balances?address=${address}`);
    if (evmAddress() !== address) return;
    S.walletBalances = balances;
    emit('balances');
  } catch {
    // shown as unknown
  }
}

/** Starts the search for wallets, and reconnects the last one without a prompt. */
export function setupWallets(onChange) {
  const last = storage.get('wallet', null);
  let tried = false;
  discoverWallets(() => {
    if (last && !tried && wallets.has(last)) {
      tried = true;
      connectWallet(last, { silent: true }).catch(() => {});
    }
    onChange();
  });
}
