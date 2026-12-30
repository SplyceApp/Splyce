/**
 * Finds the wallets installed in this browser, without any library.
 *
 * Ethereum wallets announce themselves with EIP-6963 events, Solana wallets with the Wallet Standard. Both let
 * several wallets live side by side, and neither shows anything to the visitor until they press "Connect".
 *
 * @typedef {object} Wallet
 * @property {string} id
 * @property {'evm' | 'solana'} kind
 * @property {string} name
 * @property {string} icon  data URI, or empty
 * @property {object} provider  EIP-1193 provider, or Wallet Standard wallet
 */

/** @type {Map<string, Wallet>} */
export const wallets = new Map();

const safeIcon = (icon) => (/^data:image\//.test(icon || '') ? icon : '');

function add(wallet, onChange) {
  if (wallets.has(wallet.id)) return;
  wallets.set(wallet.id, wallet);
  onChange();
}

function discoverEvm(onChange) {
  addEventListener('eip6963:announceProvider', ({ detail }) => {
    if (!detail?.info || !detail.provider) return;
    const { rdns, name, icon } = detail.info;
    add(
      { id: `evm:${rdns}`, kind: 'evm', name: String(name), icon: safeIcon(icon), provider: detail.provider },
      onChange,
    );
  });
  dispatchEvent(new Event('eip6963:requestProvider'));
  // wallets that predate EIP-6963 only expose window.ethereum
  setTimeout(() => {
    const known = [...wallets.values()].some((wallet) => wallet.kind === 'evm');
    if (known || !window.ethereum) return;
    add(
      { id: 'evm:injected', kind: 'evm', name: 'Browser wallet', icon: '', provider: window.ethereum },
      onChange,
    );
  }, 300);
}

function discoverSolana(onChange) {
  const register = (...found) => {
    for (const wallet of found) {
      const usable =
        wallet.chains?.some((chain) => chain.startsWith('solana:')) &&
        wallet.features?.['standard:connect'] &&
        wallet.features['solana:signMessage'];
      if (!usable) continue;
      add(
        {
          id: `solana:${wallet.name}`,
          kind: 'solana',
          name: wallet.name,
          icon: safeIcon(wallet.icon),
          provider: wallet,
        },
        onChange,
      );
    }
    return () => {};
  };
  const api = Object.freeze({ register });
  addEventListener('wallet-standard:register-wallet', ({ detail }) => detail(api));
  dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }));
}

/** Starts listening. `onChange` runs each time a wallet shows up. */
export function discoverWallets(onChange) {
  discoverEvm(onChange);
  discoverSolana(onChange);
}
