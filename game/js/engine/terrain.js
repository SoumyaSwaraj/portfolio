// Endless ground. A quadtree of height chunks is sampled in workers, stored as
// layers of three array textures, and drawn as one instanced call. Vertices
// slide onto the coarser grid before a level changes, so nothing cracks or pops.
import * as THREE from "three";
import { U, bindEnv } from "./env.js";
import { SEA_Y, heightAt } from "./world-map.js";
import { MOUTHS } from "./caves-map.js";
import { sea, SWASH_GLSL, CAUSTICS_GLSL, causticUniforms } from "./sea-field.js";
import { QUADS, HGRID, SGRID, LAYERS, landNear, chunkSteps, chunkBuffers, shoreSteps, shoreBuffers, decodeLayer, decodeSea, makeNoise } from "./terrain.worker.js";

const BASE = new URL("../../assets/textures/ground/", import.meta.url).href;

// ---- Worker pool, shared with the ocean -------------------------------------
function createJobs() {
  const slow = [], waiting = new Map(), workers = [];
  let next = 1, turn = 0, broken = typeof Worker === "undefined", active = null;
  const local = {
    chunk: job => ({ steps: chunkSteps(job, job.out), result: job.out }),
    shore: job => ({ steps: shoreSteps(job, job.out), result: job.out }),
    layer: job => ({ promise: decodeLayer(job) }),
    sea: job => ({ promise: decodeSea(job) }),
    noise: () => ({ promise: Promise.resolve().then(() => makeNoise()) }),
  };
  function settle(id, value, error) {
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    if (entry.worker) entry.worker.load--;
    if (error) entry.reject(error); else entry.resolve(value);
  }
  function fallBack() {
    if (broken) return;
    broken = true;
    workers.forEach(w => w.terminate());
    // Buffers already handed to a dead worker are gone, so allocate fresh ones.
    for (const [id, entry] of waiting) {
      const out = entry.job.out && (entry.job.type === "chunk" ? chunkBuffers() : shoreBuffers());
      entry.worker = null;
      slow.push({ ...entry.job, id, out });
    }
  }
  function spawn() {
    try {
      const w = new Worker(new URL("./terrain.worker.js", import.meta.url), { type: "module" });
      w.load = 0;
      w.onmessage = ({ data }) => {
        if (data.type === "hello") return;
        if (data.type === "failed") settle(data.id, null, new Error(data.message));
        else settle(data.id, data.out);
      };
      w.onerror = event => { event.preventDefault(); fallBack(); };
      workers.push(w);
    } catch { fallBack(); }
  }
  return {
    run(job) {
      const id = next++;
      if (!broken && !workers.length) for (let i = 0; i < ((navigator.hardwareConcurrency || 4) > 4 ? 2 : 1); i++) spawn();
      return new Promise((resolve, reject) => {
        const entry = { resolve, reject, job, worker: null };
        waiting.set(id, entry);
        if (broken) { slow.push({ ...job, id }); return; }
        const w = workers.reduce((a, b) => (b.load < a.load ? b : a), workers[turn++ % workers.length]);
        w.load++; entry.worker = w;
        w.postMessage({ ...job, id }, job.out ? Object.values(job.out).filter(v => v.buffer).map(v => v.buffer) : []);
      });
    },
    /** Main-thread fallback: spend at most `ms` on queued work. */
    slice(ms) {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        if (!active) {
          const job = slow.shift();
          if (!job) return;
          const work = local[job.type](job);
          if (work.promise) { work.promise.then(v => settle(job.id, v), e => settle(job.id, null, e)); continue; }
          active = { id: job.id, ...work };
        }
        if (active.steps.next().done) { settle(active.id, active.result); active = null; }
      }
    },
    get threaded() { return !broken; },
    get spare() { return broken ? 2 - slow.length - (active ? 1 : 0) : workers.length * 3 - workers.reduce((n, w) => n + w.load, 0) || (workers.length ? 0 : 3); },
  };
}
export const jobs = createJobs();

