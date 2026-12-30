/**
 * A face for every person and every wallet: a small mirrored pattern drawn from their name, in the same squares as
 * the rest of the site. The same name always gives the same face.
 */
const SIZE = 8;

function* bitsOf(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  for (;;) {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    state ^= state >>> 16;
    yield (state >>> 0) / 2 ** 32;
  }
}

export function avatar(name) {
  const bits = bitsOf(name);
  let path = '';
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE / 2; x++) {
      const draw = bits.next().value;
      if (draw < 0.42) continue;
      const r = draw > 0.72 ? 0.44 : 0.26;
      for (const cx of [x + 0.5, SIZE - x - 0.5]) {
        path += `M${(cx - r).toFixed(2)} ${(y + 0.5 - r).toFixed(2)}h${2 * r}v${2 * r}h-${2 * r}z`;
      }
    }
  }
  return `<svg class="av" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg>`;
}
