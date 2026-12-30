import { $, esc, icon } from '../dom.js';
import { coins } from '../format.js';
import { cancelFlight, flyTo, inFlight, remember } from '../render/flight.js';
import { APART, createLinks, TOGETHER } from '../render/links.js';
import { mix } from '../render/math.js';
import { BLUE, boxOf, ease, INK, keepClear, onScreen, wake, WHITE } from '../render/stage.js';
import { S } from '../store.js';

/**
 * The settlement view of the app: the links, their labels and the four steps under them.
 *
 * @typedef {object} Figure
 * @property {{chain: string, amt: number, state: string}[]} legs
 * @property {{name: string, you?: boolean, gone?: boolean}[]} people who makes each payment
 * @property {string} title
 * @property {string} text
 * @property {number} [active]  index of the payment everyone is waiting for
 * @property {boolean} [search] true while an offer waits for someone: the other loops drift around yours
 * @property {number[]} [steps] how far each of the four steps is, 0 to 1
 */

const IDLE_STEPS = [0, 0, 0, 0];
const FAILED = ['refunded', 'refunding', 'cancelled'];

let links;
/** @type {Figure | null} */
let figure = null;
let pulse = 0;

export function setupFigure() {
  links = createLinks($('stage'));
}
export const remeasureFigure = () => links.remeasure();

/** Makes the object land closed, as it left the home page, before it takes its real shape. */
export const landClosed = () => links.snap({ gap: 0, lit: 1 });

function labelWord(leg, person) {
  const words = { locked: 'Locked', claimed: 'Settled', refunded: 'Refunded' };
  if (words[leg.state]) return words[leg.state];
  if (person?.you) return 'You pay';
  return person?.gone ? person.name : `${esc(person?.name || '')} pays`;
}

function drawSteps({ steps = IDLE_STEPS }) {
  const state = S.ring?.state;
  const failed = FAILED.includes(state);
  const second = state === 'cancelled' ? 'Cancelled' : failed ? 'Refunded' : 'Locked';
  $('flow').innerHTML = ['Matched', second, 'Collected', 'Settled']
    .map((name, i) => {
      const progress = failed && i > 0 ? Number(i === 1 && state !== 'refunding') : steps[i];
      const reached = steps[i] >= 1 || (failed && i === 1);
      return `<li class="${reached ? 'on' : ''}${state === 'done' ? ' ok' : ''}" style="--v:${progress}">${name}</li>`;
    })
    .join('');
}

/** @param {Figure} next */
export function setFigure(next) {
  figure = {
    ...next,
    labels: next.legs.map((leg, i) => ({
      html: `${icon(leg.chain)}<b>${coins(leg.amt, leg.chain)}</b><span>${labelWord(leg, next.people[i])}</span>`,
      className: leg.state,
    })),
  };
  drawSteps(next);
  $('mid-b').textContent = next.title;
  $('mid-p').textContent = next.text;
  const n = next.legs.length;
  $('ins-s').textContent = S.ring ? `Swap ${S.ring.id.slice(0, 8)}` : `${n} payments, ${n} chains`;
  wake();
}

function goalFor(leg, i, n, time) {
  const shut = leg.state === 'locked' || leg.state === 'claimed';
  const goal = {
    gap: shut ? 0 : 0.5,
    lit: shut ? 1 : S.ring ? 0.28 : 0.78,
    done: leg.state === 'claimed' ? 1 : 0,
    off: ['refunded', 'cancelled'].includes(S.ring?.state) ? APART[n][i] : TOGETHER,
  };
  if (inFlight()) return { gap: 0, lit: 1, done: 0, off: TOGETHER };
  if (i === figure.active) {
    // the loop everyone waits for breathes, half open
    const breath = 0.5 + 0.5 * Math.sin(time * 2.6);
    goal.gap = mix(0.5, 0.2, breath);
    goal.lit = mix(0.3, 0.85, breath);
  }
  if (figure.search && i > 0) {
    // nobody there yet: a dim loop drifts by, looking for its place
    goal.lit = 0.2 + 0.14 * Math.sin(time * 1.7);
    goal.off = [
      0.75 + 0.5 * Math.sin(time * 0.62),
      0.5 * Math.sin(time * 0.93),
      0.45 * Math.cos(time * 0.71),
    ];
  }
  return goal;
}

/** The caption at the bottom left stays readable while rings pass behind it. */
function captionArea(box) {
  const text = boxOf($('mid-b').parentElement);
  return keepClear(box, text.left - 30, text.top, text.right, text.bottom + 30);
}

export function appScene({ time, dt, now }) {
  const box = boxOf($('stage'));
  const hidden = S.page !== 'swap' || !onScreen(box);
  if (hidden) cancelFlight(); // on a phone the view sits below the ticket
  if (hidden || !figure) {
    remember(null);
    return { views: [] };
  }
  const n = figure.legs.length;
  const flying = inFlight();
  links.step(
    n,
    figure.legs.map((leg, i) => goalFor(leg, i, n, time)),
    dt,
    figure.legs.map((leg) => leg.chain).join() + S.net,
  );
  pulse = ease(pulse, figure.search || figure.active >= 0 ? 1 : 0, dt, 600);

  const narrow = box.width < 560;
  const picture = {
    ...links.picture(box, time, [0, 0.1], narrow ? 0.6 : 0.52),
    ink: S.light ? INK : WHITE,
    accent: BLUE,
    invert: S.light,
    grid: S.light ? 0.1 : 0.13,
    pulse,
    keep: captionArea(box),
  };
  links.label(box, flying ? [] : figure.labels, narrow ? 86 : 0);
  remember(picture);
  return { views: [flyTo(picture, now)] };
}
