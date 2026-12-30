import { afterFee, CHAINS, CHAIN_KEYS, MICRO } from '../../shared/chains.js';
import { call } from '../api.js';
import { chooseChain } from '../app/picker.js';
import { $, esc, icon } from '../dom.js';
import { amount } from '../format.js';
import { wake } from '../render/stage.js';
import { emit, microFor, priceOf, S, usdOf } from '../store.js';
import { H } from './state.js';

/** The swap bar under the headline. It asks the same API as the app, on the practice network. */

let timer;
let request = 0;

function drawButton(id, key) {
  const name = CHAINS[key].name.replace(' Chain', '');
  $(id).innerHTML = `${icon(key)}${CHAINS[key].coin}<span>${esc(name)}</span>`;
}

/** The page shows a loop of three when there is a full one, because it tells the story best. */
function bestToShow(rings) {
  const full = rings.filter((ring) => ring.fill > 0.995);
  return full.find((ring) => ring.n === 3) || full[0] || rings[0] || null;
}

function describe(ring, error, hasPrice) {
  if (error) return error;
  if (ring?.n === 2) return `Direct, with ${ring.legs[1].name}`;
  if (ring) {
    const middle = ring.legs.slice(1, -1).map((leg) => CHAINS[leg.chain].name);
    return `Loop of ${ring.n}, through ${middle.join(' and ')}`;
  }
  return hasPrice ? 'No match now, post it as an offer' : 'Looking for a route';
}

async function load() {
  const { give, want } = H;
  const amt = Number(H.amt) || 0;
  const id = ++request;
  let ring = null;
  let error = '';
  if (S.server && amt > 0) {
    try {
      const { rings } = await call(`quote?${new URLSearchParams({ give, want, amt })}`, null);
      ring = bestToShow(rings);
    } catch (problem) {
      error = problem.message;
    }
  }
  if (id !== request) return; // the visitor changed something meanwhile

  const received = ring ? afterFee(ring.legs.at(-1).amt) : microFor(amt * priceOf(give), want);
  $('hs-get').textContent = received ? amount(received) : '0';
  $('hs-how').textContent = describe(ring, error, S.server && received);
  H.route = ring?.key || null;
  H.legs = ring?.legs || [
    { chain: give, amt: Math.round(amt * MICRO), name: 'You' },
    { chain: want, amt: Math.round(received) || MICRO, name: 'Someone' },
  ];
  emit('home:changed');
  wake();
}

export function refreshBar(wait = 260) {
  drawButton('hs-give', H.give);
  drawButton('hs-want', H.want);
  clearTimeout(timer);
  timer = setTimeout(load, wait);
}

/** Changes the coin given and keeps the value the same. */
function setGive(key) {
  const usd = usdOf((Number(H.amt) || 0) * MICRO, H.give);
  if (usd && priceOf(key)) {
    H.amt = String(Number((usd / priceOf(key)).toPrecision(3)));
    $('hs-amt').value = H.amt;
  }
  if (key === H.want) H.want = H.give;
  H.give = key;
  H.touched = true;
  refreshBar(0);
}

export function setWant(key) {
  if (key === H.give) return setGive(H.want);
  H.want = key;
  H.touched = true;
  refreshBar(0);
}

export function setupBar() {
  $('hs-amt').oninput = (event) => {
    H.amt = event.target.value.replace(',', '.');
    H.touched = true;
    refreshBar();
  };
  $('hs-give').onclick = () => chooseChain('Coin you give', H.give, setGive, CHAIN_KEYS);
  $('hs-want').onclick = () => chooseChain('Coin you receive', H.want, setWant, CHAIN_KEYS);
  $('hs-flip').onclick = () => setGive(H.want);
  refreshBar(0);
}
