import { CHAIN_KEYS, CHAINS } from '../../shared/chains.js';
import { $, esc, icon } from '../dom.js';
import { emit, isPractice, S, view } from '../store.js';
import { copyLink } from './compose.js';

/** Search and commands (Ctrl K). It understands "0.1 btc to sol" as well as the names of pages. */

const SMALL_WORDS = ['to', 'for', 'swap', 'on', 'in'];
const MAX_SWAPS = 4;

let selected = 0;

const matches = (word) =>
  CHAIN_KEYS.filter((key) =>
    [key, CHAINS[key].coin.toLowerCase(), CHAINS[key].name.toLowerCase()].some(
      (name) => name === word || (word.length > 1 && name.startsWith(word)),
    ),
  );

/** Reads an amount and up to two coins out of what was typed. */
function parse(query) {
  const words = query
    .toLowerCase()
    .split(/[\s,>]+/)
    .filter((word) => word && !SMALL_WORDS.includes(word));
  const amt = words.find((word) => /^\d*\.?\d+$/.test(word));
  const coins = words
    .filter((word) => word !== amt)
    .map(matches)
    .filter((keys) => keys.length);
  return { amt, coins };
}

function swapCommands({ amt, coins }) {
  const [gives, wants] = coins;
  if (!gives) return [];
  const name = (key) => `${CHAINS[key].coin} on ${CHAINS[key].name}`;
  const pairs = wants
    ? gives.flatMap((give) => wants.filter((want) => want !== give).map((want) => [give, want]))
    : gives.slice(0, 3).map((give) => [give, give === 'sol' ? 'btc' : 'sol']);
  return pairs.slice(0, MAX_SWAPS).map(([give, want]) => ({
    icon: icon(give),
    title: `Swap ${amt ? `${amt} ` : ''}${name(give)}${wants ? ` to ${name(want)}` : ''}`,
    group: '',
    run: () => emit('order', { give, want, ...(amt ? { amt: String(Number(amt)) } : { sameValue: true }) }),
  }));
}

function commands() {
  const page = (title, id) => ({ title, group: 'Page', run: () => emit('page', id) });
  return [
    page('Go to swap', 'swap'),
    page('Go to order book', 'book'),
    page('Go to activity', 'activity'),
    page('Go to balances', 'balances'),
    { title: 'Copy a link to this swap', group: 'Action', run: copyLink },
    { title: 'Run a no-show test', group: 'Action', run: () => emit('noshow') },
    {
      title: S.wallet ? 'Open your wallet' : 'Connect a wallet',
      group: 'Action',
      run: () => $('who').click(),
    },
    {
      title: isPractice() ? 'Switch to testnet' : 'Switch to practice',
      group: 'Network',
      run: () => emit('net', isPractice() ? 'testnet' : 'practice'),
    },
    { title: S.light ? 'Dark theme' : 'Light theme', group: 'View', run: () => $('theme').click() },
    {
      title: 'Read the lock contract',
      group: 'Developers',
      run: () => open('/SplyceLock.sol', '_blank', 'noopener'),
    },
    { title: 'Back to the website', group: 'Page', run: () => emit('view', 'home') },
  ];
}

function results() {
  const query = $('pal-i').value.trim();
  const parsed = parse(query);
  const text = query.toLowerCase();
  const found = commands().filter(
    ({ title, group }) =>
      !text || (parsed.coins.length < 2 && `${title} ${group}`.toLowerCase().includes(text)),
  );
  return [...swapCommands(parsed), ...found];
}

function choose(command) {
  $('pal').close();
  command.run();
}

function draw() {
  const list = results();
  selected = Math.min(selected, Math.max(0, list.length - 1));
  $('pal-l').innerHTML =
    list
      .map(
        (command, i) =>
          `<button role="option" aria-selected="${i === selected}">${command.icon || '<span></span>'}<span>${esc(command.title)}</span><small>${command.group}</small></button>`,
      )
      .join('') || '<p class="empty">Nothing found. Try a coin or a page.</p>';
  [...$('pal-l').querySelectorAll('button')].forEach((button, i) => {
    button.onclick = () => choose(list[i]);
    button.onpointermove = () => {
      if (selected === i) return;
      selected = i;
      [...$('pal-l').children].forEach((other, k) => other.setAttribute('aria-selected', k === i));
    };
  });
}

function openPalette() {
  if (view() !== 'app') emit('view', 'app');
  $('pal-i').value = '';
  selected = 0;
  draw();
  $('pal').showModal();
}

export function setupPalette() {
  $('srch').onclick = openPalette;
  $('pal-i').oninput = () => {
    selected = 0;
    draw();
  };
  $('pal-i').onkeydown = (event) => {
    const list = results();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!list.length) return;
      selected = (selected + (event.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length;
      draw();
      $('pal-l').children[selected].scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (list[selected]) choose(list[selected]);
    }
  };
  addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!$('pal').open) openPalette();
    }
  });
}
