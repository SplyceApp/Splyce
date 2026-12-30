import { afterFee, CHAIN_KEYS, CHAINS, MICRO } from '../../shared/chains.js';
import { call, ensureAccount } from '../api.js';
import { $, BUSY, copy, esc, icon, onClick, routeIcons } from '../dom.js';
import { amount, coins, dollars, duration } from '../format.js';
import {
  coinOf,
  emit,
  evmAddress,
  isPractice,
  microFor,
  networkName,
  openChains,
  practiceBalances,
  priceOf,
  S,
  usdOf,
} from '../store.js';
import { openWalletDialog } from '../wallet/dialog.js';
import { act } from './action.js';
import { setFigure } from './figure.js';
import { chooseChain } from './picker.js';
import { startSwap } from './swap.js';
import { watchOffer } from './waiting.js';

/** The ticket: what you give, what you want, the routes found, and the two ways forward: swap now, or post an offer. */

/** Testnet only: coins kept aside for network fees when "Max" is pressed. */
const GAS_RESERVE = 1000;

const FLIP_ICON =
  '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 2v13m0 0-3-3m3 3 3-3M13 16V3m0 0-3 3m3-3 3 3"/></svg>';

const chosenRoute = () => S.quote?.rings.find((ring) => ring.key === S.route) || S.quote?.rings[0];
const giveMicro = () => (Number(S.amt) || 0) * MICRO;
const isOpen = () => openChains().length > 1;

/** Least coins received per coin given, 0 for no limit. */
const limit = () => (Number(S.least) > 0 ? Number(S.least) / Number(S.amt) : 0);

function balance() {
  if (isPractice()) return practiceBalances()[S.give] || 0;
  return S.walletBalances[S.give] ?? null;
}

/* ---------- the order ---------- */

/** Changes the order and draws the ticket again. */
export function setOrder(changes, { sameValue = false } = {}) {
  const usd = usdOf(giveMicro(), S.give);
  Object.assign(S, { least: '', offer: null, prefer: null }, changes);
  if (S.give === S.want) S.want = openChains().find((key) => key !== S.give);
  if (sameValue && usd && priceOf(S.give)) {
    S.amt = String(Number((usd / priceOf(S.give)).toPrecision(4)));
  }
  drawCompose();
  requestQuote(0);
}

function pickGive(key) {
  setOrder({ give: key, want: key === S.want ? S.give : S.want }, { sameValue: true });
}

function pickWant(key) {
  if (key === S.give) return setOrder({ give: S.want, want: key }, { sameValue: true });
  setOrder({ want: key });
}

function flip() {
  const route = chosenRoute();
  if (!route) return setOrder({ give: S.want, want: S.give }, { sameValue: true });
  setOrder({ give: S.want, want: S.give, amt: String(route.legs.at(-1).amt / MICRO) });
}

/* ---------- quotes ---------- */

let quoteTimer;
let quoteId = 0;

export function requestQuote(wait = 220) {
  clearTimeout(quoteTimer);
  S.error = '';
  paintCompose();
  quoteTimer = setTimeout(loadQuote, wait);
}

async function loadQuote() {
  if (S.ring || S.waiting || !isOpen()) return;
  const id = ++quoteId;
  const amt = Number(S.amt);
  let quote = null;
  let error = '';
  if (amt > 0) {
    try {
      const { give, want, offer, prefer } = S;
      quote = await call('quote', { give, want, amt, min: limit(), offer, prefer });
    } catch (problem) {
      error = problem.message;
    }
  } else {
    error = S.amt ? 'Enter a number.' : 'Enter an amount.';
  }
  if (id !== quoteId) return; // a newer request is on its way
  S.quote = quote;
  S.error = error;
  if (quote && !quote.rings.some((ring) => ring.key === S.route)) S.route = quote.rings[0]?.key;
  paintCompose();
}

/* ---------- drawing ---------- */

const chainButton = (id, key) =>
  `<button class="sel" id="${id}" aria-haspopup="dialog">${icon(key)}<span><b>${coinOf(key)}</b><small>${esc(networkName(key))}</small></span></button>`;

function drawClosed() {
  const ready = openChains().length;
  $('card').innerHTML = `<div class="wh"><b>Swap</b></div><div class="run bd">
    <h2>Testnet is not open yet</h2>
    <p>It needs the lock contract on at least two chains. ${ready ? 'One is ready.' : 'None is deployed so far.'} Practice mode runs the same matching and the same hash locks.</p>
    <button class="btn" id="to-practice">Use practice mode</button></div>`;
  $('side').innerHTML = '';
  onClick('to-practice', () => emit('net', 'practice'));
  drawOrderFigure();
}

