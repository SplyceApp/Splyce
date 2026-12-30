import { enterApp, leaveApp } from './app/index.js';
import { refresh } from './app/poll.js';
import { H } from './home/state.js';
import { pause, reducedMotion, toTop } from './dom.js';
import { landClosed } from './app/figure.js';
import { takeOff } from './render/flight.js';
import { emit, on, S, swapInProgress, view } from './store.js';

/** Moves between the two views of the site, the home page and the app, without loading a new page. */

const FADE_MS = 180;
const ENTER_MS = 1200;
const root = document.documentElement;

let entering;
let moving = false;

/** The app opens on the swap written in the bar of the home page. */
function carryOrder() {
  if (H.touched && !swapInProgress() && S.net === 'practice') {
    emit('order', { give: H.give, want: H.want, amt: H.amt, route: H.route });
  }
  H.touched = false;
}

/** Lets the interface settle in, one part after the other. */
export function animateEntrance() {
  root.classList.add('entering');
  clearTimeout(entering);
  entering = setTimeout(() => root.classList.remove('entering'), ENTER_MS);
}

export async function show(next, { push = true } = {}) {
  if (moving) return;
  if (view() === next) return toTop();

  if (!reducedMotion) {
    moving = true;
    root.classList.add('leaving', 'ready');
    await pause(FADE_MS);
    root.classList.remove('leaving');
    animateEntrance();
    moving = false;
  }
  document.body.dataset.view = next;
  if (push) history.pushState({}, '', next === 'app' ? '/app' : '/');
  toTop();

  if (next === 'app') {
    enterApp({ animate: !reducedMotion });
    carryOrder();
  } else {
    leaveApp();
    landClosed();
    takeOff();
    refresh();
  }
}

export function setupRouter() {
  on('view', (next) => show(next));
  addEventListener('popstate', () => show(location.pathname === '/app' ? 'app' : 'home', { push: false }));
  for (const link of document.querySelectorAll('[data-go]')) {
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      if (link.id === 'hgo') H.touched = true;
      show(link.dataset.go);
    });
  }
}
