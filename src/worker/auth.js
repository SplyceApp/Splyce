import { START_BALANCES, MICRO } from '../shared/chains.js';
import { fromHex, randomHex, sha256Hex } from '../shared/bytes.js';
import { creditStatement, one, run } from './db.js';
import { check, now } from './http.js';

/**
 * Accounts have no password. A client holds a random 24-byte token and the database holds only its SHA-256, so
 * reading the database is not enough to act for anyone.
 *
 * There are two kinds of tokens: the one an account was created with, whose hash starts with the account id, and
 * sessions opened by signing a message with a linked wallet, which expire.
 */
const SESSION_SECONDS = 30 * 24 * 3600;
const TOKEN = /^[0-9a-f]{48}$/;

const accountIdOf = (hash) => hash.slice(0, 24);

/**
 * Finds who is calling.
 *
 * @returns {Promise<{id: string, name: string, seen: number, session: string | null} | null>}
 */
export async function identify(db, request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!TOKEN.test(token)) return null;
  const hash = await sha256Hex(fromHex(token));
  return one(
    db,
    `SELECT a.id,a.name,a.seen,NULL AS session FROM hw_accounts a WHERE a.id=?
     UNION ALL
     SELECT a.id,a.name,a.seen,s.id FROM hw_sessions s JOIN hw_accounts a ON a.id=s.acct WHERE s.id=? AND s.expires>?
     LIMIT 1`,
    accountIdOf(hash),
    hash,
    now(),
  );
}

export function requireAccount(account) {
  check(account, 'Create an account first with POST /api/account.', 401);
  return account;
}

/** Creates a practice account with its starting balances. */
export async function createAccount(db) {
  const token = randomHex(24);
  const id = accountIdOf(await sha256Hex(fromHex(token)));
  const name = `Trader ${id.slice(0, 4).toUpperCase()}`;
  await db.batch([
    db.prepare(`INSERT INTO hw_accounts(id,name,at,seen) VALUES(?,?,?,?)`).bind(id, name, now(), now()),
    ...Object.entries(START_BALANCES).map(([chain, coins]) =>
      creditStatement(db, id, chain, Math.round(coins * MICRO)),
    ),
  ]);
  return { id, name, token };
}

export async function openSession(db, accountId) {
  const token = randomHex(24);
  await run(
    db,
    `INSERT INTO hw_sessions(id,acct,expires) VALUES(?,?,?)`,
    await sha256Hex(fromHex(token)),
    accountId,
    now() + SESSION_SECONDS,
  );
  return token;
}

export const closeSession = (db, sessionId) =>
  run(db, `DELETE FROM hw_sessions WHERE id=? OR expires<?`, sessionId, now());

/** Offers stay in the book while their owner keeps coming back. */
export const markSeen = (db, accountId) =>
  run(db, `UPDATE hw_accounts SET seen=? WHERE id=?`, now(), accountId);
