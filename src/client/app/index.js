import { $, esc, refreshCounters, toast, toTop } from '../dom.js';
import { dollars, duration } from '../format.js';
import { takeOff } from '../render/flight.js';
import { wake } from '../render/stage.js';
import { emit, isOver, isPractice, on, S, storage, swapInProgress, view } from '../store.js';
import { drawWalletButton, drawWalletDialog, openWalletDialog } from '../wallet/dialog.js';
import { refreshWalletBalances } from '../wallet/connect.js';
import { drawActivity } from './activity.js';
import { drawBalances } from './balances.js';
import { drawBook, setupBook } from './book.js';
import { drawCompose, fitOrderToNetwork, paintCompose, requestQuote, setOrder } from './compose.js';
import { landClosed, setupFigure } from './figure.js';
import { setupPalette } from './palette.js';
import { refresh } from './poll.js';
import { drawSwap, followSwap, leaveSwap, resumeSwap, stopFollowing } from './swap.js';
import { drawWaiting, stopWaiting, watchOffer } from './waiting.js';

/** The app: its pages, its menu, and the reactions to everything the other modules announce. */

const PAGES = {
  swap: { title: 'Swap', path: 'M3 6h11m0 0-3-3m3 3-3 3M15 12H4m0 0 3-3m-3 3 3 3' },
  book: { title: 'Order book', path: 'M3 4h12M3 9h8M3 14h5' },
  activity: { title: 'Activity', path: 'M2 9h3l2-5 4 10 2-5h3' },
  balances: { title: 'Balances', path: 'M3 5h12v9H3zM6 9h6' },
};
const pageTitle = (page) => (page === 'balances' && S.net === 'testnet' ? 'Contracts' : PAGES[page].title);
const LAST_WALLET_READ_MS = 20_000;

let walletReadAt = 0;
/** What the card looks like while the first answer is on its way. */
let skeleton = '';
/** False until the app has chosen what to show for the current network and account. */
let begun = false;

/* ---------- drawing ---------- */

/** The card on the left shows the swap in progress, else the offer you follow, else the ticket. */
function drawCard() {
  if (S.ring) drawSwap();
  else if (S.waiting) drawWaiting();
  else if ($('act')) paintCompose();
  else {
    drawCompose();
    requestQuote(0);
  }
}

function drawMenu() {
  const counts = { book: S.server?.offers.length, activity: S.server?.me?.rings.length };
  $('nav').innerHTML = Object.entries(PAGES)
    .map(
      ([page, { path }]) =>
        `<button data-p="${page}"${S.page === page ? ' aria-current="page"' : ''}><svg viewBox="0 0 18 18"><path d="${path}"/></svg>${pageTitle(page)}<em>${counts[page] || ''}</em></button>`,
    )
    .join('');
  for (const button of $('nav').children) button.onclick = () => openPage(button.dataset.p);
}

function drawTotals() {
  const { stat } = S.server;
  $('stat-h').textContent = isPractice() ? 'Settled in practice' : 'Settled on testnet';
  $('s-n').textContent = stat.n.toLocaleString('en-US');
  $('s-usd').textContent = dollars(Math.round(stat.usd));
  $('s-t').textContent = stat.n ? duration(stat.secs) : '–';
}

function drawServer() {
  drawMenu();
  drawTotals();
  drawBook();
  drawActivity();
  drawBalances();
}

function applyTheme() {
  document.body.className = view() === 'app' && S.light ? 'lt' : 'dk';
  $('theme').textContent = S.light ? 'Dark theme' : 'Light theme';
  wake();
}

/* ---------- moving around ---------- */

export function openPage(page) {
  S.page = page;
  $('pg-t').textContent = pageTitle(page);
  for (const id of Object.keys(PAGES)) $(`p-${id}`).hidden = id !== page;
  drawMenu();
  toTop();
  wake();
}

/** A swap in progress must be finished before the card can show anything else. */
function blocked() {
  if (!swapInProgress()) return false;
  toast('Finish the swap in progress first.');
  return true;
}

/** Puts an order in the ticket, from anywhere in the site. */
function writeOrder({ sameValue, ...order }) {
  if (blocked()) return;
  if (S.ring) leaveSwap();
  stopWaiting();
  setOrder(order, { sameValue });
  openPage('swap');
}

/** Shows an existing swap in place of whatever is on the card. */
function openSwap(ring) {
  stopFollowing();
  followSwap(ring);
  openPage('swap');
}

async function followOffer(id) {
  if (blocked()) return;
  if (S.ring) leaveSwap();
  openPage('swap');
  await watchOffer(id);
  drawCard();
}

