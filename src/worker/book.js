import { all, one, readMeta } from './db.js';
import { now } from './http.js';
import { contractsByChain } from './evm.js';
import { stockBook } from './bots.js';

/** The public side of Splyce: open offers, latest swaps, totals. */

/** An offer stays live while its owner was seen in the last two minutes. */
const ONLINE_SECONDS = 120;
const CACHE_MS = 3000;

/** Smallest offer worth matching, in dollars. */
export const smallestOffer = (net) => (net === 'practice' ? 20 : 0.05);

export const openOffers = (db, net, limit = 400) =>
  all(
    db,
    `SELECT o.id,o.acct,o.name,o.addr,o.give,o.left,o.want,o.min,o.bot,o.at
     FROM hw_offers o LEFT JOIN hw_accounts a ON a.id=o.acct
     WHERE o.net=? AND o.state='open' AND o.left>0 AND (o.bot=1 OR a.seen>?)
     ORDER BY o.at DESC LIMIT ?`,
    net,
    now() - ONLINE_SECONDS,
    limit,
  );

let cache = {};

/** Forgets the cached state. Called after every write that changes what the public sees. */
export const bookChanged = () => {
  cache = {};
};

export async function publicState(db, net, prices) {
  const hit = cache[net];
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.state;
  if (net === 'practice') await stockBook(db, prices);

  const [offers, feed, stat, contracts, site] = await Promise.all([
    openOffers(db, net, 200),
    all(
      db,
      `SELECT id,hash,n,usd,t0,done,(SELECT group_concat(chain) FROM hw_legs WHERE ring=hw_rings.id) chains
       FROM hw_rings WHERE net=? AND state='done' ORDER BY done DESC LIMIT 6`,
      net,
    ),
    one(db, `SELECT n,usd,secs FROM hw_stats WHERE net=?`, net),
    contractsByChain(db),
    readMeta(db, 'site'),
  ]);
  for (const swap of feed) swap.chains = swap.chains.split(',');

  const state = {
    offers,
    feed,
    stat: stat ? { n: stat.n, usd: stat.usd, secs: stat.secs / stat.n } : { n: 0, usd: 0, secs: 0 },
    contracts,
    site: site || {},
  };
  cache[net] = { at: Date.now(), state };
  return state;
}
