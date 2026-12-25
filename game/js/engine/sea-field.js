// The shape and state of the sea, shared by the ocean, the beach and the seabed.
// One table of waves is generated for GLSL and evaluated on the CPU, so every
// module agrees where the surface is and how far a wave has run up the sand.
import * as THREE from "three";
import { clamp, lerp, rng } from "./world-map.js";

export const COUNT = 16, SWELL = 5, CHOP = 0.9;
export const waves = (() => {
  const rand = rng(90210), out = [];
  for (let i = 0; i < COUNT; i++) {
    const length = 62 * (2.4 / 62) ** ((i + rand() * 0.7) / COUNT), k = 2 * Math.PI / length;
    // Long swell rolls in from the south; short waves fan out around it.
    const bearing = -Math.PI / 2 + 0.25 + (rand() - 0.5) * lerp(0.7, 2.5, i / COUNT);
    out.push({ length, k, x: Math.cos(bearing) * k, z: Math.sin(bearing) * k, w: Math.sqrt(9.81 * k), a: 0.0046 * length ** 0.88 * (0.75 + rand() * 0.5), p: rand() * 6.2831853 });
  }
  return out;
})();
/** Waves shorter than this only bend the light: no vertex moves for them. */
export const BODY = waves.findIndex(w => w.length < 7.5);
export const SURF = { reach: 62, span: 19, speed: 2.6 };

/** Uniforms by reference. uSea: swell, chop and surf height factors. uBelow: 1 while the camera is under water. */
export const sea = {
  uSea: { value: new THREE.Vector3(1, 1, 1) },
  uDrift: { value: new THREE.Vector2() },     // metres the wind has carried the surface texture
  uBelow: { value: 0 },
  uGleam: { value: 1 },                        // share of daylight that comes straight from the sun
};

const f = n => { const s = n.toFixed(6); return s.includes(".") ? s : `${s}.0`; };
/** Phase of the breakers and the swash they push up the beach. Needs uTime. */
export const SWASH_GLSL = `
uniform vec3 uSea;
float wobble(vec2 p) { return 0.35 * sin(0.021 * p.x + 0.013 * p.y + 1.3) + 0.30 * sin(-0.034 * p.x + 0.027 * p.y + 4.1) + 0.20 * sin(0.071 * p.x - 0.052 * p.y + 0.6); }
float surfClock(vec2 p) { return uTime * ${f(SURF.speed / SURF.span)} + wobble(p) * 0.9; }
float swashLevel(float u) { return 0.55 * uSea.z * exp(-u * 2.6) * smoothstep(0.0, 0.22, u); }`;
export const FIELD_GLSL = `
const vec4 WAVE[${COUNT}] = vec4[](${waves.map(w => `vec4(${f(w.x)},${f(w.z)},${f(w.w)},${f(w.a)})`).join(",")});
const vec2 WAVE2[${COUNT}] = vec2[](${waves.map(w => `vec2(${f(w.length)},${f(w.p)})`).join(",")});
uniform highp sampler2DArray tShore; uniform vec4 uShore[3]; uniform float uTime;
${SWASH_GLSL}
// x: seabed relative to still water, y: metres offshore (negative inland)
vec2 shoreAt(vec2 p) {
  vec2 a = (p - uShore[0].xy) * uShore[0].z, b = (p - uShore[1].xy) * uShore[1].z, c = (p - uShore[2].xy) * uShore[2].z;
  float m0 = uShore[0].w * (1.0 - smoothstep(0.80, 0.96, max(abs(a.x * 2.0 - 1.0), abs(a.y * 2.0 - 1.0))));
  float m1 = uShore[1].w * (1.0 - smoothstep(0.80, 0.96, max(abs(b.x * 2.0 - 1.0), abs(b.y * 2.0 - 1.0))));
  float m2 = uShore[2].w * (1.0 - smoothstep(0.80, 0.96, max(abs(c.x * 2.0 - 1.0), abs(c.y * 2.0 - 1.0))));
  vec2 v = m2 > 0.0 && m1 < 1.0 ? mix(vec2(-34.0, 300.0), textureLod(tShore, vec3(c, 2.0), 0.0).rg, m2) : vec2(-34.0, 300.0);
  if (m1 > 0.0 && m0 < 1.0) v = mix(v, textureLod(tShore, vec3(b, 1.0), 0.0).rg, m1);
  if (m0 > 0.0) v = mix(v, textureLod(tShore, vec3(a, 0.0), 0.0).rg, m0);
  return v;
}
// Waves feel the bottom at a sixth of their length: they rear up, then die away.
float shoal(float seabed, float len) { float s = clamp((-seabed - 0.15) / (len * 0.16), 0.0, 1.0); return s * (1.0 + 1.5 * s * (1.0 - s)); }
float waveSize(int i, float seabed) { return WAVE[i].w * (i < ${SWELL} ? uSea.x : uSea.y) * shoal(seabed, WAVE2[i].x); }
// Breakers: x height, y foam, z how far the crest has pitched over.
vec3 surf(float off, vec2 p) {
  if (off > ${f(SURF.reach)} || off < -12.0) return vec3(0.0);
  float t = surfClock(p), phase = max(off, 0.0) / ${f(SURF.span)} + t, n = floor(phase), u = phase - n;
  // Waves come in sets. The rise belongs to the next wave and the tail to this one, so crests never tear.
  vec2 force = 0.675 + 0.325 * sin(vec2(n, n + 1.0) * 1.9 + wobble(p * 1.7) * 6.0);
  // The face stands up as the water shallows: a rounded swell far out, a wall at the bar.
  float steep = smoothstep(46.0, 16.0, off), shape = max(exp(-u * mix(3.4, 6.5, steep)) * force.x, smoothstep(mix(0.45, 0.84, steep), 1.0, u) * force.y), lift = smoothstep(60.0, 22.0, off) * smoothstep(-2.0, 9.0, off);
  float h = (0.74 * shape - 0.12) * lift * uSea.z;
  float white = smoothstep(27.0, 13.0, off) * max(exp(-u * 3.0) * force.x, smoothstep(0.92, 1.0, u) * force.y) * smoothstep(-7.0, 1.0, off);
  h += swashLevel(fract(t)) * smoothstep(15.0, 0.0, off);
  return vec3(h, white, shape * lift);
}`;
/**
 * vec3 caustics(vec3 worldPos, float depth): light gathered by the waves above, about 1 on average and
 * already faded with depth. vec3 waterLight(float depth): what is left of daylight. Needs the uniforms
 * from causticUniforms() plus uTime and uSunDir (env).
 */
