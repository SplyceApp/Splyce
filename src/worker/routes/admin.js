import { CHAINS, TESTNET_KEYS } from '../../shared/chains.js';
import { bookChanged } from '../book.js';
import { readMeta, run, writeMeta } from '../db.js';
import { contractsByChain, LOCK, rpc } from '../evm.js';
import { check, json, now } from '../http.js';

/** Owner settings: links, token address and deployed contracts. Protected by the ADMIN_KEY secret. */

async function sameText(a, b) {
  // comparing digests keeps the time independent of where the two strings differ
  const digest = async (text) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
}

async function requireAdmin({ env, request }) {
  check(env.ADMIN_KEY, 'Add a secret named ADMIN_KEY in the Worker settings first.', 403);
  const key = request.headers.get('x-admin-key') || '';
  check(await sameText(key, env.ADMIN_KEY), 'Wrong admin key.', 403);
}

export async function postAdminLoad(context) {
  await requireAdmin(context);
  const { db } = context;
  return json({
    contracts: await contractsByChain(db),
    site: (await readMeta(db, 'site')) || {},
    chains: Object.fromEntries(
      TESTNET_KEYS.map((key) => [key, { ...CHAINS[key].test, coin: CHAINS[key].coin }]),
    ),
    code: LOCK.creationCode,
  });
}

const text = (value, limit) =>
  String(value || '')
    .trim()
    .slice(0, limit);

function link(value) {
  const url = text(value, 300);
  check(!url || /^https:\/\//.test(url), 'Links must start with https://');
  return url;
}

export async function postAdminSite(context) {
  await requireAdmin(context);
  const { db, input } = context;
  const github = link(input.github);
  check(
    !github || /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(github),
    'Paste the link of a GitHub repository.',
  );
  await writeMeta(db, 'site', {
    ca: text(input.ca, 100),
    token_chain: text(input.token_chain, 40),
    buy: link(input.buy),
    x: link(input.x),
    tg: link(input.tg),
    github: github.replace(/\/$/, ''),
  });
  bookChanged();
  return json({ ok: true });
}

/** Registers a contract, but only if the code at that address is byte for byte the published lock. */
export async function postAdminContract(context) {
  await requireAdmin(context);
  const { db, env, input } = context;
  check(CHAINS[input.chain]?.test && /^0x[0-9a-f]{40}$/i.test(input.addr || ''), 'Unknown chain or address.');
  const code = await rpc(env, input.chain, 'eth_getCode', [input.addr, 'latest']);
  check(
    code === LOCK.runtimeCode,
    'The code at this address is not the Splyce lock. Wait a few seconds and try again.',
  );
  await run(
    db,
    `INSERT INTO hw_contracts(chain,addr,tx,at) VALUES(?,?,?,?)
     ON CONFLICT(chain) DO UPDATE SET addr=excluded.addr,tx=excluded.tx,at=excluded.at`,
    input.chain,
    input.addr.toLowerCase(),
    String(input.tx || ''),
    now(),
  );
  bookChanged();
  return json({ ok: true });
}
