import { CHAINS, MICRO } from '../../shared/chains.js';
import { call } from '../api.js';
import { $, copy, esc, onClick, pause, refreshCounters, waitingBar } from '../dom.js';
import { coins } from '../format.js';
import { emit, isPractice, microFor, networkName, S, storage, usdOf } from '../store.js';
import { act } from './action.js';
import { setFigure } from './figure.js';
import { beginSwap } from './swap.js';

/**
 * An offer you posted, while it looks for someone. The card stays in place of the ticket, the book is checked every
 * few seconds, and the swap can start as soon as one person, or a loop, fits.
 */

const myOffer = () => S.server?.me?.offers.find((offer) => offer.id === S.waiting);
let drawn = '';

/** Follows an offer. Resolves once the server lists it. */
export async function watchOffer(id) {
  S.waiting = id;
  storage.set('waiting', id);
  drawn = '';
  emit('refresh');
  for (let tries = 0; tries < 20 && !myOffer(); tries++) await pause(150);
}

export function stopWaiting() {
  S.waiting = null;
  storage.set('waiting', null);
  drawn = '';
}

function restoreOrder(offer) {
  const amt = String(offer.left / MICRO);
  const least = offer.min ? String(Number(((offer.min * offer.left) / MICRO).toFixed(6))) : '';
  Object.assign(S, { give: offer.give, want: offer.want, amt, least, offer: offer.id, prefer: null });
}

const cancelOffer = (offer) =>
  act('Cancelling', async () => {
    await call('offer/cancel', { id: offer.id });
    restoreOrder(offer);
    S.offer = null;
    stopWaiting();
  });

/** Someone fits: asks for a fresh quote for this offer, then starts the swap with it. */
export const takeMatch = (offer) =>
  act('Starting', async () => {
    restoreOrder(offer);
    const { give, want } = offer;
    const quote = await call('quote', {
      give,
      want,
      amt: offer.left / MICRO,
      min: offer.min,
      offer: offer.id,
    });
    if (!quote.rings.length) throw new Error('The other side just left. Your offer keeps looking.');
    S.quote = quote;
    await beginSwap(quote.rings[0], offer.min);
    stopWaiting();
  });

function figureFor(offer) {
  const n = offer.match ? offer.match.n : 2;
  return {
    people: [
      { name: 'You', you: true },
      { name: offer.match ? 'Ready' : 'Looking for someone', gone: true },
    ],
    legs: [
      { chain: offer.give, amt: offer.left, state: 'wait' },
      { chain: offer.want, amt: microFor(usdOf(offer.left, offer.give), offer.want), state: 'wait' },
    ],
    title: offer.match ? (n === 2 ? 'Someone fits' : `A loop of ${n} fits`) : 'Looking for someone',
    text: offer.match
      ? 'Start the swap before they move on'
      : `Who has ${CHAINS[offer.want].coin} and wants ${CHAINS[offer.give].coin}, directly or in a loop`,
    search: !offer.match,
    steps: [offer.match ? 1 : 0, 0, 0, 0],
  };
}

function matchedHtml(offer) {
  const { n, fill } = offer.match;
  const who =
    n === 2 ? 'One person wants exactly the other side.' : `${n - 1} people close the loop with you.`;
  const part = fill < 0.995 ? ` They cover ${Math.floor(fill * 100)}% of your offer.` : '';
  return `<div class="swap-in"><h2>Found someone</h2><p>${who}${part}</p>
    <div class="pair"><button class="btn" id="w-go"${S.busy ? ' disabled' : ''}>${esc(S.busy) || 'Start the swap'}</button></div></div>`;
}

function lookingHtml(offer) {
  return `<h2>Your offer is live</h2><p>You give <b>${coins(offer.left, offer.give)}</b> to whoever sends you <b>${CHAINS[offer.want].coin}</b>.</p>
    ${waitingBar('<span id="w-n"></span>', offer.at * 1000)}`;
}

export function drawWaiting() {
  const offer = myOffer();
  if (!offer) {
    // cancelled elsewhere, or already part of a swap
    if (S.server?.me && !S.busy) {
      stopWaiting();
      emit('card');
    }
    return;
  }
  const row = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
  const wanted = microFor(usdOf(offer.left, offer.give), offer.want);
  const least = offer.min ? coins(offer.min * offer.left, offer.want) : 'Market rate';
  const html = `<div class="wh"><b>Offer ${offer.id.slice(0, 6)}</b><span>${offer.match ? 'Matched' : 'Live'}</span></div>
    <div class="run bd">${offer.match ? matchedHtml(offer) : lookingHtml(offer)}
    <dl class="facts">
      ${row('You give', `${coins(offer.left, offer.give)} on ${esc(networkName(offer.give))}`)}
      ${row('You want', `about ${coins(wanted, offer.want)} on ${esc(networkName(offer.want))}`)}
      ${row('Least you accept', least)}
    </dl>
    <div class="act2 pair" style="grid-template-columns:1fr 1fr"><button class="btn o" id="w-new">New swap</button><button class="btn o" id="w-stop"${S.busy ? ' disabled' : ''}>Cancel offer</button></div>
    <p class="under">Nothing is locked yet. The offer stays in the book while this page is open.${isPractice() ? ' On the practice network, makers are bots.' : ''}</p></div>`;
  if (drawn !== html || !$('w-stop')) {
    $('card').innerHTML = drawn = html;
    drawInvite(offer);
    onClick('w-stop', () => cancelOffer(offer));
    onClick('w-go', () => takeMatch(offer));
    onClick('w-new', () => {
      stopWaiting();
      S.offer = null;
      emit('card');
    });
  }
  if ($('w-n')) {
    // written apart, so that a new count does not restart the animation
    const others = S.server.offers.filter((other) => !other.mine).length;
    $('w-n').textContent = `Checking ${others} open ${others === 1 ? 'offer' : 'offers'}`;
  }
  refreshCounters();
  setFigure(figureFor(offer));
}

/** A link that opens the other side of this offer, to send to someone who might want it. */
function inviteLink(offer) {
  const amt = Number((microFor(usdOf(offer.left, offer.give), offer.want) / MICRO).toPrecision(4));
  const query = new URLSearchParams({ give: offer.want, want: offer.give, amt, with: offer.id });
  if (!isPractice()) query.set('net', 'testnet');
  return `${location.origin}/app?${query}`;
}

function drawInvite(offer) {
  const { coin, name } = CHAINS[offer.want];
  $('side').className = 'low one';
  $('side').innerHTML =
    `<section class="win"><div class="wh"><b>Know someone with ${coin} on ${esc(name)}?</b></div>
    <div class="inv"><p>Send them this link. It opens the other side of your offer, ready to accept.</p>
    <div><input id="w-url" readonly aria-label="Link to your offer" value="${esc(inviteLink(offer))}"><button class="btn o" id="w-copy">Copy link</button></div></div></section>`;
  $('w-url').onfocus = (event) => event.target.select();
  onClick('w-copy', () => copy($('w-url').value, 'Link copied.'));
}
