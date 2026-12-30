import { CHAINS, CHAIN_KEYS, MICRO, START_BALANCES } from '../shared/chains.js';

/** What the browser remembers between visits. Storage can be blocked, so every access may fail quietly. */
export const storage = {
  get(key, fallback) {
    try {
      // hawl.* holds what an earlier version of the site saved
      const value = localStorage.getItem(`splyce.${key}`) ?? localStorage.getItem(`hawl.${key}`);
      return JSON.parse(value) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`splyce.${key}`, JSON.stringify(value));
    } catch {
      // private window: the site works, it just forgets
    }
  },
};

/** The state of the app. Modules read it freely; each field is written by the module named next to it. */
export const S = {
  net: storage.get('net', 'practice'), // app/index
  token: storage.get('token', null), // api, wallet/account
  server: null, // app/poll: last answer of GET /api/state
  serverNet: '', // app/poll: network that answer is about
  setup: '', // api: message shown when the Worker is not configured
  page: 'swap', // app/index: swap, book, activity or balances
  light: storage.get('light7', false), // app/index

  // app/compose: the order being written
  give: 'btc',
  want: 'sol',
  amt: '0.05',
  least: '',
  quote: null,
  route: null, // key of the chosen ring
  error: '',
  offer: null, // id of my own offer this order comes from
  prefer: null, // id of an offer picked in the book
  noshow: false,

  ring: null, // app/swap: the swap in progress
  waiting: null, // app/waiting: id of the offer being watched
  busy: '', // label of the action in progress
  wallet: null, // wallet/connect: { id, kind, name, icon, address }
  walletBalances: {}, // wallet/balances: micro-coins by chain, on testnet
};

const listeners = {};
/** Lets a module announce something without importing the modules that react to it. */
export const on = (event, listener) => (listeners[event] ||= []).push(listener);
export const emit = (event, detail) => listeners[event]?.forEach((listener) => listener(detail));

export const view = () => document.body.dataset.view;
/** The home page always talks about the practice network, whatever the app was left on. */
export const isPractice = () => view() === 'home' || S.net === 'practice';
export const coinOf = (key) => CHAINS[key].coin;
export const networkName = (key) =>
  !isPractice() && CHAINS[key].test ? CHAINS[key].test.name : CHAINS[key].name;
export const openChains = () => (isPractice() ? CHAIN_KEYS : Object.keys(S.server?.contracts || {}));

export const priceOf = (key) => S.server?.prices[coinOf(key)] || 0;
export const usdOf = (micro, key) => (micro / MICRO) * priceOf(key);
export const microFor = (usd, key) => (priceOf(key) ? (usd / priceOf(key)) * MICRO : 0);

const startingBalances = Object.fromEntries(
  Object.entries(START_BALANCES).map(([key, coins]) => [key, Math.round(coins * MICRO)]),
);
/** Practice balances: the account's, or what a new account would start with. */
export const practiceBalances = () => S.server?.me?.balances || startingBalances;

export const evmAddress = () => (S.wallet?.kind === 'evm' ? S.wallet.address : null);
export const isOver = (ring) => ['done', 'refunded', 'cancelled'].includes(ring.state);
export const swapInProgress = () => !!S.ring && !isOver(S.ring);