// ---- Shared ground textures ---------------------------------------------------
function arrayTexture(data, size, depth, format, type, filter) {
  const t = new THREE.DataArrayTexture(data, size, size, depth);
  t.format = format; t.type = type; t.minFilter = t.magFilter = filter;
  t.unpackAlignment = 1;
  return t;
}
/** Colour, relief and noise maps used by the ground, the roads and the runway. */
export const ground = {
  colour: { value: null }, relief: { value: null }, noise: { value: null }, sea: { value: null },
  reach: { value: 2400 },            // how far the ground is streamed; the sea is opaque beyond
  promise: null, sharp: null, bytes: 0,
  load(quality) {
    return ground.promise ??= (async () => {
      const n = LAYERS.length, aniso = quality.settings.anisotropy;
      const tile = (size, srgb) => {
        const t = arrayTexture(new Uint8Array(size * size * 4 * n), size, n, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
        t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.generateMipmaps = true; t.anisotropy = aniso; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        ground.bytes += size * size * 4 * n * 4 / 3;
        return t;
      };
      const [noise, sea, ...layers] = await Promise.all([
        jobs.run({ type: "noise" }), jobs.run({ type: "sea", base: BASE }), ...LAYERS.map((_, index) => jobs.run({ type: "layer", base: BASE, index })),
      ]);
      const flat = (data, size) => {
        const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true; t.anisotropy = Math.min(4, aniso); t.needsUpdate = true;
        ground.bytes += size * size * 16 / 3;
        return t;
      };
      ground.noise.value = flat(noise, 256);
      ground.sea.value = flat(sea.data, sea.size);
      const colour = tile(layers[0].size, true), relief = tile(layers[0].reliefSize, false);
      for (const l of layers) {
        colour.image.data.set(l.colour, l.index * l.colour.length);
        relief.image.data.set(l.relief, l.index * l.relief.length);
      }
      colour.needsUpdate = relief.needsUpdate = true;
      ground.colour.value = colour; ground.relief.value = relief;
      ground.tile = tile;
    })();
  },
  /** High and Ultra trade up to 1K colour once the world is on screen. */
  async sharpen(renderer) {
    if (ground.sharp || !ground.colour.value) return;
    ground.sharp = "loading";
    let next = null;
    try {
      for (let index = 0; index < LAYERS.length; index++) {
        const l = await jobs.run({ type: "layer", base: BASE, index, sharp: true });
        next ??= ground.tile(l.size, true);
        next.image.data.set(l.colour, index * l.colour.length);
      }
    } catch { next?.dispose(); return; }
    next.needsUpdate = true;
    renderer?.initTexture(next);
    const old = ground.colour.value;
    ground.colour.value = next;
    ground.bytes -= old.image.data.length * 4 / 3;
    old.dispose();
    ground.sharp = "done";
  },
};
export const LAYER = Object.fromEntries(LAYERS.map(([name], i) => [name, i]));

// ---- Shaders --------------------------------------------------------------------
const LEVEL_GLSL = `
precision highp sampler2DArray;
uniform sampler2DArray tHeights, tSurface;
uniform vec3 uEye; uniform vec2 uLod; uniform float uStride, uReach, uSkirt;
attribute vec4 aNode, aSlot;
float nodeHeight(vec2 t) { return texelFetch(tHeights, ivec3(ivec2(t + 0.5), int(aSlot.x + 0.5)), 0).r; }
// Position on the ground, and in w how far this vertex has slid to the coarser grid.
vec4 groundVertex(out vec2 texel) {
  vec2 quad = vec2(mod(aSlot.z, 2.0), floor(aSlot.z * 0.5)) * ${QUADS / 2}.0;
  vec2 t = quad + position.xz * uStride;
  float h = nodeHeight(t), cell = aNode.z / ${QUADS}.0, reach = aNode.z * uLod.x;
  float d = distance(uEye, vec3(aNode.x + t.x * cell, h, aNode.y + t.y * cell));
  float k = max(clamp((d - reach * uLod.y) / (reach * (0.985 - uLod.y)), 0.0, 1.0), 1.0 - aNode.w);
  vec2 s = t - mod(t, 2.0 * uStride);
  h = mix(h, nodeHeight(s), k);
  texel = mix(t, s, k);
  // At the rim of the world islands sink below the horizon instead of popping in.
  h -= (max(h - (${SEA_Y.toFixed(1)}), 0.0) + 14.0) * smoothstep(uReach * 0.80, uReach * 0.97, d);
  return vec4(aNode.x + texel.x * cell, h - position.y * uSkirt * (0.35 + cell * 0.5), aNode.y + texel.y * cell, k);
}`;

const MOUTH_GLSL = `
float mouthGap(vec2 p) { return ${MOUTHS.map(m => `length(p - vec2(${m.x.toFixed(2)}, ${m.z.toFixed(2)})) - ${m.r.toFixed(2)}`).reduce((a, b) => `min(${a}, ${b})`)}; }`;
const FRAGMENT_PARS = `
precision highp sampler2DArray;
uniform sampler2DArray tSurface, tZone, tColour, tRelief;
uniform sampler2D tNoise;
uniform float uTime, uWet; uniform vec4 uTiles[3];
varying vec3 vGround; varying vec4 vCell; varying vec2 vCellUp; varying float vSlide;
#ifndef USE_FOG
uniform vec3 uSunDir;
#endif
${SWASH_GLSL}
${CAUSTICS_GLSL}
vec3 gN; float gRough, gAO, gSpec;
struct Hit { vec4 colour; vec4 relief; };
mat2 spin(float i) { float a = fract(sin(i * 12.9898) * 43758.5453) * 6.2831853, c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec2 jump(float i) { return fract(sin(vec2(i * 27.17, i * 91.7) + 1.3) * vec2(7853.1, 4287.7)); }
Hit tap(float layer, vec2 uv, vec2 dx, vec2 dy, float i, vec3 eye, float lift) {
  mat2 r = spin(i); vec2 p = r * uv + jump(i); dx = r * dx; dy = r * dy;
#ifdef PARALLAX
  if (lift > 0.0) {
    vec2 e = r * eye.xz / max(eye.y, 0.22) * lift;
    float h = textureGrad(tColour, vec3(p, layer), dx, dy).a;
    h = mix(h, textureGrad(tColour, vec3(p + e * (h - 0.6), layer), dx, dy).a, 0.6);
    p += e * (h - 0.6);
  }
#endif
  Hit o; o.colour = textureGrad(tColour, vec3(p, layer), dx, dy);
  o.relief = textureGrad(tRelief, vec3(p, layer), dx, dy);
  o.relief.xy = (o.relief.xy * 2.0 - 1.0) * r;
  return o;
}
// The same tile seen at two random turns, swapped along a noise field and joined by relief height.
Hit scatter(float layer, vec2 uv, vec2 dx, vec2 dy, float field, vec3 eye, float lift) {
  float l = field * 9.0 + layer * 3.7, i = floor(l), f = l - i;
  if (f < 0.3) return tap(layer, uv, dx, dy, i, eye, lift);
  if (f > 0.7) return tap(layer, uv, dx, dy, i + 1.0, eye, lift);
  Hit a = tap(layer, uv, dx, dy, i, eye, lift), b = tap(layer, uv, dx, dy, i + 1.0, eye, lift);
  float w = smoothstep(0.3, 0.7, f), k = clamp((w - 0.5) * 2.4 + (b.colour.a - a.colour.a) * 1.3 * (1.0 - abs(w * 2.0 - 1.0)) + 0.5, 0.0, 1.0);
  a.colour = mix(a.colour, b.colour, k); a.relief = mix(a.relief, b.relief, k);
  return a;
}
float tileSize(int i) { vec4 t = i < 4 ? uTiles[0] : i < 8 ? uTiles[1] : uTiles[2]; int k = i - (i / 4) * 4; return k == 0 ? t.x : k == 1 ? t.y : k == 2 ? t.z : t.w; }
// Relief height amplitude for parallax, metres over tile width.
float reliefLift(int i) { return i == 5 ? 0.022 : i == 6 ? 0.022 : i == 0 || i == 7 ? 0.006 : 0.014; }
vec3 lumaTint(vec3 c, vec3 to, float k) { return mix(c, to * dot(c, vec3(0.3, 0.6, 0.1)) / max(dot(to, vec3(0.3, 0.6, 0.1)), 1e-3), k); }

// Cliffs are projected from the side so strata stay level and never smear.
vec3 rockTap(vec3 p, vec3 dx, vec3 dy, float scale, float field, out vec4 colour, out vec2 ra) {
  float inv = 1.0 / (tileSize(5) * scale), l = ${LAYER.rock}.0;
  vec3 w = pow(abs(gN), vec3(4.0)); w.y *= 0.55; w += (field - 0.5) * 0.15 * vec3(1.0, 0.0, -1.0); w = max(w, 0.0);
  vec2 shift = vec2(floor(field * 5.0) * 0.37, 0.0);
#ifdef TRIPLANAR
  float low = min(w.x, min(w.y, w.z)); w = max(w - low * 0.92, 0.0);
#else
  w = vec3(greaterThanEqual(w, vec3(max(w.x, max(w.y, w.z)))));
#endif
  w = w * w; w /= max(w.x + w.y + w.z, 1e-12);
  colour = vec4(0.0); ra = vec2(0.0); vec3 bump = vec3(0.0); vec4 r;
  if (w.x > 0.02) {
    vec2 u = vec2(p.z, -p.y) * inv + shift, a = vec2(dx.z, -dx.y) * inv, b = vec2(dy.z, -dy.y) * inv;
    colour += w.x * textureGrad(tColour, vec3(u, l), a, b); r = textureGrad(tRelief, vec3(u, l), a, b); r.xy = r.xy * 2.0 - 1.0;
    bump += w.x * vec3(0.0, -r.y, r.x); ra += w.x * r.zw;
  }
  if (w.z > 0.02) {
    vec2 u = vec2(p.x, -p.y) * inv + 0.31 + shift, a = vec2(dx.x, -dx.y) * inv, b = vec2(dy.x, -dy.y) * inv;
    colour += w.z * textureGrad(tColour, vec3(u, l), a, b); r = textureGrad(tRelief, vec3(u, l), a, b); r.xy = r.xy * 2.0 - 1.0;
    bump += w.z * vec3(r.x, -r.y, 0.0); ra += w.z * r.zw;
  }
  if (w.y > 0.02) {
    vec2 u = p.xz * inv, a = dx.xz * inv, b = dy.xz * inv;
    colour += w.y * textureGrad(tColour, vec3(u, l), a, b); r = textureGrad(tRelief, vec3(u, l), a, b); r.xy = r.xy * 2.0 - 1.0;
    bump += w.y * vec3(r.x, 0.0, r.y); ra += w.y * r.zw;
  }
  return bump;
}
void keep(float w, int i, inout vec4 best, inout ivec3 id) {
  if (w > best.x) { best = vec4(w, best.xyz); id = ivec3(i, id.xy); }
  else if (w > best.y) { best = vec4(best.x, w, best.yz); id = ivec3(id.x, i, id.y); }
  else if (w > best.z) { best = vec4(best.xy, w, best.z); id = ivec3(id.xy, i); }
  else if (w > best.w) best.w = w;
}
${MOUTH_GLSL}
vec3 shadeGround() {
  vec3 p = vGround, dx = dFdx(p), dy = dFdy(p), toEye = cameraPosition - p;
  float lip = 9.0;
#ifdef CAVE_MOUTH
  lip = mouthGap(p.xz) + (texture(tNoise, p.xz * 0.11).a - 0.5) * 1.5 + (texture(tNoise, p.xz * 0.47).a - 0.5) * 0.5;
  if (lip < 0.0) discard;
#endif
  float dist = length(toEye); vec3 eye = toEye / dist;
  vec4 s = texture(tSurface, vCell.xyz), zone = texture(tZone, vCell.xyz);
  if (vSlide > 0.01) { s = mix(s, texture(tSurface, vec3(vCellUp, vCell.w)), vSlide); zone = mix(zone, texture(tZone, vec3(vCellUp, vCell.w)), vSlide); }
  vec2 slope2 = s.xy * 2.0 - 1.0;
  gN = vec3(slope2.x, sqrt(max(1.0 - dot(slope2, slope2), 0.04)), slope2.y);
  float y = p.y - (${SEA_Y.toFixed(1)}), slope = 1.0 - gN.y, bowl = s.w * 2.0 - 1.0;

  vec4 n1 = texture(tNoise, p.xz * 0.00137), n2 = texture(tNoise, p.zx * 0.0093 + 0.37), n3 = texture(tNoise, p.xz * 0.061 + n2.xy * 0.2);
  float broad = n1.r, mid = n2.r, fine = n3.r, field = mix(n2.g, n3.g, 0.28);
  float rag = (mid - 0.5) * 0.6 + (fine - 0.5) * 0.55 + (n3.a - 0.5) * 0.45;

  float biome = floor(zone.r * 5.0 + 0.5);
  float tropic = step(0.5, biome) * step(biome, 1.5), alpine = step(1.5, biome) * step(biome, 2.5), volcanic = step(2.5, biome) * step(biome, 3.5), arid = step(3.5, biome);
  float lawn = clamp(zone.a * 2.0 - 1.0, 0.0, 1.0), inland = clamp(zone.a * 2.0, 0.0, 1.0), track = zone.b, paved = zone.g;

  // ---- What lies here ----
  float steep = slope + rag * 0.10 + bowl * -0.03;
  float rock = smoothstep(mix(0.20, 0.13, arid + volcanic * 0.5), mix(0.31, 0.22, arid + volcanic * 0.5), steep) * (1.0 - lawn * 0.75);
  rock = max(rock, smoothstep(2.6, 0.7, lip));
  // Under water, stone shows wherever the sand cannot settle, and in scattered flat reefs.
  float depth = max(-y, 0.0);
  rock = max(rock, smoothstep(1.2, 3.0, depth) * smoothstep(0.045, 0.12, slope + rag * 0.05 + max(-bowl, 0.0) * 0.12));
  float scree = smoothstep(0.10, 0.17, steep) * (1.0 - rock) * smoothstep(0.35, 0.7, mid + bowl * 0.3) * (1.0 - lawn);
  float beach = 1.0 - smoothstep(-0.5, 0.75, y - 3.15 - rag * 1.5 + inland * 5.0);
  float soil = 1.0 - beach;
  float bare = smoothstep(0.075, 0.17, slope + rag * 0.09) * 0.8;
  float dry = clamp(smoothstep(0.47, 0.80, broad * 0.55 + mid * 0.35 + fine * 0.18 - bowl * 0.22 + slope * 0.5), 0.0, 1.0) * (1.0 - lawn * 0.85);
  float wood = smoothstep(0.50, 0.62, n2.b * 0.6 + n1.g * 0.45 + bowl * 0.06) * (1.0 - lawn) * (1.0 - arid) * (1.0 - volcanic);
  float high = smoothstep(30.0, 62.0, y + rag * 26.0);
  float cold = alpine * smoothstep(40.0, 54.0, y + rag * 20.0 + bowl * 5.0) * smoothstep(0.42, 0.26, slope + rag * 0.05);
  float burnt = volcanic * smoothstep(13.0, 27.0, y + rag * 12.0);
  float worn = clamp(track * 1.25 + (fine - 0.5) * 0.7 * step(0.02, track), 0.0, 1.0);
  float verge = smoothstep(0.24, 0.42, paved + rag * 0.10);
  float stony = (1.0 - smoothstep(1.2, 3.2, y)) * smoothstep(0.05, 0.13, slope + rag * 0.08);

  float left = (1.0 - rock) * (1.0 - cold), W[9];
  float live = left * soil * (1.0 - burnt) * (1.0 - verge) * (1.0 - worn);
  W[7] = cold; W[5] = rock * (1.0 - cold);
  W[8] = left * soil * burnt * (1.0 - scree * 0.4);
  W[0] = left * beach * (1.0 - stony * 0.75) * (1.0 - volcanic * 0.8) + live * arid * (1.0 - bare) * (0.35 + 0.4 * dry);
  W[8] += left * beach * volcanic * 0.8;
  W[6] = left * (beach * stony * 0.75 + soil * verge * (1.0 - burnt)) + live * scree * 0.7;
  float grow = live * (1.0 - scree * 0.7) * (1.0 - arid * 0.8);
  float litter = wood * (1.0 - bare * 0.6), patchy = bare * (1.0 - litter);
  W[3] = grow * litter; W[4] = grow * patchy + left * soil * worn * (1.0 - verge) + live * arid * (0.4 + bare * 0.6);
  float field2 = grow * (1.0 - litter) * (1.0 - patchy);
  float straw = clamp(dry + high * 0.7 * (1.0 - tropic), 0.0, 1.0);
  W[2] = field2 * straw; W[1] = field2 * (1.0 - straw);

  vec4 best = vec4(0.0); ivec3 id = ivec3(1);
  keep(W[0], 0, best, id); keep(W[1], 1, best, id); keep(W[2], 2, best, id); keep(W[3], 3, best, id); keep(W[4], 4, best, id);
  keep(W[5], 5, best, id); keep(W[6], 6, best, id); keep(W[7], 7, best, id); keep(W[8], 8, best, id);

  // ---- Sample and join by relief ----
  vec3 colour = vec3(0.0), bump = vec3(0.0); vec4 tops = vec4(0.0); vec2 ra = vec2(0.0); float sum = 0.0;
  Hit hits[LAYERS_USED]; vec3 bumps[LAYERS_USED]; float v[LAYERS_USED]; float peak = 0.0, crisp = mix(0.5, 0.12, smoothstep(20.0, 160.0, dist));
  float closeUp = 1.0 - smoothstep(9.0, 22.0, dist);
  for (int k = 0; k < LAYERS_USED; k++) {
    float w = (k == 0 ? best.x : k == 1 ? best.y : best.z) - (LAYERS_USED == 2 ? best.z : best.w);
    if (k == 0) w = max(w, 0.02);
    int i = k == 0 ? id.x : k == 1 ? id.y : id.z;
    v[k] = 0.0; bumps[k] = vec3(0.0); hits[k].colour = vec4(0.0); hits[k].relief = vec4(0.0);
    if (w < 0.004) continue;
    if (i == ${LAYER.rock}) {
      float wide = max(smoothstep(28.0, 130.0, dist), WIDE_FLOOR); vec4 c, c2 = vec4(0.0); vec2 r, r2 = vec2(0.0); vec3 b = vec3(0.0), b2 = vec3(0.0);
      c = vec4(0.0); r = vec2(0.0);
      if (wide < 1.0) b = rockTap(p, dx, dy, 1.0, field, c, r);
      if (wide > 0.0) b2 = rockTap(p, dx, dy, 5.3, field, c2, r2);
      hits[k].colour = mix(c, c2, wide); hits[k].relief.zw = mix(r, r2, wide); bumps[k] = mix(b, b2 * 1.35, wide);
    } else {
      float inv = 1.0 / tileSize(i);
      hits[k] = scatter(float(i), p.xz * inv, dx.xz * inv, dy.xz * inv, field, eye, reliefLift(i) * closeUp);
      bumps[k] = vec3(hits[k].relief.x, 0.0, hits[k].relief.y);
    }
    v[k] = w * (0.3 + hits[k].colour.a); peak = max(peak, v[k]);
  }
  for (int k = 0; k < LAYERS_USED; k++) {
    float w = max(v[k] - peak * crisp, 0.0);
    if (w <= 0.0) continue;
    int i = k == 0 ? id.x : k == 1 ? id.y : id.z; vec3 c = hits[k].colour.rgb;
    // One photograph, many places: each layer takes its colour from climate and broad noise.
    if (i == 0) c = mix(c, lumaTint(c, vec3(0.62, 0.55, 0.43), 1.0) * 1.12, tropic) * mix(vec3(1.0), vec3(1.12, 0.84, 0.66), arid) * (0.9 + 0.2 * mid);
    else if (i == 1) c = mix(c * vec3(0.72, 0.95, 0.70), c * vec3(1.25, 1.22, 0.92), mid * 0.65 + broad * 0.35) * mix(vec3(1.0), vec3(0.72, 1.0, 0.62), tropic * 0.7) * (0.85 + 0.35 * fine);
    else if (i == 2) c = mix(lumaTint(c, vec3(0.15, 0.17, 0.055), 0.75) * 0.85, c * vec3(1.05, 1.0, 0.85), smoothstep(0.25, 0.85, fine * 0.5 + broad * 0.5));
    else if (i == 3) c = mix(c, lumaTint(c, vec3(0.12, 0.15, 0.05), 0.8), 0.25 + 0.5 * fine) * mix(0.7, 1.0, mid);
    else if (i == 4) c = c * (0.8 + 0.4 * fine) * mix(vec3(1.0), vec3(1.75, 1.02, 0.70), arid) * mix(vec3(1.0), vec3(0.55, 0.52, 0.52), volcanic);
    else if (i == 5) {
      float bed = p.y * 0.23 + (n2.b - 0.5) * 1.6; vec2 band = texture(tNoise, vec2(bed * 0.11, 0.21 + broad * 0.02)).rb;
      c *= vec3(0.74, 0.71, 0.66) * (0.70 + 0.62 * band.x);
      c = mix(c, lumaTint(c, mix(vec3(0.62, 0.30, 0.16), vec3(0.80, 0.58, 0.36), smoothstep(0.35, 0.65, band.y)), 0.85) * 1.1, arid);
      c = mix(c, c * vec3(0.30, 0.275, 0.27), volcanic);
      c = mix(c, lumaTint(c, vec3(0.50, 0.44, 0.35), 0.6), (1.0 - arid) * (1.0 - volcanic) * smoothstep(0.4, 0.8, n2.g));
      // Lichen and moss hold where water lingers.
      float moss = smoothstep(0.35, 0.75, gN.y + rag * 0.5) * smoothstep(0.4, 0.7, fine + bowl * 0.4) * (1.0 - arid) * (1.0 - volcanic) * (1.0 - high * 0.6);
      c = mix(c, lumaTint(c, vec3(0.13, 0.15, 0.05), 0.9) * 0.62, moss * 0.7);
      c *= mix(vec3(1.0), vec3(0.34, 0.36, 0.33), (1.0 - smoothstep(0.5, 2.2, y + rag)) * 0.85 * (1.0 - 0.55 * smoothstep(1.0, 4.0, depth)));
      if (depth > 0.4) {
        // Algae on lit faces, pink coralline crust on the rest.
        float turf = smoothstep(0.38, 0.62, fine * 0.6 + gN.y * 0.35 + n3.a * 0.2);
        c = mix(c, lumaTint(c, vec3(0.42, 0.24, 0.26), 0.8), smoothstep(0.55, 0.75, n3.b) * 0.65 * smoothstep(0.4, 2.0, depth));
        c = mix(c, lumaTint(c, mix(vec3(0.12, 0.15, 0.05), vec3(0.20, 0.13, 0.05), n2.g), 0.9) * 1.15, turf * 0.75 * smoothstep(0.4, 2.0, depth) * exp(-depth * 0.03));
      }
    }
    else if (i == 6) c *= mix(vec3(0.82, 0.77, 0.68) * (0.75 + 0.4 * fine), vec3(0.42, 0.4, 0.4), volcanic) * mix(vec3(1.0), vec3(1.2, 0.95, 0.75), arid);
    colour += c * w; bump += bumps[k] * w; ra += hits[k].relief.zw * w; sum += w;
    if (i == 0) tops.x += w; else if (i == 5) tops.y += w; else if (i == 7) tops.z += w; else if (i < 4) tops.w += w;
  }
  sum = max(sum, 1e-4); colour /= sum; bump /= sum; ra /= sum; tops /= sum;

  // A slower second octave of the same relief keeps the middle distance from going flat.
  float reachOut = smoothstep(3.0, 30.0, dist) * (1.0 - tops.z * 0.7) * (1.0 - tops.x * 0.75);
  if (reachOut > 0.0) {
    vec2 q = p.xz * 0.071; float turn = floor(field * 6.0);
    float octave = tap(tops.w > 0.5 ? 3.0 : 4.0, q, dx.xz * 0.071, dy.xz * 0.071, turn, eye, 0.0).colour.a;
    float blur = 1.0 - smoothstep(60.0, 190.0, dist);
    colour *= mix(1.0, 0.62 + 0.76 * octave, 0.7 * reachOut * blur) * mix(1.0, 0.7 + 0.6 * texture(tNoise, p.xz * 0.023).a, reachOut * 0.7);
  }
  colour *= 0.86 + 0.28 * n1.b;
  gRough = ra.x; float cavity = ra.y;

#ifdef DETAIL
  if (closeUp > 0.0) {
    vec3 fineHit = texture(tRelief, vec3(p.xz * 2.9 + 0.2, tops.x > 0.5 ? 0.0 : 4.0)).xyz;
    bump += vec3(fineHit.x * 2.0 - 1.0, 0.0, fineHit.y * 2.0 - 1.0) * 0.45 * closeUp * (1.0 - tops.w * 0.7);
  }
#endif
  // The last high tide leaves a ragged line of weed and shell grit.
  float wrack = tops.x * smoothstep(0.60, 0.70, texture(tNoise, p.zx * 0.31).a * 0.55 + texture(tNoise, p.xz * 1.13).a * 0.5) * smoothstep(0.42, 0.0, abs(y - 1.35 - (mid - 0.5) * 0.9 - (fine - 0.5) * 0.35)) * (1.0 - smoothstep(60.0, 200.0, dist));
  colour = mix(colour, vec3(0.085, 0.062, 0.040), wrack * 0.75);
  colour *= 1.0 - tops.x * 0.16 * smoothstep(0.35, 0.8, n2.a * 0.6 + broad * 0.5);
  // Wind ripples on open sand, warped so no two crests run parallel for long.
  float rippled = tops.x * (1.0 - smoothstep(26.0, 60.0, dist)) * max(smoothstep(0.42, 0.62, mid) * smoothstep(0.9, 1.6, y), smoothstep(0.9, 2.4, depth) * 1.35) * smoothstep(0.10, 0.04, slope);
  if (rippled > 0.01) {
    float phase = dot(p.xz, vec2(38.0, 21.0) * (depth > 0.5 ? 0.42 : 1.0)) + (fine - 0.5) * 26.0 + (n3.b - 0.5) * 9.0, c = cos(phase);
    bump.xz += vec2(0.87, 0.48) * (c + 0.35 * cos(2.0 * phase + 0.8)) * 0.17 * rippled;
    colour *= 1.0 + 0.09 * sin(phase) * rippled;
  }

  // ---- Water: swash line, rain, puddles ----
  float beachy = 1.0 - tops.z, swash = (1.0 - smoothstep(0.34, 1.02, y + rag * 0.30)) * beachy, film = 0.0;
  if (y > -0.3 && y < 0.9 && dist < 140.0) {
    // Each wave leaves a mirror on the sand that drains and dulls until the next one arrives.
    float u = fract(surfClock(p.xz)), h = max(y + rag * 0.05, 0.02), top = 0.55 * uSea.z;
    float left = u - max(-log(clamp(h / top, 0.02, 1.0)) / 2.6, 0.22); left += left < 0.0 ? 1.0 : 0.0;
    film = smoothstep(top * 0.58, top * 0.45, h) * exp(-left * 2.2) * beachy;
    float lace = texture(tSea, p.xz * 0.23).b * 0.6 + texture(tSea, p.zx * 0.61).b * 0.45;
    colour = mix(colour, vec3(0.60, 0.61, 0.60), smoothstep(0.50 + left * 2.2, 0.74 + left * 2.2, lace) * smoothstep(top * 0.62, top * 0.5, h) * 0.8 * (1.0 - smoothstep(35.0, 120.0, dist)));
  }
  float soak = max(swash, uWet * (0.55 + 0.45 * (1.0 - hits[0].colour.a))), porous = 1.0 - 0.55 * tops.y;
  colour *= mix(1.0, mix(0.48, 0.62, tops.y), soak * porous);
  gRough = mix(gRough, mix(0.50, 0.30, swash * tops.x), soak * 0.85); gRough = mix(gRough, 0.07, film * mix(1.0, 0.4, tops.y));
  bump *= 1.0 - max(0.72 * swash * tops.x, 0.93 * film);
  float pool = 0.0;
  if (uWet > 0.25) {
    pool = smoothstep(0.62, 0.70, fine * 0.55 + n2.a * 0.5 + bowl * 0.5 - hits[0].colour.a * 0.12) * smoothstep(0.035, 0.012, slope) * smoothstep(0.25, 0.8, uWet) * soil * (1.0 - tops.z);
    colour *= 1.0 - 0.45 * pool; gRough = mix(gRough, 0.05, pool); bump *= 1.0 - pool;
  }
  // Far away, paved ground is painted in so roads hold where their own mesh thins out.
  float far = smoothstep(180.0, 420.0, dist) * smoothstep(0.50, 0.60, paved);
  colour = mix(colour, vec3(0.105, 0.100, 0.095), far); bump *= 1.0 - far;

#ifdef CAUSTICS
  if (depth > 0.0 && dist < 120.0) colour *= mix(caustics(p, depth), vec3(1.0), smoothstep(50.0, 120.0, dist));
#endif
  if (uBelow > 0.5) colour *= waterLight(depth);   // from above, the sea surface already accounts for this
  // Relief also shades itself when the sun is low.
  float rake = dot(bump.xz, uSunDir.xz) / max(uSunDir.y + 0.25, 0.3);
  cavity = mix(cavity, 1.0, tops.x * 0.75 + tops.z * 0.6);
  cavity *= mix(1.0, clamp(1.0 + min(rake, 0.0) * 0.5, 0.5, 1.0), closeUp);
  gAO = s.z * cavity;
  colour *= mix(0.78, 1.0, cavity) * mix(0.8, 1.0, s.z);
  gSpec = mix(mix(1.0, 0.35, tops.w), 1.0, max(soak, pool)) * (1.0 - 0.8 * step(0.2, depth));
  gN = normalize(gN + bump - gN * dot(gN, bump));
  return colour;
}`;

function createMaterials(uniforms) {
  const compile = shader => {
    bindEnv(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${LEVEL_GLSL}\nvarying vec3 vGround; varying vec4 vCell; varying vec2 vCellUp; varying float vSlide;`)
      .replace("#include <beginnormal_vertex>", `
        vec2 texel; vec4 g = groundVertex(texel);
        vec2 tilt = texelFetch(tSurface, ivec3(ivec2(texel * 2.0 + 0.5), int(aSlot.x + 0.5)), 0).xy * 2.0 - 1.0;
        vec3 objectNormal = vec3(tilt.x, sqrt(max(1.0 - dot(tilt, tilt), 0.04)), tilt.y);
        vGround = g.xyz; vSlide = aSlot.y < 0.0 ? 0.0 : g.w;
        vCell = vec4((texel * 2.0 + 0.5) / ${SGRID}.0, aSlot.x, max(aSlot.y, 0.0));
        vCellUp = ((vec2(mod(aSlot.w, 2.0), floor(aSlot.w * 0.5)) * ${QUADS}.0 + texel) + 0.5) / ${SGRID}.0;`)
      .replace("#include <begin_vertex>", "vec3 transformed = g.xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <fog_pars_fragment>", `#include <fog_pars_fragment>\n${FRAGMENT_PARS}`)
      .replace("#include <map_fragment>", "diffuseColor.rgb = shadeGround();")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(gRough, 0.04, 1.0);")
      .replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz); vec3 nonPerturbedNormal = normalize(vNormal);")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularColor *= gSpec; material.specularF90 = gSpec;")
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO * mix(1.0, gAO, gRough);");
  };
  const make = name => Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), { name, onBeforeCompile: compile });
  // Only the few patches round a cave mouth pay for discard.
  const material = make("ground"), cut = make("ground-mouth");
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, { uSkirt: { value: 0 } });   // a skirt in the shadow map would stripe every chunk border
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${LEVEL_GLSL}`)
      .replace("#include <begin_vertex>", "vec2 texel; vec3 transformed = groundVertex(texel).xyz;");
  };
  depth.customProgramCacheKey = () => "ground-depth";
  return { material, cut, depth };
}

/** One quarter of a chunk. The skirt round its rim hides seams while levels stream in. */
function patchGeometry(n, skirt = true) {
  const at = [], index = [];
  for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) at.push(x, 0, z);
  const w = n + 1;
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { const a = z * w + x; index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  const rim = [];
  for (let i = 0; skirt && i < n; i++) rim.push(i);
  for (let i = 0; skirt && i < n; i++) rim.push(i * w + n);
  for (let i = n; skirt && i > 0; i--) rim.push(n * w + i);
  for (let i = n; skirt && i > 0; i--) rim.push(i * w);
  const first = at.length / 3;
  for (const v of rim) at.push(at[v * 3], 1, at[v * 3 + 2]);
  for (let i = 0; i < rim.length; i++) { const j = (i + 1) % rim.length; index.push(rim[i], rim[j], first + i, rim[j], first + j, first + i); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

// ---- Streaming quadtree ---------------------------------------------------------
const LEAF = 32, MAX_PATCHES = 1400, EMPTY = 0, IDLE = 1, BUSY = 2, LIVE = 3;

export function createTerrain({ scene, quality, renderer }) {
  const uniforms = {
    tHeights: { value: null }, tSurface: { value: null }, tZone: { value: null },
    tColour: ground.colour, tRelief: ground.relief, tNoise: ground.noise, uSea: sea.uSea, ...causticUniforms(ground),
    uEye: { value: new THREE.Vector3() }, uLod: { value: new THREE.Vector2(2.5, 0.82) }, uStride: { value: 1 }, uSkirt: { value: 1 }, uReach: ground.reach,
    uTiles: { value: [0, 1, 2].map(i => new THREE.Vector4(...LAYERS.slice(i * 4, i * 4 + 4).map(l => l[1]))) },
  };
  const { material, cut, depth } = createMaterials(uniforms);
  const patch = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX_PATCHES * 8), 8, 1).setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), material);
  mesh.name = "ground"; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  mesh.customDepthMaterial = depth;
  const rim = new THREE.InstancedInterleavedBuffer(new Float32Array(48 * 8), 8, 1).setUsage(THREE.DynamicDrawUsage);
  const mouths = new THREE.Mesh(new THREE.InstancedBufferGeometry(), cut);
  mouths.name = "ground-mouths"; mouths.frustumCulled = false; mouths.receiveShadow = true; mouths.matrixAutoUpdate = false; mouths.visible = false;
  let visible = 0, total = 0, cuts = 0;
  mesh.onBeforeRender = () => { mesh.geometry.instanceCount = visible; };
  mesh.onBeforeShadow = () => { mesh.geometry.instanceCount = total; };
  mesh.visible = false;
  scene.add(mesh, mouths);

  let slots = 0, slotNode = [], heights, surface, zone, levels = 5, reach = 1100, reachFactor = 2.4, casts = 0, stride = 0, epoch = 0;
  const roots = new Map(), spareBuffers = [], arrivals = [], wanted = [];
  let frame = 0, inFlight = 0, uploads = 0, worst = 0, built = 0;

  function configure() {
    const s = quality.settings, detail = s.terrainDetail;
    reach = Math.min(s.viewDistance * 2.2, s.viewDistance + 2000);   // coarse levels cost next to nothing
    reachFactor = detail < 0.7 ? 2.1 : detail < 0.9 ? 2.45 : detail < 1.2 ? 2.9 : 3.5;
    levels = Math.max(4, Math.ceil(Math.log2(reach / (LEAF * reachFactor))));
    uniforms.uLod.value.set(reachFactor, reachFactor < 2.3 ? 0.86 : 0.8);
    ground.reach.value = reach;
    casts = s.shadow.cascades > 1 ? s.shadow.far : 0;
    mesh.castShadow = casts > 0;
    const nextStride = detail < 0.7 ? 2 : 1;
    if (nextStride !== stride) {
      stride = nextStride;
      uniforms.uStride.value = stride;
      mesh.geometry.dispose();
      mouths.geometry.dispose();
      for (const [m, data] of [[mesh, patch], [mouths, rim]]) {
        const g = m.geometry = patchGeometry(QUADS / 2 / stride, m === mesh);
        g.setAttribute("aNode", new THREE.InterleavedBufferAttribute(data, 4, 0));
        g.setAttribute("aSlot", new THREE.InterleavedBufferAttribute(data, 4, 4));
      }
    }
    material.defines = { LAYERS_USED: detail < 0.7 ? 2 : 3, WIDE_FLOOR: detail < 0.7 ? "0.0" : "0.32" };
    if (s.triplanar) material.defines.TRIPLANAR = "";
    if (s.parallax) { material.defines.PARALLAX = ""; material.defines.DETAIL = ""; }
    if (s.water.caustics) material.defines.CAUSTICS = "";
    cut.defines = { ...material.defines, CAVE_MOUTH: "" };
    for (const m of [material, cut]) { m.customProgramCacheKey = () => `ground-${JSON.stringify(m.defines)}`; m.needsUpdate = true; }
    const cap = renderer ? renderer.capabilities.isWebGL2 && renderer.getContext().getParameter(renderer.getContext().MAX_ARRAY_TEXTURE_LAYERS) : 256;
    const want = Math.min(cap || 256, detail < 0.7 ? 256 : detail < 1 ? 320 : 448);
    if (want !== slots) allocate(want);
    roots.clear(); epoch++;
    if (s.terrainDetail >= 1 && ground.colour.value) ground.sharpen(renderer);
  }
  function allocate(count) {
    for (const t of [uniforms.tHeights, uniforms.tSurface, uniforms.tZone]) t.value?.dispose();
    slots = count; slotNode = new Array(count).fill(null);
    heights = arrayTexture(new Float32Array(HGRID * HGRID * count), HGRID, count, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter);
    surface = arrayTexture(new Uint8Array(SGRID * SGRID * 4 * count), SGRID, count, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    zone = arrayTexture(new Uint8Array(SGRID * SGRID * 4 * count), SGRID, count, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    for (const t of [heights, surface, zone]) t.needsUpdate = true;
    uniforms.tHeights.value = heights; uniforms.tSurface.value = surface; uniforms.tZone.value = zone;
  }
  function makeNode(level, x, z, parent, quadrant) {
    const size = LEAF * 2 ** level;
    return {
      level, x, z, size, parent, quadrant, kids: null, slot: -1, used: 0, asked: 0, rank: 0, born: 0, epoch,
      state: landNear(x, z, size) ? IDLE : EMPTY, min: parent && parent.state === LIVE ? parent.min : SEA_Y - 40, max: parent && parent.state === LIVE ? parent.max : 60,
    };
  }
  const kidsOf = n => n.kids ??= [0, 1, 2, 3].map(q => makeNode(n.level - 1, n.x + (q & 1) * n.size / 2, n.z + (q >> 1) * n.size / 2, n, q));
  function rootAt(ix, iz) {
    const key = (ix + 32768) * 65536 + iz + 32768;
    let node = roots.get(key);
    if (!node) roots.set(key, node = makeNode(levels, ix * LEAF * 2 ** levels, iz * LEAF * 2 ** levels, null, 0));
    return node;
  }
  function gap(node, x, y, z, half = 0, quadrant = 0) {
    const size = half ? node.size / 2 : node.size, nx = node.x + (half ? (quadrant & 1) * size : 0), nz = node.z + (half ? (quadrant >> 1) * size : 0);
    const dx = Math.max(nx - x, 0, x - nx - size), dy = Math.max(node.min - y, 0, y - node.max), dz = Math.max(nz - z, 0, z - nz - size);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  function ask(node, rank) {
    if (node.state !== IDLE) return;
    if (node.asked !== frame) { node.asked = frame; node.rank = rank; wanted.push(node); } else node.rank = Math.min(node.rank, rank);
  }

  // ---- Selection ----
  const planes = new Float32Array(24), pv = new THREE.Matrix4(), eye = uniforms.uEye.value, later = [], ahead = new THREE.Vector3();
  let laterCount = 0, behind = 0;
  function inView(node, quadrant) {
    const s = node.size / 2, x = node.x + (quadrant & 1) * s, z = node.z + (quadrant >> 1) * s;
    for (let i = 0; i < 24; i += 4) {
      const a = planes[i], b = planes[i + 1], c = planes[i + 2];
      if (a * (a > 0 ? x + s : x) + b * (b > 0 ? node.max : node.min - 2) + c * (c > 0 ? z + s : z) + planes[i + 3] < 0) return false;
    }
    return true;
  }
  function put(node, quadrant, slot8, a = patch.array) {
    const p = node.parent;
    a[slot8] = node.x; a[slot8 + 1] = node.z; a[slot8 + 2] = node.size; a[slot8 + 3] = Math.min(1, (now - node.born) / 0.6);
    a[slot8 + 4] = node.slot; a[slot8 + 5] = p && p.state === LIVE ? p.slot : -1; a[slot8 + 6] = quadrant; a[slot8 + 7] = node.quadrant;
  }
  let now = 0, diving = false;
  function opens(node, quadrant) {
    const s = node.size / 2, x = node.x + (quadrant & 1) * s, z = node.z + (quadrant >> 1) * s;
    for (const m of MOUTHS) if (Math.hypot(Math.max(x - m.x, 0, m.x - x - s), Math.max(z - m.z, 0, m.z - z - s)) < m.r + 3) return true;
    return false;
  }
  // A diver needs the abyssal floor that nobody sees from above.
  const wakeFloor = node => { if (diving && node.state === EMPTY && gap(node, eye.x, SEA_Y - 34, eye.z) < 120) node.state = IDLE; };
  function emit(node, quadrant) {
    if (!diving && node.max < SEA_Y - 13) return;        // from above, the sea is opaque well before this
    if (gap(node, eye.x, eye.y, eye.z, 1, quadrant) > (diving ? 260 : reach)) return;
    if (opens(node, quadrant)) { if (cuts < 48 && inView(node, quadrant)) put(node, quadrant, cuts++ * 8, rim.array); return; }
    if (inView(node, quadrant)) { if (visible < MAX_PATCHES) put(node, quadrant, visible++ * 8); }
    else if (casts && node.level < 3 && laterCount < 200 && gap(node, eye.x, eye.y, eye.z, 1, quadrant) < casts * 0.6) {
      const l = later[laterCount++] ??= { node: null, quadrant: 0 };
      l.node = node; l.quadrant = quadrant;
    }
  }
  function visit(node) {
    node.used = frame;
    if (node.level && gap(node, eye.x, eye.y, eye.z) < node.size / 2 * reachFactor) {
      const kids = kidsOf(node), s = node.size / 2;
      const first = (eye.x > node.x + s ? 1 : 0) + (eye.z > node.z + s ? 2 : 0);
      for (let k = 0; k < 4; k++) {
        const q = first ^ k, kid = kids[q], d = gap(kid, eye.x, eye.y, eye.z);
        wakeFloor(kid);
        if (kid.state === EMPTY) continue;
        if (d >= kid.size * reachFactor) { emit(node, q); continue; }
        if (kid.state === LIVE) visit(kid);
        else { ask(kid, d); emit(node, q); behind++; }
      }
    } else for (let q = 0; q < 4; q++) emit(node, q);
  }
  /** Ask for what the player will need where they are heading. Draws nothing. */
  function foresee(node, p) {
    if (node.state !== LIVE) return;
    node.used = frame;
    if (!node.level || gap(node, p.x, p.y, p.z) >= node.size / 2 * reachFactor) return;
    for (const kid of kidsOf(node)) {
      const d = gap(kid, p.x, p.y, p.z);
      if (kid.state === EMPTY || d >= kid.size * reachFactor) continue;
      if (kid.state === LIVE) foresee(kid, p); else ask(kid, d + 60);
    }
  }
  function select(camera) {
    frame++; visible = total = laterCount = behind = cuts = 0; diving = eye.y < SEA_Y + 0.5; wanted.length = 0;
    if (camera) {
      const e = pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
      for (let i = 0; i < 6; i++) {
        const row = i >> 1, sign = i & 1 ? -1 : 1;
        for (let c = 0; c < 4; c++) planes[i * 4 + c] = e[c * 4 + 3] + sign * e[c * 4 + row];
      }
    }
    const span = LEAF * 2 ** levels, r = Math.ceil(reach / span), cx = Math.floor(eye.x / span), cz = Math.floor(eye.z / span);
    // Near roots first, so the instance order is roughly front to back.
    for (let ring = 0; ring <= r; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dz = -ring; dz <= ring; dz += Math.abs(dx) === ring ? 1 : Math.max(1, ring * 2)) {
          const node = rootAt(cx + dx, cz + dz);
          node.used = frame;
          wakeFloor(node);
          if (node.state === EMPTY) continue;
          const d = gap(node, eye.x, eye.y, eye.z);
          if (d > reach * 1.15) continue;
          if (node.state === LIVE) { if (camera) visit(node); foresee(node, ahead); } else ask(node, d * 0.05);
        }
      }
    }
    total = visible;
    for (let i = 0; i < laterCount && total < MAX_PATCHES; i++) put(later[i].node, later[i].quadrant, total++ * 8);
    patch.clearUpdateRanges();
    patch.addUpdateRange(0, total * 8);
    patch.needsUpdate = true;
    mouths.visible = cuts > 0 && mesh.visible;
    mouths.geometry.instanceCount = cuts;
    if (cuts) rim.needsUpdate = true;
    if (roots.size > 400) for (const [key, node] of roots) if (frame - node.used > 600 && node.slot < 0) roots.delete(key);
  }
  // Coarse levels first at any distance: they are what fills a hole.
  const byRank = (a, b) => a.rank / a.size - b.rank / b.size || b.level - a.level;
  function freeSlot() {
    let best = -1, oldest = frame - 2;
    for (let i = 0; i < slots; i++) {
      const n = slotNode[i];
      if (!n) return i;
      if (n.used < oldest) { oldest = n.used; best = i; }
    }
    if (best >= 0) { slotNode[best].state = IDLE; slotNode[best].slot = -1; }
    return best;
  }
  function request() {
    if (!wanted.length || !jobs.spare) return;
    wanted.sort(byRank);
    let room = jobs.spare;
    for (const node of wanted) {
      if (room-- <= 0) break;
      node.state = BUSY; inFlight++;
      jobs.run({ type: "chunk", x: node.x, z: node.z, size: node.size, out: spareBuffers.pop() || chunkBuffers() })
        .then(out => { inFlight--; arrivals.push(node, out); wake?.(); }, () => { inFlight--; node.state = IDLE; });
    }
  }
  function receive(ms, most) {
    const start = performance.now();
    while (arrivals.length && most-- > 0 && performance.now() - start < ms) {
      const node = arrivals.shift(), out = arrivals.shift();
      const slot = node.epoch === epoch ? freeSlot() : -1;
      if (slot < 0) node.state = IDLE;
      else {
        heights.image.data.set(out.heights, slot * out.heights.length); heights.addLayerUpdate(slot); heights.needsUpdate = true;
        surface.image.data.set(out.surface, slot * out.surface.length); surface.addLayerUpdate(slot); surface.needsUpdate = true;
        zone.image.data.set(out.zone, slot * out.zone.length); zone.addLayerUpdate(slot); zone.needsUpdate = true;
        node.slot = slot; node.state = LIVE; node.min = out.min; node.max = out.max; node.used = frame; node.born = now; slotNode[slot] = node;
        built++;
      }
      if (spareBuffers.length < 12) spareBuffers.push(out);
    }
    uploads = performance.now() - start;
  }

  const unlisten = quality.onChange(configure);
  const loaded = ground.load(quality).then(() => {
    mesh.visible = true;
    if (quality.settings.terrainDetail >= 1) setTimeout(() => ground.sharpen(renderer), 6000);
  });
  configure();

  let wake = null, running = 0;
  const near = (x, z) => {
    const span = LEAF * 2 ** levels;
    let node = rootAt(Math.floor(x / span), Math.floor(z / span));
    while (node.state === LIVE && node.level) {
      const kid = kidsOf(node)[(x >= node.x + node.size / 2 ? 1 : 0) + (z >= node.z + node.size / 2 ? 2 : 0)];
      if (kid.state === EMPTY) return true;
      node = kid;
    }
    return node.state === EMPTY || node.state === LIVE;
  };
  return {
    mesh, materials: [material, cut],
    /** Resolves when the ground texture set and the finest chunk under a point are in memory. */
    async ready(x, z) {
      await loaded;
      while (!near(x, z)) {
        // Before the game loop starts nothing else drives the stream, so pump it here.
        if (performance.now() - running > 200) {
          eye.set(x, heightAt(x, z) + 2, z); ahead.copy(eye);
          receive(8, 40); select(null); request(); jobs.slice(12);
        }
        await new Promise(resolve => { wake = resolve; setTimeout(resolve, jobs.threaded ? 30 : 0); });
      }
      wake = null;
    },
    update(focus, velocity, camera, dt) {
      running = performance.now();
      now += dt;
      eye.copy(camera.position); ahead.copy(eye);
      if (velocity) { ahead.x += velocity.x * 1.6; ahead.y += (velocity.y || 0) * 0.8; ahead.z += velocity.z * 1.6; }
      receive(2.2, 5);
      select(camera);
      request();
      if (!jobs.threaded) jobs.slice(3);
      worst = Math.max(worst * 0.995, performance.now() - running);
    },
    state() {
      return {
        patches: visible, shadowPatches: total, triangles: visible * mesh.geometry.index.count / 3, chunks: slotNode.reduce((n, s) => n + (s ? 1 : 0), 0), slots,
        waiting: wanted.length + inFlight, behind, arrivals: arrivals.length / 2, built, uploadMs: uploads, worstMs: worst, threaded: jobs.threaded,
        textureMB: (ground.bytes + slots * (HGRID * HGRID * 4 + SGRID * SGRID * 8)) / 1048576,
      };
    },
    dispose() {
      unlisten(); scene.remove(mesh, mouths); mesh.geometry.dispose(); mouths.geometry.dispose(); material.dispose(); cut.dispose(); depth.dispose();
      for (const t of [heights, surface, zone]) t.dispose();
      roots.clear();
    },
  };
}
