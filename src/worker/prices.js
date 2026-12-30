import { CHAINS, MICRO } from '../shared/chains.js';
import { now } from './http.js';
import { readMeta, writeMeta } from './db.js';

/** Last resort, used only when every source is down and the database holds no price yet. */
const SAVED = {
  p: { BTC: 48724, ETH: 1560, SOL: 59.9, BNB: 463, AVAX: 5.6, SUI: 0.56 },
  at: 1798531200, // 29 December 2026
};
const COINS = Object.keys(SAVED.p);
const TTL_MS = 60_000;

export const toUsd = (micro, chain, prices) => (micro / MICRO) * prices[CHAINS[chain].coin];
export const fromUsd = (usd, chain, prices) => Math.floor((usd / prices[CHAINS[chain].coin]) * MICRO);

async function getJson(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'splyce' },
    signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/** Public price sources, tried in order. */
const SOURCES = [
  async function coingecko() {
    const ids = {
      BTC: 'bitcoin',
      ETH: 'ethereum',
      SOL: 'solana',
      BNB: 'binancecoin',
      AVAX: 'avalanche-2',
      SUI: 'sui',
    };
    const data = await getJson(
      `https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&ids=${Object.values(ids).join(',')}`,
    );
    return Object.fromEntries(COINS.map((coin) => [coin, Number(data[ids[coin]]?.usd)]));
  },
  async function binance() {
    const symbols = encodeURIComponent(JSON.stringify(COINS.map((coin) => coin + 'USDT')));
    const data = await getJson(`https://data-api.binance.vision/api/v3/ticker/price?symbols=${symbols}`);
    return Object.fromEntries(data.map((row) => [row.symbol.slice(0, -4), Number(row.price)]));
  },
  async function coinbase() {
    const entries = COINS.map(async (coin) => {
      const { data } = await getJson(`https://api.coinbase.com/v2/prices/${coin}-USD/spot`);
      return [coin, Number(data.amount)];
    });
    return Object.fromEntries(await Promise.all(entries));
  },
];

let memory;

/**
 * Current prices in dollars.
 *
 * @returns {Promise<{p: Record<string, number>, at: number, live: boolean}>} `live` is false when the prices are
 *   the last known ones, and the site says so.
 */
export async function getPrices(db) {
  if (memory && Date.now() - memory.readAt < TTL_MS) return memory;
  for (const source of SOURCES) {
    try {
      const p = await source();
      if (!COINS.every((coin) => p[coin] > 0)) continue;
      memory = { readAt: Date.now(), p, at: now(), live: true };
      await writeMeta(db, 'prices', { p, at: memory.at });
      return memory;
    } catch {
      // this source is down: the next one is tried
    }
  }
  memory = { readAt: Date.now(), ...((await readMeta(db, 'prices')) || SAVED), live: false };
  return memory;
}
