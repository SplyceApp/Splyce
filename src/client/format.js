import { CHAINS, MICRO } from '../shared/chains.js';
import { S } from './store.js';

/** Numbers and times, as people read them. */

export function amount(micro) {
  const value = micro / MICRO;
  const digits = value >= 1000 ? 2 : value >= 10 ? 3 : value >= 1 ? 4 : 6;
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

export const coins = (micro, key) => `${amount(micro)} ${CHAINS[key].coin}`;

export function dollars(value) {
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  const cents = value < 100;
  return (
    '$' +
    value.toLocaleString('en-US', {
      maximumFractionDigits: cents ? 2 : 0,
      minimumFractionDigits: cents && value % 1 ? 2 : 0,
    })
  );
}

export function duration(seconds) {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1).replace('.0', '')} h`;
}

/** 7 s, 1:05, 12:40 */
export function elapsed(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function ago(time) {
  const seconds = Math.max(0, (S.server?.now || Date.now() / 1000) - time);
  return seconds < 60 ? 'just now' : `${duration(seconds)} ago`;
}

export const clock = (time) =>
  new Date(time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const shortAddress = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
