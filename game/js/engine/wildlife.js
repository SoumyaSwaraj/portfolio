// Animals that notice you. Bodies are lofted from cross-sections, limbs bend in
// the vertex shader, and each kind is one instanced draw.
import * as THREE from "three";
import { U, bindEnv } from "./env.js";
import { heightAt, normalAt, surfaceAt, biomeAt, roadAt, noise, rng, clamp, smooth, SEA_Y, RUNWAY } from "./world-map.js";
import { climate } from "./veg-scatter.js";

const TAU = Math.PI * 2;

// ---- Modelling ------------------------------------------------------------
export class Shape {
  constructor() { this.p = []; this.c = []; this.l = []; this.i = []; }
  v(x, y, z, c, limb) { this.p.push(x, y, z); this.c.push(c[0], c[1], c[2]); this.l.push(limb[0], limb[1], limb[2], limb[3]); return this.p.length / 3 - 1; }
  /** Skin over elliptical sections [x, y, z, rx, ry]; colour(t, up) and limb(t) may vary along it. */
  loft(sections, sides, colour, limb, along = "z") {
    const n = sections.length, base = this.p.length / 3;
    sections.forEach(([x, y, z, rx, ry], i) => {
      const t = i / (n - 1), l = typeof limb === "function" ? limb(t, y, z) : limb;
      for (let s = 0; s < sides; s++) {
        const a = s / sides * TAU, u = Math.cos(a), w = Math.sin(a);
        this.v(x + u * rx, y + (along === "z" ? w * ry : 0), z + (along === "z" ? 0 : w * ry), colour(t, along === "z" ? w : u), l);
        if (i) { const k = base + (i - 1) * sides, m = (s + 1) % sides; this.i.push(k + s, k + m, k + sides + s, k + m, k + sides + m, k + sides + s); }
      }
    });
    for (const [end, o] of [[0, base], [n - 1, base + (n - 1) * sides]]) {
      const [x, y, z] = sections[end], c = this.v(x, y, z, colour(end ? 1 : 0, 0), typeof limb === "function" ? limb(end ? 1 : 0, y, z) : limb);
      for (let s = 0; s < sides; s++) this.i.push(c, o + (end ? s : (s + 1) % sides), o + (end ? (s + 1) % sides : s));
    }
    return this;
  }
  /** Thin blade through a grid of points: wings, fins, ears. */
  sheet(rows, colour, limb) {
    const base = this.p.length / 3, w = rows[0].length;
    rows.forEach((row, i) => row.forEach((p, j) => { this.v(...p, colour(i / (rows.length - 1), j / (w - 1)), limb(i / (rows.length - 1), j / (w - 1))); if (i && j) { const k = base + i * w + j; this.i.push(k - w - 1, k - w, k, k - w - 1, k, k - 1); } }));
    return this;
  }
  build() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("aTone", new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute("aLimb", new THREE.Float32BufferAttribute(this.l, 4));
    g.setIndex(this.i); g.computeVertexNormals();
    return g;
  }
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t, 0, 1));
const STILL = [0, 0, 0, 0];

// limb: x kind (1 wing, 2 leg), y signed span 0..1, z chord
function bird() {
  const s = new Shape(), white = [0.62, 0.62, 0.60], grey = [0.24, 0.26, 0.29], dark = [0.02, 0.02, 0.022], beak = [0.62, 0.30, 0.03];
  s.loft([[0, 0.0, -0.24, 0.012, 0.008], [0, 0.0, -0.16, 0.035, 0.028], [0, -0.005, -0.05, 0.058, 0.055], [0, -0.005, 0.06, 0.06, 0.06], [0, 0.008, 0.14, 0.042, 0.044], [0, 0.026, 0.19, 0.034, 0.036], [0, 0.03, 0.225, 0.026, 0.027], [0, 0.026, 0.25, 0.011, 0.012]], 8, (t, up) => mix(white, grey, (up - 0.35) * 2.2 * (t < 0.62 ? 1 : 0)), STILL);
  s.loft([[0, 0.025, 0.245, 0.009, 0.010], [0, 0.021, 0.275, 0.006, 0.008], [0, 0.012, 0.295, 0.002, 0.003]], 5, () => beak, STILL);
  s.sheet([-1, -0.4, 0.4, 1].map(k => [[k * 0.02, 0.004, -0.17], [k * 0.055, 0.0, -0.31 + Math.abs(k) * 0.012]]), () => white, () => STILL);
  for (const e of [-1, 1]) {
    s.sheet([0, 0.18, 0.36, 0.56, 0.76, 0.92, 1].map(q => {
      const chord = 0.135 * (1 - q ** 2.4 * 0.86), sweep = q < 0.4 ? q * 0.13 : 0.052 - (q - 0.4) * 0.34, x = e * (0.045 + q * 0.62);
      return [[x, 0.018, 0.06 + sweep], [x, 0.026 - q * 0.008, 0.06 + sweep - chord * 0.4], [x, 0.012, 0.06 + sweep - chord]];
    }), (q, c) => q > 0.86 ? dark : mix(grey, white, c > 0.9 ? 0.75 : 0), (q, c) => [1, e * q, c, 0]);
    s.loft([[e * 0.022, -0.05, 0.0, 0.007, 0.007], [e * 0.022, -0.1, 0.0, 0.004, 0.004], [e * 0.022, -0.145, 0.012, 0.004, 0.004], [e * 0.022, -0.148, 0.045, 0.014, 0.002]], 4, () => beak, () => [2, 0, 0, 0]);
  }
  return s.build();
}
const BIRD_GLSL = `
  if (aLimb.x > 0.5 && aLimb.x < 1.5) {
    float q = abs(aLimb.y), e = sign(aLimb.y), up = iAct.x * sin(iAct.y) + 0.10 + iAct.w, fold = iAct.z;
    float hand = iAct.x * 0.75 * sin(iAct.y - 0.9) - 0.12;
    float inner = min(q, 0.4) * 0.62, outer = max(q - 0.4, 0.0) * 0.62;
    vec2 arm = vec2(cos(up), sin(up)) * inner + vec2(cos(up + hand), sin(up + hand)) * outer;
    vec3 open = vec3(e * (0.045 + arm.x), p.y + arm.y, p.z + 0.03 * cos(iAct.y) * iAct.x * q);
    vec3 shut = vec3(e * (0.058 - q * 0.032), 0.03 - aLimb.z * 0.045 + q * 0.012, 0.09 - min(q, 0.4) * 0.24 - outer * 0.5 - aLimb.z * 0.05);
    p = mix(open, shut, fold);
    n = normalize(mix(vec3(-e * sin(up + hand * step(0.4, q)), cos(up), 0.0), vec3(e, 0.45, 0.0), fold));
  } else if (aLimb.x > 1.5) p = mix(vec3(p.x, -0.05 + (p.y + 0.05) * 0.18, p.z - 0.06 + (p.y + 0.05) * 0.8), p, fold01(iAct.z));`;

