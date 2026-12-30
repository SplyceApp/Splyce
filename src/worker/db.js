/**
 * Database schema and query helpers (Cloudflare D1).
 *
 * Tables are created on the first request, so there is no migration step to run. The hw_ prefix comes from the
 * first name of the project; it stays so that databases created by earlier versions keep working.
 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hw_accounts(id TEXT PRIMARY KEY, name TEXT, at INTEGER, seen INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_balances(acct TEXT, chain TEXT, amt INTEGER NOT NULL CHECK(amt>=0), PRIMARY KEY(acct,chain))`,
  `CREATE TABLE IF NOT EXISTS hw_offers(id TEXT PRIMARY KEY, net TEXT, acct TEXT, name TEXT, addr TEXT, give TEXT, amt INTEGER, left INTEGER NOT NULL CHECK(left>=0), want TEXT, min REAL, bot INTEGER, state TEXT, at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS hw_offers_open ON hw_offers(net,state,at)`,
  `CREATE INDEX IF NOT EXISTS hw_offers_acct ON hw_offers(acct,state)`,
  `CREATE TABLE IF NOT EXISTS hw_rings(id TEXT PRIMARY KEY, net TEXT, hash TEXT, secret TEXT, state TEXT, n INTEGER, usd REAL, t0 INTEGER, expire INTEGER, noshow INTEGER, done INTEGER, offer TEXT)`,
  `CREATE INDEX IF NOT EXISTS hw_rings_done ON hw_rings(net,state,done)`,
  `CREATE TABLE IF NOT EXISTS hw_legs(ring TEXT, i INTEGER, chain TEXT, amt INTEGER, acct TEXT, name TEXT, addr TEXT, to_acct TEXT, to_name TEXT, to_addr TEXT, offer TEXT, bot INTEGER, to_bot INTEGER, state TEXT, due INTEGER, deadline INTEGER, lock_id TEXT, lock_tx TEXT, end_tx TEXT, PRIMARY KEY(ring,i))`,
  `CREATE INDEX IF NOT EXISTS hw_legs_acct ON hw_legs(acct)`,
  `CREATE TABLE IF NOT EXISTS hw_contracts(chain TEXT PRIMARY KEY, addr TEXT, tx TEXT, at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_stats(net TEXT PRIMARY KEY, n INTEGER, usd REAL, secs INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_meta(k TEXT PRIMARY KEY, v TEXT)`,
  // wallet sign-in
  `CREATE TABLE IF NOT EXISTS hw_wallets(addr TEXT PRIMARY KEY, kind TEXT, acct TEXT, at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS hw_wallets_acct ON hw_wallets(acct)`,
  `CREATE TABLE IF NOT EXISTS hw_challenges(nonce TEXT PRIMARY KEY, kind TEXT, addr TEXT, message TEXT, expires INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_sessions(id TEXT PRIMARY KEY, acct TEXT, expires INTEGER)`,
];

let ready;

/** Creates missing tables, once per Worker instance. */
export function prepareDatabase(db) {
  ready ||= db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

export const all = async (db, sql, ...args) =>
  (
    await db
      .prepare(sql)
      .bind(...args)
      .all()
  ).results;

export const one = (db, sql, ...args) =>
  db
    .prepare(sql)
    .bind(...args)
    .first();

/** Runs a write and returns the number of rows it changed. */
export const run = async (db, sql, ...args) =>
  (
    await db
      .prepare(sql)
      .bind(...args)
      .run()
  ).meta.changes;

export async function readMeta(db, key) {
  const row = await one(db, `SELECT v FROM hw_meta WHERE k=?`, key);
  return row ? JSON.parse(row.v) : null;
}

export const writeMeta = (db, key, value) =>
  run(
    db,
    `INSERT INTO hw_meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`,
    key,
    JSON.stringify(value),
  );

/** A statement that adds practice coins to a balance. */
export const creditStatement = (db, account, chain, micro) =>
  db
    .prepare(
      `INSERT INTO hw_balances(acct,chain,amt) VALUES(?,?,?) ON CONFLICT(acct,chain) DO UPDATE SET amt=amt+excluded.amt`,
    )
    .bind(account, chain, micro);
