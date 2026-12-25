// Models small plant pieces leaf by leaf and photographs them flat, giving the
// card atlas real overlap, normals and occlusion. Run through run.mjs.
import * as THREE from "three";
import { rng } from "../../js/engine/world-map.js";

const TAU = Math.PI * 2, lerp = (a, b, t) => a + (b - a) * t;
const hex = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const mixc = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

class Sheet {
  constructor(seed) { this.p = []; this.n = []; this.c = []; this.i = []; this.rand = rng(seed); }
  v(x, y, z, nx, ny, nz, c) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(...c); return this.p.length / 3 - 1; }
  /** Curved leaf: `w(t)` half width, `bend` turns the heading, `fold` creases the midrib, `z` drifts in depth. */
  leaf(x, y, a, l, w, ca, cb, { bend = 0, fold = 0.5, z = 0, dz = 0, n = 8, vein = 0.25, roll = 0, jag = 0 } = {}) {
    let prev = -1;
    const tone = 0.82 + this.rand() * 0.36;
    for (let s = 0; s <= n; s++) {
      const t = s / n, half = w(t) * (jag && s % 2 ? 1 - jag : 1), c = Math.cos(a), q = Math.sin(a), col = mixc(ca, cb, t).map(v => v * tone), mid = col.map(v => v * (1 + vein));
      const sx = -q, sy = c, zz = z + dz * t, k0 = Math.cos(roll);
      const base = this.v(x + sx * half * k0, y + sy * half * k0, zz - half * fold, sx * fold + 0, sy * fold, 1, col);
      this.v(x, y, zz, 0, 0, 1, mid);
      this.v(x - sx * half * k0, y - sy * half * k0, zz - half * fold * 0.7, -sx * fold, -sy * fold, 1, col);
      if (prev >= 0) for (const e of [0, 1]) this.i.push(prev + e, prev + e + 1, base + e, base + e, prev + e + 1, base + e + 1);
      prev = base; x += c * l / n; y += q * l / n; a += bend / n;
    }
    return [x, y, a];
  }
  stalk(pts, r0, r1, ca, cb = ca, z = 0) {
    let prev = -1;
    pts.forEach((p, i) => {
      const t = i / (pts.length - 1), a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const sx = -(b[1] - a[1]) / l, sy = (b[0] - a[0]) / l, r = lerp(r0, r1, t), c = mixc(ca, cb, t);
      const base = this.v(p[0] + sx * r, p[1] + sy * r, z - r, sx, sy, 0.3, c.map(v => v * 0.8)); this.v(p[0], p[1], z + r, 0, 0, 1, c); this.v(p[0] - sx * r, p[1] - sy * r, z - r, -sx, -sy, 0.3, c.map(v => v * 0.8));
      if (prev >= 0) for (const e of [0, 1]) this.i.push(prev + e, prev + e + 1, base + e, base + e, prev + e + 1, base + e + 1);
      prev = base;
    });
  }
  disc(x, y, r, c, { z = 0, n = 12, dome = 0.7, squash = 1, turn = 0, rim = 0.8 } = {}) {
    const o = this.v(x, y, z + r * dome, 0, 0, 1, c), base = this.p.length / 3;
    for (let i = 0; i <= n; i++) { const a = i / n * TAU, u = Math.cos(a) * r, v = Math.sin(a) * r * squash; this.v(x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn), z, Math.cos(a) * dome * 1.4, Math.sin(a) * dome * 1.4, 1, c.map(k => k * rim)); if (i) this.i.push(o, base + i - 1, base + i); }
  }
}
const ovate = (w, p = 0.42) => t => w * Math.sin(Math.PI * Math.min(1, t ** (Math.log(0.5) / Math.log(p)))) ** 0.8;
const blade = w => t => w * (1 - t ** 2.2) * (0.6 + 0.4 * Math.min(1, t * 5));
const curve = (x, y, a, l, bend, n = 8) => { const out = [[x, y]]; for (let i = 0; i < n; i++) { x += Math.cos(a) * l / n; y += Math.sin(a) * l / n; a += bend / n; out.push([x, y]); } return out; };
const UP = Math.PI / 2;

