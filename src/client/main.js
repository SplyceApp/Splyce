import { setupApp, enterApp } from './app/index.js';
import { appScene, remeasureFigure } from './app/figure.js';
import { readLink } from './app/compose.js';
import { refresh } from './app/poll.js';
import { $, setupDialogs } from './dom.js';
import { setupHome } from './home/index.js';
import { forgetTextures, homeScene } from './home/scene.js';
import { remeasureStory } from './home/story.js';
import { playIntro } from './intro.js';
import { registerScene, setupStage, wake } from './render/stage.js';
import { animateEntrance, setupRouter } from './router.js';
import { emit, view } from './store.js';
import { drawWalletButton, drawWalletDialog } from './wallet/dialog.js';
import { setupWallets } from './wallet/connect.js';

/** Starts the site. The page is served with its view already set, so nothing moves while it loads. */

setupStage();
registerScene('home', homeScene);
registerScene('app', appScene);
setupDialogs();
readLink();
setupHome();
setupApp();
setupRouter();
setupWallets(drawWalletDialog);
drawWalletButton();
$('noshow').onclick = () => emit('noshow');

if (view() === 'app') {
  animateEntrance();
  enterApp({ animate: false });
} else {
  refresh();
}
playIntro();
wake();

// labels and letters are measured again once the fonts are there
document.fonts?.ready.then(() => {
  remeasureFigure();
  remeasureStory();
  forgetTextures();
  wake();
});
if (location.hash.length > 1) {
  setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 60);
}