function butterfly() {
  const s = new Shape(), body = [0.03, 0.025, 0.02];
  s.loft([[0, 0, -0.22, 0.015, 0.015], [0, 0, 0, 0.035, 0.035], [0, 0.01, 0.16, 0.03, 0.03], [0, 0.01, 0.24, 0.02, 0.02]], 5, () => body, STILL);
  for (const e of [-1, 1]) {
    s.sheet([0, 0.35, 0.7, 1].map(q => [[e * q * 0.62, 0, 0.12 + q * 0.34 - q ** 4 * 0.1], [e * q * 0.6, 0, 0.05 + q * 0.12], [e * q * 0.52, 0, 0.0 - q * 0.02]]), (q, c) => q > 0.85 || c < 0.05 ? [0.06, 0.05, 0.05] : [1, 1, 1], q => [1, e * q, 0, 0]);
    s.sheet([0, 0.4, 0.8, 1].map(q => [[e * q * 0.48, 0, 0.02 - q * 0.02], [e * q * 0.44, 0, -0.14 - q * 0.1], [e * q * 0.26, 0, -0.26 - q * 0.16]]), (q, c) => q > 0.88 || c > 0.95 ? [0.10, 0.08, 0.07] : [0.85, 0.85, 0.85], q => [1, e * q, 0, 0]);
  }
  return s.build();
}
const BUTTERFLY_GLSL = `if (aLimb.x > 0.5) { float a = 0.35 + 1.0 * sin(iAct.y); p = vec3(p.x * cos(a), abs(p.x) * sin(a), p.z); n = normalize(vec3(-sign(p.x) * sin(a), cos(a), 0.0)); }`;

// limb: x kind (1 leg, 2 claw), y side, z phase, w reach 0..1
function crab() {
  const s = new Shape(), top = [0.42, 0.13, 0.05], pale = [0.55, 0.36, 0.22];
  s.loft([[0, 0.05, -0.052, 0.03, 0.008], [0, 0.052, -0.036, 0.066, 0.022], [0, 0.054, 0, 0.08, 0.030], [0, 0.052, 0.034, 0.066, 0.024], [0, 0.048, 0.05, 0.04, 0.010]], 12, (t, up) => mix(pale, top, up * 1.5 + 0.5), STILL);
  for (const e of [-1, 1]) {
    for (let i = 0; i < 4; i++) { const z = 0.03 - i * 0.022, r = 0.17 - Math.abs(i - 1.4) * 0.012, dz = (1.3 - i) * 0.035; s.loft([[0.068, 0.05, 0], [0.105, 0.085, 0.4], [0.14, 0.055, 0.7], [r, 0.002, 1]].map(([x, y, k]) => [e * x, y, z + dz * k, 0.0085 * (1 - k * 0.75), 0.0085 * (1 - k * 0.75)]), 4, () => top, t => [1, e, i * 1.7 + (e > 0 ? 0.8 : 0), t], "y"); }
    s.loft([[e * 0.055, 0.05, 0.04, 0.012, 0.012], [e * 0.10, 0.055, 0.062, 0.012, 0.012], [e * 0.105, 0.056, 0.085, 0.018, 0.022], [e * 0.088, 0.056, 0.115, 0.020, 0.024], [e * 0.062, 0.054, 0.142, 0.004, 0.006]], 6, t => mix(top, pale, t * 1.2 - 0.3), t => [2, e, 0, t]);
    s.loft([[e * 0.018, 0.075, 0.042, 0.004, 0.004], [e * 0.02, 0.098, 0.046, 0.004, 0.004], [e * 0.02, 0.106, 0.047, 0.0075, 0.0075], [e * 0.02, 0.113, 0.047, 0.003, 0.003]], 5, t => t > 0.5 ? [0.01, 0.01, 0.01] : top, STILL, "y");
  }
  return s.build();
}
const CRAB_GLSL = `
  if (aLimb.x > 0.5 && aLimb.x < 1.5) { float k = iAct.x * aLimb.w; p.y += k * 0.028 * max(sin(iAct.y + aLimb.z), 0.0); p.z += k * 0.018 * cos(iAct.y + aLimb.z); p.x += k * 0.02 * sin(iAct.y + aLimb.z); }
  else if (aLimb.x > 1.5) p.y += aLimb.w * (0.05 * iAct.z + 0.004 * sin(uTime * 2.0 + iRot.w));`;

function dolphin() {
  const s = new Shape(), back = [0.055, 0.07, 0.085], belly = [0.42, 0.42, 0.40];
  s.loft([[-1.12, 0.025, 0.03], [-1.0, 0.035, 0.06], [-0.75, 0.075, 0.12], [-0.4, 0.17, 0.20], [0, 0.235, 0.25], [0.35, 0.23, 0.245], [0.65, 0.19, 0.20], [0.84, 0.14, 0.155], [0.95, 0.085, 0.095], [1.02, 0.045, 0.045], [1.18, 0.03, 0.028], [1.24, 0.014, 0.012]].map(([z, rx, ry]) => [0, z > 0.98 ? -0.035 : -0.01 * Math.max(0, z), z, rx, ry]), 14, (t, up) => mix(belly, back, smooth(-0.62, 0.05, up)), (t, y, z) => [0, 0, 0, z]);
  const fin = (rows, c = back) => s.sheet(rows, () => c, () => STILL);
  fin([0, 0.33, 0.66, 1].map(q => [[0, 0.2 + q * 0.24, 0.12 - q * 0.26], [0, 0.2 + q * 0.23, 0.02 - q * 0.22], [0, 0.2 + q * 0.2, -0.17 - q * 0.10]]));
  for (const e of [-1, 1]) {
    fin([0, 0.33, 0.66, 1].map(q => [[e * (0.02 + q * 0.29), 0, -1.02 - q * 0.17], [e * (0.02 + q * 0.29), 0.004, -1.10 - q * 0.13], [e * (0.02 + q * 0.27), 0, -1.17 - q * 0.10]]));
    fin([0, 0.4, 0.75, 1].map(q => [[e * (0.17 + q * 0.2), -0.13 - q * 0.17, 0.5 - q * 0.2], [e * (0.17 + q * 0.19), -0.13 - q * 0.17, 0.4 - q * 0.17], [e * (0.17 + q * 0.17), -0.13 - q * 0.15, 0.3 - q * 0.08]]));
  }
  return s.build();
}
const DOLPHIN_GLSL = "float k = p.z < 0.2 ? (0.2 - p.z) * (0.2 - p.z) : 0.0; p.y += k * 0.16 * sin(iAct.y + p.z * 1.2) - iAct.x * p.z * p.z * 0.16;";

/** Small shoaling fish, +z forward, 0.25 m long at scale 1. FISH_GLSL swims it by iAct.y. */
export function fish() {
  const s = new Shape(), back = [0.05, 0.08, 0.075], side = [0.36, 0.40, 0.38];
  s.loft([[0, 0, -0.10, 0.003, 0.010], [0, 0, -0.07, 0.007, 0.014], [0, 0, -0.01, 0.015, 0.030], [0, 0, 0.05, 0.017, 0.032], [0, 0, 0.09, 0.012, 0.020], [0, 0, 0.115, 0.004, 0.006]], 6, (t, up) => mix(side, back, up * 2 + 0.2), STILL);
  s.sheet([[[0, 0, -0.095], [0, 0.036, -0.145]], [[0, 0, -0.1], [0, 0, -0.125]], [[0, 0, -0.095], [0, -0.036, -0.145]]], () => back, () => STILL);
  return s.build();
}
export const FISH_GLSL = "p.x += 0.05 * (0.1 - p.z) * sin(iAct.y + p.z * 24.0);";

