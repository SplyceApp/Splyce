import { $ } from '../dom.js';

/** The refund clock: drag the time to see who can still act in a swap between three people. */

const PEOPLE = [
  ['You', 120],
  ['Party 3', 150],
  ['Party 2', 180],
];
const RANGE = 210;

function minutes(value) {
  if (value < 60) return `${value} min`;
  const rest = value % 60;
  return `${Math.floor(value / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}

function explain(time) {
  if (time < 120) return 'Every lock is in place and everyone can still collect. You go first.';
  if (time < 150) {
    return 'Your window is closed. If you never collected, the payment meant for you goes back to its sender.';
  }
  if (time < 180) return 'Only party 2 can still collect.';
  return 'Every deadline has passed. Coins nobody collected are back with their senders.';
}

function draw() {
  const time = Number($('ck-r').value);
  $('ck').textContent = time ? minutes(time) : 'Start';
  $('ck-t').textContent = explain(time);
  [...$('ck-l').children].forEach((row, i) => {
    const deadline = PEOPLE[i][1];
    row.style.setProperty('--n', Math.min(time, deadline) / RANGE);
    row.classList.toggle('x', time >= deadline);
    row.lastChild.textContent = time < deadline ? `${minutes(deadline - time)} left` : 'Refunded';
  });
}

export function setupClock() {
  $('ck-l').innerHTML = PEOPLE.map(
    ([name, deadline]) =>
      `<div class="rw" style="--e:${deadline / RANGE}"><span>${name}</span><div class="bar"></div><span></span></div>`,
  ).join('');
  $('ck-r').oninput = draw;
  draw();
}
