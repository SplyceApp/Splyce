/** Small helpers for bytes, hex and SHA-256. They run in the browser, in Workers and in Node. */

export const toHex = (bytes) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const fromHex = (hex) => new Uint8Array((hex.match(/../g) || []).map((pair) => parseInt(pair, 16)));

export const sha256Hex = async (bytes) => toHex(await crypto.subtle.digest('SHA-256', bytes));

export const randomHex = (length) => toHex(crypto.getRandomValues(new Uint8Array(length)));