/** Opens the swap by itself when someone started one with your offer, or when your coins are ready. */
function openYourSwap() {
  if (S.ring || S.busy) return;
  const ring = S.server.me?.rings.find((candidate) => {
    const { legs, you, n, state, net } = candidate;
    const yourOffer = S.waiting && you > 0 && !isOver(candidate);
    const yourLock = state === 'locking' && you > 0 && legs.findIndex((leg) => leg.state === 'wait') === you;
    const yourCoins = net === 'testnet' && state === 'claiming' && legs[(you + n - 1) % n].state === 'locked';
    return yourOffer || yourLock || yourCoins;
  });
  if (!ring) return;
  stopWaiting();
  openSwap(ring);
  toast('Someone took your offer.');
}

/** First answer of the server on a network: comes back to the swap or the offer that was open. */
async function begin() {
  fitOrderToNetwork();
  if (await resumeSwap()) return;
  const offer = storage.get('waiting', null);
  if (offer && S.server.me?.offers.some(({ id }) => id === offer)) S.waiting = offer;
  drawCard();
}

/** Forgets what belonged to a network or an account, and starts again. */
function reset(changes = {}) {
  stopFollowing();
  begun = false;
  $('card').innerHTML = skeleton;
  $('side').innerHTML = '';
  Object.assign(S, {
    ring: null,
    waiting: null,
    server: null,
    serverNet: '',
    quote: null,
    offer: null,
    prefer: null,
    ...changes,
  });
  refresh();
}

function switchNetwork(net) {
  if (S.net === net) return;
  storage.set('net', net);
  reset({ net, noshow: false, give: 'btc', want: 'sol', amt: '0.05', least: '' });
  drawNetworks();
  openPage(S.page);
}

function drawNetworks() {
  for (const button of $('nets').children) {
    button.setAttribute('aria-pressed', button.dataset.net === S.net);
  }
}

/** Everything the app does when it comes on screen. */
export function enterApp({ animate }) {
  applyTheme();
  drawMenu();
  drawWalletButton();
  if (animate) {
    landClosed();
    takeOff();
  }
  if (S.serverNet && S.serverNet !== S.net) Object.assign(S, { server: null, serverNet: '' });
  else if (S.server && !S.ring && !S.waiting) drawCard();
  refresh();
}

export const leaveApp = applyTheme;

export function setupApp() {
  setupFigure();
  setupBook();
  setupPalette();
  drawNetworks();
  openPage('swap');

  for (const button of $('nets').children) button.onclick = () => switchNetwork(button.dataset.net);
  $('who').onclick = openWalletDialog;
  $('theme').onclick = () => {
    S.light = !S.light;
    storage.set('light7', S.light);
    applyTheme();
  };
  setInterval(refreshCounters, 500);
  skeleton = $('card').innerHTML;

  on('server', () => {
    if (view() !== 'app') return;
    drawServer();
    drawWalletDialog();
    if (!begun) {
      begun = true;
      begin();
    } else {
      openYourSwap();
      if (S.waiting && !S.ring) drawWaiting();
    }
    if (S.net === 'testnet' && Date.now() - walletReadAt > LAST_WALLET_READ_MS) {
      walletReadAt = Date.now();
      refreshWalletBalances();
    }
  });
  on('offline', (error) => {
    $('card').innerHTML =
      `<div class="wh"><b>Swap</b></div><div class="run bd"><h2>${S.setup ? 'One step left' : 'Splyce is not answering'}</h2><p>${esc(error.message)}</p></div>`;
  });
  on('card', drawCard);
  on('refresh', refresh);
  on('order', writeOrder);
  on('open', openSwap);
  on('watch', followOffer);
  on('page', openPage);
  on('net', switchNetwork);
  on('account', () => reset());
  on('quote', () => {
    if (view() === 'app' && !S.ring && !S.waiting) requestQuote(0);
  });
  on('wallet', () => {
    drawWalletButton();
    drawWalletDialog();
    if (!S.ring && !S.waiting && $('act')) drawCompose();
    if (S.server) drawBalances();
  });
  on('balances', () => {
    drawWalletDialog();
    if (S.net !== 'testnet' || !S.server) return;
    drawBalances();
    const typing = $('card').contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
    if (!S.ring && !S.waiting && $('act') && !typing) drawCompose();
  });
  on('noshow', () => {
    if (blocked()) return emit('view', 'app');
    if (S.ring) leaveSwap();
    stopWaiting();
    if (S.net !== 'practice') switchNetwork('practice');
    S.noshow = true;
    emit('view', 'app');
    openPage('swap');
    if ($('act')) paintCompose();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    wake();
    refresh();
  });
}
