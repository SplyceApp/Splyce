import { CHAINS } from '../shared/chains.js';
import { elapsed } from './format.js';

export const $ = (id) => document.getElementById(id);

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Makes text safe inside HTML and inside attributes. */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export const icon = (key) => `<img class="mi" src="/i/${key}.svg" alt="" width="20" height="20">`;

/** The chains of a route: icon, line, icon, line, icon. */
export const routeIcons = (keys) => `<span class="path">${keys.map(icon).join('<i></i>')}</span>`;

export const coinLabel = (key, network) =>
  `<span class="a">${icon(key)}<span><b>${CHAINS[key].coin}</b> <small>${esc(network)}</small></span></span>`;

/** Three squares that blink in turn. */
export const BUSY = '<span class="busy" aria-hidden="true"><i></i><i></i><i></i></span>';

/** The waiting bar, with what is being waited for and since when. */
export const waitingBar = (text, since) =>
  `<div class="wait"><div class="sweep"></div><div><span>${text}</span><span data-since="${since}"></span></div></div>`;

/** Keeps every "since" counter on the page up to date. */
export function refreshCounters() {
  for (const element of document.querySelectorAll('[data-since]')) {
    const text = elapsed((Date.now() - Number(element.dataset.since)) / 1000);
    if (element.textContent !== text) element.textContent = text;
  }
}

export function table(columns, rows, empty = '') {
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  const head = columns.map(([title, className = '']) => `<th class="${className}">${title}</th>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

export function onClick(id, handler) {
  const element = $(id);
  if (element) element.onclick = handler;
}

let toastTimer;
/** A short message at the bottom of the page. It is a popover, so that it also shows above an open dialog. */
export function toast(message) {
  const element = $('toast');
  element.hidePopover();
  element.showPopover();
  element.textContent = message;
  element.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('on'), 4200);
}

export const copy = (text, message) =>
  navigator.clipboard.writeText(text).then(
    () => toast(message),
    () => toast('Your browser blocked the copy.'),
  );

/** Every dialog closes from its button and from a press outside of it. */
export function setupDialogs() {
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
    });
  }
}

export const toTop = () => scrollTo({ top: 0, behavior: 'instant' });
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
