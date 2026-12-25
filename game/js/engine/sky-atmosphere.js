// Rayleigh + Mie + ozone single scattering with an isotropic multiple-scattering
// term. The GPU fills a small sky-view table; the same maths runs on the CPU for a
// few directions so lights, haze and exposure come from the sky that is drawn.
import * as THREE from "three";
import { pass, hdrTarget } from "./post-pass.js";

const GROUND = 6360, TOP = 6420, EYE = GROUND + 0.06;
const BR = [5.802e-3, 13.558e-3, 33.1e-3], BO = [0.65e-3, 1.881e-3, 0.085e-3], BM = 3.996e-3;
// Repeated scattering evens out colour along long paths, so it favours red.
export const MULTI = new THREE.Vector3(0.112, 0.082, 0.086);
const VIEW_STEPS = 18, SUN_STEPS = 6;

const LUT_FRAG = `
varying vec2 vUv;
uniform vec3 uSunA, uSunB, uSunAE, uSunBE;
uniform float uMie; uniform vec3 uMulti;
const float RG = ${GROUND.toFixed(1)}, RT = ${TOP.toFixed(1)};
const vec3 BR = vec3(5.802e-3, 13.558e-3, 33.1e-3), BO = vec3(0.65e-3, 1.881e-3, 0.085e-3);
vec3 dens(float h) { h = max(h, 0.0); return vec3(exp(-h / 8.0), exp(-h / 1.2) * uMie, max(0.0, 1.0 - abs(h - 25.0) / 15.0)); }
vec3 ext(vec3 d) { return BR * d.x + 4.44e-3 * d.y + BO * d.z; }
float toTop(float r, float mu) { return -r * mu + sqrt(max(0.0, r * r * (mu * mu - 1.0) + RT * RT)); }
vec3 sunlight(vec3 p, vec3 s) {
  float r = length(p), mu = dot(p, s) / r;
  float graze = sqrt(max(0.0, 1.0 - RG * RG / (r * r)));
  float lit = smoothstep(-graze - 0.012, -graze + 0.012, mu);
  if (lit <= 0.0) return vec3(0.0);
  float len = toTop(r, mu), last = 0.0; vec3 tau = vec3(0.0);
  for (int i = 0; i < ${SUN_STEPS}; i++) {
    float f = (float(i) + 1.0) / ${SUN_STEPS}.0, t = len * f * f, m = 0.5 * (t + last);
    tau += dens(length(p + s * m) - RG) * (t - last); last = t;
  }
  return exp(-ext(tau)) * lit;
}
void main() {
  bool mie = vUv.y > 0.5;
  float v = fract(vUv.y * 2.0), e = v * v * 1.5707963, a = vUv.x * 6.2831853;
  vec3 dir = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
  vec3 o = vec3(0.0, ${EYE.toFixed(2)}, 0.0), T = vec3(1.0), sum = vec3(0.0);
  float len = toTop(o.y, dir.y), last = 0.0;
  float ca = dot(dir, uSunA), cb = dot(dir, uSunB);
  float pa = 0.0596831 * (1.0 + ca * ca), pb = 0.0596831 * (1.0 + cb * cb);
  for (int i = 0; i < ${VIEW_STEPS}; i++) {
    float f = (float(i) + 1.0) / ${VIEW_STEPS}.0, t = len * f * f, dt = t - last;
    vec3 p = o + dir * (0.5 * (t + last)); last = t;
    vec3 d = dens(length(p) - RG), k = ext(d), tr = exp(-k * dt), w = T * (1.0 - tr) / max(k, vec3(1e-7));
    vec3 la = uSunAE * sunlight(p, uSunA), lb = uSunBE.b > 0.0 ? uSunBE * sunlight(p, uSunB) : vec3(0.0);
    if (mie) sum += w * ${BM} * d.y * (la + lb * 0.35);
    else sum += w * (BR * d.x * (la * (pa + uMulti) + lb * (pb + uMulti)) + ${BM} * d.y * uMulti * (la + lb));
    T *= tr;
  }
  gl_FragColor = vec4(sum, 1.0);
}`;

/** Sampling side. `skyScatter(dir, sunDir)` reads the table and adds the sharp Mie lobe. */
export const SKY_LUT_GLSL = `
uniform sampler2D uSkyLut;
vec3 skyScatter(vec3 dir, vec3 lobeDir) {
  float v = sqrt(asin(clamp(dir.y, 0.0, 1.0)) / 1.5707963) * 0.5;
  v = clamp(v, 0.004, 0.496);
  vec2 uv = vec2(atan(dir.z, dir.x) / 6.2831853, v);
  float c = dot(dir, lobeDir), g = 0.77;
  float ph = 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) + 0.02;
  return textureLod(uSkyLut, uv, 0.0).rgb + textureLod(uSkyLut, uv + vec2(0.0, 0.5), 0.0).rgb * ph;
}`;

