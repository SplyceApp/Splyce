import { CHAINS, MICRO } from '../shared/chains.js';
import { one } from './db.js';
import { contractsByChain } from './evm.js';
import { check } from './http.js';
import { toUsd } from './prices.js';

const SMALLEST_USD = { practice: 20, testnet: 0.05 };
const LARGEST_USD = 1e6;

/**
 * Reads and validates an order sent by a client.
 *
 * @param {object} input   { give, want, amt, min, addr, offer, prefer }
 * @param {object} context
 * @param {boolean} context.commit true when the order will move coins: the balance or the wallet is checked too
 * @returns {Promise<import('./matching.js').Order & {addr: string | null}>}
 */
export async function readOrder(db, input, { net, prices, account, commit = false }) {
  const { give, want } = input;
  check(CHAINS[give] && CHAINS[want], 'Pick a coin to give and a coin to receive.');
  check(give !== want, 'Pick two different chains.');

  const amt = Math.round(Number(input.amt) * MICRO);
  check(Number.isSafeInteger(amt) && amt > 0, 'Enter an amount.');
  const usd = toUsd(amt, give, prices);
  check(usd >= SMALLEST_USD[net], `The smallest swap is $${SMALLEST_USD[net]}.`);
  check(usd <= LARGEST_USD, 'The largest swap is $1,000,000.');

  let addr = null;
  if (net === 'testnet') {
    const contracts = await contractsByChain(db);
    for (const key of [give, want]) {
      check(contracts[key], `${CHAINS[key].test?.name || CHAINS[key].name} is not open on testnet yet.`);
    }
    if (commit) {
      check(/^0x[0-9a-f]{40}$/i.test(input.addr || ''), 'Connect a wallet first.');
      addr = input.addr.toLowerCase();
    }
  } else if (commit) {
    const balance = await one(db, `SELECT amt FROM hw_balances WHERE acct=? AND chain=?`, account.id, give);
    check((balance?.amt || 0) >= amt, `You do not have enough ${CHAINS[give].coin} on ${CHAINS[give].name}.`);
  }

  return {
    give,
    want,
    amt,
    min: Number(input.min) > 0 ? Number(input.min) : 0,
    acct: account?.id || 'you',
    name: 'You',
    addr,
    id: input.offer,
    prefer: input.prefer,
  };
}
