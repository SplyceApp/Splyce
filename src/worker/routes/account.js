import { CHAINS, CHAIN_KEYS } from '../../shared/chains.js';
import { closeSession, createAccount, markSeen } from '../auth.js';
import { answerOffer } from '../bots.js';
import { bookChanged, openOffers, publicState, smallestOffer } from '../book.js';
import { all } from '../db.js';
import { json, now } from '../http.js';
import { findRings, respectsLimit } from '../matching.js';
import { getPrices, toUsd } from '../prices.js';
import { advance, viewRing } from '../rings.js';

const HISTORY = 8;
/** Practice only: the bots of the book take a few seconds to notice a new offer, as people would. */
const NOTICE_SECONDS = 5;
/** Practice only: when no offer of the book fits after this long, bots post one that does. */
const ANSWER_SECONDS = 8;

export async function postAccount({ db }) {
  const { token, name } = await createAccount(db);
  return json({ token, name });
}

/** Signs a wallet session out. Tokens that came with a new account are simply forgotten by the browser. */
export async function postSessionEnd({ db, account }) {
  if (account?.session) await closeSession(db, account.session);
  return json({ ok: true });
}

/** Everything the site needs to draw itself: prices, book, totals and, with a token, your side of it. */
export async function getState({ db, net, account }) {
  const prices = await getPrices(db);
  const shared = await publicState(db, net, prices.p);
  const state = {
    prices: prices.p,
    price_at: prices.at,
    price_live: prices.live,
    now: now(),
    ...shared,
    offers: shared.offers.map(({ acct, addr: _addr, ...offer }) => ({
      ...offer,
      mine: !!account && acct === account.id,
    })),
  };
  if (account) state.me = await personalState(db, net, account, prices.p);
  return json(state);
}

async function personalState(db, net, account, prices) {
  const [balances, offers, rings, wallets] = await Promise.all([
    all(db, `SELECT chain,amt FROM hw_balances WHERE acct=?`, account.id),
    all(
      db,
      `SELECT id,give,amt,left,want,min,at FROM hw_offers
       WHERE acct=? AND net=? AND state='open' AND left>0 ORDER BY at DESC`,
      account.id,
      net,
    ),
    all(
      db,
      `SELECT r.* FROM hw_legs l JOIN hw_rings r ON r.id=l.ring
       WHERE l.acct=? AND r.net=? ORDER BY r.t0 DESC, r.rowid DESC LIMIT ${HISTORY}`,
      account.id,
      net,
    ),
    all(db, `SELECT kind,addr FROM hw_wallets WHERE acct=? ORDER BY at`, account.id),
  ]);

  if (offers.length) {
    if (now() - (account.seen || 0) > 30) await markSeen(db, account.id);
    await matchOffers(db, net, account, offers, prices);
  }
  return {
    name: account.name,
    session: !!account.session,
    wallets,
    balances: Object.fromEntries(balances.map((row) => [row.chain, row.amt])),
    offers,
    rings: await withLegs(db, rings, account.id),
  };
}

async function withLegs(db, rings, accountId) {
  if (!rings.length) return [];
  const marks = rings.map(() => '?').join();
  const legs = await all(
    db,
    `SELECT * FROM hw_legs WHERE ring IN (${marks}) ORDER BY i`,
    ...rings.map((ring) => ring.id),
  );
  const views = [];
  for (const ring of rings) {
    ring.legs = legs.filter((leg) => leg.ring === ring.id);
    views.push(viewRing(await advance(db, ring), accountId));
  }
  return views;
}

/** Looks for a ring for each of your open offers, and sets `offer.match` when there is one. */
async function matchOffers(db, net, account, offers, prices) {
  let book = await openOffers(db, net);
  for (const offer of offers) {
    const age = now() - offer.at;
    offer.match = null;
    if (net === 'practice' && age < NOTICE_SECONDS) continue;

    const order = { ...offer, amt: offer.left, acct: account.id };
    let [best] = findRings(order, book, prices, smallestOffer(net));

    const waitedEnough =
      net === 'practice' &&
      age > ANSWER_SECONDS &&
      toUsd(offer.left, offer.give, prices) >= smallestOffer(net) &&
      respectsLimit(order, prices);
    if (!best && waitedEnough) {
      await answerOffer(db, offer, prices);
      bookChanged();
      book = await openOffers(db, net);
      [best] = findRings(order, book, prices, smallestOffer(net));
    }
    if (best) offer.match = { n: best.offers.length + 1, fill: Math.min(1, best.fill) };
  }
}

export const getChains = () =>
  json({
    chains: CHAIN_KEYS.map((key) => ({
      key,
      name: CHAINS[key].name,
      coin: CHAINS[key].coin,
      testnet: CHAINS[key].test ? { id: CHAINS[key].test.id, name: CHAINS[key].test.name } : null,
    })),
  });
