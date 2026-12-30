import { $, reducedMotion } from '../dom.js';
import { view } from '../store.js';
import { createGrain } from './grain.js';
import { rgb } from './math.js';

/**
 * The animation loop. The page has a single canvas; each view of the site registers a function that returns the
 * pictures to draw this frame. Nothing runs while there is nothing to see, or while the tab is hidden.
 */

export const WHITE = [0.96, 0.965, 0.98];
export const INK = [0.03, 0.03, 0.035];
export const BLUE = rgb('#3D70FF');

const FRAME_MS = 30;
const start = performance.now();
const scenes = {};

export const registerScene = (name, scene) => {
  scenes[name] = scene;
};

/** Where the pointer is, and the same smoothed, from -1 to 1. */
export const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, left: -1e4, top: -1e4 };

let grain = null;
let frame = 0;
let last = 0;
let hadPictures = false;

export const hasCanvas = () => !!grain;

/** Moves a value towards its goal at the same speed whatever the frame rate. */
export const ease = (value, goal, dt, ms) =>
  reducedMotion ? goal : value + (goal - value) * (1 - Math.exp(-dt / ms));

export function wake() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(loop);
}

function loop(now) {
  frame = 0;
  if (!reducedMotion && now - last < FRAME_MS) return wake();
  const dt = Math.min(80, now - last);
  last = now;
  pointer.x = ease(pointer.x, pointer.targetX, dt, 350);
  pointer.y = ease(pointer.y, pointer.targetY, dt, 350);

  const time = reducedMotion ? 14 : (now - start) / 1000 + 8;
  const { views, alive } = scenes[view()]({ time, dt, now });
  if (grain && (views.length || hadPictures)) grain.draw(views);
  hadPictures = views.length > 0;
  if (!reducedMotion && (hadPictures || alive)) wake();
}

export const boxOf = (element) => element.getBoundingClientRect();
export const onScreen = (box) => box.bottom > 0 && box.top < innerHeight && box.width > 4 && box.height > 4;

const cellSize = () => (innerWidth < 760 ? 4 : 5);

/** The fields of a picture that fills a box of the page. */
export function pictureIn(box, time) {
  const half = box.height / 2;
  return {
    x: box.left,
    y: box.top,
    w: box.width,
    h: box.height,
    cell: cellSize(),
    time,
    pointer: [(pointer.left - box.left - box.width / 2) / half, -(pointer.top - box.top - half) / half],
  };
}

/** The rectangle some text covers, in the units of the picture, so that no dot passes under it. */
export function keepClear(box, left, top, right, bottom) {
  const half = box.height / 2;
  const toUnits = (x, y) => [(x - box.left - box.width / 2) / half, -(y - box.top - half) / half];
  const a = toUnits(left, top);
  const b = toUnits(right, bottom);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / 2, (a[1] - b[1]) / 2];
}

export function setupStage() {
  try {
    grain = createGrain($('gl'));
  } catch (error) {
    console.warn('The background animation could not start.', error);
  }
  if (!reducedMotion) {
    addEventListener(
      'pointermove',
      (event) => {
        pointer.targetX = (event.clientX / innerWidth) * 2 - 1;
        pointer.targetY = (event.clientY / innerHeight) * 2 - 1;
        pointer.left = event.clientX;
        pointer.top = event.clientY;
      },
      { passive: true },
    );
  }
  new ResizeObserver(wake).observe(document.body);
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', wake);
}
