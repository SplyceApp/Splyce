import { identify } from './auth.js';
import { prepareDatabase } from './db.js';
import { check, HttpError, json } from './http.js';
import { getChains, getState, postAccount, postSessionEnd } from './routes/account.js';
import { postAdminContract, postAdminLoad, postAdminSite } from './routes/admin.js';
import { postOffer, postOfferCancel, quote } from './routes/offers.js';
import { getRing, postCancel, postCollect, postLock, postRing, postSync } from './routes/rings.js';
import { getWalletBalances, postChallenge, postVerify } from './routes/wallet.js';

const MAX_BODY = 20_000;

const ROUTES = {
  'GET chains': getChains,
  'GET state': getState,
  'GET quote': quote,
  'POST quote': quote,
  'POST account': postAccount,
  'POST session/end': postSessionEnd,
  'POST offer': postOffer,
  'POST offer/cancel': postOfferCancel,
  'POST ring': postRing,
  'POST ring/lock': postLock,
  'POST ring/cancel': postCancel,
  'POST ring/collect': postCollect,
  'POST ring/sync': postSync,
  'POST wallet/challenge': postChallenge,
  'POST wallet/verify': postVerify,
  'GET wallet/balances': getWalletBalances,
  'POST admin/load': postAdminLoad,
  'POST admin/site': postAdminSite,
  'POST admin/contract': postAdminContract,
};

async function readInput(request, url) {
  if (request.method !== 'POST') return Object.fromEntries(url.searchParams);
  const body = await request.text();
  check(body.length < MAX_BODY, 'Request too large.', 413);
  try {
    const input = JSON.parse(body || '{}');
    if (input && typeof input === 'object' && !Array.isArray(input)) return input;
  } catch {
    // answered below
  }
  throw new HttpError('The request body is not valid JSON.');
}

function findRoute(method, path) {
  const ring = method === 'GET' && path.match(/^ring\/([0-9a-f]{8,64})$/);
  if (ring) return { handler: getRing, id: ring[1] };
  const name = `${method} ${path}`;
  return Object.hasOwn(ROUTES, name) ? { handler: ROUTES[name] } : null;
}

async function answer(request, env, url) {
  const route = findRoute(request.method, url.pathname.slice('/api/'.length));
  check(route, 'No such endpoint.', 404);
  const db = env.DB;
  await prepareDatabase(db);
  const input = await readInput(request, url);
  return route.handler({
    db,
    env,
    request,
    url,
    input,
    id: route.id,
    net: input.net === 'testnet' ? 'testnet' : 'practice',
    account: await identify(db, request),
  });
}

export async function handleApi(request, env, url) {
  if (!env.DB) {
    const error = 'The database is not connected. Add a D1 binding named DB in the Worker settings.';
    return json({ error, setup: true }, 503);
  }
  try {
    return await answer(request, env, url);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error?.stack || error);
    return json({ error: 'Something failed on our side. Try again.' }, 500);
  }
}
