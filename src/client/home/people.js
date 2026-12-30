import { CHAINS, CHAIN_KEYS, MICRO } from '../../shared/chains.js';
import { avatar } from '../avatar.js';
import { $, icon } from '../dom.js';
import { coins } from '../format.js';
import { boxOf } from '../render/stage.js';
import { microFor, priceOf, usdOf } from '../store.js';
import { H } from './state.js';

/**
 * "Every swap is a deal between people": an example ring of two, three or four people around the pair chosen in
 * the swap bar. Amounts use today's prices; the people are made up, and the page says it is an example.
 */

const NAMES = ['You', 'Mina', 'Theo', 'Ada'];
const MIDDLE_CHAINS = ['base', 'eth', 'bnb', 'btc', 'sol'];

/** Center of each card, as a share of the panel. Payments go from one card to the next. */
const WIDE = {
  2: [
    [0.15, 0.5],
    [0.85, 0.5],
  ],
  3: [
    [0.15, 0.7],
    [0.5, 0.23],
    [0.85, 0.7],
  ],
  4: [
    [0.15, 0.24],
    [0.85, 0.24],
    [0.85, 0.76],
    [0.15, 0.76],
  ],
};
const NARROW = {
  2: [
    [0.5, 0.13],
    [0.5, 0.87],
  ],
  3: [
    [0.26, 0.13],
    [0.74, 0.5],
    [0.26, 0.87],
  ],
  4: [
    [0.5, 0.12],
    [0.76, 0.5],
    [0.5, 0.88],
    [0.24, 0.5],
  ],
};
const PHASE_AT = { 2: [0.5, 0.5], 3: [0.5, 0.56], 4: [0.5, 0.5] };

let count = 3;

const label = (key) => `${CHAINS[key].coin} on ${CHAINS[key].name}`;

function story(chains) {
  const [give, ...rest] = chains;
  const want = rest.at(-1);
  const mine = CHAINS[give].coin;
  if (count === 2) {
    return [
      'Someone wants exactly your trade',
      `Mina has ${label(want)} and wants your ${mine}. You pay each other, each on your own chain. Neither of you can take the money and run.`,
    ];
  }
  if (count === 3) {
    return [
      'A third person closes the loop',
      `Nobody wants your exact trade. Mina wants your ${mine} but only has ${label(rest[0])}. Theo wants that, and has the ${CHAINS[want].coin} you are after. Each of you pays the next one.`,
    ];
  }
  return [
    'Four people can do it too',
    'Each person gives what the next one wants. Splyce looks for these circles, so nobody has to know anybody.',
  ];
}

function card(i, chains, usd, [x, y]) {
  const pays = chains[i];
  const receives = chains[(i + count - 1) % count];
  const line = (word, sign, key) =>
    `<div><dt>${word}</dt><dd data-sign="${sign}">${icon(key)}${coins(microFor(usd, key), key)}</dd></div>`;
  return `<article class="per${i ? '' : ' you'}" style="left:${x * 100}%;top:${y * 100}%">${avatar(NAMES[i])}<h3>${NAMES[i]}</h3><dl>${line('Gives', '−', pays)}${line('Gets', '+', receives)}</dl></article>`;
}

/** With two people both payments share the same way, so they are drawn side by side. */
function segment(from, to) {
  const shift = count === 2 ? 46 : 0;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const side = [(-(to[1] - from[1]) / length) * shift, ((to[0] - from[0]) / length) * shift];
  const move = ([x, y]) => [x + side[0], y + side[1]];
  return [move(from), move(to)];
}

export function drawPeople() {
  const panel = $('pp');
  const narrow = boxOf(panel).width < 880;
  panel.classList.toggle('narrow', narrow);
  const { width, height } = boxOf(panel);
  if (!width || !priceOf(H.give)) return;

  const middle = MIDDLE_CHAINS.concat(CHAIN_KEYS).filter((key) => key !== H.give && key !== H.want);
  const chains = [H.give, ...middle.slice(0, count - 2), H.want];
  const usd = usdOf((Number(H.amt) || 0.05) * MICRO, H.give);
  const places = (narrow ? NARROW : WIDE)[count];
  const points = places.map(([x, y]) => [x * width, y * height]);

  let lines = '';
  let moving = '';
  points.forEach((point, i) => {
    const [a, b] = segment(point, points[(i + 1) % count]);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const px = (value) => `${value.toFixed(1)}px`;
    lines += `<path d="M${a.map(Math.round).join(' ')}L${b.map(Math.round).join(' ')}"/>`;
    moving += `<div class="lock" style="left:${px(mid[0])};top:${px(mid[1])}"></div>`;
    moving += `<img class="pay" src="/i/${chains[i]}.svg" alt="" style="--x0:${px(a[0])};--y0:${px(a[1])};--xm:${px(mid[0])};--ym:${px(mid[1])};--x1:${px(b[0])};--y1:${px(b[1])}">`;
  });
  const [phaseX, phaseY] = PHASE_AT[count];
  panel.innerHTML = `<svg class="ln" aria-hidden="true">${lines}</svg>${moving}<div class="phase" style="left:${phaseX * 100}%;top:${phaseY * 100}%" aria-hidden="true"><span>Everyone locks</span><span>Every lock is shut</span><span>Everyone is paid</span></div>${places.map((place, i) => card(i, chains, usd, place)).join('')}`;

  const [title, text] = story(chains);
  $('pp-h').textContent = title;
  $('pp-p').textContent = text;
  for (const button of $('pp-n').children) {
    button.setAttribute('aria-pressed', Number(button.dataset.n) === count);
  }
}

export function setupPeople() {
  for (const button of $('pp-n').children) {
    button.onclick = () => {
      count = Number(button.dataset.n);
      drawPeople();
    };
  }
  let width = 0;
  new ResizeObserver(([entry]) => {
    if (Math.abs(entry.contentRect.width - width) < 2) return;
    width = entry.contentRect.width;
    drawPeople();
  }).observe($('pp'));
}
