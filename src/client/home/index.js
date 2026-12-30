import { $ } from '../dom.js';
import { on, view } from '../store.js';
import { refreshBar, setupBar, setWant } from './bar.js';
import { setupClock } from './clock.js';
import { setupDevelopers } from './developers.js';
import { drawChains, drawLive, setupLive } from './live.js';
import { drawPeople, setupPeople } from './people.js';
import { setupStory } from './story.js';

function pickChain(key) {
  setWant(key);
  $('ask').scrollIntoView({ block: 'center' });
}

export function setupHome() {
  setupStory();
  setupBar();
  setupPeople();
  setupClock();
  setupDevelopers();
  setupLive();
  drawChains(pickChain);

  let first = true;
  on('home:changed', drawPeople);
  on('server', () => {
    if (view() !== 'home') return;
    drawChains(pickChain);
    drawLive();
    if (first) refreshBar(0);
    first = false;
  });
}
