/**
 * Draws a hash as a picture: a 16 by 16 grid with one square per bit, read left to right from the top.
 * Bits that are set are large squares, the others are small dots.
 *
 * @param {string} hash 64 hex characters
 * @returns {string} an SVG that takes the current text color
 */
export function seal(hash) {
  const cells = [];
  for (let bit = 0; bit < 256; bit++) {
    const nibble = parseInt(hash[bit >> 2], 16);
    const on = (nibble >> (3 - (bit % 4))) & 1;
    const x = (bit % 16) * 10;
    const y = Math.floor(bit / 16) * 10;
    cells.push(
      on
        ? `<path d="M${x + 0.8} ${y + 0.8}h8.4v8.4h-8.4z"/>`
        : `<path d="M${x + 4} ${y + 4}h2v2h-2z" opacity=".45"/>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" fill="currentColor">${cells.join('')}</svg>`;
}
