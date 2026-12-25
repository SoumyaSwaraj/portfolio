// Small geometry for the caverns: dripstone, crystals, fungi, ferns, mine timber.
import * as THREE from "three";
import { rng } from "./world-map.js";
import { noise3 } from "./caves-map.js";

/** Collects triangles with normals, uv and colour. uv.x below zero marks metal. */
class Mold {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  vert(x, y, z, nx, ny, nz, u = -1, v = 0, r = 1, g = 1, b = 1) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(r, g, b); return this.p.length / 3 - 1; }
  /** Rings of [y, radius] around a wandering axis. */
  lathe(rows, seg, { x = 0, z = 0, bend = () => [0, 0], wobble = 0, seed = 0, color = [1, 1, 1], ridges = 0, dir = 1 } = {}) {
    const start = this.p.length / 3;
    rows.forEach(([y, r], j) => {
      const [bx, bz] = bend(j / (rows.length - 1)), q = rows[Math.min(rows.length - 1, j + 1)], o = rows[Math.max(0, j - 1)], ny = -(q[1] - o[1]) / ((q[0] - o[0]) || 1e-3) * Math.sign(q[0] - o[0] || 1);
      for (let i = 0; i <= seg; i++) {
        const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = 1 + wobble * noise3(c * 1.4 + seed, y * 1.7, s * 1.4) + ridges * Math.sin(a * 5 + seed);
        const l = Math.hypot(1, ny); this.vert(x + bx + c * r * k, y, z + bz + s * r * k, c / l, ny / l * dir, s / l, i / seg, y, ...color);
      }
    });
    const w = seg + 1; for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) { const a = start + j * w + i, up = rows[j + 1][0] > rows[j][0]; if (up) this.i.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); else this.i.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    return this;
  }
  /** Timber beam or metal bar from a to b. */
  beam(ax, ay, az, bx, by, bz, w, d, color, { metal = false, roll = 0 } = {}) {
    const f = new THREE.Vector3(bx - ax, by - ay, bz - az), l = f.length(); f.divideScalar(l);
    const s = new THREE.Vector3(Math.abs(f.y) > 0.9 ? 1 : 0, Math.abs(f.y) > 0.9 ? 0 : 1, 0).cross(f).normalize().applyAxisAngle(f, roll), t = f.clone().cross(s);
    const at = (e, u, v) => [ax + f.x * l * e + s.x * u * w / 2 + t.x * v * d / 2, ay + f.y * l * e + s.y * u * w / 2 + t.y * v * d / 2, az + f.z * l * e + s.z * u * w / 2 + t.z * v * d / 2];
    const face = (n, q, u0) => { const k = q.map(([e, u, v, a, b]) => this.vert(...at(e, u, v), n.x, n.y, n.z, metal ? -1 : a * 0.6 + u0, metal ? 0 : b, ...color)); this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]); };
    const m = v => v.clone().negate(), L = l / 1.6;
    face(s, [[0, 1, -1, 0, 0], [0, 1, 1, d, 0], [1, 1, 1, d, L], [1, 1, -1, 0, L]].reverse(), 0.1); face(m(s), [[0, -1, 1, 0, 0], [0, -1, -1, d, 0], [1, -1, -1, d, L], [1, -1, 1, 0, L]].reverse(), 0.35);
    face(t, [[0, 1, 1, 0, 0], [0, -1, 1, w, 0], [1, -1, 1, w, L], [1, 1, 1, 0, L]].reverse(), 0.6); face(m(t), [[0, -1, -1, 0, 0], [0, 1, -1, w, 0], [1, 1, -1, w, L], [1, -1, -1, 0, L]].reverse(), 0.8);
    face(m(f), [[0, -1, -1, 0, 0], [0, -1, 1, d, 0], [0, 1, 1, d, w], [0, 1, -1, 0, w]], 0.2); face(f, [[1, -1, -1, 0, 0], [1, 1, -1, w, 0], [1, 1, 1, w, d], [1, -1, 1, 0, d]], 0.2);
    return this;
  }
  build(flat = false) {
    // Wind every triangle to agree with its normals, so builders need not care.
    const { p, n, i } = this;
    if (!flat) for (let t = 0; t < i.length; t += 3) {
      const [a, b, c] = [i[t] * 3, i[t + 1] * 3, i[t + 2] * 3], ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      if ((uy * vz - uz * vy) * (n[a] + n[b] + n[c]) + (uz * vx - ux * vz) * (n[a + 1] + n[b + 1] + n[c + 1]) + (ux * vy - uy * vx) * (n[a + 2] + n[b + 2] + n[c + 2]) < 0) { const k = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = k; }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i);
    if (flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }
    return g;
  }
}
export { Mold };

