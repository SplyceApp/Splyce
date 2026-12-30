import { CHAINS, CHAIN_KEYS, MICRO, TESTNET_KEYS } from '../../shared/chains.js';
import { call } from '../api.js';
import { $, coinLabel, esc, icon, onClick, table, toast } from '../dom.js';
import { ago, amount, dollars } from '../format.js';
import { emit, isPractice, microFor, networkName, practiceBalances, S, usdOf } from '../store.js';

/** The order book: every open offer, a map of all pairs, and your own offers. */

const PAGE_SIZE = 20;
const SMALLEST_SHOWN = 20;

let shown = 10;
let largestFirst = false;
const drawn = {};

function put(id, html) {
  if (drawn[id] === html) return false;
  $(id).innerHTML = drawn[id] = html;
  return true;
}

const valueOf = (offer) => usdOf(offer.left, offer.give);

/** Opens the ticket on the other side of an offer. */
function takeOffer(offer) {
  const held = isPractice() ? practiceBalances()[offer.want] || 0 : Infinity;
  const needed = microFor(valueOf(offer), offer.want);
  const micro = held > 0 ? Math.min(held, needed) : needed;
  emit('order', {
    give: offer.want,
    want: offer.give,
    amt: String(Math.floor(micro) / MICRO),
    prefer: offer.id,
    route: offer.id,
  });
}

function offerRow(offer, largest) {
  const value = valueOf(offer);
  const maker = offer.mine ? 'You' : esc(offer.name);
  const action = offer.mine ? '' : `<button class="btn o s" data-o="${offer.id}">Take</button>`;
  return `<tr><td>${coinLabel(offer.give, networkName(offer.give))}</td><td class="r"><b>${amount(offer.left)}</b></td><td class="r hide dp" style="--d:${((value / largest) * 100).toFixed(0)}"><span>${dollars(value)}</span></td><td>${coinLabel(offer.want, networkName(offer.want))}</td><td class="hide">${maker}${offer.bot ? ' <small>bot</small>' : ''}</td><td class="hide h2 mute">${ago(offer.at)}</td><td>${action}</td></tr>`;
}

function drawOffers() {
  const smallest = isPractice() ? SMALLEST_SHOWN : 0;
  const offers = S.server.offers.filter((offer) => valueOf(offer) >= smallest);
  if (largestFirst) offers.sort((a, b) => valueOf(b) - valueOf(a));
  const largest = Math.max(1, ...offers.map(valueOf));
  const html = table(
    [
      ['Gives'],
      ['Amount', 'r'],
      ['Value', 'r hide'],
      ['Wants'],
      ['Maker', 'hide'],
      ['Posted', 'hide h2'],
      [''],
    ],
    offers.slice(0, shown).map((offer) => offerRow(offer, largest)),
    'The book is empty. Post the first offer from the swap page.',
  );
  const more =
    offers.length > shown
      ? '<div style="padding:12px 18px;border-top:1px solid var(--line)"><button class="btn o s" id="more">Show more</button></div>'
      : '';
  if (!put('grid', html + more)) return;
  onClick('more', () => {
    shown += PAGE_SIZE;
    drawOffers();
  });
  for (const button of $('grid').querySelectorAll('[data-o]')) {
    button.onclick = () => takeOffer(S.server.offers.find((offer) => offer.id === button.dataset.o));
  }
}

function drawMine() {
  const offers = S.server.me?.offers || [];
  const rows = offers.map((offer) => {
    const found = offer.match
      ? `${offer.match.n === 2 ? 'Direct match' : `Loop of ${offer.match.n}`} found`
      : '<span class="mute">Looking for someone</span>';
    return `<tr><td>${coinLabel(offer.give, networkName(offer.give))}</td><td class="r"><b>${amount(offer.left)}</b></td><td>${coinLabel(offer.want, networkName(offer.want))}</td><td class="hide">${found}</td><td><button class="btn ${offer.match ? '' : 'o '}s" data-w="${offer.id}">${offer.match ? 'Open' : 'Follow'}</button> <button class="btn o s hide" data-x="${offer.id}">Cancel</button></td></tr>`;
  });
  const html = table(
    [['Gives'], ['Amount', 'r'], ['Wants'], ['Status', 'hide'], ['']],
    rows,
    'No open offer. Post one from the swap page, and it stays live while this tab is open.',
  );
  if (!put('mine', html)) return;
  for (const button of $('mine').querySelectorAll('[data-w]')) {
    button.onclick = () => emit('watch', button.dataset.w);
  }
  for (const button of $('mine').querySelectorAll('[data-x]')) {
    button.onclick = async () => {
      try {
        await call('offer/cancel', { id: button.dataset.x });
        toast('Offer cancelled.');
      } catch (error) {
        toast(error.message);
      }
      emit('refresh');
    };
  }
}

const HINT = 'Each square is a pair, sized by the value on offer. Press one to trade against it.';
const longName = (key) => `${CHAINS[key].coin} on ${CHAINS[key].name}`;

/** Every pair at a glance: rows are given, columns are wanted. */
function drawPairs() {
  const keys = isPractice() ? CHAIN_KEYS : TESTNET_KEYS;
  const pairs = {};
  for (const offer of S.server.offers) {
    if (offer.mine) continue;
    const pair = (pairs[`${offer.give},${offer.want}`] ??= { value: 0, count: 0 });
    pair.value += valueOf(offer);
    pair.count++;
  }
  const largest = Math.max(1, ...Object.values(pairs).map((pair) => pair.value));

  const cell = (give, want) => {
    if (give === want) return '<span></span>';
    const pair = pairs[`${give},${want}`];
    const size = pair ? (0.22 + 0.66 * Math.sqrt(pair.value / largest)).toFixed(2) : 0.1;
    const label = `${longName(give)} for ${longName(want)}, ${pair ? `${pair.count} open` : 'none'}`;
    return `<button class="${pair ? '' : 'z'}" style="--r:${size}" data-m="${give},${want}" aria-pressed="${S.want === give && S.give === want}" aria-label="${esc(label)}"></button>`;
  };
  const html =
    `<span></span>${keys.map(icon).join('')}` +
    keys.map((give) => icon(give) + keys.map((want) => cell(give, want)).join('')).join('');
  $('mx').style.gridTemplateColumns = `24px repeat(${keys.length},1fr)`;
  if (!put('mx', html)) return;

  $('mx-c').textContent = HINT;
  for (const button of $('mx').querySelectorAll('button')) {
    const [give, want] = button.dataset.m.split(',');
    const pair = pairs[button.dataset.m];
    const status = pair
      ? `${pair.count} open, ${dollars(Math.round(pair.value))}`
      : 'no direct offer, a loop may still close';
    button.onpointerenter = button.onfocus = () => {
      $('mx-c').textContent = `${longName(give)} for ${longName(want)}: ${status}`;
    };
    button.onpointerleave = () => {
      $('mx-c').textContent = HINT;
    };
    button.onclick = () => emit('order', { give: want, want: give, sameValue: true });
  }
}

export function drawBook() {
  drawPairs();
  drawOffers();
  drawMine();
}

export function setupBook() {
  $('f-sort').onclick = () => {
    largestFirst = !largestFirst;
    $('f-sort').textContent = largestFirst ? 'Largest first' : 'Newest first';
    drawOffers();
  };
}