export const CAUSTICS_GLSL = `
uniform sampler2D tSea; uniform float uBelow, uGleam;
vec3 waterLight(float depth) { return exp(-vec3(0.260, 0.066, 0.040) * max(depth, 0.0) * 1.15); }
vec3 caustics(vec3 p, float depth) {
  if (depth <= 0.0) return vec3(1.0);
  vec2 q = (p.xz + uSunDir.xz / max(uSunDir.y, 0.35) * depth * 0.72) * 0.155; float drift = uTime * 0.032, soft = clamp(depth * 0.16 - 0.3, 0.0, 3.5);
  vec2 a = q + vec2(drift, drift * 0.6), b = mat2(0.80, 0.60, -0.60, 0.80) * q * 1.27 + vec2(-drift * 0.8, drift);
  float g = min(textureLod(tSea, a, soft).a, textureLod(tSea, b, soft).a), r = min(textureLod(tSea, a + 0.0035, soft).a, textureLod(tSea, b + 0.0035, soft).a);
  float k = smoothstep(0.0, 0.7, depth) * exp(-depth * 0.075) * uGleam;
  return 1.0 + (vec3(r, g, g) * vec3(4.2, 4.4, 4.6) - 0.62) * k;
}`;
/** Everything CAUSTICS_GLSL needs apart from the shared environment uniforms. */
export const causticUniforms = ground => ({ tSea: ground.sea, uBelow: sea.uBelow, uGleam: sea.uGleam });

// ---- The same field on the CPU ----
export const step01 = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wobble = (x, z) => 0.35 * Math.sin(0.021 * x + 0.013 * z + 1.3) + 0.3 * Math.sin(-0.034 * x + 0.027 * z + 4.1) + 0.2 * Math.sin(0.071 * x - 0.052 * z + 0.6);
export const surfClock = (x, z, time) => time * SURF.speed / SURF.span + wobble(x, z) * 0.9;
export function surf(off, x, z, time) {
  if (off > SURF.reach || off < -12) return 0;
  const t = surfClock(x, z, time), phase = Math.max(off, 0) / SURF.span + t, n = Math.floor(phase), u = phase - n, size = sea.uSea.value.z;
  const set = wobble(x * 1.7, z * 1.7) * 6, steep = step01(46, 16, off);
  const shape = Math.max(Math.exp(-u * lerp(3.4, 6.5, steep)) * (0.675 + 0.325 * Math.sin(n * 1.9 + set)), step01(lerp(0.45, 0.84, steep), 1, u) * (0.675 + 0.325 * Math.sin(n * 1.9 + 1.9 + set))), lift = step01(60, 22, off) * step01(-2, 9, off), u0 = t - Math.floor(t);
  return (0.74 * shape - 0.12) * lift * size + 0.55 * size * Math.exp(-u0 * 2.6) * step01(0, 0.22, u0) * step01(15, 0, off);
}
export function shoal(seabed, length) { const s = clamp((-seabed - 0.15) / (length * 0.16), 0, 1); return s * (1 + 1.5 * s * (1 - s)); }
export const waveSize = (i, seabed) => waves[i].a * (i < SWELL ? sea.uSea.value.x : sea.uSea.value.y) * shoal(seabed, waves[i].length);
