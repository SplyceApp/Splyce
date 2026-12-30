import { CHAINS, MICRO } from '../shared/chains.js';
import { seal } from '../shared/seal.js';
import MARK from '../assets/mark.svg';
import { prepareDatabase } from './db.js';
import { check, HttpError } from './http.js';
import { advance, loadRing, viewRing } from './rings.js';

/** A settled swap as an SVG file: who paid whom, the hash, and the secret that proves it. */

const WIDTH = 960;
const MARGIN = 56;
const RIGHT = WIDTH - MARGIN;
const TABLE_TOP = 268;
const ROW = 48;

const escapeXml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (x, y, value, attributes = '') =>
  `<text x="${x}" y="${y}" ${attributes}>${escapeXml(value)}</text>`;
const rule = (y) => `<path d="M${MARGIN} ${y}H${RIGHT}" stroke="#060607" stroke-opacity=".14"/>`;
const QUIET = 'fill="#555A66" font-size="14"';
const STRONG = 'font-weight="600"';

function header(ring) {
  const practice = ring.net === 'practice';
  const facts = [
    ['Swap', ring.id.slice(0, 12)],
    ['Value', '$' + ring.usd.toLocaleString('en-US', { maximumFractionDigits: 2 })],
    ['Started', new Date(ring.t0 * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'],
    ['Settled in', `${ring.done - ring.t0} s`],
  ];
  return [
    `<g transform="translate(${MARGIN} 50) scale(.5)">${MARK.replace(/<\/?svg[^>]*>/g, '')}</g>`,
    text(98, 75, 'Settlement receipt', 'font-size="24" font-weight="600"'),
    text(
      RIGHT,
      75,
      practice ? 'Settled, practice network' : 'Settled, testnet',
      `font-size="15" text-anchor="end" fill="#1D4FE0" ${STRONG}`,
    ),
    rule(108),
    ...facts.flatMap(([name, value], i) => [
      text(MARGIN + i * 220, 144, name, QUIET),
      text(MARGIN + i * 220, 168, value, STRONG),
    ]),
  ];
}

function payments(ring) {
  const columns = [MARGIN, 300, 520, RIGHT];
  const titles = ['Payment', 'From', 'To', 'Network'];
  return [
    ...titles.map((title, i) => text(columns[i], 234, title, QUIET + (i > 2 ? ' text-anchor="end"' : ''))),
    ...ring.legs.flatMap((leg, i) => {
      const y = TABLE_TOP + i * ROW;
      const { coin, name } = CHAINS[leg.chain];
      return [
        rule(y - 18),
        text(columns[0], y + 13, `${Number((leg.amt / MICRO).toFixed(6))} ${coin}`, STRONG),
        text(columns[1], y + 13, leg.name),
        text(columns[2], y + 13, leg.to),
        text(columns[3], y + 13, name, 'text-anchor="end"'),
      ];
    }),
  ];
}

function proof(ring, top) {
  const halves = (x, value) =>
    value.match(/.{32}/g).map((half, i) => text(x, top + 48 + i * 20, half, 'font-size="15"'));
  const worthless =
    ring.net === 'practice' ? 'Practice balances have no value.' : 'Testnet coins have no value.';
  return [
    rule(top - 18),
    text(MARGIN, top + 24, 'Hash shared by every lock', QUIET),
    ...halves(MARGIN, ring.hash),
    text(400, top + 24, 'Secret that opened them', QUIET),
    ...halves(400, ring.secret),
    text(MARGIN, top + 116, 'SHA-256 of the secret equals the hash. The pattern shows its 256 bits.', QUIET),
    text(MARGIN, top + 140, worthless, QUIET),
    `<g transform="translate(744 ${top + 8})" color="#060607">${seal(ring.hash).replace('<svg ', '<svg width="160" height="160" ')}</g>`,
  ];
}

export function drawReceipt(ring) {
  const tableEnd = TABLE_TOP + ring.legs.length * ROW;
  const height = tableEnd + 236;
  const content = [
    `<rect width="${WIDTH}" height="${height}" fill="#fff"/>`,
    ...header(ring),
    ...payments(ring),
    ...proof(ring, tableEnd),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" font-family="Geist,'Helvetica Neue',Arial,sans-serif" font-size="16" fill="#060607">${content.join('')}</svg>`;
}

export async function serveReceipt(env, id) {
  try {
    await prepareDatabase(env.DB);
    const ring = viewRing(await advance(env.DB, await loadRing(env.DB, id)), null);
    check(ring.state === 'done', 'This swap has not settled, so it has no receipt.', 409);
    return new Response(drawReceipt(ring), {
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'x-content-type-options': 'nosniff',
        'cache-control': 'public, max-age=300',
      },
    });
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(error?.stack || error);
    const known = error instanceof HttpError;
    return new Response(known ? error.message : 'No receipt here.', { status: known ? error.status : 500 });
  }
}