/** Draws the whole ticket. Typing only calls paintCompose, so that the fields keep their focus. */
export function drawCompose() {
  if (!isOpen()) return drawClosed();
  const held = balance();
  const shares =
    held > 0
      ? '<span class="pct"><button data-q=".25">25%</button><button data-q=".5">50%</button><button data-q="1">Max</button></span>'
      : '';
  $('card').innerHTML =
    `<div class="wh"><b>New swap</b><button class="lk" id="share">Copy link</button></div><div class="bd">
    <div id="note"></div>
    <div class="fld">
      <div><label for="amt">You give</label>${held === null ? '' : `<small>Balance ${amount(held)}</small>`}</div>
      <div><input id="amt" inputmode="decimal" autocomplete="off" value="${esc(S.amt)}" placeholder="0">${chainButton('give', S.give)}</div>
      <div><small id="give-usd">&nbsp;</small>${shares}</div>
    </div>
    <button class="flip" id="flip" aria-label="Switch the two coins">${FLIP_ICON}</button>
    <div class="fld">
      <div><span class="l">You receive</span></div>
      <div><output id="get">0</output>${chainButton('want', S.want)}</div>
      <div><small id="get-usd">&nbsp;</small></div>
    </div>
    <dl class="facts">
      <div><dt>Rate</dt><dd id="rate"></dd></div>
      <div><dt>Fee, already deducted</dt><dd>0.1%</dd></div>
      <div><dt>Time on live chains</dt><dd id="time"></dd></div>
      <div><dt><label for="least">Least you accept</label></dt><dd><input id="least" inputmode="decimal" autocomplete="off" value="${esc(S.least)}" placeholder="No limit"></dd></div>
    </dl>
    <div id="act"></div>
    <p class="under">${isPractice() ? 'Makers on the practice network are bots. No real coins move.' : 'Real contracts, coins without value.'}</p></div>`;
  $('side').className = 'low one';
  $('side').innerHTML =
    '<section class="win"><div class="wh"><b>Routes</b><span>Best first</span></div><div class="alts" id="alts"></div></section>';

  onClick('share', copyLink);
  onClick('flip', flip);
  onClick('give', () => chooseChain('Coin you give', S.give, pickGive, openChains()));
  onClick('want', () => chooseChain('Coin you receive', S.want, pickWant, openChains()));
  $('amt').oninput = (event) => {
    S.amt = event.target.value.replace(',', '.');
    S.offer = null;
    requestQuote();
  };
  $('least').oninput = (event) => {
    S.least = event.target.value.replace(',', '.');
    requestQuote();
  };
  for (const button of $('card').querySelectorAll('[data-q]')) {
    button.onclick = () => {
      const share = Number(button.dataset.q);
      const usable = share === 1 && !isPractice() ? Math.max(0, held - GAS_RESERVE) : held * share;
      S.amt = String(Math.floor(usable) / MICRO);
      $('amt').value = S.amt;
      S.offer = null;
      requestQuote(0);
    };
  }
  paintCompose();
}

/** Updates the numbers, the routes and the buttons, and leaves the fields alone. */
export function paintCompose() {
  if (S.ring || S.waiting || !$('act')) return;
  const route = chosenRoute();
  const given = giveMicro();
  const received = S.error ? 0 : route ? afterFee(route.legs.at(-1).amt) : S.quote?.market || 0;

  $('give-usd').textContent = given ? dollars(usdOf(given, S.give)) : '';
  $('get').textContent = received ? amount(received) : '0';
  $('get-usd').textContent = received ? dollars(usdOf(received, S.want)) : '';
  const rate = microFor(priceOf(S.give), S.want);
  $('rate').textContent = rate ? `1 ${coinOf(S.give)} = ${coins(rate, S.want)}` : '';
  $('time').textContent = route ? `about ${duration(route.secs)}` : 'when matched';
  paintNote(route, given);
  paintButtons(route);
  paintRoutes(route);
  drawOrderFigure();
}

function paintNote(route, given) {
  let note = '';
  if (S.setup) {
    note = `<div class="say">${esc(S.setup)}</div>`;
  } else if (S.noshow) {
    note =
      '<div class="say">No-show test is on: the last maker will not lock. <button id="ns-off">Turn off</button></div>';
  } else if (route && route.fill < 0.995) {
    note = `<div class="say num">This route uses ${coins(route.legs[0].amt, S.give)} of your ${amount(given)}. The rest stays in your wallet.</div>`;
  }
  $('note').innerHTML = note;
  onClick('ns-off', () => {
    S.noshow = false;
    paintCompose();
  });
}

