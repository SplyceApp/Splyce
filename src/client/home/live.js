import { CHAINS, CHAIN_KEYS, TESTNET_KEYS } from '../../shared/chains.js';
import { call } from '../api.js';
import { receiptHtml } from '../app/receipt.js';
import { $, copy, esc, icon, onClick } from '../dom.js';
import { clock, dollars, duration, shortAddress } from '../format.js';
import { isPractice, priceOf, S, usdOf } from '../store.js';

/** Everything on the home page that comes from the server: offers, totals, networks, links, token. */

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Shown until a real swap has settled, and labelled as a sample. */
const SAMPLE = {
  id: '5c1f09ab77e24d03',
  hash: 'ad070f10821924e23bdb23a6f39656b1c33a631f5e822ca67fd9035b48cdccf5',
  secret: '9d8b1d288de038d5946c7f4993b14462b915a9e3ca927d2d1de21ebba7f24119',
  usd: 2436.2,
  t0: 0,
  done: 9,
  legs: [
    { chain: 'btc', amt: 5e4, name: 'Trader 7F3A', to: 'Maker 16' },
    { chain: 'base', amt: 1561667, name: 'Maker 16', to: 'Maker 22' },
    { chain: 'sol', amt: 40671118, name: 'Maker 22', to: 'Trader 7F3A' },
  ],
  sample: true,
};

let receiptShown = false;
const drawn = {};

/** Writes HTML only when it changed, so that nothing flickers and nobody loses their focus. */
function put(id, html) {
  if (drawn[id] === html) return false;
  $(id).innerHTML = drawn[id] = html;
  return true;
}

export function drawChains(onPick) {
  const offers = S.server?.offers || [];
  const html = CHAIN_KEYS.map((key) => {
    const count = offers.filter((offer) => offer.give === key).length;
    const { name, coin } = CHAINS[key];
    const price = priceOf(key) ? `, ${dollars(priceOf(key))}` : '';
    return `<button data-k="${key}" aria-label="Receive ${coin} on ${esc(name)}">${icon(key)}<b>${esc(name.replace(' Chain', ''))}</b><small>${coin}${price}</small><small>${count} ${count === 1 ? 'offer' : 'offers'}</small></button>`;
  }).join('');
  if (!put('chs', html)) return;
  for (const button of $('chs').children) button.onclick = () => onPick(button.dataset.k);
}

function drawNetworks() {
  const { contracts } = S.server;
  const rows = CHAIN_KEYS.map((key) => {
    const { name, coin, secs, test } = CHAINS[key];
    const address = contracts[key];
    const contract = address
      ? `<a href="${test.scan}/address/${esc(address)}" target="_blank" rel="noopener">${esc(shortAddress(address))}</a>`
      : `<span class="mute">${test ? 'Not deployed yet' : 'In design'}</span>`;
    return `<tr><td><span class="a">${icon(key)}<span><b>${esc(name)}</b> <small>${coin}</small></span></span></td><td><div class="lane" style="--s:${secs}"></div></td><td class="h">about ${duration(secs)}</td><td class="h">${contract}</td><td>${address ? 'Practice, testnet' : 'Practice'}</td></tr>`;
  });
  put('nt', rows.join(''));
}

function drawLinks() {
  const site = S.server.site;
  const links = [
    ['X', site.x],
    ['Telegram', site.tg],
  ].filter(([, url]) => url);
  put(
    'links',
    links.map(([name, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${name}</a>`).join(''),
  );
  for (const link of document.querySelectorAll('[data-github]')) {
    link.hidden = !site.github;
    if (site.github) link.href = site.github;
  }
  // the page only claims what a visitor can check: the whole project once its repository is public, the contract before
  $('os-h').textContent = site.github ? 'Open source, down to the lock' : 'The lock is open source';
  $('os-p').textContent = site.github
    ? 'The contract, the matching engine, this site: everything is on GitHub under the MIT licence. Read it, run your own copy, or make it better.'
    : 'The contract that holds the coins is public under the MIT licence. It fits on one page, and these are the functions that matter.';
}

function drawToken() {
  const site = S.server.site;
  const rows = [
    ['Ticker', '$SPLYCE'],
    ['Network', esc(site.token_chain || 'Announced at launch')],
    [
      'Contract address',
      site.ca
        ? `<span style="overflow-wrap:anywhere">${esc(site.ca)}</span>`
        : 'Not launched. The only official address will be shown here.',
    ],
    ['Role', 'Bond for watchers, planned'],
  ];
  put(
    'tk',
    rows
      .map(
        ([name, value]) =>
          `<tr><td class="mute">${name}</td><td style="text-align:right;font-weight:600;padding-block:14px;height:auto">${value}</td></tr>`,
      )
      .join(''),
  );
  const buy = site.buy
    ? `<a class="btn" href="${esc(site.buy)}" target="_blank" rel="noopener">Buy $SPLYCE</a>`
    : '';
  put('tk-b', site.ca ? `${buy}<button class="btn o" id="ca-copy">Copy address</button>` : '');
  onClick('ca-copy', () => copy(site.ca, 'Address copied.'));
}

/** The latest settled swap, or the sample while there is none. */
async function drawReceipt() {
  if (receiptShown) return;
  receiptShown = true;
  $('receipt').innerHTML = receiptHtml(SAMPLE);
  const [latest] = S.server.feed;
  if (!latest) return;
  try {
    const ring = await call(`ring/${latest.id}`);
    if (ring.secret) $('receipt').innerHTML = receiptHtml(ring);
  } catch {
    // the sample stays
  }
}

export function drawLive() {
  const { server } = S;
  drawLinks();
  drawToken();
  $('px').textContent = server.price_live
    ? `Prices updated ${clock(server.price_at)}`
    : `Saved prices from ${new Date(server.price_at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  drawNetworks();
  if (!isPractice()) return;

  const value = server.offers.reduce((sum, offer) => sum + usdOf(offer.left, offer.give), 0);
  $('m-offers').textContent = server.offers.length;
  $('m-value').textContent = dollars(Math.round(value));
  $('m-swaps').textContent = server.stat.n.toLocaleString('en-US');
  $('m-time').textContent = server.stat.n ? duration(server.stat.secs) : '–';
  drawReceipt();
}

export function setupLive() {
  $('ch-note').textContent =
    `Practice runs on all nine. The lock contract covers ${NUMBERS[TESTNET_KEYS.length]} of them, on testnet first. Bitcoin, Solana and Sui need their own lock program.`;
}