const optical = new Float64Array(3), sunT = new Float64Array(3);
function densityAdd(h, dt, mieK, out) {
  h = Math.max(h, 0);
  out[0] += Math.exp(-h / 8) * dt; out[1] += Math.exp(-h / 1.2) * mieK * dt; out[2] += Math.max(0, 1 - Math.abs(h - 25) / 15) * dt;
}
const toTop = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + TOP * TOP));
function sunlight(px, py, pz, s, mieK) {
  const r = Math.hypot(px, py, pz), mu = (px * s.x + py * s.y + pz * s.z) / r;
  const graze = Math.sqrt(Math.max(0, 1 - GROUND * GROUND / (r * r)));
  const x = Math.min(1, Math.max(0, (mu + graze + 0.012) / 0.024)), lit = x * x * (3 - 2 * x);
  optical.fill(0); sunT.fill(0);
  if (!lit) return sunT;
  const len = toTop(r, mu);
  let last = 0;
  for (let i = 0; i < SUN_STEPS; i++) {
    const f = (i + 1) / SUN_STEPS, t = len * f * f, m = 0.5 * (t + last);
    densityAdd(Math.hypot(px + s.x * m, py + s.y * m, pz + s.z * m) - GROUND, t - last, mieK, optical);
    last = t;
  }
  for (let c = 0; c < 3; c++) sunT[c] = lit * Math.exp(-(BR[c] * optical[0] + 4.44e-3 * optical[1] + BO[c] * optical[2]));
  return sunT;
}
/** Sun colour that reaches the ground, 0..1 per channel. */
export function sunTransmittance(s, mieK, out) {
  const t = sunlight(0, EYE, 0, s, mieK);
  return out.setRGB(t[0], t[1], t[2], THREE.LinearSRGBColorSpace);
}
const multi = MULTI.toArray(), tauStep = new Float64Array(3), T = new Float64Array(3), sum = new Float64Array(3);
/** Sky radiance along (dx,dy,dz) added into `out` with `weight`, for one light. */
export function addRadiance(dx, dy, dz, s, energy, mieK, weight, out) {
  T.fill(1); sum.fill(0);
  const len = toTop(EYE, dy), c = dx * s.x + dy * s.y + dz * s.z, g = 0.77, steps = 10;
  const pr = 0.0596831 * (1 + c * c), pm = 0.0795775 * (1 - g * g) / (1 + g * g - 2 * g * c) ** 1.5 + 0.02;
  let last = 0;
  for (let i = 0; i < steps; i++) {
    const f = (i + 1) / steps, t = len * f * f, dt = t - last, m = 0.5 * (t + last);
    last = t;
    const x = dx * m, y = EYE + dy * m, z = dz * m;
    tauStep.fill(0); densityAdd(Math.hypot(x, y, z) - GROUND, 1, mieK, tauStep);
    const L = sunlight(x, y, z, s, mieK);
    for (let k = 0; k < 3; k++) {
      const e = BR[k] * tauStep[0] + 4.44e-3 * tauStep[1] + BO[k] * tauStep[2], tr = Math.exp(-e * dt);
      sum[k] += T[k] * (1 - tr) / Math.max(e, 1e-7) * (BR[k] * tauStep[0] * (pr + multi[k]) + BM * tauStep[1] * (pm + multi[k])) * L[k];
      T[k] *= tr;
    }
  }
  out.r += sum[0] * energy.r * weight; out.g += sum[1] * energy.g * weight; out.b += sum[2] * energy.b * weight;
}

export function createAtmosphere(renderer) {
  const target = hdrTarget(renderer, 160, 128, { wrapS: THREE.RepeatWrapping });
  target.texture.name = "sky-table";
  const table = pass("sky-table", LUT_FRAG, {
    uSunA: { value: new THREE.Vector3(0, 1, 0) }, uSunB: { value: new THREE.Vector3(0, -1, 0) },
    uSunAE: { value: new THREE.Color() }, uSunBE: { value: new THREE.Color() }, uMie: { value: 1 }, uMulti: { value: MULTI },
  });
  return {
    texture: target.texture, uniforms: table.uniforms,
    render() { table.render(renderer, target); },
  };
}
