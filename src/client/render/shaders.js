/**
 * The site's one drawing technique: a small 3D scene is rendered with a single sample per dot, then each dot is
 * drawn as a square whose size comes from an ordered dither. Two passes:
 *
 *   SCENE  a tiny texture, one texel per dot: r = tone, g = accent, b = depth
 *   DOTS   the screen: reads that texture and draws the squares
 */

export const VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
void main() { gl_Position = vec4(corner * 2. - 1., 0., 1.); }`;

export const SCENE = `#version 300 es
precision highp float;

uniform vec2 uSize;        // size of the view, in dots
uniform float uTime;
uniform float uKind;       // 0 nothing, 1 links, 2 coin, 3 letters, 4 vault
uniform float uCount;      // how many links: 2, 3 or 4
uniform float uZoom;
uniform float uBound;      // radius around the object worth ray marching
uniform float uWave;       // strength of the two currents
uniform float uPulse;      // strength of the rings that leave the object while it waits
uniform float uEdge;
uniform float uInvert;     // 1 when dark dots are drawn on a light page
uniform vec2 uCenter;
uniform vec2 uPointer;
uniform vec4 uKeep;        // a rectangle kept free of dots, where text sits
uniform mat3 uTurn;
uniform vec4 uLink[4];     // x: opening, y: brightness, z: settled
uniform vec3 uOffset[4];
uniform sampler2D uArt;
out vec4 result;

// ---- noise

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, v = 0.;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1;
    a *= .5;
  }
  return v;
}

// ---- shapes, as signed distances

// a rounded rectangular loop of bar, cut open by "gap" on its lower side
float loopShape(vec3 p, vec2 size, float radius, float gap) {
  vec2 q = abs(p.xy) - size + radius;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
  vec2 s = vec2(abs(d) - .055, abs(p.z) - .055);
  d = length(max(s, 0.)) + min(max(s.x, s.y), 0.) - .135;
  if (gap > .002) d = max(d, -max(abs(p.x) - gap, -p.y));
  return d;
}

const vec2 LOOP = vec2(1.56, .93);

float link(int i, vec3 p) {
  p -= uOffset[i];
  float gap = uLink[i].x;
  if (uCount < 2.5) {              // two links, like a chain
    return i == 0
      ? loopShape(p + vec3(.78, 0, 0), LOOP, .6, gap)
      : loopShape((p - vec3(.78, 0, 0)).xzy, LOOP, .6, gap);
  }
  if (uCount < 3.5) {              // Borromean rings: no two are linked, the three together are
    if (i == 0) return loopShape(p, LOOP, .6, gap);
    if (i == 1) return loopShape(p.yzx, LOOP, .6, gap);
    return loopShape(p.zxy, LOOP, .6, gap);
  }
  float a = float(i) * 1.5708 + .7854;   // a closed chain of four
  vec2 c = vec2(cos(a), sin(a)), t = vec2(-c.y, c.x);
  p.xy -= c * 1.42;
  vec3 q = vec3(dot(p.xy, t), dot(p.xy, c), p.z);
  return (i == 0 || i == 2)
    ? loopShape(q, vec2(1.5, .66), .5, gap)
    : loopShape(q.xzy, vec2(1.5, .66), .5, gap);
}
float links(vec3 p, out int nearest) {
  float d = 1e3;
  nearest = 0;
  for (int i = 0; i < 4; i++) {
    if (i >= int(uCount + .5)) break;
    float e = link(i, p);
    if (e < d) { d = e; nearest = i; }
  }
  return d;
}
float coin(vec3 p) {
  float r = length(p.xy);
  vec2 s = vec2(r - 1.6, abs(p.z) - .16);
  float d = length(max(s, 0.)) + min(max(s.x, s.y), 0.) - .04;
  if (abs(p.z) > .1) {
    d += smoothstep(.02, -.02, max(abs(r - 1.38) - .03, 0.) - .02) * .03;
    vec2 u = (vec2(p.x * sign(p.z), p.y) * .5) * 1.05 + .5;
    d += .05 * texture(uArt, vec2(u.x, 1. - u.y)).a;
  }
  return d;
}
float vault(vec3 p) {
  vec3 q = abs(p) - 1.22;
  float d = length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - .16;
  float r = length(p.xy);
  d = max(d, -max(abs(r - .88) - .035, abs(p.z - 1.38) - .09));
  d = max(d, -max(abs(max(abs(p.x), abs(p.y)) - 1.16) - .022, abs(p.z - 1.38) - .07));
  vec2 h = vec2(r - .3, abs(p.z - 1.46) - .12);
  float knob = length(max(h, 0.)) + min(max(h.x, h.y), 0.) - .03;
  float a = atan(p.y, p.x);
  vec2 b = vec2(abs(sin(a * 1.5)) * r - .055, abs(p.z - 1.52) - .045);
  float arms = max(max(b.x, b.y), r - .66);
  return min(d, min(knob, arms * .8));
}
float scene(vec3 p) {
  int ignored;
  if (uKind > 3.5) return vault(p);
  if (uKind > 1.5) return coin(p);
  return links(p, ignored);
}

