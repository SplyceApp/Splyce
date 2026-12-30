import { reducedMotion } from '../dom.js';
import { rotation } from './grain.js';
import { clamp, mix } from './math.js';
import { ease, pictureIn, pointer } from './stage.js';

/**
 * The object at the center of Splyce: two, three or four closed loops, one for each payment of a swap.
 * Three loops are Borromean rings. No two of them are linked, yet the three together hold: take one out and the
 * others come free. That is exactly how a swap settles.
 */

/** Where each loop drifts to when a swap comes apart. */
export const APART = {
  2: [
    [-0.9, 0, 0],
    [0.9, 0, 0],
  ],
  3: [
    [-1, 0.5, 0.3],
    [0.9, 0.7, -0.4],
    [0.2, -1.1, 0.4],
  ],
  4: [
    [0.7, 0.7, 0],
    [-0.7, 0.7, 0],
    [-0.7, -0.7, 0],
    [0.7, -0.7, 0],
  ],
};
export const TOGETHER = [0, 0, 0];

/** The two ends of every loop, to hang a label on. */
const ENDS = {
  2: [
    [
      [-2.2, 0, 0],
      [0.7, 0, 0],
    ],
    [
      [-0.7, 0, 0],
      [2.2, 0, 0],
    ],
  ],
  3: [
    [
      [-1.5, 0, 0],
      [1.5, 0, 0],
    ],
    [
      [0, -1.5, 0],
      [0, 1.5, 0],
    ],
    [
      [0, 0, -1.5],
      [0, 0, 1.5],
    ],
  ],
  4: [0, 1, 2, 3].map((i) => {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const end = [Math.cos(angle) * 1.9, Math.sin(angle) * 1.9, 0];
    return [end, end];
  }),
};
/** The side of the picture each label sits on. */
const SIDES = { 2: 'LR', 3: 'LRL', 4: 'RLLR' };
/** How much room each arrangement needs, in units of the object. */
const REACH = { 2: 2.45, 3: 1.85, 4: 2.25 };

const NARROW = 560;

/**
 * Creates the object, with labels when it is given an element to put them in.
 *
 * @param {HTMLElement} [element]
 */
