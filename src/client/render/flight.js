import { reducedMotion } from '../dom.js';
import { clamp, easeInOut, mix } from './math.js';

/**
 * Carries the links from one view of the site to the next. When the app opens, the object of the home page does
 * not disappear: it travels to its place in the app, and the interface settles around it.
 */
const DURATION = 820;

let figure = null;
let flight = null;

/** Center and scale of the object on screen, in CSS pixels. */
const figureOf = ({ x, y, w, h, at, zoom, turn }) => ({
  x: x + w / 2 + (at[0] * h) / 2,
  y: y + h / 2 - (at[1] * h) / 2,
  unit: (zoom * h) / 2,
  turn,
});

/** Each scene notes where it last drew the object. */
export const remember = (picture) => {
  if (!flight) figure = picture && figureOf(picture);
};

export const inFlight = () => !!flight;

/** Forgets a trip that has nowhere to land. */
export const cancelFlight = () => {
  flight = null;
};

/** Prepares the trip. Without a figure on screen, the object grows from the middle of the window. */
export function takeOff() {
  if (reducedMotion) return;
  const from = figure || { x: innerWidth / 2, y: innerHeight * 0.55, unit: 24, turn: [0.5, 0, 0.1] };
  flight = { from, start: 0 };
}

/** The shortest way round to an angle. */
const nearestTurn = (angle, target) =>
  target + Math.atan2(Math.sin(angle - target), Math.cos(angle - target));

/**
 * The picture of a flight at this moment, given the picture it should end on. Returns that picture unchanged once
 * the object has landed.
 */
export function flyTo(picture, now) {
  if (!flight) return picture;
  flight.start ||= now;
  const progress = clamp((now - flight.start) / DURATION);
  if (progress >= 1) {
    flight = null;
    return picture;
  }
  const p = easeInOut(progress);
  const to = figureOf(picture);
  const { from } = flight;
  const unit = Math.exp(mix(Math.log(from.unit), Math.log(to.unit), p));

  // a view as large as the window, whose dots line up with those of the final view
  const { cell } = picture;
  const left = picture.x - Math.ceil(picture.x / cell) * cell;
  const below = Math.max(0, innerHeight - picture.y - picture.h);
  const bottom = picture.y + picture.h + Math.ceil(below / cell) * cell;
  const w = innerWidth - left;
  const h = Math.ceil(bottom / cell) * cell;
  const center = [mix(from.x, to.x, p), mix(from.y, to.y, p)];
  return {
    ...picture,
    x: left,
    y: bottom - h,
    w,
    h,
    n: 3,
    links: [0, 1, 2].map(() => ({ gap: 0, lit: 1, done: 0 })),
    at: [(center[0] - left - w / 2) / (h / 2), -(center[1] - (bottom - h) - h / 2) / (h / 2)],
    zoom: unit / (h / 2),
    turn: from.turn.map((angle, axis) => mix(nearestTurn(angle, to.turn[axis]), to.turn[axis], p)),
    keep: undefined,
    grid: 0,
    pulse: 0,
    reveal: 2,
  };
}