// ---- picture

float letters(vec2 uv) {
  vec2 q = uv;
  q.y += .02 * sin(q.x * 7. + uTime * .6) + .012 * sin(q.x * 17. - uTime * .9);
  float mask = texture(uArt, vec2(q.x, 1. - q.y)).a;
  float light = .62 + .38 * sin(q.x * 9. - uTime * .7 + q.y * 3.) * fbm(q * 5. + uTime * .1) * 1.6;
  float mist = smoothstep(.35, .8, fbm(uv * vec2(5., 3.) + vec2(uTime * .06, -uTime * .03)));
  return mix(mist * .3, clamp(light, .25, 1.), mask);
}

// 0 inside the rectangle where text sits, 1 away from it
float clearing(vec2 p) {
  return smoothstep(.02, .42, length(max(abs(p - uKeep.xy) - uKeep.zw, 0.)));
}

// two currents, one from each side, that meet at the link and draw an S
float currents(vec2 p, float aspect) {
  vec2 q = p - vec2(uCenter.x * .5, uCenter.y);
  float x = q.x / aspect, ax = abs(x), side = sign(x);
  float path = .62 * tanh(x * 1.7) + .16 * sin(x * 5. + uTime * .12);
  float v = (q.y - path) / (.1 + .62 * smoothstep(.05, 1.1, ax));
  float n = fbm(vec2(x * 2.6 - side * uTime * .05, v * 1.7 + side * 4.) + fbm(vec2(x * 2., q.y * 2.2) + uTime * .03) * .9);
  float grain = fbm(vec2(x * 9. - side * uTime * .12, v * 5.));
  float tone = smoothstep(1., .15, abs(v)) * smoothstep(.34, .8, n * .72 + grain * .42) * 1.15;
  return tone * smoothstep(uEdge, uEdge + .42, ax) * uWave;
}

