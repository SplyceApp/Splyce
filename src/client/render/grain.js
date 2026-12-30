import { DOTS, SCENE, VERTEX } from './shaders.js';

/**
 * @typedef {object} View one picture on the page
 * @property {number} x @property {number} y @property {number} w @property {number} h  in CSS pixels
 * @property {number} cell    size of a dot cell, in CSS pixels
 * @property {number} kind    1 links, 2 coin, 3 letters, 4 vault
 * @property {number} time    seconds
 * @property {number} [n]     number of links
 * @property {number} [zoom]  size of the object, in half heights of the view
 * @property {number[]} [at]  center of the object, in half heights
 * @property {number[]} [turn] rotation around x, y and z
 * @property {{gap: number, lit: number, done: number, off: number[]}[]} [links]
 * @property {{key: string, canvas: HTMLCanvasElement}} [art] texture for the coin and the letters
 * @property {number[]} ink   color of the dots
 */

function multiply(a, b) {
  const out = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[j * 3 + i] = a[i] * b[j * 3] + a[3 + i] * b[j * 3 + 1] + a[6 + i] * b[j * 3 + 2];
    }
  }
  return out;
}

/** Column-major rotation matrix: y, then x, then z. */
export function rotation([x, y, z]) {
  const { cos, sin } = Math;
  const aroundY = [cos(y), 0, -sin(y), 0, 1, 0, sin(y), 0, cos(y)];
  const aroundX = [1, 0, 0, 0, cos(x), sin(x), 0, -sin(x), cos(x)];
  const aroundZ = [cos(z), sin(z), 0, -sin(z), cos(z), 0, 0, 0, 1];
  return multiply(multiply(aroundY, aroundX), aroundZ);
}

/** Creates the renderer, or returns null when the browser has no WebGL 2. */
export function createGrain(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  let scene;
  let dots;
  let quad;
  let framebuffer;
  let target;
  let targetWidth;
  let targetHeight;
  let artTextures;
  let lost = false;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }

  function createProgram(fragment) {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const locations = {};
    const at = (name) => (locations[name] ??= gl.getUniformLocation(program, name));
    return { program, at, set: (name, value) => gl.uniform1f(at(name), value) };
  }

  function setup() {
    scene = createProgram(SCENE);
    dots = createProgram(DOTS);
    quad = gl.createVertexArray();
    gl.bindVertexArray(quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    framebuffer = gl.createFramebuffer();
    target = gl.createTexture();
    targetWidth = targetHeight = 0;
    artTextures = {};
  }
  setup();
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    setup();
    lost = false;
  });

  function artTexture({ key, canvas: picture }) {
    if (artTextures[key]) return artTextures[key];
    const texture = (artTextures[key] = gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  function growTarget(columns, rows) {
    if (columns <= targetWidth && rows <= targetHeight) return;
    targetWidth = Math.max(targetWidth, columns);
    targetHeight = Math.max(targetHeight, rows);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, targetWidth, targetHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  }

  /** First pass: one texel per dot, only for the rows that are on screen. */
  function drawScene(view, columns, rows, firstRow, lastRow) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, firstRow, columns, lastRow - firstRow);
    gl.viewport(0, 0, columns, rows);
    gl.useProgram(scene.program);

    const links = [0, 1, 2, 3].map((i) => view.links?.[i] || {});
    const spread = Math.max(...links.map(({ off }) => (off ? Math.hypot(...off) : 0)));
    const count = view.n || 3;
    gl.uniform2f(scene.at('uSize'), columns, rows);
    scene.set('uTime', view.time);
    scene.set('uKind', view.kind);
    scene.set('uCount', count);
    scene.set('uZoom', view.zoom || 0.3);
    scene.set('uBound', (count > 3 ? 3.6 : 2.75) + Math.max(0, spread - 0.8));
    scene.set('uWave', view.wave || 0);
    scene.set('uPulse', view.pulse || 0);
    scene.set('uEdge', view.edge ?? 0.1);
    scene.set('uInvert', view.invert ? 1 : 0);
    gl.uniform2f(scene.at('uCenter'), ...(view.at || [0, 0]));
    gl.uniform2f(scene.at('uPointer'), ...(view.pointer || [-9, -9]));
    gl.uniform4f(scene.at('uKeep'), ...(view.keep || [9, 9, 0, 0]));
    gl.uniformMatrix3fv(scene.at('uTurn'), false, rotation(view.turn || [0, 0, 0]));
    gl.uniform4fv(
      scene.at('uLink'),
      links.flatMap(({ gap = 0, lit = 1, done = 0 }) => [gap, lit, done, 0]),
    );
    gl.uniform3fv(
      scene.at('uOffset'),
      links.flatMap(({ off = [0, 0, 0] }) => off),
    );
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, view.art ? artTexture(view.art) : null);
    gl.uniform1i(scene.at('uArt'), 1);
    // the texture being written must not be bound for reading
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Second pass: the dots, on screen. */
  function drawDots(view, cell, left, bottom, dpr) {
    const width = Math.round(view.w * dpr);
    const height = Math.round(view.h * dpr);
    const x = Math.max(0, left);
    const y = Math.max(0, bottom);
    const w = Math.min(canvas.width, left + width) - x;
    const h = Math.min(canvas.height, bottom + height) - y;
    if (w < 1 || h < 1) return;
    gl.viewport(x, y, w, h);
    gl.scissor(x, y, w, h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(dots.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.uniform1i(dots.at('uScene'), 0);
    gl.uniform2f(dots.at('uOrigin'), left, bottom);
    gl.uniform2f(dots.at('uSize'), view.w * dpr, view.h * dpr);
    dots.set('uCell', cell);
    dots.set('uReveal', view.reveal ?? 1);
    dots.set('uLevels', view.levels || 3);
    dots.set('uGrid', view.grid || 0);
    gl.uniform3fv(dots.at('uInk'), view.ink || [1, 1, 1]);
    gl.uniform3fv(dots.at('uAccent'), view.accent || [0.2, 0.42, 1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** @param {View[]} views */
  function draw(views) {
    if (lost || !canvas.clientWidth) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * dpr);
    const height = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindVertexArray(quad);

    for (const view of views) {
      const cell = Math.max(2, Math.round(view.cell * dpr));
      const columns = Math.ceil((view.w * dpr) / cell);
      const rows = Math.ceil((view.h * dpr) / cell);
      if (columns < 2 || rows < 2) continue;
      const left = Math.round(view.x * dpr);
      const bottom = height - Math.round((view.y + view.h) * dpr);
      const firstRow = Math.max(0, Math.floor(-bottom / cell));
      const lastRow = Math.min(rows, Math.ceil((height - bottom) / cell));
      if (lastRow <= firstRow) continue;
      growTarget(columns, rows);
      drawScene(view, columns, rows, firstRow, lastRow);
      drawDots(view, cell, left, bottom, dpr);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  return { draw };
}