export function createLinks(element) {
  let count = 3;
  let key = '';
  let entrance = 0;
  let projection = null;
  const states = [0, 1, 2, 3].map(() => ({ gap: 0.34, lit: 0.4, done: 0, off: [0, 0, 0] }));

  let lines;
  const tags = [];
  if (element) {
    element.insertAdjacentHTML('afterbegin', '<svg class="ln" aria-hidden="true"></svg>');
    lines = element.querySelector('.ln');
    for (let i = 0; i < 4; i++) {
      const tag = document.createElement('div');
      tag.className = 'tag';
      tag.hidden = true;
      element.append(tag);
      tags.push({ element: tag, html: '', width: 0, height: 0 });
    }
  }

  /** Moves every loop towards its goal. A new key means a new swap: the object makes its entrance again. */
  function step(n, goals, dt, newKey) {
    if (newKey !== key) {
      key = newKey;
      count = n;
      entrance = 0;
    }
    entrance = ease(entrance, 1, dt, 420);
    goals.forEach((goal, i) => {
      const state = states[i];
      state.gap = ease(state.gap, goal.gap, dt, 260);
      state.lit = ease(state.lit, goal.lit, dt, 260);
      state.done = ease(state.done, goal.done || 0, dt, 260);
      state.off = mix(state.off, goal.off || TOGETHER, reducedMotion ? 1 : 1 - Math.exp(-dt / 480));
    });
  }

  /** Puts every loop in place at once. */
  function snap(state) {
    for (const link of states) Object.assign(link, { done: 0, off: [...TOGETHER] }, state);
  }

  /** The picture of the object inside a box. `at` is its center and `wide` the share of the width it may take. */
  function picture(box, time, at = [0, 0.06], wide = 0.74) {
    const room = Math.min(box.width * wide, box.height * 0.84) / box.height;
    const zoom = (room / REACH[count]) * (0.9 + 0.1 * entrance);
    const turn =
      count === 4
        ? [0.62 + pointer.y * 0.1, 0.42 + Math.sin(time * 0.22) * 0.16 + pointer.x * 0.14, 0.06]
        : [
            0.56 + Math.sin(time * 0.17) * 0.1 + pointer.y * 0.1,
            0.66 + Math.sin(time * 0.23) * 0.22 + pointer.x * 0.16,
            0.08,
          ];
    projection = { matrix: rotation(turn), zoom, at };
    return {
      ...pictureIn(box, time),
      kind: 1,
      n: count,
      zoom,
      at,
      turn,
      links: states.slice(0, count),
      reveal: 0.25 + 0.9 * entrance,
    };
  }

  /** Projects a point of the object to pixels inside the box. */
  function project([x, y, z], box) {
    const { matrix: m, zoom, at } = projection;
    const half = box.height / 2;
    return [
      box.width / 2 + (at[0] + (m[0] * x + m[1] * y + m[2] * z) * zoom) * half,
      half - (at[1] + (m[3] * x + m[4] * y + m[5] * z) * zoom) * half,
    ];
  }

  /** Writes a label and measures it, only when its content changed. */
  function fill(tag, item) {
    if (tag.html !== item.html) {
      tag.element.innerHTML = tag.html = item.html;
      tag.width = 0;
    }
    tag.element.className = `tag ${item.className || ''}`;
    tag.element.hidden = false;
    if (!tag.width) {
      tag.width = tag.element.offsetWidth;
      tag.height = tag.element.offsetHeight;
    }
  }

  /**
   * Places the labels on both sides of the object, each with a line to its loop.
   *
   * @param {DOMRect} box
   * @param {{html: string, className?: string}[]} items
   * @param {number} foot pixels kept free at the bottom
   */
  function label(box, items, foot = 0) {
    const narrow = box.width < NARROW;
    const lowest = box.height - 14 - foot;
    const placed = [];
    tags.forEach((tag, i) => {
      if (!items[i] || !projection) {
        tag.element.hidden = true;
        return;
      }
      fill(tag, items[i]);
      const side = SIDES[count][i];
      const [a, b] = ENDS[count][i].map((end) =>
        project(
          end.map((value, axis) => value + states[i].off[axis]),
          box,
        ),
      );
      const anchor = (side === 'L') === a[0] < b[0] ? a : b;
      placed.push({ tag, side, anchor, y: clamp(anchor[1] - tag.height / 2, 14, lowest - tag.height) });
    });

    let path = '';
    let dots = '';
    for (const side of 'LR') {
      const column = placed.filter((label) => label.side === side).sort((a, b) => a.y - b.y);
      column.forEach((label, i) => {
        if (narrow) label.y = i ? box.height - foot - label.tag.height - 10 : 12;
        else if (i) label.y = Math.max(label.y, column[i - 1].y + label.tag.height + 10);
      });
      const bottom = column.at(-1);
      const overflow = bottom ? bottom.y + bottom.tag.height - lowest : 0;
      if (overflow > 0) for (const label of column) label.y -= overflow;

      for (const { tag, anchor, y } of column) {
        const left = side === 'L';
        const x = left ? 16 : box.width - 16 - tag.width;
        const edge = left ? x + tag.width : x;
        const elbow = left
          ? Math.max(edge + 8, Math.min(anchor[0] - 26, edge + 34))
          : Math.min(edge - 8, Math.max(anchor[0] + 26, edge - 34));
        const [ax, ay] = anchor.map((value) => value.toFixed(1));
        tag.element.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        path += `M${edge.toFixed(1)} ${(y + tag.height / 2).toFixed(1)}H${elbow.toFixed(1)}L${ax} ${ay}`;
        dots += `<circle cx="${ax}" cy="${ay}" r="3"/>`;
      }
    }
    lines.innerHTML = `<path d="${path}"/>${dots}`;
  }

  /** Labels must be measured again once the fonts are there. */
  const remeasure = () => tags.forEach((tag) => (tag.width = 0));

  return { step, snap, picture, label, remeasure };
}