// limb: x kind (1 leg, 2 neck and head, 3 tail, 4 antler, 5 horn), y pivot z, z phase or bend, w joint height
function deer() {
  const s = new Shape(), coat = [0.155, 0.078, 0.036], pale = [0.42, 0.34, 0.26], dark = [0.05, 0.032, 0.022];
  s.loft([[-0.60, 0.86, 0.03, 0.05], [-0.56, 0.85, 0.11, 0.135], [-0.44, 0.835, 0.15, 0.19], [-0.24, 0.81, 0.155, 0.195], [0, 0.785, 0.16, 0.20], [0.18, 0.79, 0.155, 0.215], [0.33, 0.82, 0.135, 0.20], [0.44, 0.875, 0.098, 0.15], [0.5, 0.92, 0.07, 0.10]].map(([z, y, rx, ry]) => [0, y, z, rx, ry]), 12, (t, up) => t < 0.1 ? mix(pale, coat, up) : mix(pale, coat, smooth(-0.95, -0.35, up)), STILL);
  const neck = (t, y) => [2, 0, smooth(0.86, 1.26, y), 0];
  s.loft([[0.40, 0.87, 0.085, 0.125], [0.49, 0.99, 0.072, 0.10], [0.56, 1.12, 0.058, 0.08], [0.62, 1.24, 0.052, 0.068], [0.655, 1.32, 0.054, 0.066]].map(([z, y, rx, ry]) => [0, y, z, rx, ry]), 9, (t, up) => mix(pale, coat, up + 0.7), neck);
  s.loft([[0.60, 1.335, 0.03, 0.04], [0.65, 1.34, 0.055, 0.065], [0.73, 1.335, 0.052, 0.06], [0.81, 1.315, 0.036, 0.042], [0.89, 1.295, 0.026, 0.030], [0.93, 1.285, 0.015, 0.017]].map(([z, y, rx, ry]) => [0, y, z, rx, ry]), 9, (t, up) => t > 0.88 ? dark : mix(pale, coat, up + 0.6), () => [2, 0, 1, 0]);
  for (const e of [-1, 1]) {
    s.sheet([0, 0.3, 0.7, 1].map(q => [-1, 0, 1].map(k => [e * (0.045 + q * 0.13), 1.385 + q * 0.05, 0.655 - q * 0.03 + k * 0.034 * Math.sin(Math.PI * (0.2 + q * 0.75)) + (k ? 0 : -0.008)])), () => mix(coat, pale, 0.25), () => [2, 0, 1, 0]);
    s.loft([[e * 0.047, 1.355, 0.71, 0.004, 0.005], [e * 0.052, 1.355, 0.715, 0.006, 0.009], [e * 0.047, 1.355, 0.735, 0.004, 0.005]], 5, () => [0.008, 0.007, 0.006], () => [2, 0, 1, 0]);
    s.loft([[0.03, 1.39, 0.655, 0.014], [0.075, 1.49, 0.60, 0.012], [0.14, 1.60, 0.585, 0.010], [0.16, 1.72, 0.64, 0.008], [0.13, 1.82, 0.70, 0.003]].map(([x, y, z, r]) => [e * x, y, z, r, r]), 5, t => mix([0.10, 0.07, 0.045], pale, t), () => [4, 0, 1, 0], "y");
    s.loft([[0.078, 1.495, 0.60, 0.009], [0.085, 1.55, 0.68, 0.007], [0.08, 1.62, 0.73, 0.002]].map(([x, y, z, r]) => [e * x, y, z, r, r]), 4, () => [0.12, 0.09, 0.06], () => [4, 0, 1, 0], "y");
    s.loft([[0.026, 1.385, 0.66, 0.017], [0.04, 1.47, 0.62, 0.015], [0.055, 1.52, 0.54, 0.012], [0.07, 1.50, 0.46, 0.007], [0.075, 1.45, 0.43, 0.002]].map(([x, y, z, r]) => [e * x, y, z, r, r * 1.3]), 5, () => [0.09, 0.07, 0.05], () => [5, 0, 1, 0], "y");
    const leg = (z, pts, joint, phase) => s.loft(pts.map(([y, dz, rx, rz]) => [e * (0.085 - (y < 0.5 ? 0.012 : 0)), y, z + dz, rx, rz]), 7, t => t > 0.93 ? dark : mix(coat, pale, t * 0.35), () => [1, z, phase, joint], "y");
    leg(0.31, [[0.86, 0.02, 0.05, 0.085], [0.70, 0.01, 0.05, 0.07], [0.56, 0, 0.033, 0.042], [0.40, 0, 0.024, 0.028], [0.36, 0.002, 0.021, 0.024], [0.16, 0, 0.0145, 0.017], [0.075, 0, 0.019, 0.022], [0.03, 0.012, 0.022, 0.028], [0, 0.016, 0.022, 0.030]], 0.38, e > 0 ? 0 : Math.PI);
    leg(-0.40, [[0.90, 0.0, 0.055, 0.13], [0.72, 0.03, 0.06, 0.115], [0.58, 0.02, 0.043, 0.07], [0.46, -0.075, 0.025, 0.038], [0.41, -0.10, 0.022, 0.034], [0.20, -0.07, 0.016, 0.02], [0.075, -0.05, 0.02, 0.023], [0.03, -0.036, 0.023, 0.028], [0, -0.03, 0.023, 0.031]], 0.43, e > 0 ? Math.PI * 1.1 : Math.PI * 0.1);
  }
  s.sheet([0, 0.5, 1].map(q => [-1, 0, 1].map(k => [k * 0.032 * (1 - q * 0.6), 0.90 - q * 0.17, -0.60 - q * 0.03 - (k ? 0 : 0.015)])), q => mix(coat, pale, q), () => [3, 0, 0, 0]);
  return s.build();
}
// iAct: stride 0..1 (walk to gallop), gait phase, head down 0..1, headgear 0 none, 1 antlers, 2 horns
const DEER_GLSL = `
  #define SPIN(v, o, a) { float c_ = cos(a), s_ = sin(a); vec2 d_ = (v).yz - (o); (v).yz = (o) + vec2(d_.x * c_ - d_.y * s_, d_.x * s_ + d_.y * c_); }
  float go = iAct.x, ph = iAct.y;
  if (aLimb.x > 0.5 && aLimb.x < 1.5) {
    float g = ph + aLimb.z * (1.0 - 0.72 * smoothstep(0.55, 0.8, go)) + (aLimb.y < 0.0 ? 2.4 : 0.0) * smoothstep(0.55, 0.8, go);
    float amp = go * 0.95, swing = -sin(g) * amp, lift = max(cos(g), 0.0) * amp * 1.5, back = aLimb.y < 0.0 ? -1.0 : 1.0;
    float w = smoothstep(0.04, -0.04, p.y - aLimb.w);
    vec2 knee = vec2(aLimb.w, aLimb.y + (back < 0.0 ? -0.09 : 0.0));
    vec3 q = p; SPIN(q, knee, lift * back) p = mix(p, q, w); q = vec3(n.x, n.yz); SPIN(q, vec2(0.0), lift * back) n = mix(n, q, w);
    float hip = smoothstep(0.92, 0.66, p.y);
    SPIN(p, vec2(0.80, aLimb.y), swing * hip) SPIN(n, vec2(0.0), swing * hip)
  } else if (aLimb.x > 1.5 && aLimb.x != 3.0) {
    if (aLimb.x > 3.5 && abs(iAct.w - (aLimb.x - 3.0)) > 0.5) p = vec3(0.0, 1.33, 0.64);
    float k = aLimb.z, a = iAct.z * 1.72 * k - 0.10 * go * sin(ph * 2.0) * k;
    if (aLimb.z >= 1.0) { SPIN(p, vec2(1.32, 0.64), -iAct.z * 0.72) SPIN(n, vec2(0.0), -iAct.z * 0.72) }
    SPIN(p, vec2(0.95, 0.42), a) SPIN(n, vec2(0.0), a)
  } else if (aLimb.x > 2.5) p.x += (0.88 - p.y) * 0.8 * sin(uTime * 7.0 + iRot.w * 5.0) * step(0.86, sin(uTime * 0.7 + iRot.w));
  float hop = smoothstep(0.55, 0.85, go); p.y += hop * 0.10 * (0.5 + 0.5 * sin(ph)); SPIN(p, vec2(0.8, 0.0), hop * 0.11 * cos(ph))
  p.y += (1.0 - hop) * go * 0.02 * cos(ph * 2.0);`;

