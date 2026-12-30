import { afterFee } from '../../shared/chains.js';
import { $, routeIcons, table } from '../dom.js';
import { ago, coins } from '../format.js';
import { emit, isOver, S } from '../store.js';
import { showReceipt } from './receipt.js';

/** Your swaps, with their receipts. */

const STATUS = {
  locking: 'In progress',
  ready: 'Ready to collect',
  claiming: 'Collecting',
  done: 'Settled',
  refunding: 'Refund pending',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};
const COLUMNS = [
  ['Swap'],
  ['You gave', 'r'],
  ['You received', 'r'],
  ['Route', 'hide'],
  ['Status', 'hide'],
  ['Started', 'hide'],
  [''],
];

let drawn = '';

function row(ring) {
  const paid = ring.legs[ring.you];
  const incoming = ring.legs[(ring.you + ring.n - 1) % ring.n];
  const open = !isOver(ring);
  const settled = ring.state === 'done';
  const received = settled ? coins(afterFee(incoming.amt), incoming.chain) : '–';
  const receipt = settled ? `<button class="btn o s" data-rc="${ring.id}">Receipt</button> ` : '';
  const style = settled ? 'ok' : open ? 'on' : '';
  return `<tr><td>${ring.id.slice(0, 8)}</td><td class="r"><b>${coins(paid.amt, paid.chain)}</b></td><td class="r"><b>${received}</b></td><td class="hide">${routeIcons(ring.legs.map((leg) => leg.chain))}</td><td class="hide"><span class="st ${style}">${STATUS[ring.state]}</span></td><td class="hide mute">${ago(ring.t0)}</td><td>${receipt}<button class="btn ${open ? '' : 'o '}s${settled ? ' hide' : ''}" data-open="${ring.id}">${open ? 'Open' : 'View'}</button></td></tr>`;
}

export function drawActivity() {
  const html = table(
    COLUMNS,
    (S.server.me?.rings || []).map(row),
    'No swap yet. Every swap you make is listed here with its receipt.',
  );
  if (html === drawn) return;
  $('hist').innerHTML = drawn = html;
  const find = (id) => S.server.me.rings.find((ring) => ring.id === id);
  for (const button of $('hist').querySelectorAll('[data-open]')) {
    button.onclick = () => emit('open', find(button.dataset.open));
  }
  for (const button of $('hist').querySelectorAll('[data-rc]')) {
    button.onclick = () => showReceipt(find(button.dataset.rc));
  }
}
