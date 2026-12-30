import { CHAIN_KEYS } from '../shared/chains.js';
import { randomHex } from '../shared/bytes.js';
import { all, run } from './db.js';
import { now } from './http.js';
import { fromUsd, toUsd } from './prices.js';

/**
 * Maker bots keep the practice book alive so that a visitor can try a swap at any hour.
 * They exist in practice mode only, trade play balances, and are labelled as bots everywhere.
 */

const BOOK_SIZE = 44;
const REFILL_BELOW = 34;

/** One deep offer always stands on each of these pairs. Together they let every pair close in four people or less. */
const ANCHORS = [
  ['base', 'btc'],
  ['sol', 'base'],
  ['btc', 'eth'],
  ['eth', 'bnb'],
  ['bnb', 'sol'],
  ['btc', 'arb'],
  ['rh', 'eth'],
  ['arb', 'rh'],
  ['bnb', 'arb'],
  ['arb', 'avax'],
  ['avax', 'base'],
  ['sui', 'bnb'],
  ['base', 'sui'],
  ['eth', 'base'],
  ['avax', 'bnb'],
  ['sol', 'btc'],
  ['arb', 'eth'],
  ['base', 'avax'],
];
const BUSY = ['btc', 'eth', 'sol', 'base', 'bnb', 'arb', 'rh', 'sol', 'eth'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const aFewMinutesAgo = () => now() - Math.floor(Math.random() * 1500);

/** Any maker but those of the anchors: a ring cannot hold the same maker twice, so anchors keep their own. */
const anyMaker = () => ANCHORS.length + 1 + Math.floor(Math.random() * 40);

function offerStatement(db, { give, want, usd, prices, maker = anyMaker(), at = now() }) {
  const amount = fromUsd(usd, give, prices);
  return db
    .prepare(
      `INSERT INTO hw_offers(id,net,acct,name,addr,give,amt,left,want,min,bot,state,at)
       VALUES(?,'practice',?,?,NULL,?,?,?,?,0,1,'open',?)`,
    )
    .bind(randomHex(6), `bot${maker}`, `Maker ${maker}`, give, amount, amount, want, at);
}

/** Tops the practice book up when it runs low, and clears offers too small to be useful. */
export async function stockBook(db, prices) {
  const open = await all(
    db,
    `SELECT id,acct,give,want,left FROM hw_offers WHERE net='practice' AND state='open' AND bot=1 AND left>0`,
  );
  const value = (offer) => toUsd(offer.left, offer.give, prices);

  const crumbs = open.filter((offer) => value(offer) < 40).slice(0, 40);
  if (crumbs.length > 9) {
    const marks = crumbs.map(() => '?').join();
    await run(db, `DELETE FROM hw_offers WHERE id IN (${marks})`, ...crumbs.map((offer) => offer.id));
  }

  const missing = ANCHORS.map(([give, want], i) => ({ give, want, maker: i + 1 })).filter(
    ({ give, want, maker }) =>
      !open.some((o) => o.acct === `bot${maker}` && o.give === give && o.want === want && value(o) > 5000),
  );
  const alive = open.filter((offer) => value(offer) > 60).length;
  if (alive >= REFILL_BELOW && !missing.length) return;

  const jobs = missing.map((anchor) => {
    const usd = 7000 + Math.round(Math.random() * 500) * 10;
    return offerStatement(db, { ...anchor, usd, prices, at: aFewMinutesAgo() });
  });
  while (alive < REFILL_BELOW && alive + jobs.length < BOOK_SIZE) {
    const give = Math.random() < 0.7 ? pick(BUSY) : pick(CHAIN_KEYS);
    const want = Math.random() < 0.7 ? pick(BUSY) : pick(CHAIN_KEYS);
    if (give === want) continue;
    const usd = Math.round((120 + Math.random() ** 2.4 * 9000) / 10) * 10;
    jobs.push(offerStatement(db, { give, want, usd, prices, at: aFewMinutesAgo() }));
  }
  await db.batch(jobs);
}

/** Answers an offer a visitor posted, directly or through a third chain. */
export async function answerOffer(db, offer, prices) {
  const usd = toUsd(offer.left, offer.give, prices) * 1.02;
  const first = anyMaker();
  if (Math.random() < 0.5) {
    const direct = { give: offer.want, want: offer.give, usd, prices, maker: first };
    return db.batch([offerStatement(db, direct)]);
  }
  const middle = pick(CHAIN_KEYS.filter((key) => key !== offer.give && key !== offer.want));
  return db.batch([
    offerStatement(db, { give: middle, want: offer.give, usd, prices, maker: first }),
    offerStatement(db, { give: offer.want, want: middle, usd, prices, maker: first + 1 }),
  ]);
}