// ---- Instanced material ---------------------------------------------------
const FRAME = `
attribute vec3 aTone; attribute vec4 aLimb, iPos, iRot, iAct; attribute vec3 iTint;
uniform float uTime;
varying vec3 vTone, vRestPos;
float fold01(float f) { return smoothstep(0.5, 1.0, f); }
vec3 orient(vec3 v) {
  float cr = cos(iRot.z), sr = sin(iRot.z), cp = cos(iRot.y), sp = sin(iRot.y), cy = cos(iRot.x), sy = sin(iRot.x);
  v.xy = vec2(v.x * cr - v.y * sr, v.x * sr + v.y * cr);
  v.yz = vec2(v.y * cp + v.z * sp, v.z * cp - v.y * sp);
  return vec3(v.x * cy + v.z * sy, v.y, v.z * cy - v.x * sy);
}`;
/** One instanced kind: begin(), add(x, y, z, scale, yaw, pitch, roll, phase, a0..a3, r, g, b) per animal, end(). `glsl` bends p and n in rest space. */
export function creature(scene, name, geometry, glsl, capacity, { rough = 0.8, side = THREE.DoubleSide, cast = false, thin = 0, fur = 0 } = {}) {
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 15), 15);
  data.setUsage(THREE.DynamicDrawUsage);
  [["iPos", 4, 0], ["iRot", 4, 4], ["iAct", 4, 8], ["iTint", 3, 12]].forEach(([k, n, o]) => geometry.setAttribute(k, new THREE.InterleavedBufferAttribute(data, n, o)));
  geometry.instanceCount = 0;
  const vertex = shader => {
    bindEnv(shader);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${FRAME}`)
      .replace("#include <begin_vertex>", "vec3 transformed = placed;");
  };
  const move = `vec3 p = position, n = normal; vRestPos = position; vTone = aTone * iTint;\n${glsl}\nvec3 placed = iPos.xyz + orient(p) * iPos.w;`;
  const material = new THREE.MeshStandardMaterial({ roughness: rough, metalness: 0, side });
  material.onBeforeCompile = shader => {
    vertex(shader);
    shader.vertexShader = shader.vertexShader.replace("#include <beginnormal_vertex>", `${move}\nvec3 objectNormal = orient(n);`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vTone, vRestPos;")
      .replace("#include <map_fragment>", `diffuseColor.rgb = vTone;${fur ? `
        vec3 h = vRestPos * vec3(90.0, 26.0, 60.0); float f = sin(h.x + sin(h.y * 1.7)) * sin(h.y + sin(h.z * 1.3)) * sin(h.z);
        diffuseColor.rgb *= 0.90 + 0.18 * f;
        vec3 spot = vRestPos * vec3(0.0, 15.0, 13.0), cellAt = floor(spot), in01 = fract(spot) - 0.5; float dice = fract(sin(dot(cellAt.yz, vec2(12.99, 78.23))) * 43758.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.27, 0.20), smoothstep(0.24, 0.12, length(in01.yz + (dice - 0.5) * 0.35)) * step(0.35, dice) * step(0.80, vRestPos.y) * step(vRestPos.y, 1.0) * step(abs(vRestPos.z), 0.46) * 0.6);` : ""}`)
      .replace("#include <aomap_fragment>", `${thin ? `reflectedLight.directDiffuse += reflectedLight.directDiffuse * ${thin.toFixed(2)};` : ""}`);
  };
  material.customProgramCacheKey = () => `creature-${name}`;
  const mesh = new THREE.Mesh(geometry, material);
  if (cast) {
    mesh.castShadow = true;
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
    mesh.customDepthMaterial.onBeforeCompile = shader => { vertex(shader); shader.vertexShader = shader.vertexShader.replace("vec3 transformed = placed;", `vec3 normal = vec3(0.0, 1.0, 0.0);\n${move}\nvec3 transformed = placed;`); };
    mesh.customDepthMaterial.customProgramCacheKey = () => `creature-depth-${name}`;
  }
  mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.name = `wildlife-${name}`;
  scene.add(mesh);
  const a = data.array;
  return {
    mesh, capacity, n: 0, triangles: geometry.index.count / 3,
    begin() { this.n = 0; },
    add(x, y, z, scale, yaw, pitch, roll, phase, a0, a1, a2, a3, r = 1, g = 1, b = 1) {
      if (this.n >= capacity) return;
      let o = this.n++ * 15;
      a[o++] = x; a[o++] = y; a[o++] = z; a[o++] = scale; a[o++] = yaw; a[o++] = pitch; a[o++] = roll; a[o++] = phase; a[o++] = a0; a[o++] = a1; a[o++] = a2; a[o++] = a3; a[o++] = r; a[o++] = g; a[o] = b;
    },
    end() { geometry.instanceCount = this.n; mesh.visible = this.n > 0; if (this.n) { data.clearUpdateRanges(); data.addUpdateRange(0, this.n * 15); data.needsUpdate = true; } },
    dispose() { scene.remove(mesh); geometry.dispose(); material.dispose(); mesh.customDepthMaterial?.dispose(); },
  };
}

function fireflies(scene, count) {
  const g = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  at.setUsage(THREE.DynamicDrawUsage); g.setAttribute("iAt", at); g.instanceCount = count;
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uNight: U.uNight },
    vertexShader: `attribute vec4 iAt; uniform float uTime, uNight; varying vec2 vC; varying float vGlow;
      void main() { float t = uTime * 0.55 + iAt.w * 40.0; vec3 w = iAt.xyz + vec3(sin(t) + 0.6 * sin(t * 2.3), 0.45 * sin(t * 1.3 + 1.0) + 0.2 * sin(t * 3.1), cos(t * 0.8) + 0.5 * sin(t * 1.9)) * vec3(0.9, 0.55, 0.9);
        float beat = fract(uTime * 0.32 + iAt.w * 7.0); vGlow = smoothstep(0.0, 0.12, beat) * smoothstep(0.62, 0.2, beat) * uNight; vC = position.xy;
        vec4 mv = viewMatrix * vec4(w, 1.0); mv.xy += position.xy * (0.06 + 0.003 * -mv.z); gl_Position = projectionMatrix * mv; if (vGlow <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: "precision mediump float; varying vec2 vC; varying float vGlow; void main() { float d = dot(vC, vC); if (d > 1.0) discard; float k = exp(-7.0 * d) * (1.0 - d); gl_FragColor = vec4(mix(vec3(0.42, 1.0, 0.10), vec3(1.0, 1.0, 0.5), k * k) * k * vGlow, 1.0); }" });
  const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.visible = false; mesh.name = "wildlife-fireflies"; mesh.renderOrder = 20; scene.add(mesh);
  return { mesh, at, count, next: 0, placed: false, dispose() { scene.remove(mesh); g.dispose(); material.dispose(); } };
}