// Sheet space: x -1..1 and y 0..2 for a square cell, stem at (0, 0).
export const SHEETS = {
  stonepine: { seed: 4, draw(s) {
    const r = s.rand, dark = hex("#33502a"), lite = hex("#7d9a4e"), wood = hex("#6d5138");
    // Rosettes of long paired needles crowd the end of a short branch.
    const tips = [[0, 1.12, 0], [-0.34, 0.98, -0.1], [0.36, 1.02, -0.15], [-0.2, 1.36, 0.1], [0.2, 1.4, 0], [-0.52, 1.28, -0.3], [0.54, 1.3, -0.25], [0, 0.78, 0.2], [-0.44, 0.7, -0.2], [0.42, 0.74, -0.1], [0.03, 1.6, -0.2]];
    for (const [x, y, z] of tips) {
      s.stalk([[0, 0.12], [x * 0.35, y * 0.5], [x, y - 0.06]], 0.02, 0.011, wood, wood, z - 0.12); s.disc(x, y, 0.03, lite, { z: z + 0.02 });
      for (let i = 0; i < 74; i++) {
        const out = r() * TAU, front = r(), len = (0.24 + r() * 0.16) * (0.55 + 0.45 * Math.sqrt(1 - (front * 0.75) ** 2)), tone = 0.35 * front + r() * 0.35;
        s.leaf(x + Math.cos(out) * 0.02, y + Math.sin(out) * 0.02, out, len, blade(0.0074), mixc(dark, lite, tone * 0.6), mixc(dark, lite, 0.25 + tone), { bend: (r() - 0.5) * 0.7, z: z + front * 0.3, dz: front * 0.2, n: 4, fold: 0.6, vein: 0.1 });
      }
    }
  } },
  cypress: { seed: 9, draw(s) {
    const r = s.rand, dark = hex("#2c4526"), lite = hex("#6b8748"), wood = hex("#6e5a3a");
    const twig = (x, y, a, l, w, depth, z) => {
      const n = Math.max(5, Math.round(l / 0.035)), pts = curve(x, y, a, l, (r() - 0.5) * 0.7, n), tone = r();
      pts.forEach((p, i) => { if (!i) return; const t = i / n, sz = w * (1 - 0.55 * t), h = Math.atan2(p[1] - pts[i - 1][1], p[0] - pts[i - 1][0]); for (const e of [-1, 1]) s.leaf(p[0], p[1], h + e * 0.38, sz * 2.5, ovate(sz * 0.72), mixc(dark, lite, tone * 0.4), mixc(dark, lite, 0.35 + tone * 0.65), { z: z + e * 0.002 + t * 0.01, n: 3, fold: 0.8, vein: 0.05 }); });
      if (depth) for (let i = 1; i < n; i += depth > 1 ? 2 : 2) { const t = i / n, e = i % 4 < 2 ? 1 : -1, p = pts[i]; twig(p[0], p[1], a + e * (0.62 + r() * 0.25), l * (0.5 - 0.3 * t) * (0.75 + r() * 0.5), w * 0.82, depth - 1, z + (r() - 0.5) * 0.16); }
    };
    s.stalk(curve(0, 0, UP, 1.0, 0.05), 0.026, 0.012, wood, dark, -0.05);
    twig(0, 0.1, UP, 1.8, 0.026, 2, 0.1);
    for (let i = 0; i < 7; i++) twig(0, 0.12 + i * 0.13, UP + (i % 2 ? 1 : -1) * (0.55 + r() * 0.35), 1 - i * 0.06, 0.024, 2, (r() - 0.5) * 0.4);
  } },
  fern: { seed: 21, draw(s) {
    const r = s.rand, dark = hex("#35551f"), lite = hex("#7ea043"), stem = hex("#7b6a35"), axis = curve(0, 0, UP, 1.94, 0.12, 40);
    s.stalk(axis, 0.017, 0.004, stem, lite, 0.05);
    for (let i = 3; i < 40; i++) for (const e of [-1, 1]) {
      const t = i / 40, L = 0.62 * Math.sin(Math.PI * Math.min(1, (t * 0.86 + 0.13)) ** 0.8) * (0.92 + r() * 0.12) * (t < 0.16 ? t * 5 : 1), [x, y] = axis[i], a = UP + e * (1.28 - 0.42 * t);
      const p = curve(x, y, a, L, e * -0.35, 15), z = (r() - 0.5) * 0.06, tone = r() * 0.4;
      for (let k = 1; k < 16; k++) for (const f of [-1, 1]) {
        const q = k / 15, h = Math.atan2(p[k][1] - p[k - 1][1], p[k][0] - p[k - 1][0]), l = 0.062 * (1 - q * 0.72) * (0.6 + L);
        s.leaf(p[k][0], p[k][1], h + f * 1.05, l * 1.25, ovate(l * 0.25, 0.35), mixc(dark, lite, tone), mixc(dark, lite, 0.35 + tone + r() * 0.25), { z: z - q * 0.03, n: 3, fold: 0.4, vein: 0.12 });
      }
      s.stalk(p, 0.005, 0.0015, lite, lite, z + 0.01);
    }
  } },
  shrub: { seed: 31, draw(s) {
    const r = s.rand, dark = hex("#2b4a20"), lite = hex("#7c9a43"), wood = hex("#5d4a34");
    for (let i = 0; i < 15; i++) {
      const a = UP + (i / 14 - 0.5) * 2.3 + (r() - 0.5) * 0.2, l = 1.05 + r() * 0.75 - Math.abs(i / 14 - 0.5) * 0.5, z = (r() - 0.5) * 0.5, pts = curve(0, 0.04, a, l, (r() - 0.5) * 0.9, 16);
      s.stalk(pts, 0.014, 0.005, wood, lite, z - 0.02);
      for (let k = 2; k < 17; k++) for (const e of [-1, 0.2, 1]) {
        const h = Math.atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0]), q = k / 16, sz = 0.115 + r() * 0.05, tone = r() * 0.4 + (z + 0.25) * 0.5 + q * 0.2;
        s.leaf(pts[k][0], pts[k][1], h + e * (0.55 + r() * 0.75), sz, ovate(sz * 0.29, 0.48), mixc(dark, lite, tone * 0.6), mixc(dark, lite, tone), { z: z + r() * 0.12, dz: (r() - 0.4) * 0.1, bend: (r() - 0.5) * 0.7, n: 6, fold: 0.6, vein: 0.32, roll: r() * 0.9 });
      }
    }
  } },
  palm: { seed: 41, w: 0.5, h: 2, draw(s) { // 0.5 wide by 2 tall cells: x -0.5..0.5, y 0..4
    const r = s.rand, dark = hex("#34591f"), lite = hex("#86a344"), rib = hex("#a3a052");
    for (let i = 0; i < 76; i++) for (const e of [-1, 1]) {
      const t = i / 75, y = 0.42 + t * 3.35, L = 0.74 * Math.sin(Math.PI * (0.16 + 0.76 * t)) ** 0.6, a = UP + e * (1.12 - 0.72 * t) + (r() - 0.5) * 0.12, tone = r() * 0.5;
      s.leaf(0, y, a, L * (0.9 + r() * 0.16), blade(0.021), mixc(dark, lite, tone), mixc(dark, lite, 0.3 + tone), { bend: e * (0.32 + r() * 0.35), z: (r() - 0.5) * 0.06, dz: -0.1, n: 8, fold: 0.9, vein: 0.3 });
    }
    s.stalk(curve(0, 0, UP, 3.9, 0, 10), 0.036, 0.006, rib, lite, 0.06);
  } },
  reed: { seed: 43, w: 0.5, h: 2, draw(s) {
    const r = s.rand, green = hex("#6b8040"), straw = hex("#b5a468"), plume = hex("#8a6d52");
    for (let i = 0; i < 11; i++) {
      const x = (r() - 0.5) * 0.5, l = 2.6 + r() * 1.2, lean = (r() - 0.5) * 0.12, z = r() * 0.4, pts = curve(x * 0.55, 0, UP + lean, l, lean, 14); s.stalk(pts, 0.013, 0.006, mixc(green, straw, r()), straw, z);
      for (let k = 2; k < 11; k++) { const e = k % 2 ? 1 : -1, p = pts[k]; s.leaf(p[0], p[1], UP + e * (0.28 + r() * 0.2), 0.6 + r() * 0.4, blade(0.016 + r() * 0.008), mixc(green, straw, r() * 0.4), mixc(green, straw, r() * 0.8), { bend: -e * (0.35 + r() * 0.75), z: z + 0.02, n: 9 }); }
      const tip = pts[14]; if (i % 3) for (let k = 0; k < 70; k++) { const q = r(), e = r() < 0.5 ? 1 : -1; s.leaf(tip[0], tip[1] - 0.05 + q * 0.42, UP + e * (0.5 - q * 0.3) * (0.4 + r()), 0.09 + r() * 0.1 * (1 - q), ovate(0.006), plume.map(v => v * (0.7 + r() * 0.6)), straw, { z: z + r() * 0.05, n: 3, bend: e * -0.6 }); }
    }
  } },
  grass: { seed: 51, draw(s) {
    const r = s.rand, dark = hex("#3f5a22"), lite = hex("#8aa24a"), straw = hex("#c2b071");
    for (let i = 0; i < 120; i++) { const k = (r() - 0.5) * 2, l = (0.7 + r() * 1.0) * (1 - Math.abs(k) * 0.3), dry = r() < 0.13; s.leaf(k * 0.42 + (r() - 0.5) * 0.12, -0.02, UP - k * 0.5 + (r() - 0.5) * 0.35, l, blade(0.011 + r() * 0.012), dry ? straw : mixc(dark, lite, r() * 0.3), dry ? straw : mixc(dark, lite, 0.35 + r() * 0.65), { bend: -k * (0.35 + r() * 0.9) + (r() - 0.5) * 0.5, z: r() * 0.6, n: 9, fold: 0.7, vein: 0.2 }); }
    for (let i = 0; i < 17; i++) {
      const k = (r() - 0.5) * 1.7, z = 0.2 + r() * 0.5, pts = curve(k * 0.35, 0, UP - k * 0.28, 1.45 + r() * 0.42, -k * 0.35, 16), c = mixc(lite, straw, 0.4 + r() * 0.6); s.stalk(pts, 0.0062, 0.0035, mixc(lite, straw, 0.3), c, z);
      const loose = i % 3 === 0;
      for (let j = 0; j < (loose ? 46 : 40); j++) { const q = r(), e = r() < 0.5 ? 1 : -1, p = pts[16 - Math.floor(q * (loose ? 6 : 4))]; s.leaf(p[0], p[1], UP - k * 0.4 + e * (loose ? 0.85 : 0.3), loose ? 0.06 + q * 0.09 : 0.05, ovate(loose ? 0.0055 : 0.0095), c.map(v => v * (0.75 + r() * 0.4)), c, { z: z + r() * 0.04, n: 3 }); }
    }
  } },
  sward: { seed: 52, draw(s) {
    const r = s.rand, dark = hex("#48622a"), lite = hex("#92a650"), straw = hex("#bfae72");
    for (let i = 0; i < 260; i++) { const k = (r() - 0.5) * 2, l = (0.55 + r() ** 1.5 * 1.35) * (1 - Math.abs(k) * 0.2), dry = r() < 0.1; s.leaf(k * 0.72, -0.02, UP - k * 0.2 + (r() - 0.5) * 0.42, l, blade(0.0095 + r() * 0.009), dry ? straw : mixc(dark, lite, r() * 0.35), dry ? straw : mixc(dark, lite, 0.4 + r() * 0.6), { bend: (r() - 0.5) * 1.5 - k * 0.25, z: r() * 0.7, n: 8, fold: 0.7, vein: 0.2 }); }
  } },
  straw: { seed: 53, draw(s) {
    const r = s.rand, base = hex("#8d8a48"), pale = hex("#d6c48c"), gold = hex("#c0a262");
    for (let i = 0; i < 130; i++) { const k = (r() - 0.5) * 2; s.leaf(k * 0.6, -0.02, UP - k * 0.25 + (r() - 0.5) * 0.3, 0.5 + r() * 1.0, blade(0.008 + r() * 0.006), mixc(base, gold, r()), mixc(gold, pale, r()), { bend: (r() - 0.5) * 1.6, z: r() * 0.5, n: 8, fold: 0.8 }); }
    for (let i = 0; i < 34; i++) { const k = (r() - 0.5) * 1.8, z = 0.2 + r() * 0.6, pts = curve(k * 0.5, 0, UP - k * 0.14 + (r() - 0.5) * 0.12, 1.3 + r() * 0.6, (r() - 0.5) * 0.7, 14), c = mixc(gold, pale, r()); s.stalk(pts, 0.0055, 0.003, mixc(base, gold, 0.6), c, z); for (let j = 0; j < 44; j++) { const q = r(), e = r() < 0.5 ? 1 : -1, p = pts[14 - Math.floor(q * 4)]; s.leaf(p[0], p[1], UP - k * 0.2 + e * (0.35 + 0.5 * q), 0.045 + q * 0.05, ovate(0.0075), c.map(v => v * (0.7 + r() * 0.4)), c, { z: z + r() * 0.04, n: 3 }); } }
  } },
  weeds: { seed: 54, draw(s) { // plantain, clover and dock between the grasses
    const r = s.rand, dark = hex("#3d5c26"), lite = hex("#7f9c48"), stem = hex("#7d8a4a"), white = hex("#d9d3c4");
    for (let i = 0; i < 46; i++) { const k = (r() - 0.5) * 2; s.leaf(k * 0.6, -0.02, UP - k * 0.9 + (r() - 0.5) * 0.3, 0.5 + r() * 0.6, ovate(0.05 + r() * 0.035, 0.52), mixc(dark, lite, r() * 0.3), mixc(dark, lite, 0.3 + r() * 0.5), { bend: -k * (0.3 + r() * 0.8), z: r() * 0.4, n: 9, fold: 0.6, vein: 0.35, roll: r() * 0.8 }); }
    for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 1.6, h = 0.35 + r() * 0.75, z = 0.3 + r() * 0.4, pts = curve(x * 0.85, 0, UP - x * 0.12, h, (r() - 0.5) * 0.6, 7), [px, py] = pts[7]; s.stalk(pts, 0.006, 0.005, stem, lite, z);
      if (i % 5 === 0) for (let k = 0; k < 40; k++) s.leaf(px, py, r() * TAU, 0.03 + r() * 0.035, ovate(0.008), white.map(v => v * 0.8), white, { z: z + 0.05 + r() * 0.03, n: 3 });
      else for (let k = 0; k < 3; k++) s.leaf(px, py, UP + (k - 1) * 1.75 + (r() - 0.5) * 0.3, 0.1 + r() * 0.03, t => 0.052 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.06)) ** 0.7, mixc(dark, lite, 0.25), mixc(dark, lite, 0.5 + r() * 0.4), { z: z + 0.03 + k * 0.01, n: 6, fold: 0.35, vein: 0.3 }); }
  } },
  border: { seed: 55, draw(s) { // garden bed: lavender behind, roses in front
    const r = s.rand, grey = hex("#6f8060"), green = hex("#3f6129"), lite = hex("#86a24c"), mauve = hex("#7a6aa8"), rose = [hex("#d58a94"), hex("#e6c9bd"), hex("#b9485a")];
    for (let i = 0; i < 60; i++) { const k = (r() - 0.5) * 2, z = r() * 0.3, pts = curve(k * 0.5, 0, UP - k * 0.4 + (r() - 0.5) * 0.12, 1.2 + r() * 0.55, k * 0.25, 14); s.stalk(pts, 0.006, 0.004, grey, grey, z); for (let j = 9; j < 15; j++) for (let e = 0; e < 5; e++) s.leaf(pts[j][0], pts[j][1], r() * Math.PI, 0.035, ovate(0.012), mauve.map(v => v * 0.6), mauve, { z: z + r() * 0.04, n: 3 }); }
    for (let i = 0; i < 26; i++) { const k = (r() - 0.5) * 2, z = 0.4 + r() * 0.3, pts = curve(k * 0.55, 0, UP - k * 0.45 + (r() - 0.5) * 0.3, 0.55 + r() * 0.6, (r() - 0.5) * 0.7, 10); s.stalk(pts, 0.01, 0.006, green, green, z);
      for (let j = 2; j < 11; j++) for (const e of [-1, 1]) s.leaf(pts[j][0], pts[j][1], UP - k * 0.4 + e * (0.7 + r() * 0.8), 0.15 + r() * 0.05, ovate(0.042, 0.45), mixc(green, lite, r() * 0.3), mixc(green, lite, 0.2 + r() * 0.5), { z: z + r() * 0.1, n: 5, fold: 0.6, vein: 0.3, bend: (r() - 0.5) });
      if (i % 2) { const [x, y] = pts[10], c = rose[i % 3], R = 0.075 + r() * 0.03; for (let k2 = 0; k2 < 26; k2++) { const q = 1 - k2 / 26, a = k2 * 2.4; s.disc(x + Math.cos(a) * R * q * 0.62, y + Math.sin(a) * R * q * 0.5, R * (0.28 + 0.34 * q), c.map(v => v * (0.62 + 0.42 * q + r() * 0.1)), { z: z + 0.12 + (1 - q) * 0.05, squash: 0.75, turn: a, dome: 0.5, n: 8, rim: 1.18 }); } } }
  } },
  dune: { seed: 57, draw(s) {
    const r = s.rand, dark = hex("#6a7a48"), lite = hex("#a9ac72"), straw = hex("#d0bd86");
    for (let i = 0; i < 170; i++) { const k = (r() - 0.5) * 2, dry = r() < 0.36; s.leaf(k * 0.2, -0.02, UP - k * 0.72 + (r() - 0.5) * 0.2, 0.95 + r() * 0.95, blade(0.0085 + r() * 0.006), dry ? straw : mixc(dark, lite, r() * 0.5), dry ? straw : mixc(dark, straw, 0.2 + r() * 0.5), { bend: -k * (0.5 + r() * 1.1), z: r() * 0.6, n: 10, fold: 0.9 }); }
    for (let i = 0; i < 7; i++) { const k = (r() - 0.5) * 1.2, pts = curve(k * 0.2, 0, UP - k * 0.35, 1.7 + r() * 0.2, -k * 0.2, 14); s.stalk(pts, 0.008, 0.005, lite, straw, 0.5); s.leaf(pts[11][0], pts[11][1], UP - k * 0.5, 0.36, ovate(0.026, 0.45), straw, straw.map(v => v * 0.8), { z: 0.55, n: 12, jag: 0.35 }); }
  } },
  daisy: { seed: 61, draw(s) {
    const r = s.rand, dark = hex("#41601f"), lite = hex("#7f9d43"), white = hex("#f2efe4"), yolk = hex("#e0a91c"), butter = hex("#f0c81e"), clover = hex("#b77fae");
    for (let i = 0; i < 64; i++) { const k = (r() - 0.5) * 2; s.leaf(k * 0.8, -0.02, UP - k * 0.35 + (r() - 0.5) * 0.7, 0.3 + r() * 0.75, blade(0.012 + r() * 0.008), mixc(dark, lite, r() * 0.4), mixc(dark, lite, 0.3 + r() * 0.6), { bend: (r() - 0.5) * 1.3, z: r() * 0.3, n: 7 }); }
    for (let i = 0; i < 17; i++) {
      const x = (i / 16 - 0.5) * 1.5, h = 0.55 + r() * 1.15, pts = curve(x * 0.75, 0, UP - x * 0.2 + (r() - 0.5) * 0.24, h, (r() - 0.5) * 0.4, 10), [px, py] = pts[10], z = 0.35 + r() * 0.3, kind = i % 5; s.stalk(pts, 0.009, 0.006, dark, lite, z);
      if (kind < 3) { const R = 0.1 + r() * 0.035, sq = 0.45 + r() * 0.5, turn = (r() - 0.5) * 0.8; for (let k = 0; k < 19; k++) { const a = k / 19 * TAU + r() * 0.12, dx = Math.cos(a), dy = Math.sin(a) * sq; s.leaf(px + dx * R * 0.2, py + dy * R * 0.2, Math.atan2(dy, dx) + turn * 0.1, R * Math.hypot(dx, dy), ovate(0.0145, 0.6), white, white, { z: z + 0.03, n: 4, vein: 0.02, fold: 0.3 }); } s.disc(px, py, R * 0.32, yolk, { z: z + 0.04, squash: 0.55 + sq * 0.4, rim: 0.65 }); }
      else if (kind === 3) { for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + 0.3; s.disc(px + Math.cos(a) * 0.036, py + Math.sin(a) * 0.026, 0.036, butter, { z: z + 0.04 + 0.004 * k, dome: 0.4, rim: 0.9 }); } s.disc(px, py, 0.015, yolk, { z: z + 0.08 }); }
      else for (let k = 0; k < 60; k++) { const a = r() * TAU, q = Math.sqrt(r()); s.leaf(px, py, a, 0.075 * q + 0.02, ovate(0.008), clover.map(v => v * 0.7), clover, { z: z + 0.09 - q * 0.05, n: 3 }); }
    }
  } },
  poppy: { seed: 67, draw(s) {
    const r = s.rand, dark = hex("#48652c"), lite = hex("#8ba454"), red = hex("#a8261a"), deep = hex("#6e140f"), straw = hex("#b9ab6e"), blue = hex("#4b62b8");
    for (let i = 0; i < 70; i++) { const k = (r() - 0.5) * 2; s.leaf(k * 0.7, -0.02, UP - k * 0.35 + (r() - 0.5) * 0.4, 0.5 + r() * 0.95, blade(0.01 + r() * 0.008), mixc(dark, lite, r() * 0.5), mixc(dark, r() < 0.3 ? straw : lite, 0.3 + r() * 0.7), { bend: (r() - 0.5) * 1.2, z: r() * 0.3, n: 7 }); }
    for (let i = 0; i < 11; i++) {
      const x = (i / 10 - 0.5) * 1.35, h = 0.95 + r() * 0.8, pts = curve(x * 0.75, 0, UP - x * 0.2 + (r() - 0.5) * 0.3, h, (r() - 0.5) * 0.7, 12), [px, py] = pts[12], z = 0.4 + r() * 0.3; s.stalk(pts, 0.0075, 0.006, lite, lite, z);
      if (i % 4 === 3) { for (let k = 0; k < 22; k++) { const a = k / 22 * TAU; s.leaf(px, py, a, 0.065 + r() * 0.03, ovate(0.012, 0.7), blue.map(v => v * 0.6), blue, { z: z + 0.03 + r() * 0.02, n: 3 }); } }
      else { for (let k = 0; k < 4; k++) { const a = k * 1.57 + r() * 0.6, R = 0.105 + r() * 0.03; s.disc(px + Math.cos(a) * 0.05, py + Math.sin(a) * 0.033, R, mixc(red, deep, k % 2 ? 0.05 : 0.35), { z: z + 0.02 + 0.012 * k, squash: 0.68, turn: a * 0.4, dome: 0.35, n: 16, rim: 1.15 }); } s.disc(px, py + 0.005, 0.03, hex("#1d1715"), { z: z + 0.09 }); }
    }
  } },
  heather: { seed: 71, draw(s) {
    const r = s.rand, dark = hex("#3b4a26"), lite = hex("#6f7a3c"), wood = hex("#59442f"), pink = hex("#a85c93"), pale = hex("#cf95bd");
    for (let i = 0; i < 40; i++) {
      const k = (i / 39 - 0.5) * 2, l = 0.95 + r() * 0.85 - Math.abs(k) * 0.35, z = r() * 0.6, pts = curve(k * 0.22, 0, UP - k * 0.85 + (r() - 0.5) * 0.2, l, k * 0.55, 26), bloom = r() < 0.8; s.stalk(pts, 0.011, 0.004, wood, lite, z);
      for (let j = 4; j < 27; j++) for (let e = 0; e < 5; e++) { const q = j / 26, side = e % 2 ? 1 : -1, h = Math.atan2(pts[j][1] - pts[j - 1][1], pts[j][0] - pts[j - 1][0]), fl = bloom && q > 0.42, c = fl ? mixc(pink, pale, r()) : mixc(dark, lite, r()); s.leaf(pts[j][0] + (r() - 0.5) * 0.02, pts[j][1], h + side * (0.4 + r() * 0.9), fl ? 0.045 : 0.05, ovate(fl ? 0.0145 : 0.007), c.map(v => v * 0.75), c, { z: z + r() * 0.05, n: 3 }); }
    }
  } },
  wrack: { seed: 81, w: 0.5, h: 0.5, top: true, draw(s) { // ground cells: x,y -0.5..0.5
    const r = s.rand, dark = hex("#2a2312"), lite = hex("#6b5a26"), green = hex("#4d5e22");
    for (let i = 0; i < 58; i++) { const x = (r() - 0.5) * 0.72, y = (r() - 0.5) * 0.24 + Math.sin(x * 6) * 0.07, a = r() < 0.7 ? (r() - 0.5) * 1.1 + (r() < 0.5 ? Math.PI : 0) : r() * TAU, c = mixc(r() < 0.25 ? green : dark, lite, r() * 0.8); s.leaf(x, y, a, 0.13 + r() * 0.2, t => 0.0085 * (1 + 0.5 * Math.sin(t * 25 + i)) * (1 - t ** 5), c, mixc(c, lite, 0.4), { bend: (r() - 0.5) * 4, z: r() * 0.09, n: 18, fold: 0.5, vein: 0.35 }); if (r() < 0.6) s.disc(x + (r() - 0.5) * 0.1, y + (r() - 0.5) * 0.06, 0.008 + r() * 0.007, lite, { z: 0.09, dome: 1.1 }); }
  } },
  shells: { seed: 83, w: 0.5, h: 0.5, top: true, draw(s) {
    const r = s.rand, tones = ["#e4d8c4", "#d9b99c", "#c99a86", "#efe9dd", "#b7a58f", "#8f8b86"].map(hex);
    for (let i = 0; i < 30; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 0.4, c = tones[4 + Math.floor(r() * 2)]; s.disc(Math.cos(a) * d, Math.sin(a) * d, 0.007 + r() * 0.015, c.map(v => v * (0.7 + r() * 0.5)), { squash: 0.6 + r() * 0.35, turn: r() * 3, dome: 0.8, n: 10, rim: 0.7 }); }
    for (let i = 0; i < 12; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 0.36, x = Math.cos(a) * d, y = Math.sin(a) * d, turn = r() * TAU, c = tones[Math.floor(r() * 4)], R = 0.028 + r() * 0.026;
      if (i % 4 === 3) { for (let k = 0; k < 7; k++) { const q = k / 7; s.disc(x + Math.cos(turn) * R * 1.8 * q, y + Math.sin(turn) * R * 1.8 * q, R * 0.62 * (1 - q * 0.85), c.map(v => v * (k % 2 ? 0.82 : 1)), { squash: 0.75, turn, z: 0.01 + k * 0.003, dome: 0.9 }); } }
      else for (let k = 0; k < 11; k++) { const f = turn + (k / 10 - 0.5) * 2.2; s.leaf(x, y, f, R * (1.05 - 0.16 * Math.abs(k / 5 - 1)), t => 0.0015 + R * 0.115 * t ** 0.8, c.map(v => v * 0.72), c.map(v => v * (0.92 + 0.14 * (k % 2))), { z: 0.012, dz: 0.012, n: 6, fold: 1.1, vein: 0.12 }); }
    }
  } },
  litter: { seed: 87, w: 0.5, h: 0.5, top: true, draw(s) {
    const r = s.rand, tones = ["#6b4a26", "#8a6431", "#4f3620", "#a27c3a", "#5e5a2c", "#7a3f20"].map(hex);
    for (let i = 0; i < 46; i++) { const a = r() * TAU, d = r() ** 0.7 * 0.38, c = tones[Math.floor(r() * 6)], l = 0.075 + r() * 0.07, lobed = r() < 0.5; s.leaf(Math.cos(a) * d - 0.03, Math.sin(a) * d, r() * TAU, l, lobed ? t => l * 0.3 * Math.sin(Math.PI * t) ** 0.7 * (0.72 + 0.28 * Math.sin(t * 24)) : ovate(l * 0.27, 0.45), c, c.map(v => v * (0.8 + r() * 0.5)), { z: r() * 0.09, dz: (r() - 0.3) * 0.03, bend: (r() - 0.5), n: 14, fold: 0.5, vein: 0.35 }); }
  } },
  twigs: { seed: 89, w: 0.5, h: 0.5, top: true, draw(s) {
    const r = s.rand, wood = hex("#5a4631"), pale = hex("#8d7a5e"), brown = hex("#6b4527");
    for (let i = 0; i < 15; i++) { const x = (r() - 0.5) * 0.55, y = (r() - 0.5) * 0.55, a = r() * TAU, c = mixc(wood, pale, r()), pts = curve(x, y, a, 0.1 + r() * 0.24, (r() - 0.5) * 0.7, 8); s.stalk(pts, 0.0055, 0.002, c, c, 0.01 + r() * 0.03); if (r() < 0.6) s.stalk(curve(...pts[4], a + 0.7, 0.07, 0.2, 4), 0.003, 0.0012, c, c, 0.03); }
    for (let i = 0; i < 4; i++) { const x = (r() - 0.5) * 0.5, y = (r() - 0.5) * 0.5, a = r() * TAU; for (let k = 0; k < 40; k++) { const q = k / 40, f = a + (r() - 0.5) * 2.4; s.leaf(x + Math.cos(a) * 0.055 * (q - 0.5), y + Math.sin(a) * 0.055 * (q - 0.5), f, 0.026 * (1 - q * 0.5), ovate(0.008, 0.6), brown.map(v => v * 0.6), brown.map(v => v * (1 + r() * 0.5)), { z: 0.03 + 0.012 * q + r() * 0.01, n: 3 }); } }
    for (let i = 0; i < 40; i++) s.leaf((r() - 0.5) * 0.7, (r() - 0.5) * 0.7, r() * TAU, 0.05 + r() * 0.04, blade(0.0014), brown, pale, { z: 0.005, n: 3 });
  } },
};

