import { CHAINS, STEP_SECONDS } from '../../shared/chains.js';
import { fromHex, randomHex, sha256Hex } from '../../shared/bytes.js';
import { requireAccount } from '../auth.js';
import { bookChanged, openOffers } from '../book.js';
import { one, run } from '../db.js';
import { contractsByChain, lockState, LOCK_STATE, readClaim, readLock } from '../evm.js';
import { check, HttpError, json, now } from '../http.js';
import { describeRing, formsRing } from '../matching.js';
import { readOrder } from '../orders.js';
import { getPrices, toUsd } from '../prices.js';
import {
  advance,
  loadRing,
  LOCK_WINDOW,
  moveLeg,
  moveRing,
  payLeg,
  scheduleLeg,
  viewRing,
} from '../rings.js';

const TAKEN = 'An offer in this ring was just taken. Here is a new quote.';
/** Practice only: seconds given to another person to lock, and to the bots of a no-show test. */
const PERSON_WINDOW = 120;
const NO_SHOW_WINDOW = 14;

const HASH = /^[0-9a-f]{64}$/;
const RING_KEY = /^[0-9a-f]{12}(\.[0-9a-f]{12}){0,2}$/;

/** Starts a swap: reserves the offers and freezes who pays what to whom, and until when. */
export async function postRing({ db, net, account, input }) {
  requireAccount(account);
  check(HASH.test(input.hash || ''), 'Send a SHA-256 hash of your secret (64 hex characters).');
  const reused = await one(db, `SELECT id FROM hw_rings WHERE hash=?`, input.hash);
  check(!reused, 'This hash was already used. Generate a new secret.');
  check(RING_KEY.test(input.key || ''), 'Pick a ring from a fresh quote.');

  const { p: prices } = await getPrices(db);
  const order = await readOrder(db, input, { net, prices, account, commit: true });
  const book = await openOffers(db, net);
  const offers = input.key.split('.').map((id) => book.find((offer) => offer.id === id));
  check(offers.every(Boolean), TAKEN, 409);

  const people = [order, ...offers];
  check(formsRing(people, prices), 'These offers no longer form a ring. Here is a new quote.', 409);

  const usd = Math.min(...people.map((person) => toUsd(person.left ?? person.amt, person.give, prices)));
  const fill = usd / toUsd(order.amt, order.give, prices);
  const { legs } = describeRing(order, { offers, usd, fill }, prices);
  check(
    legs.every((leg) => leg.amt > 0),
    'The amount is too small for this ring.',
  );

  const ownOffer = input.offer
    ? await one(
        db,
        `SELECT id FROM hw_offers WHERE id=? AND acct=? AND state='open'`,
        String(input.offer),
        account.id,
      )
    : null;
  const id = randomHex(16);
  const start = now();
  const n = people.length;
  const nameOf = (i) => (i ? people[i].name : account.name);
  const reserve = (offerId, amount) =>
    db.prepare(`UPDATE hw_offers SET left=left-? WHERE id=?`).bind(amount, offerId);

  try {
    // one transaction: if any offer runs short, its CHECK(left>=0) cancels everything
    await db.batch([
      ...offers.map((offer, k) => reserve(offer.id, legs[k + 1].amt)),
      ...(ownOffer ? [reserve(ownOffer.id, legs[0].amt)] : []),
      db
        .prepare(
          `INSERT INTO hw_rings(id,net,hash,state,n,usd,t0,expire,noshow,offer) VALUES(?,?,?,'locking',?,?,?,?,?,?)`,
        )
        .bind(
          id,
          net,
          input.hash,
          n,
          usd,
          start,
          start + LOCK_WINDOW,
          net === 'practice' && input.noshow ? 1 : 0,
          ownOffer?.id || null,
        ),
      ...people.map((person, i) => {
        const next = (i + 1) % n;
        return db
          .prepare(
            `INSERT INTO hw_legs(ring,i,chain,amt,acct,name,addr,to_acct,to_name,to_addr,offer,bot,to_bot,state,deadline)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'wait',?)`,
          )
          .bind(
            id,
            i,
            person.give,
            legs[i].amt,
            person.acct,
            nameOf(i),
            person.addr || null,
            people[next].acct,
            nameOf(next),
            people[next].addr || null,
            i ? person.id : ownOffer?.id || null,
            person.bot || 0,
            people[next].bot || 0,
            start + (2 * n - i) * STEP_SECONDS,
          );
      }),
    ]);
  } catch (error) {
    if (/CHECK/i.test(String(error))) throw new HttpError(TAKEN, 409);
    throw error;
  }
  bookChanged();
  return json(viewRing(await loadRing(db, id), account.id));
}

export async function getRing({ db, account, id }) {
  return json(viewRing(await advance(db, await loadRing(db, id)), account?.id));
}

/** Loads a swap for an action by one of its members. */
async function ownRing({ db, account, input }) {
  requireAccount(account);
  const ring = await advance(db, await loadRing(db, String(input.ring)));
  const leg = ring.legs.find((x) => x.acct === account.id);
  check(leg, 'You are not part of this swap.', 403);
  return { ring, leg };
}

