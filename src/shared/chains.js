/**
 * The networks Splyce knows about, and the numbers every part of the protocol agrees on.
 *
 * Amounts are stored as integers with six decimals ("micro-coins"), on every chain.
 *
 * @typedef {object} Testnet
 * @property {number} id    EVM chain id
 * @property {string} name  name shown in wallets
 * @property {string} rpc   public RPC endpoint, replaceable with an RPC_* variable
 * @property {string} scan  block explorer
 * @property {number} conf  confirmations to wait for before a lock counts
 *
 * @typedef {object} Chain
 * @property {string} name
 * @property {string} coin   ticker of the native coin
 * @property {string} color  used by the fallback icon only
 * @property {string} icon   file name in the web3icons pack
 * @property {number} secs   typical wait for a first solid confirmation, for time estimates
 * @property {Testnet} [test] present when the lock contract can run there
 */

/** @type {Record<string, Chain>} */
export const CHAINS = {
  btc: { name: 'Bitcoin', coin: 'BTC', color: '#FF8A1F', icon: 'bitcoin', secs: 600 },
  eth: {
    name: 'Ethereum',
    coin: 'ETH',
    color: '#7A8CFF',
    icon: 'ethereum',
    secs: 24,
    test: {
      id: 11155111,
      name: 'Ethereum Sepolia',
      rpc: 'https://ethereum-sepolia-rpc.publicnode.com',
      scan: 'https://sepolia.etherscan.io',
      conf: 1,
    },
  },
  sol: { name: 'Solana', coin: 'SOL', color: '#A05CFF', icon: 'solana', secs: 1 },
  base: {
    name: 'Base',
    coin: 'ETH',
    color: '#1F3DFF',
    icon: 'base',
    secs: 2,
    test: {
      id: 84532,
      name: 'Base Sepolia',
      rpc: 'https://sepolia.base.org',
      scan: 'https://sepolia.basescan.org',
      conf: 1,
    },
  },
  arb: {
    name: 'Arbitrum',
    coin: 'ETH',
    color: '#1FA2FF',
    icon: 'arbitrum-one',
    secs: 1,
    test: {
      id: 421614,
      name: 'Arbitrum Sepolia',
      rpc: 'https://sepolia-rollup.arbitrum.io/rpc',
      scan: 'https://sepolia.arbiscan.io',
      conf: 1,
    },
  },
  rh: {
    name: 'Robinhood Chain',
    coin: 'ETH',
    color: '#A8E000',
    icon: 'robinhood',
    secs: 1,
    test: {
      id: 46630,
      name: 'Robinhood Chain Testnet',
      rpc: 'https://rpc.testnet.chain.robinhood.com',
      scan: 'https://explorer.testnet.chain.robinhood.com',
      conf: 1,
    },
  },
  bnb: {
    name: 'BNB Chain',
    coin: 'BNB',
    color: '#FFC21A',
    icon: 'binance-smart-chain',
    secs: 2,
    test: {
      id: 97,
      name: 'BNB Testnet',
      rpc: 'https://bsc-testnet-rpc.publicnode.com',
      scan: 'https://testnet.bscscan.com',
      conf: 1,
    },
  },
  avax: {
    name: 'Avalanche',
    coin: 'AVAX',
    color: '#FF3D4E',
    icon: 'avalanche',
    secs: 2,
    test: {
      id: 43113,
      name: 'Avalanche Fuji',
      rpc: 'https://api.avax-test.network/ext/bc/C/rpc',
      scan: 'https://testnet.snowtrace.io',
      conf: 1,
    },
  },
  sui: { name: 'Sui', coin: 'SUI', color: '#63C2FF', icon: 'sui', secs: 1 },
};

export const CHAIN_KEYS = Object.keys(CHAINS);
export const TESTNET_KEYS = CHAIN_KEYS.filter((key) => CHAINS[key].test);

/** Coins a new practice account starts with. They have no value. */
export const START_BALANCES = { btc: 0.12, eth: 2.5, sol: 60, base: 1, bnb: 4 };

/** The fee is 1/1000 (0.1%), taken only when a payment is collected. Same constant as the contract. */
export const FEE_DIVISOR = 1000;

/** Decimals kept for every coin. */
export const MICRO = 1e6;

/* global __STEP_SECONDS__ -- replaced by the bundler */
/**
 * Seconds each person has to complete a step on a live chain. Deadlines are staggered by this much,
 * so that whoever learns the secret still has time to use it. The test suite shortens it at build time.
 */
export const STEP_SECONDS = typeof __STEP_SECONDS__ === 'number' ? __STEP_SECONDS__ : 1800;

/** What reaches the receiver once the fee is taken. */
export const afterFee = (micro) => micro - Math.floor(micro / FEE_DIVISOR);