/** Renders a sheet twice (colour + alpha, normal + alpha) at `px` pixels per cell. */
export function shoot(renderer, name, px) {
  const spec = SHEETS[name], s = new Sheet(spec.seed), w = spec.w ?? 1, h = spec.h ?? 1;
  spec.draw(s);
  // Keep every tip inside the cell, so mip levels never bleed into a neighbour.
  let mx = 0, my = 0;
  for (let i = 0; i < s.p.length; i += 3) { mx = Math.max(mx, Math.abs(s.p[i])); my = Math.max(my, spec.top ? Math.abs(s.p[i + 1]) * 2 : s.p[i + 1]); }
  const fit = Math.min(1.35, w * 0.965 / mx, 2 * h * 0.975 / my);
  s.p.forEach((v, i) => { s.p[i] = v * fit; });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(s.n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(s.c, 3)); g.setIndex(s.i);
  g.computeBoundingBox();
  const zs = g.boundingBox, cam = spec.top ? new THREE.OrthographicCamera(-w, w, h, -h, -5, 5) : new THREE.OrthographicCamera(-w, w, 2 * h, 0, -5, 5);
  const make = pass => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { z: { value: new THREE.Vector2(zs.min.z, zs.max.z) } }, vertexColors: true,
    vertexShader: "varying vec3 vN, vC; varying float vZ; void main() { vN = normal; vC = color; vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: pass ? "varying vec3 vN, vC; varying float vZ; void main() { gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }"
      : "varying vec3 vN, vC; varying float vZ; uniform vec2 z; void main() { vec3 c = vC * mix(0.42, 1.0, smoothstep(0.0, 0.8, (vZ - z.x) / max(z.y - z.x, 1e-4))); gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0); }" });
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(g, null); mesh.frustumCulled = false; scene.add(mesh);
  renderer.setSize(px * w, px * h, false); renderer.setClearColor(0, 0);
  const out = [];
  for (const pass of [0, 1]) { mesh.material = make(pass); renderer.render(scene, cam); out.push(renderer.domElement.toDataURL("image/png")); }
  g.dispose();
  return out;
}