float ripples(float distance) {
  float tone = 0.;
  for (int i = 0; i < 3; i++) {
    float age = fract(uTime * .22 + float(i) / 3.);
    float ring = smoothstep(.42, 0., abs(distance - 1.7 - age * 5.2));
    tone = max(tone, ring * (1. - age) * (1. - age) * smoothstep(0., .2, age));
  }
  return tone * uPulse * .5;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float aspect = uSize.x / uSize.y;
  vec2 p = (uv * 2. - 1.) * vec2(aspect, 1.);

  if (uKind > 2.5 && uKind < 3.5) {
    result = vec4(letters(uv), 0., 0., 1.);
    return;
  }

  float tone = 0., accent = 0., depth = 0.;
  vec2 z = (p - uCenter) / uZoom;
  if (uWave > .01) tone = currents(p, aspect);
  if (uPulse > .01) tone = max(tone, ripples(length(z)));
  tone *= clearing(p);

  if (uKind > .5 && dot(z, z) < uBound * uBound) {
    vec3 from = uTurn * vec3(z * .8, 7.), along = uTurn * normalize(vec3(z * .03, -1.));
    float t = 3.6;
    int id = 0;
    bool hit = false;
    for (int i = 0; i < 64; i++) {
      vec3 q = from + along * t;
      float d = uKind < 1.5 ? links(q, id) : scene(q);
      if (d < .004) { hit = true; break; }
      t += d * .92;
      if (t > 10.8) break;
    }
    if (hit) {
      vec3 q = from + along * t;
      vec2 k = vec2(1, -1) * .004;
      vec3 n = normalize(
        k.xyy * scene(q + k.xyy) + k.yyx * scene(q + k.yyx) + k.yxy * scene(q + k.yxy) + k.xxx * scene(q + k.xxx));
      vec3 reflected = reflect(along, n) * uTurn, normal = n * uTurn;
      // a studio of three soft boxes, seen in the metal
      float light = .10 + .34 * smoothstep(.15, .95, reflected.y * .5 + .5);
      light += .85 * smoothstep(.16, 0., abs(reflected.y - .42) - .1) * smoothstep(-.9, .5, .3 - reflected.x);
      light += .55 * smoothstep(.1, 0., abs(reflected.x - .62) - .07) + .22 * max(normal.y, 0.);
      float occlusion = clamp(scene(q + n * .2) / .2, 0., 1.) * .55 + .45 * clamp(scene(q + n * .46) / .46, 0., 1.);
      light *= mix(.22, 1., occlusion) * mix(.38, 1.08, smoothstep(9.6, 5.2, t));
      if (uKind < 1.5) {
        light *= mix(.4, 1.12, uLink[id].y);
        accent = uLink[id].z;
        light = mix(light, .2 + light * .95, accent);
      }
      tone = uInvert > .5 ? clamp(1.06 - light * .98, 0., 1.) : light;
      if (uInvert > .5 && uKind < 1.5) tone = mix(tone, .3 + tone * .62, accent) * mix(.5, 1., uLink[id].y);
      depth = 1. - (t - 3.6) / 7.4 * .95;
    } else {
      tone *= smoothstep(0., 1., length(z) / uBound * 1.25 - .25);
    }
  }

  // the pointer leaves a quiet ripple
  float reach = length(p - uPointer);
  tone += .16 * exp(-pow((reach - .16) * 9., 2.)) * exp(-reach * 3.) * step(-5., uPointer.x);
  result = vec4(clamp(tone, 0., 1.), accent, depth, 1.);
}`;

export const DOTS = `#version 300 es
precision highp float;

uniform sampler2D uScene;
uniform vec2 uOrigin, uSize;   // the view on screen, in device pixels
uniform float uCell;           // size of a dot cell, in device pixels
uniform float uReveal;         // 0 to 1, opens the picture from its center
uniform float uLevels;         // how many sizes a dot can take
uniform float uGrid;           // strength of the faint grid behind the picture
uniform vec3 uInk, uAccent;
out vec4 color;

float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }
float bayer8(vec2 a) { return bayer2(a * .25) * .0625 + bayer2(a * .5) * .25 + bayer2(a); }

float depthAt(ivec2 c) { return texelFetch(uScene, c, 0).b; }

void main() {
  vec2 q = (gl_FragCoord.xy - uOrigin) / uCell, cell = floor(q), inside = abs(fract(q) - .5);
  ivec2 c = ivec2(cell);
  vec4 s = texelFetch(uScene, c, 0);
  float tone = pow(s.r, .8);

  // a thin dark outline wherever one bar passes in front of another
  float front = max(
    max(depthAt(c + ivec2(1, 0)), depthAt(c - ivec2(1, 0))),
    max(depthAt(c + ivec2(0, 1)), depthAt(c - ivec2(0, 1))));
  if (front - s.b > .035) tone *= .1;

  float radius = length(cell * uCell / uSize - .5) * 1.25;
  tone *= smoothstep(radius - .25, radius, uReveal * 1.35);

  float level = floor(tone * uLevels + bayer8(cell) * .999) / uLevels;
  float alpha = level < .01 ? 0. : step(max(inside.x, inside.y), .42 * level);
  if (uGrid > .001 && alpha < .01) {
    vec2 e = abs(q - cell - .5) * uCell;
    alpha = step(max(e.x, e.y), max(.5, uCell * .09)) * uGrid;
  }
  if (alpha < .01) discard;
  color = vec4(mix(uInk, uAccent, s.g) * alpha, alpha);
}`;
