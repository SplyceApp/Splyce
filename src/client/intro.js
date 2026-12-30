import { pause, reducedMotion } from './dom.js';
import { playHero, skipHero } from './home/scene.js';

/**
 * The opening of the site, once per session. The styles do most of the work; this starts the loops of the hero,
 * and ends the sequence at the first sign that the visitor wants to move on.
 */
const LENGTH_MS = 3000;
const root = document.documentElement;

export async function playIntro() {
  if (reducedMotion || root.classList.contains('ready')) return;
  try {
    sessionStorage.setItem('splyce.intro', '1');
  } catch {
    // it will simply play again
  }
  playHero();
  const finish = () => root.classList.add('ready');
  const skip = () => {
    finish();
    skipHero();
  };
  for (const event of ['pointerdown', 'wheel', 'keydown', 'touchmove']) {
    addEventListener(event, skip, { once: true, passive: true });
  }
  await pause(LENGTH_MS);
  finish();
  for (const event of ['pointerdown', 'wheel', 'keydown', 'touchmove']) removeEventListener(event, skip);
}
