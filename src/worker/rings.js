import { afterFee, STEP_SECONDS } from '../shared/chains.js';
import { bookChanged } from './book.js';
import { all, creditStatement, one, run } from './db.js';
import { check, now } from './http.js';

/**
 * The life of a swap.
 *
 *     locking -> ready -> claiming -> done
 *        |         |
 *        +---------+--> refunding -> refunded
 *        +--> cancelled                (before anyone locked)
 *
 * People lock one after the other, in order. The first person created the secret, so they lock first with the
 * longest deadline and collect first; collecting publishes the secret, which lets everyone else collect.
 *
 * Every transition is a conditional UPDATE (`WHERE state = <expected>`). When two requests race, exactly one of
 * them changes a row and carries out the side effects.
 */

/** Practice only: seconds people have to lock before everyone is refunded. */
export const LOCK_WINDOW = 600;

export const isOver = (ring) => ['done', 'refunded', 'cancelled'].includes(ring.state);

export async function loadRing(db, id) {
  const ring = await one(db, `SELECT * FROM hw_rings WHERE id=?`, id);
  check(ring, 'This swap does not exist.', 404);
  ring.legs = await all(db, `SELECT * FROM hw_legs WHERE ring=? ORDER BY i`, id);
  return ring;
}

/** Moves a ring from one state to another. Resolves to false when someone else moved it first. */
export async function moveRing(db, ring, from, to, fields = {}) {
  const names = Object.keys(fields);
  const changed = await run(
    db,
    `UPDATE hw_rings SET state=?${names.map((name) => `,${name}=?`).join('')} WHERE id=? AND state=?`,
    to,
    ...Object.values(fields),
    ring.id,
    from,
  );
  if (changed) Object.assign(ring, fields, { state: to });
  return changed > 0;
}

/** Same as moveRing, for a single payment. */
export async function moveLeg(db, leg, from, to, fields = {}) {
  const names = Object.keys(fields);
  const changed = await run(
    db,
    `UPDATE hw_legs SET state=?${names.map((name) => `,${name}=?`).join('')} WHERE ring=? AND i=? AND state=?`,
    to,
    ...Object.values(fields),
    leg.ring,
    leg.i,
    from,
  );
  if (changed) Object.assign(leg, fields, { state: to });
  return changed > 0;
}

/** Plans when a bot acts on its leg, in milliseconds. */
export async function scheduleLeg(db, leg, due) {
  leg.due = due;
  await run(db, `UPDATE hw_legs SET due=? WHERE ring=? AND i=?`, due, leg.ring, leg.i);
}

/** Puts the amounts of a failed swap back in the book, except the offer of the person who never locked. */
export async function releaseOffers(db, ring) {
  const missing = ring.legs.find((leg) => leg.state === 'wait');
  for (const leg of ring.legs) {
    if (!leg.offer) continue;
    if (leg === missing && !leg.bot) {
      await run(db, `UPDATE hw_offers SET state='cancelled',left=0 WHERE id=?`, leg.offer);
    } else {
      await run(db, `UPDATE hw_offers SET left=left+? WHERE id=? AND state='open'`, leg.amt, leg.offer);
    }
  }
}

/** Practice only: pays a leg to its receiver, minus the fee. */
export async function payLeg(db, leg) {
  const moved = await moveLeg(db, leg, 'locked', 'claimed');
  if (moved && !leg.to_bot) await creditStatement(db, leg.to_acct, leg.chain, afterFee(leg.amt)).run();
}

async function settle(db, ring, at) {
  bookChanged();
  if (!(await moveRing(db, ring, 'claiming', 'done', { done: at }))) return;
  await run(
    db,
    `INSERT INTO hw_stats VALUES(?,1,?,?)
     ON CONFLICT(net) DO UPDATE SET n=n+1,usd=usd+excluded.usd,secs=secs+excluded.secs`,
    ring.net,
    ring.usd,
    at - ring.t0,
  );
}