// ---- Behaviour ------------------------------------------------------------
const turnTo = (a, b, k) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + clamp(d, -k, k); };
const seaSurface = (ocean, x, z) => ocean?.heightAt?.(x, z) ?? SEA_Y;

export function createWildlife({ scene, quality, ocean }) {
  const rand = rng(Math.floor(performance.now() * 1000) ^ 0x5eed), c = {};
  const size = () => { const k = quality.settings.particles; return { gulls: Math.round(8 + 12 * Math.min(1, k)), flock: k < 0.5 ? 14 : 34, butterflies: Math.round(5 + 9 * k), crabs: k < 0.5 ? 4 : 9, fish: k < 0.5 ? 16 : 40, herd: k < 0.5 ? 4 : 6, flies: Math.round(40 + 60 * k) }; };
  let want = size();
  const birds = creature(scene, "birds", bird(), BIRD_GLSL, 64, { rough: 0.7, thin: 0.25 });
  const moths = creature(scene, "butterflies", butterfly(), BUTTERFLY_GLSL, 24, { thin: 0.6 });
  const crabs = creature(scene, "crabs", crab(), CRAB_GLSL, 12, { rough: 0.42 });
  const pod = creature(scene, "dolphins", dolphin(), DOLPHIN_GLSL, 5, { rough: 0.16 });
  const shoal = creature(scene, "fish", fish(), FISH_GLSL, 48, { rough: 0.3 });
  const herd = creature(scene, "deer", deer(), DEER_GLSL, 8, { rough: 0.88, cast: true, fur: 1 });
  const kinds = [birds, moths, crabs, pod, shoal, herd], glow = fireflies(scene, 110);
  let time = rand() * 100;

  // Find a spot in a ring around the viewer that `ok` accepts, or null. One try list per call keeps it cheap.
  const spot = { x: 0, y: 0, z: 0 };
  function find(focus, near, far, tries, ok) {
    for (let i = 0; i < tries; i++) {
      const a = rand() * TAU, r = near + rand() * (far - near), x = focus.x + Math.cos(a) * r, z = focus.z + Math.sin(a) * r, y = heightAt(x, z);
      if (ok(x, y, z)) { spot.x = x; spot.y = y; spot.z = z; return spot; }
    }
    return null;
  }

  // Gulls: soar in wide circles off the coast, settle on the sand, go up together when disturbed.
  const gulls = Array.from({ length: 20 }, () => ({ live: false, x: 0, y: 0, z: 0, yaw: 0, roll: 0, pitch: 0, beat: rand() * 9, flap: 0.2, fold: 0, mode: "soar", cx: 0, cz: 0, rad: 20, alt: 14, dir: 1, clock: 0, tx: 0, tz: 0, ty: 0, s: 0.95 + rand() * 0.25, speed: 8 }));
  const coastal = (x, y) => y > SEA_Y - 5 && y < SEA_Y + 2.6;
  function gull(g, i, dt, focus) {
    if (i >= want.gulls) return;
    const gap = Math.hypot(g.x - focus.x, g.z - focus.z);
    if (!g.live || gap > 230) {
      if ((i + tick) % 9) return;
      const at = find(focus, 30, 170, 3, coastal); g.live = !!at; if (!at) return;
      g.cx = at.x; g.cz = at.z; g.rad = 12 + rand() * 26; g.alt = 7 + rand() * 20; g.dir = rand() < 0.5 ? -1 : 1; const a = rand() * TAU;
      g.x = g.cx + Math.cos(a) * g.rad; g.z = g.cz + Math.sin(a) * g.rad; g.y = SEA_Y + g.alt; g.yaw = rand() * TAU; g.mode = "soar"; g.clock = 6 + rand() * 25; g.fold = 0;
      return;
    }
    g.clock -= dt;
    if (g.mode === "stand") {
      const d = Math.hypot(g.x - focus.x, g.z - focus.z);
      if (g.clock < 0 || d < 7 + (i % 3)) { launch(g, focus.x, focus.z, d < 12); return draw(g); }
      g.fold = Math.min(1, g.fold + dt * 3); g.flap = 0; g.roll = 0; g.pitch = 0.06 * Math.sin(time * 0.7 + i);
      if (Math.sin(time * 0.31 + i * 2.1) > 0.8) { g.yaw += Math.sin(time * 0.9 + i) * dt; const v = 0.35 * dt; g.x += Math.sin(g.yaw) * v; g.z += Math.cos(g.yaw) * v; }
      g.y = Math.max(heightAt(g.x, g.z), seaSurface(ocean, g.x, g.z)) + 0.148 * g.s;
      return draw(g);
    }
    let tx, tz, ty;
    if (g.mode === "land") {
      tx = g.tx; tz = g.tz; ty = g.ty; const d = Math.hypot(tx - g.x, tz - g.z);
      ty += Math.max(0, d - 2) * 0.22; g.speed += ((d < 9 ? 2.2 + d * 0.5 : 8) - g.speed) * Math.min(1, dt * 2);
      if (d < 0.7 && g.y < g.ty + 0.6) { g.mode = "stand"; g.clock = 10 + rand() * 40; g.y = g.ty; return draw(g); }
      if (g.clock < 0) { g.mode = "soar"; g.clock = 12; }
    } else {
      const a = Math.atan2(g.z - g.cz, g.x - g.cx) + g.dir * 0.55; tx = g.cx + Math.cos(a) * g.rad; tz = g.cz + Math.sin(a) * g.rad; ty = SEA_Y + g.alt + Math.sin(time * 0.23 + i) * 2.5; g.speed += ((g.mode === "flee" ? 11.5 : 8) - g.speed) * Math.min(1, dt);
      if (g.clock < 0) {
        g.mode = "soar"; g.clock = 8 + rand() * 22;
        const lx = g.x + (rand() - 0.5) * 60, lz = g.z + (rand() - 0.5) * 60, h = heightAt(lx, lz);
        if (h > SEA_Y + 0.15 && h < SEA_Y + 1.9 && Math.hypot(lx - focus.x, lz - focus.z) > 14) { g.mode = "land"; g.tx = lx; g.tz = lz; g.ty = h + 0.148 * g.s; g.clock = 25; }
      }
    }
    const heading = Math.atan2(tx - g.x, tz - g.z), old = g.yaw, rate = g.mode === "land" && g.speed < 5 ? 3.5 : 1.15;
    g.yaw = turnTo(g.yaw, heading, rate * dt);
    let bank = (g.yaw - old) / Math.max(dt, 1e-3); g.roll += (clamp(-bank * 0.75, -0.9, 0.9) - g.roll) * Math.min(1, dt * 3);
    const floorAt = (i + tick) % 4 ? g.low ?? SEA_Y : g.low = Math.max(SEA_Y, heightAt(g.x, g.z)), climb = clamp(Math.max(ty, floorAt + (g.mode === "land" ? 0.1 : 4)) - g.y, -3.2, 2.8);
    g.y += climb * dt * (g.mode === "land" ? 1.2 : 0.7); g.x += Math.sin(g.yaw) * g.speed * dt; g.z += Math.cos(g.yaw) * g.speed * dt;
    g.pitch += (-climb * 0.09 - (g.mode === "land" && g.speed < 5 ? 0.4 : 0) - g.pitch) * Math.min(1, dt * 3);
    // Mostly gliding, with bursts of slow beats; steady beats when climbing or braking.
    const busy = g.mode === "flee" || climb > 1.1 || (g.mode === "land" && g.speed < 6) || Math.sin(time * 0.45 + i * 1.9) > 0.45;
    g.flap += ((busy ? 0.55 : 0.03) - g.flap) * Math.min(1, dt * 3); g.beat += dt * (busy ? (g.mode === "flee" ? 17 : 12.5) : 5); g.fold = Math.max(0, g.fold - dt * 5);
    draw(g);
  }
  function launch(g, x, z, scared) { const a = Math.atan2(g.x - x, g.z - z) + (rand() - 0.5) * 1.2; g.mode = scared ? "flee" : "soar"; g.clock = scared ? 6 + rand() * 6 : 14 + rand() * 20; g.yaw = a; g.cx = g.x + Math.sin(a) * 45; g.cz = g.z + Math.cos(a) * 45; g.rad = 14 + rand() * 22; g.alt = 8 + rand() * 14; g.speed = 5; g.y += 0.2; }
  const draw = g => birds.add(g.x, g.y, g.z, g.s, g.yaw, g.pitch, g.roll, 0, g.flap, g.beat, g.fold, 0);

  // Songbirds: one loose flock on a wandering path, dropping into trees now and then.
  const flock = { x: 0, y: 0, z: 0, yaw: 0, live: false, goal: 0, burst: 0 };
  const seeds = Float32Array.from({ length: 40 * 4 }, () => rand());
  function songbirds(dt, focus) {
    const gap = Math.hypot(flock.x - focus.x, flock.z - focus.z);
    if (!flock.live || gap > 190) {
      const at = find(focus, 40, 120, 2, (x, y) => y > SEA_Y + 3); if (!at) return;
      flock.live = true; flock.x = at.x; flock.z = at.z; flock.y = at.y + 14; flock.yaw = rand() * TAU;
    }
    flock.goal -= dt; if (flock.goal < 0) { flock.goal = 3 + rand() * 6; flock.aim = gap > 100 ? Math.atan2(focus.x - flock.x, focus.z - flock.z) + (rand() - 0.5) : flock.yaw + (rand() - 0.5) * 2.6; }
    const old = flock.yaw; flock.yaw = turnTo(flock.yaw, flock.aim ?? 0, dt * 0.9); flock.burst = Math.max(0, flock.burst - dt * 0.25);
    const v = 9 + flock.burst * 6; flock.x += Math.sin(flock.yaw) * v * dt; flock.z += Math.cos(flock.yaw) * v * dt;
    const low = Math.max(SEA_Y, heightAt(flock.x, flock.z)); flock.y += clamp(low + 11 + 5 * Math.sin(time * 0.21) - flock.y, -3, 4) * dt * 0.8;
    const roll = clamp((old - flock.yaw) / Math.max(dt, 1e-3) * 0.6, -0.7, 0.7), wide = 3.2 + flock.burst * 7;
    for (let i = 0; i < want.flock; i++) {
      const a = seeds[i * 4] * TAU, b = seeds[i * 4 + 1], s = seeds[i * 4 + 2], t = time * (0.5 + s * 0.5) + a, r = wide * (0.35 + b);
      const x = flock.x + Math.sin(t) * r + Math.sin(t * 1.7 + 2) * r * 0.4, z = flock.z + Math.cos(t * 0.9) * r + Math.cos(t * 1.3 + s * 5) * r * 0.5, y = flock.y + Math.sin(t * 1.4 + s * 9) * wide * 0.36;
      const bound = Math.sin(time * 5 + a * 3), beating = bound > -0.35; // bounding flight: a few beats, then wings shut
      birds.add(x, y + bound * 0.12, z, 0.26 + s * 0.06, flock.yaw + Math.sin(t * 1.4) * 0.3, -bound * 0.12, roll, 0, beating ? 0.85 : 0.05, time * 34 + a * 9, beating ? 0 : 0.75, 0, 0.30, 0.22, 0.15);
    }
  }

  const WINGS = [[0.72, 0.30, 0.05], [0.75, 0.70, 0.55], [0.72, 0.58, 0.10], [0.16, 0.30, 0.62], [0.55, 0.12, 0.05]];
  const fliers = Array.from({ length: 20 }, (_, i) => ({ x: 0, z: 0, y: 0, live: false, a: rand() * 9, s: rand(), hue: WINGS[i % 5] }));
  function butterflies(dt, focus) {
    if (U.uNight.value > 0.35 || U.uWet.value > 0.4) return;
    for (let i = 0; i < want.butterflies; i++) {
      const b = fliers[i];
      if (!b.live || Math.hypot(b.x - focus.x, b.z - focus.z) > 34) {
        b.live = false; if ((i + tick) % 11) continue;
        const at = find(focus, 4, 28, 1, (x, y) => y > SEA_Y + 3 && y < 40); if (!at || surfaceAt(at.x, at.z) !== "grass") continue;
        b.live = true; b.x = at.x; b.z = at.z; b.y = at.y;
      }
      b.a += dt * (0.8 + b.s); const v = 1.1 * dt, yaw = Math.sin(b.a) * 2.4 + Math.sin(b.a * 2.7 + b.s * 9) * 1.3 + b.s * 6;
      b.x += Math.sin(yaw) * v + U.uWind.value.x * U.uWind.value.z * dt * 0.3; b.z += Math.cos(yaw) * v + U.uWind.value.y * U.uWind.value.z * dt * 0.3;
      if ((i + tick) % 6 === 0) b.y = heightAt(b.x, b.z);
      const rest = Math.sin(b.a * 0.5) > 0.86, lift = rest ? 0.42 : 0.65 + 0.4 * Math.sin(b.a * 1.9) + 0.12 * Math.sin(time * 13 + i); b.h = (b.h ?? 0.6) + (lift - (b.h ?? 0.6)) * Math.min(1, dt * 4);
      moths.add(b.x, b.y + b.h, b.z, 0.055 + b.s * 0.03, yaw, -0.25, 0, 0, 0, time * (rest ? 2.2 : 24) + i, 0, 0, ...b.hue);
    }
  }

  const walkers = Array.from({ length: 10 }, () => ({ live: false, x: 0, z: 0, y: 0, yaw: 0, sink: 0, run: 0, gait: 0, clock: 0, dir: 0, s: 0.7 + rand() * 0.7 }));
  function crabWalk(dt, focus) {
    for (let i = 0; i < want.crabs; i++) {
      const k = walkers[i], gap = Math.hypot(k.x - focus.x, k.z - focus.z);
      if (!k.live || gap > 32) {
        k.live = false; if ((i + tick) % 7) continue;
        const at = find(focus, 7, 26, 2, (x, y) => y > SEA_Y + 0.2 && y < SEA_Y + 1.25); if (!at) continue;
        Object.assign(k, { live: true, x: at.x, z: at.z, y: at.y, yaw: rand() * TAU, sink: 1, clock: rand() * 3, run: 0 });
      }
      const fear = gap < 5.5; k.clock -= dt;
      if (fear) { k.dir = Math.atan2(k.x - focus.x, k.z - focus.z) + Math.sin(i * 7) * 0.6; k.run += (1 - k.run) * Math.min(1, dt * 9); }
      else { if (k.clock < 0) { k.clock = 1 + rand() * 4; k.walk = rand() < 0.45; k.dir = rand() * TAU; } k.run += ((k.walk ? 0.22 : 0) - k.run) * Math.min(1, dt * 5); }
      k.sink += ((gap < 2.2 && k.run > 0.8 ? 1 : 0) - k.sink) * Math.min(1, dt * (gap < 2.2 ? 1.5 : 0.8));
      const v = k.run * 2.1 * dt, nx = k.x + Math.sin(k.dir) * v, nz = k.z + Math.cos(k.dir) * v, h = heightAt(nx, nz);
      if (h > SEA_Y - 0.5 && h < SEA_Y + 2) { k.x = nx; k.z = nz; k.y = h; } else k.dir += 2;
      k.yaw = turnTo(k.yaw, k.dir + Math.PI / 2, dt * 7); k.gait += dt * (4 + k.run * 34);
      crabs.add(k.x, k.y - k.sink * 0.1 * k.s, k.z, k.s, k.yaw, 0, 0, i * 3, Math.min(1, k.run * 2.5), k.gait, fear ? 1 : 0.1, 0);
    }
  }

  // Dolphins travel along the shelf; each leap throws a splash going out and coming in.
  const trip = { live: false, x: 0, z: 0, yaw: 0, clock: 0 }, swimmers = Array.from({ length: 4 }, (_, i) => ({ phase: i * 0.23 + rand() * 0.2, ox: (i % 2 ? 1 : -1) * (1.2 + i * 0.7), oz: -i * 2.1, was: 0 }));
  function dolphins(dt, focus) {
    const gap = Math.hypot(trip.x - focus.x, trip.z - focus.z), deep = (x, y) => y < SEA_Y - 6;
    if (!trip.live || gap > 300) { trip.live = false; if (tick % 40) return; const at = find(focus, 60, 190, 4, deep); if (!at) return; trip.live = true; trip.x = at.x; trip.z = at.z; trip.yaw = Math.atan2(focus.x - at.x, focus.z - at.z) + (rand() < 0.5 ? 1.35 : -1.35); }
    if (tick % 12 === 0) for (let k = 0; k < 6; k++) { const a = trip.yaw + (k & 1 ? -1 : 1) * Math.ceil(k / 2) * 0.5; if (heightAt(trip.x + Math.sin(a) * 34, trip.z + Math.cos(a) * 34) < SEA_Y - 5) { trip.aim = a + (gap > 180 ? 0.02 : 0); break; } }
    trip.yaw = turnTo(trip.yaw, trip.aim ?? trip.yaw, dt * 0.35); trip.x += Math.sin(trip.yaw) * 6.2 * dt; trip.z += Math.cos(trip.yaw) * 6.2 * dt;
    const sn = Math.sin(trip.yaw), cs = Math.cos(trip.yaw);
    for (const d of swimmers) {
      d.phase += dt * 0.21; const q = d.phase % 1, big = Math.floor(d.phase) % 3 === 0, u = q / (big ? 0.27 : 0.2), out = u < 1;
      const x = trip.x + cs * d.ox + sn * d.oz, z = trip.z - sn * d.ox + cs * d.oz, sea = seaSurface(ocean, x, z), top = big ? 1.9 : 0.42;
      const y = out ? sea - 0.25 + top * 4 * u * (1 - u) : sea - 0.25 - 1.3 * Math.sin((q - 0.2) / 0.8 * Math.PI), pitch = out ? -(1 - 2 * u) * (big ? 0.95 : 0.4) : 0.32 * Math.cos((q - 0.2) / 0.8 * Math.PI);
      if (out !== d.was && gap < 220) ocean?.splash?.(x + sn, z + cs, big ? 1.1 : 0.5); d.was = out;
      pod.add(x, y, z, 1.05, trip.yaw, pitch, 0, 0, out && big ? 0.9 : 0.3, time * (out ? 9 : 6) + d.ox * 3, 0, 0);
    }
  }

  const school = { live: false, x: 0, y: 0, z: 0, yaw: 0, dart: 0 };
  function fishes(dt, focus) {
    const shallow = (x, y) => y < SEA_Y - 0.9 && y > SEA_Y - 3.4, gap = Math.hypot(school.x - focus.x, school.z - focus.z);
    if (!school.live || gap > 46) { school.live = false; if (tick % 14) return; const at = find(focus, 5, 34, 4, shallow); if (!at) return; school.live = true; school.x = at.x; school.z = at.z; school.y = at.y; school.yaw = rand() * TAU; }
    if (gap < 5 && focus.y < SEA_Y + 3) { school.dart = 1; school.aim = Math.atan2(school.x - focus.x, school.z - focus.z); }
    school.dart = Math.max(0, school.dart - dt * 0.7);
    if (tick % 16 === 0) { const a = school.yaw + (rand() - 0.5) * 1.2; for (let k = 0; k < 6; k++) { const b = a + (k & 1 ? -1 : 1) * Math.ceil(k / 2) * 0.9; if (shallow(0, heightAt(school.x + Math.sin(b) * 4, school.z + Math.cos(b) * 4))) { school.aim = b; break; } } school.y = heightAt(school.x, school.z); }
    school.yaw = turnTo(school.yaw, school.aim ?? 0, dt * (1.2 + school.dart * 6)); const v = 0.7 + school.dart * 5; school.x += Math.sin(school.yaw) * v * dt; school.z += Math.cos(school.yaw) * v * dt;
    const depth = SEA_Y - school.y;
    for (let i = 0; i < want.fish; i++) {
      const a = seeds[(i * 4) % 160] * TAU, b = seeds[(i * 4 + 1) % 160], s = seeds[(i * 4 + 2) % 160], t = time * (0.5 + s * 0.4) + a, r = 0.5 + b * 1.5;
      shoal.add(school.x + Math.sin(t) * r, SEA_Y - depth * (0.42 + 0.38 * s) + Math.sin(t * 1.3) * 0.08, school.z + Math.cos(t * 0.93) * r, 0.9 + s * 0.8, school.yaw + Math.sin(t * 1.7) * 0.45, 0, 0, 0, 0, time * (11 + school.dart * 22) + a * 4, 0, 0);
    }
  }

  // Deer in woodland clearings, goats on dry and high ground.
  const group = { live: false, x: 0, z: 0, goats: false, fear: 0, fx: 0, fz: 0 }, grazers = Array.from({ length: 6 }, (_, i) => ({ x: 0, y: 0, z: 0, yaw: 0, go: 0, gait: rand() * 9, head: 1, clock: rand() * 5, mood: "graze", gear: i === 0 ? 1 : 0, s: i === 0 ? 1.12 : i > 3 ? 0.72 : 0.92 + rand() * 0.1, pitch: 0 }));
  const pasture = (x, y, z) => {
    if (y < SEA_Y + 3.2 || y > 58 || Math.hypot(x, z) < 122 || Math.abs(x - RUNWAY.x) < 44 && Math.abs(z - RUNWAY.z) < 170 || roadAt(x, z, 9)) return false;
    const slope = 1 - normalAt(x, z, 1.5).y; if (slope > 0.14) return false;
    const s = surfaceAt(x, z, y, slope); if (s !== "grass" && s !== "dirt") return false;
    return climate(x, z, c).wood < 0.35;
  };
  function graze(dt, focus) {
    const gap = Math.hypot(group.x - focus.x, group.z - focus.z);
    if (!group.live || gap > 210) {
      group.live = false; if (tick % 10) return;
      const at = find(focus, 38, 125, 3, pasture); if (!at) return;
      const biome = biomeAt(at.x, at.z); Object.assign(group, { live: true, x: at.x, z: at.z, fear: 0, goats: biome === "arid" || biome === "volcanic" || at.y > 24 });
      for (const d of grazers) { const a = rand() * TAU, r = 1.5 + rand() * 7; d.x = at.x + Math.cos(a) * r; d.z = at.z + Math.sin(a) * r; d.y = heightAt(d.x, d.z); d.yaw = rand() * TAU; d.mood = "graze"; d.go = 0; }
    }
    if (gap < 24 && group.fear < 3) { group.fear = 7; group.fx = focus.x; group.fz = focus.z; }
    group.fear = Math.max(0, group.fear - dt);
    let mx = 0, mz = 0; const n = want.herd;
    for (let i = 0; i < n; i++) {
      const d = grazers[i]; mx += d.x; mz += d.z; d.clock -= dt;
      const flee = group.fear > 0 && group.fear < 7 - i * 0.12;
      if (flee) { d.mood = "run"; d.aim = Math.atan2(d.x - group.fx, d.z - group.fz) + Math.sin(i * 2.4 + time * 0.4) * 0.35; }
      else if (d.mood === "run") { d.mood = "watch"; d.clock = 2 + rand() * 3; }
      else if (d.clock < 0) { const r = rand(); d.mood = gap < 45 && r < 0.6 ? "watch" : r < 0.62 ? "graze" : r < 0.8 ? "watch" : "walk"; d.clock = 3 + rand() * 7; d.aim = Math.atan2(group.x - d.x, group.z - d.z) + (rand() - 0.5) * 2.4; }
      const speed = d.mood === "run" ? 9.5 : d.mood === "walk" ? 0.95 : 0, go = d.mood === "run" ? 1 : d.mood === "walk" ? 0.36 : 0;
      d.go += (go - d.go) * Math.min(1, dt * 3.5); d.v = (d.v ?? 0) + (speed - (d.v ?? 0)) * Math.min(1, dt * 2.2);
      d.head += ((d.mood === "graze" ? 1 : d.mood === "walk" ? 0.3 : d.mood === "run" ? 0.12 : 0) - d.head) * Math.min(1, dt * 2.4);
      if (d.v > 0.05) {
        let yaw = d.aim ?? d.yaw; const look = d.mood === "run" ? 7 : 2.5;
        for (let k = 0; k < 5; k++) { const a = yaw + (k & 1 ? -1 : 1) * Math.ceil(k / 2) * 0.7, h = heightAt(d.x + Math.sin(a) * look, d.z + Math.cos(a) * look); if (h > SEA_Y + 2 && Math.abs(h - d.y) < look * 0.62) { yaw = a; break; } }
        d.yaw = turnTo(d.yaw, yaw, dt * (d.mood === "run" ? 3.4 : 1.4)); d.x += Math.sin(d.yaw) * d.v * dt; d.z += Math.cos(d.yaw) * d.v * dt; d.y = heightAt(d.x, d.z);
        const h = heightAt(d.x + Math.sin(d.yaw) * 0.6, d.z + Math.cos(d.yaw) * 0.6); d.pitch += (-Math.atan2(h - d.y, 0.6) * 0.85 - d.pitch) * Math.min(1, dt * 6);
      }
      d.gait += dt * (d.go > 0.6 ? 11.5 : 5.2 * Math.max(d.go * 2.6, 0.02));
      const g = group.goats; herd.add(d.x, d.y - 0.015, d.z, d.s * (g ? 0.8 : 1), d.yaw, d.pitch, 0, i * 1.3, d.go, d.gait, d.head * (0.94 + 0.06 * Math.sin(time * 2.2 + i)), g ? 2 : d.gear, g ? 2.4 + (i % 3) * 0.8 : 1 + (i % 3) * 0.12, g ? 3.6 + (i % 2) : 1, g ? 5 : 1);
    }
    group.x += (mx / n - group.x) * Math.min(1, dt); group.z += (mz / n - group.z) * Math.min(1, dt);
  }

  function glowing(focus) {
    const on = U.uNight.value > 0.3 && U.uWet.value < 0.4; glow.mesh.visible = on; if (!on) return;
    glow.mesh.geometry.instanceCount = want.flies;
    for (let k = 0; k < 3; k++) {
      const i = glow.next = (glow.next + 1) % want.flies, a = glow.at.array, o = i * 4;
      if (Math.hypot(a[o] - focus.x, a[o + 2] - focus.z) < 40 && a[o + 1]) continue;
      const at = find(focus, 4, 36, 1, (x, y, z) => y > SEA_Y + 3 && noise(x * 0.09, z * 0.09, 5) > 0.42); if (!at) continue;
      a[o] = at.x; a[o + 1] = at.y + 0.9 + rand() * 1.2; a[o + 2] = at.z; a[o + 3] = rand(); glow.at.needsUpdate = true;
    }
  }

  const unlisten = quality.onChange(() => { want = size(); });
  let tick = 0, ms = 0;
  return {
    /** focus: who the animals react to; cameraPos: where they are seen from. */
    update(dt, focus, cameraPos = focus) {
      const start = performance.now(); dt = Math.min(dt, 0.1); time += dt; tick++;
      for (const k of kinds) k.begin();
      const high = cameraPos.y - Math.max(heightAt(cameraPos.x, cameraPos.z), SEA_Y);
      for (let i = 0; i < gulls.length; i++) gull(gulls[i], i, dt, focus);
      if (U.uNight.value < 0.6) songbirds(dt, focus);
      if (high < 60) { butterflies(dt, focus); crabWalk(dt, focus); fishes(dt, focus); }
      if (high < 160) graze(dt, focus);
      dolphins(dt, focus); glowing(focus);
      for (const k of kinds) k.end();
      ms = performance.now() - start;
    },
    /** Something loud happened: everything within r metres clears out. */
    scare(x, z, r = 40) {
      for (const g of gulls) if (g.live && Math.hypot(g.x - x, g.z - z) < r) launch(g, x, z, true);
      if (Math.hypot(flock.x - x, flock.z - z) < r) { flock.burst = 1; flock.aim = Math.atan2(flock.x - x, flock.z - z); flock.goal = 4; }
      if (group.live && Math.hypot(group.x - x, group.z - z) < r + 12) { group.fear = 7; group.fx = x; group.fz = z; }
      for (const k of walkers) if (k.live && Math.hypot(k.x - x, k.z - z) < r) { k.run = 1; k.dir = Math.atan2(k.x - x, k.z - z); k.clock = 2; k.walk = true; }
      if (Math.hypot(school.x - x, school.z - z) < r) { school.dart = 1; school.aim = Math.atan2(school.x - x, school.z - z); }
    },
    state() {
      const o = { ms, draws: kinds.filter(k => k.n).length + (glow.mesh.visible ? 1 : 0), triangles: kinds.reduce((n, k) => n + k.n * k.triangles, 0) };
      for (const k of kinds) o[k.mesh.name.slice(9)] = k.n;
      o.at = { herd: group.live ? [group.x, group.z] : null, dolphins: trip.live ? [trip.x, trip.z] : null, flock: [flock.x, flock.y, flock.z], shoal: school.live ? [school.x, school.z] : null };
      return o;
    },
    dispose() { unlisten(); for (const k of kinds) k.dispose(); glow.dispose(); },
  };
}