function paintButtons(route) {
  const needsWallet = !isPractice() && !evmAddress();
  const disabled = (text) => `<button class="btn" disabled>${text}</button>`;
  let buttons;
  if (needsWallet) buttons = '<button class="btn" id="go">Connect wallet</button>';
  else if (S.busy) buttons = disabled(`${esc(S.busy)}${BUSY}`);
  else if (S.error) buttons = disabled(esc(S.error));
  else if (route) {
    buttons =
      '<div class="pair"><button class="btn" id="go">Review swap</button><button class="btn o" id="post">Post as an offer</button></div>';
  } else if (S.quote) buttons = '<button class="btn" id="post">Post this offer</button>';
  else buttons = disabled(`Finding a route${BUSY}`);

  $('act').innerHTML = buttons;
  onClick('go', needsWallet ? openWalletDialog : () => startSwap(chosenRoute(), limit()));
  onClick('post', postOffer);
}

function paintRoutes(route) {
  const rows = (S.quote?.rings || []).map(
    (ring) =>
      `<button data-k="${ring.key}" aria-pressed="${ring === route}"><span><b>${ring.n === 2 ? 'Direct' : `Loop of ${ring.n}`}</b></span>${routeIcons(ring.legs.map((leg) => leg.chain))}<small class="hide">about ${duration(ring.secs)}</small><small>${Math.floor(ring.fill * 100)}% filled</small></button>`,
  );
  const empty = S.quote
    ? 'No counterparty right now. Post your offer and a loop can close later.'
    : 'Routes appear here once you enter an amount.';
  $('alts').innerHTML = rows.join('') || `<p class="empty">${empty}</p>`;
  for (const button of $('alts').querySelectorAll('button')) {
    button.onclick = () => {
      S.route = button.dataset.k;
      paintCompose();
    };
  }
}

function drawOrderFigure() {
  const route = S.error ? null : chosenRoute();
  if (route) {
    setFigure({
      people: route.legs.map((leg, i) => ({ name: leg.name, you: i === 0 })),
      legs: route.legs.map((leg) => ({ ...leg, state: 'wait' })),
      title: dollars(route.usd),
      text: route.n === 2 ? 'Direct swap' : `Loop of ${route.n}`,
      steps: [1, 0, 0, 0],
    });
    return;
  }
  setFigure({
    people: [
      { name: 'You', you: true },
      { name: 'Open', gone: true },
    ],
    legs: [
      { chain: S.give, amt: giveMicro(), state: 'wait' },
      { chain: S.want, amt: microFor(usdOf(giveMicro(), S.give), S.want), state: 'wait' },
    ],
    title: S.quote ? 'No match yet' : 'Your swap',
    text: S.quote
      ? 'Post it as an offer and wait for a counterparty'
      : 'Two payments that only happen together',
  });
}

/* ---------- actions ---------- */

const postOffer = () =>
  act('Posting', async () => {
    await ensureAccount();
    const { give, want } = S;
    const { id } = await call('offer', { give, want, amt: Number(S.amt), min: limit(), addr: evmAddress() });
    await watchOffer(id);
  });

export const copyLink = () => {
  const query = new URLSearchParams({ give: S.give, want: S.want, amt: S.amt });
  copy(`${location.origin}/app?${query}`, 'Link to this swap copied.');
};

/**
 * Fills the ticket from a shared link: /app?give=btc&want=sol&amt=0.05
 * `with` names the offer to swap with, and `net=testnet` opens it on testnet.
 */
export function readLink() {
  const query = new URLSearchParams(location.search);
  const give = query.get('give');
  const want = query.get('want');
  if (!CHAINS[give] || !CHAINS[want] || give === want) return;
  const amt = Number(query.get('amt'));
  Object.assign(S, {
    net: query.get('net') === 'testnet' ? 'testnet' : 'practice',
    give,
    want,
    amt: amt > 0 ? String(amt) : S.amt,
    prefer: query.get('with'),
    route: query.get('with'),
  });
}

/** Testnet has fewer chains: keeps the order on a pair that is open. */
export function fitOrderToNetwork() {
  const keys = openChains();
  if (keys.length === CHAIN_KEYS.length || keys.length < 2) return;
  if (!keys.includes(S.give) || !keys.includes(S.want)) {
    Object.assign(S, { give: keys[0], want: keys[1], amt: '0.001' });
  }
}
