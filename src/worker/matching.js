import { CHAINS, FEE_DIVISOR } from '../shared/chains.js';
import { fromUsd, toUsd } from './prices.js';

/**
 * Finds the people a swap can be made with.
 *
 * A ring is a circle of two to four people in which each one gives the coin the next one wants:
 *
 *     you -> a -> b -> you        every arrow is one payment, on one chain
 *
 * This file is pure: it reads offers and prices, and touches neither the network nor the database.
 *
 * @typedef {object} Order
 * @property {string} [id]     id of the open offer behind it
 * @property {string} acct     account that made it
 * @property {string} give     chain of the coin given
 * @property {string} want     chain of the coin wanted
 * @property {number} [amt]    micro-coins offered
 * @property {number} [left]   micro-coins still available, for an offer in the book
 * @property {number} [min]    least coins received per coin given, 0 for no limit
 * @property {string} [prefer] id of an offer the person picked by hand
 */

const MAX_PEOPLE = 4;
const MAX_ROUTES = 4;
const BRANCHES_PER_CHAIN = 3;

/** Does the market rate, after the fee, respect the limit set on this order? */
export function respectsLimit(order, prices) {
  if (!order.min) return true;
  const rate = prices[CHAINS[order.give].coin] / prices[CHAINS[order.want].coin];
  return rate * (1 - 1 / FEE_DIVISOR) >= order.min;
}

/**
 * Walks the book from the person's offer back to the person.
 *
 * @param {Order} order
 * @param {Order[]} book open offers
 * @param {Record<string, number>} prices dollars per coin
 * @param {number} smallest ignore offers worth less than this, in dollars
 * @returns {{offers: Order[], usd: number, fill: number}[]} best routes first
 */
export function findRings(order, book, prices, smallest) {
  if (!respectsLimit(order, prices)) return [];
  const value = (offer) => toUsd(offer.left, offer.give, prices);

  const byWanted = {};
  for (const offer of book) {
    const usable =
      offer.acct !== order.acct &&
      offer.id !== order.id &&
      value(offer) >= smallest &&
      respectsLimit(offer, prices);
    if (usable) (byWanted[offer.want] ||= []).push(offer);
  }
  for (const offers of Object.values(byWanted)) offers.sort((a, b) => value(b) - value(a));

  const target = toUsd(order.amt, order.give, prices);
  const rings = [];
  const walk = (path, usd) => {
    const coinToPlace = path.length ? path.at(-1).give : order.give;
    const tried = {};
    for (const offer of byWanted[coinToPlace] || []) {
      if (offer.give === order.give || path.some((x) => x.acct === offer.acct || x.give === offer.give))
        continue;
      tried[offer.give] = (tried[offer.give] || 0) + 1;
      if (tried[offer.give] > BRANCHES_PER_CHAIN) continue;
      const offers = [...path, offer];
      const usable = Math.min(usd, value(offer));
      if (offer.give === order.want) rings.push({ offers, usd: usable, fill: usable / target });
      else if (offers.length < MAX_PEOPLE - 1) walk(offers, usable);
    }
  };
  walk([], target);
  return rank(rings, order);
}

/** Fuller routes first, then shorter ones. Only one route is kept for each sequence of chains. */
function rank(rings, order) {
  const picked = (ring) => order.prefer && ring.offers.length === 1 && ring.offers[0].id === order.prefer;
  const score = (ring) =>
    (picked(ring) ? 1e4 : 0) + Math.round(Math.min(ring.fill, 1) * 20) * 10 - ring.offers.length;
  rings.sort((a, b) => score(b) - score(a) || b.usd - a.usd);

  const smallestFill = Math.min(1, rings[0]?.fill || 0) * 0.4;
  const seen = new Set();
  return rings
    .filter((ring) => {
      const chains = ring.offers.map((offer) => offer.give).join();
      if (ring.fill < smallestFill || seen.has(chains)) return false;
      return seen.add(chains);
    })
    .slice(0, MAX_ROUTES);
}

/** Turns a ring into the payments people will make. Payment `i` goes from person `i` to person `i + 1`. */
export function describeRing(order, ring, prices) {
  const people = [order, ...ring.offers];
  const n = people.length;
  const waits = people.map((person) => CHAINS[person.give].secs);
  return {
    key: ring.offers.map((offer) => offer.id).join('.'),
    n,
    usd: ring.usd,
    fill: Math.min(1, ring.fill),
    secs: waits.reduce((a, b) => a + b, 0) + Math.max(...waits),
    legs: people.map((person, i) => ({
      chain: person.give,
      amt:
        i === 0 && ring.fill >= 0.9999
          ? order.amt
          : Math.min(fromUsd(ring.usd, person.give, prices), i ? person.left : order.amt),
      name: i ? person.name : 'You',
      to: (i + 1) % n ? people[i + 1].name : 'You',
      bot: person.bot || 0,
    })),
  };
}

/** Is this circle of people still valid? Checked again when a swap starts. */
export function formsRing(people, prices) {
  return (
    people.every((person, i) => people[(i + 1) % people.length].want === person.give) &&
    new Set(people.map((person) => person.acct)).size === people.length &&
    people.every((person) => respectsLimit(person, prices))
  );
}
