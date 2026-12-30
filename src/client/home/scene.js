import { $, reducedMotion } from '../dom.js';
import { flyTo, inFlight, remember } from '../render/flight.js';
import { createLinks } from '../render/links.js';
import { easeOut, mix, smoothstep } from '../render/math.js';
import { BLUE, boxOf, ease, INK, keepClear, onScreen, pictureIn, pointer, WHITE } from '../render/stage.js';
import { storyPicture } from './story.js';

/** The pictures of the home page. Only those on screen are drawn. */

const MARK = new Path2D(
  'M55 8V19H23.75a3.75 3.75 0 0 0 0 7.5H33.8L26.8 37.5H23.75A14.75 14.75 0 0 1 23.75 8ZM9 56V45H40.25a3.75 3.75 0 0 0 0-7.5H30.2L37.2 26.5H40.25A14.75 14.75 0 0 1 40.25 56Z',
);

/** Where the three loops come from during the intro. */
const FAR = [
  [-3.4, 1.3, 0.4],
  [3.2, 1.7, -0.5],
  [0.4, -3.4, 0.5],
];
const INTRO_DELAY = 1050;
const INTRO_FLIGHT = 1300;

let introStart = 0;
let reveal = 0;
let art = null;
const pair = createLinks();

/** Starts the intro: the loops of the hero arrive from three sides and close on each other. */
export const playHero = () => {
  introStart = performance.now();
};
export const skipHero = () => {
  introStart = 0;
};

function heroLinks(now) {
  if (!introStart) return [0, 1, 2].map(() => ({ gap: 0, lit: 1, done: 0 }));
  const time = now - introStart - INTRO_DELAY;
  if (time > INTRO_FLIGHT + 700) introStart = 0;
  return FAR.map((far, i) => {
    const p = easeOut(smoothstep(0, INTRO_FLIGHT, time - i * 110));
    return {
      off: far.map((value) => value * (1 - p)),
      gap: 0.5 * (1 - smoothstep(0.86, 1, p)),
      lit: mix(0.3, 1, smoothstep(0.8, 1, p)),
      done: 0,
    };
  });
}

function textArea(hero) {
  const text = boxOf($('hero').querySelector('.t'));
  return keepClear(
    hero,
    text.left - 10,
    text.top + 40,
    Math.min(text.right, text.left + 640),
    text.bottom - 26,
  );
}

function heroPicture(box, time, now, narrow) {
  const hero = { left: 0, top: box.top, width: box.width, height: box.height };
  const aspect = box.width / box.height;
  return {
    ...pictureIn(hero, time),
    kind: 1,
    n: 3,
    zoom: narrow ? 0.132 : Math.min(0.36, aspect * 0.24),
    at: narrow ? [0, 0.6] : [aspect * 0.5, 0.17],
    turn: [0.5 + Math.sin(time * 0.16) * 0.14 + pointer.y * 0.1, 0.7 + time * 0.1 + pointer.x * 0.16, 0.1],
    links: heroLinks(now),
    wave: narrow ? 0.8 : 1,
    keep: textArea(hero),
    ink: WHITE,
    accent: BLUE,
    reveal,
  };
}

function drawArt(key, width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  paint(context, width, height);
  return { key, canvas };
}

/** The textures: the name in the footer, and the mark struck on the coin. */
function textures() {
  art ??= {
    word: drawArt('word', 2048, 900, (context, width, height) => {
      context.font = '600 400px Funnel';
      context.letterSpacing = '-18px';
      context.textAlign = 'center';
      const scale = (width * 0.97) / context.measureText('Splyce').width;
      context.setTransform(scale, 0, 0, scale, width / 2, height * 0.8);
      context.fillText('Splyce', -6, 0);
    }),
    coin: drawArt('coin', 1024, 1024, (context) => {
      context.setTransform(9.6, 0, 0, 9.6, 204, 204);
      context.fill(MARK);
    }),
  };
  return art;
}
/** Called once the fonts are loaded, so that the name is drawn with the right one. */
export const forgetTextures = () => {
  art = null;
};

function vaultPicture(box, time, narrow) {
  return {
    ...pictureIn(box, time),
    kind: 4,
    zoom: Math.min(0.34, (box.width / box.height) * (narrow ? 0.32 : 0.22)),
    at: [0, 0],
    turn: [0.48 + pointer.y * 0.1, 0.62 + Math.sin(time * 0.2) * 0.2 + pointer.x * 0.16, 0],
    ink: INK,
    invert: true,
  };
}

function coinPicture(box, time) {
  return {
    ...pictureIn(box, time),
    kind: 2,
    zoom: Math.min(0.47, (box.width / box.height) * 0.44),
    at: [0, 0],
    turn: [0.24 + pointer.y * 0.12, Math.sin(time * 0.45) * 0.95 + pointer.x * 0.2, 0],
    ink: [1, 1, 1],
    art: textures().coin,
    levels: 4,
  };
}

export function homeScene({ time, dt, now }) {
  const narrow = innerWidth < 760;
  const views = [];
  const draw = (id, picture) => {
    const box = boxOf($(id));
    if (onScreen(box)) views.push(picture(box));
  };

  $('head').classList.toggle('on', scrollY > 24);
  if (!introStart || now - introStart > INTRO_DELAY - 300) reveal = ease(reveal, 1.05, dt, 900);

  const hero = boxOf($('hero'));
  if (onScreen(hero)) {
    const picture = heroPicture(hero, time, now, narrow);
    if (inFlight()) views.push(flyTo(picture, now));
    else views.push(picture);
    remember(picture);
  } else {
    remember(null);
  }

  const story = storyPicture(time, dt);
  if (story) views.push(story);

  draw('p-vault', (box) => vaultPicture(box, time, narrow));
  draw('p-link', (box) => {
    const closed = [0, 1, 2].map(() => ({ gap: 0, lit: 1 }));
    pair.step(3, closed, dt, 'closed');
    return { ...pair.picture(box, time + 3, [0, 0], 0.8), ink: INK, invert: true };
  });
  draw('p-coin', (box) => coinPicture(box, time));
  draw('p-word', (box) => ({
    ...pictureIn({ left: 0, top: box.top, width: innerWidth, height: box.height }, time),
    kind: 3,
    ink: WHITE,
    art: textures().word,
    levels: 4,
  }));

  const networks = onScreen(boxOf($('rh')));
  if (networks) {
    // the line that crosses the table once a minute
    $('rh').style.setProperty('--now', reducedMotion ? 0.4 : ((time % 60) / 60).toFixed(4));
  }
  return { views, alive: networks };
}
