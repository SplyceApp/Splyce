import { CHAINS } from '../../shared/chains.js';
import { seal } from '../../shared/seal.js';
import { call } from '../api.js';
import { $, esc, icon } from '../dom.js';
import { coins, dollars, duration } from '../format.js';

/** The receipt of a settled swap, as it appears on the page. The Worker draws the same facts as an SVG file. */
export function receiptHtml(ring) {
  const status = ring.sample ? '<span style="color:var(--mute)">Sample</span>' : '<span>Settled</span>';
  const facts = [
    ['Swap', esc(ring.id.slice(0, 12))],
    ['Value', dollars(Math.round(ring.usd))],
    ['Settled in', duration(ring.done - ring.t0)],
  ];
  const payments = ring.legs.map(
    (leg) =>
      `<tr><td><b>${coins(leg.amt, leg.chain)}</b></td><td class="h">${esc(leg.name)}</td><td class="h">${esc(leg.to)}</td><td><span class="a" style="justify-content:flex-end">${esc(CHAINS[leg.chain].name)}${icon(leg.chain)}</span></td></tr>`,
  );
  const secret = ring.secret
    ? `<div><span>Secret that opened them</span><code>${esc(ring.secret)}</code></div>`
    : '';
  return `<div class="rcpt">
    <div class="t"><svg aria-hidden="true"><use href="#mark"/></svg>Settlement receipt${status}</div>
    <div class="b">
      <dl>${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
      <table>
        <thead><tr><th>Payment</th><th class="h">From</th><th class="h">To</th><th>Network</th></tr></thead>
        <tbody>${payments.join('')}</tbody>
      </table>
      <div class="hx">${seal(ring.hash)}<div>
        <div><span>Hash shared by every lock</span><code>${esc(ring.hash)}</code></div>${secret}
      </div></div>
    </div>
  </div>`;
}

export async function showReceipt(ring) {
  let full = ring;
  if (!ring.secret) full = await call(`ring/${ring.id}`).catch(() => ring);
  $('rcd-b').innerHTML = receiptHtml(full);
  $('rcd-d').href = `/receipt/${full.id}.svg`;
  $('rcd-d').download = `splyce-receipt-${full.id.slice(0, 8)}.svg`;
  $('rcd').showModal();
}
