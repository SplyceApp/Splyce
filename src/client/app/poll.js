import { call } from '../api.js';
import { emit, isPractice, S, view } from '../store.js';

/** Keeps the page in step with the server. The rhythm follows what the visitor is waiting for. */

const EVERY_MS = { waiting: 2500, offers: 5000, idle: 9000 };

let timer;

function delay() {
  if (S.waiting && !S.ring) return EVERY_MS.waiting;
  return S.server?.me?.offers.length ? EVERY_MS.offers : EVERY_MS.idle;
}

export async function refresh() {
  clearTimeout(timer);
  const net = isPractice() ? 'practice' : 'testnet';
  const fresh = S.server && S.serverNet === net;
  // the home page reads once; a hidden tab only stays awake for its open offers
  if (view() === 'home' && fresh) return emit('server');
  if (document.hidden && !S.server?.me?.offers.length) return;
  try {
    const server = await call(`state?net=${net}`);
    if ((isPractice() ? 'practice' : 'testnet') !== net) return;
    Object.assign(S, { server, serverNet: net, setup: '' });
    emit('server');
  } catch (error) {
    if (!S.server) emit('offline', error);
  }
  if (view() === 'app') timer = setTimeout(refresh, delay());
}