/** Stalactite: hangs down from the origin, one unit long at scale 1. */
export function dripstone(seed, seg, parts) {
  const r = rng(seed), m = new Mold();
  for (let k = 0; k < parts; k++) {
    const main = k === 0, len = main ? 1.15 : 0.35 + r() * 0.5, rad = main ? 0.2 : 0.06 + r() * 0.08, a = r() * 6.28, o = main ? 0 : 0.16 + r() * 0.24, rows = [], bx = (r() - 0.5) * 0.1, bz = (r() - 0.5) * 0.1, n = main ? 8 : 5;
    for (let j = 0; j <= n; j++) { const t = j / n, fall = (1 - t) ** 1.25; rows.push([0.18 - len * t, Math.max(0.004, rad * (fall * 0.8 + 0.16 * (1 - t) + 0.9 * Math.exp(-t * 9)) * (1 + 0.12 * Math.sin(t * 21 + k)))]); }
    m.lathe(rows, main ? seg : Math.max(5, seg - 2), { x: Math.cos(a) * o, z: Math.sin(a) * o, bend: t => [bx * t * t, bz * t * t], wobble: 0.4, seed: seed + k * 3.1, ridges: 0.05, dir: 1 });
  }
  return m.build();
}
/** Stalagmite: a stacked, rounded cone with a splash cup on top. */
export function stalagmite(seed, seg) {
  const r = rng(seed), m = new Mold();
  for (let k = 0; k < 3; k++) {
    const h = k ? 0.3 + r() * 0.4 : 1, rad = k ? 0.12 : 0.24, a = r() * 6.28, o = k ? 0.26 : 0, rows = [], n = k ? 5 : 8;
    for (let j = 0; j <= n; j++) { const t = j / n; rows.push([-0.15 + (h + 0.15) * t, j === n ? 0.006 : rad * ((1 - t) ** 0.7 * 0.85 + 0.2) * (1 + 0.1 * Math.sin(t * 17 + k * 2)) + 0.18 * rad * Math.exp(-t * 12)]); }
    m.lathe(rows, k ? Math.max(5, seg - 2) : seg, { x: Math.cos(a) * o, z: Math.sin(a) * o, wobble: 0.35, seed: seed + k * 5.3 });
  }
  return m.build();
}
/** Quartz-like cluster growing along +y. */
export function crystals(seed, count) {
  const r = rng(seed), m = new Mold(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let k = 0; k < count; k++) {
    const main = k < 2, h = main ? 0.95 + r() * 0.35 : 0.3 + r() * 0.5, w = h * (0.10 + r() * 0.06), a = k * 2.4 + r(), lean = main ? 0.1 + r() * 0.2 : 0.35 + r() * 0.75, o = main ? k * 0.12 : 0.1 + r() * 0.2, spin = r() * 6;
    d.set(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean)); q.setFromUnitVectors(up, d);
    const ring = (y, s) => Array.from({ length: 6 }, (_, i) => { v.set(Math.cos(i * 1.0472 + spin) * w * s * (i % 2 ? 1 : 0.8), y, Math.sin(i * 1.0472 + spin) * w * s).applyQuaternion(q); return m.vert(v.x + Math.cos(a) * o, v.y - 0.1, v.z + Math.sin(a) * o, 0, 0, 0, y / h, r()); });
    const b = ring(0, 0.85), t = ring(h * 0.78, 1), tip = (v.set(w * 0.2, h, 0).applyQuaternion(q), m.vert(v.x + Math.cos(a) * o, v.y - 0.1, v.z + Math.sin(a) * o, 0, 0, 0, 1, 0));
    for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; m.i.push(b[i], t[i], b[j], b[j], t[i], t[j], t[i], tip, t[j]); }
  }
  return m.build(true);
}
/** A troop of glowing caps. colour.r marks how brightly a part shines. */
export function fungi(seed, seg) {
  const r = rng(seed), m = new Mold();
  for (let k = 0; k < 4; k++) {
    const h = k ? 0.22 + r() * 0.4 : 0.85, cap = h * (0.32 + r() * 0.16), a = k * 1.9 + r(), o = k ? 0.18 + r() * 0.22 : 0, bx = (r() - 0.5) * 0.2, bz = (r() - 0.5) * 0.2, at = { x: Math.cos(a) * o, z: Math.sin(a) * o, seed: seed + k };
    m.lathe([[-0.06, h * 0.08], [h * 0.45, h * 0.05], [h * 0.93, h * 0.045]], 5, { ...at, bend: t => [bx * t, bz * t], color: [0.22, 0, 0] });
    at.x += bx; at.z += bz;
    m.lathe([[h * 0.9, h * 0.04], [h * 0.84, cap * 0.98]], seg, { ...at, color: [1, 0, 0], dir: -1 });
    m.lathe([[h * 0.84, cap], [h * 0.93, cap * 0.93], [h * 1.03, cap * 0.62], [h * 1.09, 0.002]], seg, { ...at, wobble: 0.12, color: [0.42, 0, 0] });
  }
  return m.build();
}
/** Fern: arching fronds; the leaflets are cut in the shader from uv. */
export function fern(seed) {
  const r = rng(seed), m = new Mold();
  for (let k = 0; k < 9; k++) {
    const a = k * 2.399 + r() * 0.5, l = 0.75 + r() * 0.45, rise = 0.45 + r() * 0.45, w = 0.13 + r() * 0.05, c = Math.cos(a), s = Math.sin(a), start = m.p.length / 3, n = 6;
    for (let j = 0; j <= n; j++) {
      const t = j / n, d = l * t * (1 - 0.18 * t), y = rise * (t * 1.9 - t * t * 1.55), nx = -c * (1.9 - 3.1 * t) * rise, l2 = Math.hypot(nx, 1);
      for (const e of [-1, 0, 1]) m.vert(c * d - s * w * e, y - Math.abs(e) * 0.035, s * d + c * w * e, nx / l2 - s * e * 0.3, 1 / l2, c * e * 0.3, e, t * l * 9 + k, 1, 1, 1);
    }
    for (let j = 0; j < n; j++) for (const e of [0, 1]) { const q = start + j * 3 + e; m.i.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); }
  }
  return m.build();
}
/** One set of mine timber, two metres wide and three high; the instance matrix fits it to the rock. */
export function timberSet() {
  const m = new Mold(), wood = [0.30, 0.22, 0.15], old = [0.22, 0.165, 0.12];
  for (const s of [-1, 1]) {
    m.beam(s * 0.97, -0.2, 0.02 * s, s * 0.88, 0.985, 0, 0.2, 0.066 * 3, wood, { roll: 0.2 * s });
    m.beam(s * 0.86, 0.76, 0, s * 0.56, 0.95, 0, 0.1, 0.1, old);
    // Lagging: rough boards wedged against the wall.
    for (let i = 0; i < 4; i++) m.beam(s * (1.04 - i * 0.012), 0.16 + i * 0.2, -1.75, s * (1.05 - i * 0.012), 0.17 + i * 0.2 + (i % 2) * 0.02, 1.75, 0.045 * 3, 0.03, i % 2 ? old : wood, { roll: Math.PI / 2 });
  }
  m.beam(-1.12, 0.97, 0, 1.12, 0.99, 0, 0.22, 0.075 * 3, wood);
  for (let i = 0; i < 4; i++) m.beam(-0.75 + i * 0.5, 1.045, -1.8, -0.72 + i * 0.5, 1.05, 1.8, 0.16, 0.05, i % 2 ? wood : old);
  return m.build();
}
export function railBed() {
  const m = new Mold(), rust = [0.10, 0.075, 0.06];
  for (const s of [-1, 1]) m.beam(s * 0.38, 0.10, -0.52, s * 0.38, 0.10, 0.52, 0.045, 0.09, rust, { metal: true });
  m.beam(-0.62, 0.025, 0, 0.62, 0.025, 0.02, 0.16, 0.09, [0.2, 0.15, 0.11]);
  return m.build();
}
export function mineCart() {
  const m = new Mold(), iron = [0.12, 0.10, 0.09], wood = [0.28, 0.2, 0.135];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) m.beam(s * (0.44 + i * 0.04), 0.48 + i * 0.17, -0.7 - i * 0.02, s * (0.44 + i * 0.04), 0.48 + i * 0.17, 0.7 + i * 0.02, 0.05, 0.16, wood);
    for (let i = 0; i < 4; i++) m.beam(-0.42 - i * 0.04, 0.48 + i * 0.17, s * (0.7 + i * 0.02), 0.42 + i * 0.04, 0.48 + i * 0.17, s * (0.7 + i * 0.02), 0.05, 0.16, wood);
    for (const z of [-0.45, 0.45]) { m.beam(s * 0.6, 0.38, z, s * 0.62, 1.08, z, 0.06, 0.03, iron, { metal: true }); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, b = a + 1.047; m.beam(s * 0.38, 0.28 + Math.sin(a) * 0.15, z + Math.cos(a) * 0.15, s * 0.38, 0.28 + Math.sin(b) * 0.15, z + Math.cos(b) * 0.15, 0.06, 0.05, iron, { metal: true }); } }
  }
  m.beam(0, 0.36, -0.75, 0, 0.36, 0.75, 0.9, 0.07, iron, { metal: true });
  return m.build();
}
/** Lantern: iron cage and hook. The flame is its own little mesh. */
export function lantern() {
  const m = new Mold(), iron = [0.05, 0.045, 0.04];
  m.lathe([[0, 0.085], [0.04, 0.085], [0.05, 0.06]], 8, { color: iron }); m.lathe([[0.26, 0.055], [0.27, 0.095], [0.34, 0.035], [0.36, 0.012]], 8, { color: iron });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; m.beam(Math.cos(a) * 0.075, 0.03, Math.sin(a) * 0.075, Math.cos(a) * 0.075, 0.28, Math.sin(a) * 0.075, 0.01, 0.01, iron, { metal: true }); }
  m.beam(0, 0.35, 0, 0, 0.72, 0, 0.012, 0.012, iron, { metal: true });
  for (let i = 0; i < m.u.length; i += 2) m.u[i] = -1;
  return m.build();
}
export function boulder(seed, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const k = 0.78 + 0.34 * noise3(v.x * 1.5 + seed, v.y * 1.5, v.z * 1.5) + 0.12 * noise3(v.x * 4 + seed, v.y * 4, v.z * 4); p.setXYZ(i, v.x * k * 1.15, v.y * k * 0.72, v.z * k); }
  g.computeVertexNormals();
  const n = g.attributes.normal; // soften facets a little so small stones do not read as polyhedra
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); n.setXYZ(i, n.getX(i) * 0.5 + v.x * 0.5, n.getY(i) * 0.5 + v.y * 0.5, n.getZ(i) * 0.5 + v.z * 0.5); }
  return g;
}
