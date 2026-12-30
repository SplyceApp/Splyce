export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));

export const smoothstep = (from, to, value) => {
  const x = clamp((value - from) / (to - from));
  return x * x * (3 - 2 * x);
};

/** Mixes two numbers, or two lists of numbers. */
export const mix = (a, b, p) =>
  Array.isArray(a) ? a.map((value, i) => mix(value, b[i], p)) : a + (b - a) * p;

export const easeInOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
export const easeOut = (x) => 1 - (1 - x) ** 4;

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
