import { $, esc, icon } from '../dom.js';
import { coins } from '../format.js';
import { APART, createLinks, TOGETHER } from '../render/links.js';
import { clamp } from '../render/math.js';
import { BLUE, boxOf, onScreen, WHITE } from '../render/stage.js';
import { coinOf } from '../store.js';
import { H } from './state.js';

/** The pinned section of the home page: scrolling plays a swap from the match to the settlement, or to the refund. */

const STEPS = [
  ['Match', 'The engine finds a direct counterparty, or closes a loop of three or four people.'],
  ['Lock', 'Everyone locks on their own chain, under the same hash. Each lock closes one link.'],
  ['Settle', 'One secret opens every lock. Each payment lands on its own chain, as a native coin.'],
  [
    'Or unwind',
    'If one lock never comes, the secret is never shown. The links fall apart and every sender is refunded.',
  ],
];
const [MATCH, LOCK, SETTLE, UNWIND] = [0, 1, 2, 3];

let links;

export function setupStory() {
  links = createLinks($('hv'));
  $('hs').innerHTML = STEPS.map(
    ([title, text], i) =>
      `<li><button><i>${i + 1}</i><b>${title}</b><p><span>${text}</span></p></button></li>`,
  ).join('');
  [...$('hs').children].forEach((item, i) => {
    item.firstChild.onclick = () => {
      const section = $('protocol');
      const length = section.offsetHeight - innerHeight;
      scrollTo({ top: boxOf(section).top + scrollY + length * (i * 0.25 + 0.16) });
    };
  });
}

export const remeasureStory = () => links.remeasure();

/** What each payment looks like at a given moment. `step` is the current one and `part` how far it is, 0 to 1. */
function paymentState(i, n, step, part) {
  const last = i === n - 1;
  const locked = {
    [MATCH]: false,
    [LOCK]: part > (i + 0.35) / (n + 0.4),
    [SETTLE]: true,
    [UNWIND]: !last && part < 0.3,
  }[step];
  const paid = step === SETTLE && part > (n - 1 - i + 0.3) / (n + 0.3);
  const apart = step === UNWIND && part > 0.3;
  const missing = step === UNWIND && last;

  let distance = 0;
  if (step === MATCH && part < 0.35) distance = 0.8;
  if (apart) distance = last ? 1.5 : 0.9;

  let word = i ? '' : 'You pay';
  if (locked) word = 'Locked';
  if (paid) word = 'Settled';
  if (apart) word = 'Refunded';
  if (missing) word = 'Never locked';
  return {
    locked,
    paid,
    word,
    link: {
      gap: locked ? 0 : 0.5,
      lit: missing ? 0.12 : locked ? 1 : 0.42,
      done: paid ? 1 : 0,
      off: distance ? APART[n][i].map((value) => value * distance) : TOGETHER,
    },
  };
}

function captions(step, part, n, states) {
  const locked = states.filter((state) => state.locked).length;
  const paid = states.filter((state) => state.paid).length;
  const apart = part > 0.3;
  return [
    [
      part < 0.35 ? 'Matching' : n === 2 ? 'Direct swap' : `Loop of ${n}`,
      `${coinOf(H.give)} for ${coinOf(H.want)}, ${n} payments on ${n} chains`,
    ],
    [`${locked} of ${n} locked`, 'Nothing moves until every link is closed'],
    [paid === n ? 'Settled' : `${paid} of ${n} settled`, 'The secret is public, every lock opens'],
    [apart ? 'Everyone refunded' : 'One lock is missing', 'The others come free, no one loses a coin'],
  ][step];
}

export function storyPicture(time, dt) {
  const box = boxOf($('hv'));
  const section = boxOf($('protocol'));
  if (!H.legs || !onScreen(box) || !onScreen(section)) return null;

  const progress = clamp((64 - section.top) / (section.height - innerHeight)) * STEPS.length;
  const step = Math.min(UNWIND, Math.floor(progress));
  const part = clamp(progress - step);
  const n = H.legs.length;
  const states = H.legs.map((_, i) => paymentState(i, n, step, part));
  links.step(
    n,
    states.map((state) => state.link),
    dt,
    H.legs.map((leg) => leg.chain).join(),
  );

  [...$('hs').children].forEach((item, i) => {
    item.style.setProperty('--p', i < step ? 1 : i === step ? part.toFixed(3) : 0);
    if (i === step) item.firstChild.setAttribute('aria-current', 'step');
    else item.firstChild.removeAttribute('aria-current');
  });
  const [title, text] = captions(step, part, n, states);
  $('hv-b').textContent = title;
  $('hv-s').textContent = text;

  const narrow = box.width < 560;
  const picture = links.picture(box, time, [0, 0.1], narrow ? 0.66 : 0.74);
  links.label(
    box,
    H.legs.map((leg, i) => ({
      html: `${icon(leg.chain)}<b>${coins(leg.amt, leg.chain)}</b><span>${states[i].word || `${esc(leg.name)} pays`}</span>`,
      className: states[i].paid ? 'claimed' : states[i].locked ? 'locked' : '',
    })),
    narrow ? 112 : 96,
  );
  return { ...picture, ink: WHITE, accent: BLUE, grid: 0.12 };
}