export async function postLock(context) {
  const { db, env, account, input } = context;
  const { ring, leg } = await ownRing(context);
  check(ring.state === 'locking', 'This swap is no longer waiting for locks.', 409);
  check(leg.state === 'wait', 'Your coins are already locked.', 409);
  check(
    ring.legs.slice(0, leg.i).every((x) => x.state === 'locked'),
    'Wait for the person before you to lock first.',
    409,
  );

  if (ring.net === 'practice') {
    await lockPractice(db, ring, leg);
  } else {
    check(/^0x[0-9a-f]{64}$/i.test(input.tx || ''), 'Send the transaction hash of your lock.');
    const contracts = await contractsByChain(db);
    const lock = await readLock(env, contracts[leg.chain], ring, leg, input.tx);
    if (!lock) return json({ pending: true });
    await moveLeg(db, leg, 'wait', 'locked', {
      lock_id: lock.lockId,
      lock_tx: input.tx.toLowerCase(),
      due: lock.block,
    });
  }
  return json(viewRing(await advance(db, ring), account.id));
}

async function lockPractice(db, ring, leg) {
  check(await moveLeg(db, leg, 'wait', 'locked'), 'Your coins are already locked.', 409);
  try {
    const paid = await run(
      db,
      `UPDATE hw_balances SET amt=amt-? WHERE acct=? AND chain=?`,
      leg.amt,
      leg.acct,
      leg.chain,
    );
    if (!paid) throw new Error('No balance.');
  } catch {
    await moveLeg(db, leg, 'locked', 'wait');
    const { coin, name } = CHAINS[leg.chain];
    throw new HttpError(`You do not have enough ${coin} on ${name}.`);
  }

  const next = ring.legs[leg.i + 1];
  if (next?.bot) await scheduleLeg(db, next, Date.now() + 1200);
  const waitsForPerson = ring.legs.some((x) => x.i > leg.i && !x.bot);
  if (ring.noshow || waitsForPerson) {
    ring.expire = now() + (ring.noshow ? NO_SHOW_WINDOW : PERSON_WINDOW);
    await run(db, `UPDATE hw_rings SET expire=? WHERE id=?`, ring.expire, ring.id);
  }
}

/** Only possible before anyone locked. */
export async function postCancel(context) {
  const { db, account } = context;
  const { ring, leg } = await ownRing(context);
  check(
    leg.i === 0 && ring.state === 'locking' && ring.legs.every((x) => x.state === 'wait'),
    'This swap already started, so it can no longer be cancelled.',
    409,
  );
  if (await moveRing(db, ring, 'locking', 'cancelled', { done: now() })) {
    for (const x of ring.legs) {
      if (!x.offer) continue;
      await run(db, `UPDATE hw_offers SET left=left+? WHERE id=? AND state='open'`, x.amt, x.offer);
    }
  }
  bookChanged();
  return json(viewRing(ring, account.id));
}

/** Practice only: the first person publishes the secret, and every payment opens in turn. */
export async function postCollect(context) {
  const { db, account, input } = context;
  const { ring, leg } = await ownRing(context);
  check(ring.net === 'practice', 'On testnet, collect with your wallet.', 409);
  check(ring.state === 'ready' && leg.i === 0, 'This swap is not ready to collect.', 409);
  check(
    HASH.test(input.secret || '') && (await sha256Hex(fromHex(input.secret))) === ring.hash,
    'The secret does not match the hash of this swap.',
  );
  check(await moveRing(db, ring, 'ready', 'claiming', { secret: input.secret }), 'Already collected.', 409);
  await payLeg(db, ring.legs.at(-1));
  for (let i = ring.n - 2; i >= 0; i--) {
    await scheduleLeg(db, ring.legs[i], Date.now() + (ring.n - 1 - i) * 900);
  }
  return json(viewRing(ring, account.id));
}

/** Testnet only: reads every open lock of a swap from its own chain. */
export async function postSync(context) {
  const { db, env, account } = context;
  const { ring } = await ownRing(context);
  if (ring.net === 'testnet') {
    const contracts = await contractsByChain(db);
    const locked = ring.legs.filter((leg) => leg.state === 'locked');
    await Promise.all(locked.map((leg) => syncLeg(db, env, contracts[leg.chain], ring, leg)));
  }
  return json(viewRing(await advance(db, ring), account.id));
}

async function syncLeg(db, env, contract, ring, leg) {
  const state = await lockState(env, contract, leg);
  if (state === LOCK_STATE.refunded) await moveLeg(db, leg, 'locked', 'refunded');
  if (state !== LOCK_STATE.claimed) return;
  const claim = await readClaim(env, contract, leg);
  if (!claim) return;
  await moveLeg(db, leg, 'locked', 'claimed', { end_tx: claim.tx });
  if (!ring.secret) await moveRing(db, ring, ring.state, 'claiming', { secret: claim.secret });
}