/** Applies everything that became due since the last read. Safe to call as often as needed. */
export async function advance(db, ring) {
  if (!isOver(ring)) await (ring.net === 'testnet' ? advanceTestnet(db, ring) : advancePractice(db, ring));
  return ring;
}

/** On testnet the contracts decide. This only keeps the shared view in step with them. */
async function advanceTestnet(db, ring) {
  const time = now();
  const anyLocked = () => ring.legs.some((leg) => leg.state === 'locked');

  if (ring.state === 'locking') {
    const next = ring.legs.findIndex((leg) => leg.state === 'wait');
    if (next < 0) {
      await moveRing(db, ring, 'locking', 'ready');
    } else if (time > ring.t0 + (next + 1) * STEP_SECONDS) {
      const to = anyLocked() ? 'refunding' : 'refunded';
      if (await moveRing(db, ring, 'locking', to, { done: time })) await releaseOffers(db, ring);
    }
  }
  if (ring.state === 'ready' && time >= ring.legs.at(-1).deadline) {
    await moveRing(db, ring, 'ready', 'refunding');
  }
  if (ring.state === 'refunding' && !anyLocked()) {
    await moveRing(db, ring, 'refunding', 'refunded', { done: time });
  }
  if (ring.state === 'claiming' && !anyLocked()) await settle(db, ring, time);
}

/** In practice mode the database plays the role of the contracts, with the same rules. */
async function advancePractice(db, ring) {
  const ms = Date.now();
  const time = now();

  if (ring.state === 'locking') {
    for (const leg of ring.legs) {
      if (leg.state !== 'wait') continue;
      const absent = ring.noshow && leg.i === ring.n - 1;
      if (!leg.bot || absent || !leg.due || ms < leg.due) break;
      const next = ring.legs[leg.i + 1];
      if ((await moveLeg(db, leg, 'wait', 'locked')) && next?.bot) {
        await scheduleLeg(db, next, leg.due + 1100 + Math.floor(Math.random() * 1300));
      }
    }
    if (ring.legs.every((leg) => leg.state === 'locked')) {
      await moveRing(db, ring, 'locking', 'ready', { expire: time + LOCK_WINDOW });
    }
  }

  const late = ['locking', 'ready'].includes(ring.state) && time > ring.expire;
  if (late && (await moveRing(db, ring, ring.state, 'refunded', { done: time }))) {
    await releaseOffers(db, ring);
    for (const leg of ring.legs) {
      if (leg.state !== 'locked') continue;
      const moved = await moveLeg(db, leg, 'locked', 'refunded');
      if (moved && !leg.bot) await creditStatement(db, leg.acct, leg.chain, leg.amt).run();
    }
  }

  if (ring.state === 'claiming') {
    for (let i = ring.n - 2; i >= 0; i--) {
      const leg = ring.legs[i];
      if (leg.state !== 'locked') continue;
      if (ms < leg.due) break;
      await payLeg(db, leg);
    }
    if (ring.legs.every((leg) => leg.state === 'claimed')) await settle(db, ring, time);
  }
}

/** What clients see. The secret stays out until someone has collected with it. */
export function viewRing(ring, accountId) {
  return {
    id: ring.id,
    net: ring.net,
    state: ring.state,
    hash: ring.hash,
    secret: ['claiming', 'done'].includes(ring.state) ? ring.secret : null,
    n: ring.n,
    usd: ring.usd,
    t0: ring.t0,
    expire: ring.expire,
    done: ring.done,
    noshow: !!ring.noshow,
    you: accountId ? ring.legs.findIndex((leg) => leg.acct === accountId) : -1,
    legs: ring.legs.map((leg) => ({
      i: leg.i,
      chain: leg.chain,
      amt: leg.amt,
      name: leg.name,
      to: leg.to_name,
      addr: leg.addr,
      to_addr: leg.to_addr,
      bot: leg.bot,
      state: leg.state,
      deadline: leg.deadline,
      lock_id: leg.lock_id,
      lock_tx: leg.lock_tx,
      end_tx: leg.end_tx,
    })),
  };
}
