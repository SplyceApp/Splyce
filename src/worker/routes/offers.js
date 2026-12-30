import { afterFee } from '../../shared/chains.js';
import { randomHex } from '../../shared/bytes.js';
import { markSeen, requireAccount } from '../auth.js';
import { bookChanged, openOffers, publicState, smallestOffer } from '../book.js';
import { one, run } from '../db.js';
import { check, json, now } from '../http.js';
import { describeRing, findRings } from '../matching.js';
import { readOrder } from '../orders.js';
import { fromUsd, getPrices, toUsd } from '../prices.js';

const MAX_OPEN_OFFERS = 8;

/** Every ring that would close this swap, best first. Changes nothing. */
export async function quote({ db, net, account, input }) {
  const { p: prices } = await getPrices(db);
  const order = await readOrder(db, input, { net, prices, account });
  if (net === 'practice') await publicState(db, net, prices); // makes sure the bots have stocked the book

  const rings = findRings(order, await openOffers(db, net), prices, smallestOffer(net));
  const usd = toUsd(order.amt, order.give, prices);
  return json({
    usd,
    rings: rings.map((ring) => describeRing(order, ring, prices)),
    market: afterFee(fromUsd(usd, order.want, prices)),
  });
}

export async function postOffer({ db, net, account, input }) {
  requireAccount(account);
  const { p: prices } = await getPrices(db);
  const order = await readOrder(db, input, { net, prices, account, commit: true });
  const { n } = await one(
    db,
    `SELECT COUNT(*) n FROM hw_offers WHERE acct=? AND state='open' AND left>0`,
    account.id,
  );
  check(n < MAX_OPEN_OFFERS, `You have ${MAX_OPEN_OFFERS} open offers. Cancel one to post another.`);

  const id = randomHex(6);
  await run(
    db,
    `INSERT INTO hw_offers(id,net,acct,name,addr,give,amt,left,want,min,bot,state,at)
     VALUES(?,?,?,?,?,?,?,?,?,?,0,'open',?)`,
    id,
    net,
    account.id,
    account.name,
    order.addr,
    order.give,
    order.amt,
    order.amt,
    order.want,
    order.min,
    now(),
  );
  await markSeen(db, account.id);
  bookChanged();
  return json({ id });
}

export async function postOfferCancel({ db, account, input }) {
  requireAccount(account);
  const cancelled = await run(
    db,
    `UPDATE hw_offers SET state='cancelled',left=0 WHERE id=? AND acct=? AND state='open'`,
    String(input.id),
    account.id,
  );
  check(cancelled, 'That offer is already closed.', 409);
  bookChanged();
  return json({ ok: true });
}
