// Compact mesh writer for buildings and props. Every vertex carries its
// surface layer, tint, dirt and seed, so any mix of materials ends up in one
// geometry with real-world UVs in metres.
import * as THREE from "three";
import { L, tintFor } from "./materials.js";

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const A = v(), B = v(), C = v(), N = v(), T = v(), S = v(), P = v();
const moved = v(), turned = new THREE.Quaternion(), scaled = v(), one = v(1, 1, 1), rigid = new THREE.Matrix4();
const MAX = 60000;
// One set of scratch buffers: shapes are built one at a time and copied out.
const pool = {
  pos: new Float32Array(MAX * 3), nor: new Int8Array(MAX * 4), uv: new Float32Array(MAX * 2),
  tint: new Uint8Array(MAX * 4), surf: new Uint8Array(MAX * 4), index: new Uint32Array(MAX * 2),
};
const grow = () => {
  for (const key in pool) { const next = new pool[key].constructor(pool[key].length * 2); next.set(pool[key]); pool[key] = next; }
};
const enc = c => Math.max(0, Math.min(255, Math.round(Math.sqrt(c / 2) * 255)));
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Geometry budget, set once per device before anything is built. */
export const budget = { leaves: 1, bevels: true, round: 1 };
/** Sides for something turned; the smallest devices make do with fewer. */
const sides = n => n < 6 ? n : Math.max(5, Math.round(n * budget.round));

export class Shape {
  constructor({ bevels = budget.bevels } = {}) {
    this.bevels = bevels;
    this.n = 0; this.i = 0;
    this.stack = []; this.m = new THREE.Matrix4(); this.identity = true;
    this.layer = 0; this.rgb = [127, 127, 127]; this.dirt = 0; this.extra = 0; this.seed = 0;
    this.ground = 0.75; this.uo = 0; this.vo = 0; this.grain = false;
  }
  /** Pick the surface for what follows. `tint` is a colour (neutral layers) or a multiplier. */
  use(layer, tint, { dirt = 0, sway = 0, seed = 0, ground = 0.75, vary = 0 } = {}) {
    this.layer = typeof layer === "string" ? L[layer] : layer;
    const t = tintFor(this.layer, tint);
    const k = 1 + vary;
    this.rgb = [enc(t[0] * k), enc(t[1] * k), enc(t[2] * k)];
    this.dirt = dirt; this.extra = Math.min(255, Math.round(sway * 255)); this.seed = seed & 255; this.ground = ground;
    this.grain = this.layer === L.oak || this.layer === L.paint || this.layer === L.metal || this.layer === L.boards;
    return this;
  }
  push(x, y, z, ry = 0, rx = 0, rz = 0, s = 1) {
    this.stack.push(this.m, this.identity);
    const local = new THREE.Matrix4().compose(v(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), typeof s === "number" ? v(s, s, s) : v(...s));
    this.m = this.identity ? local : new THREE.Matrix4().multiplyMatrices(this.m, local);
    this.identity = false;
    return this;
  }
  pop() { this.identity = this.stack.pop(); this.m = this.stack.pop(); return this; }
  vert(x, y, z, nx, ny, nz, u, w, dirt = this.dirt) {
    if ((this.n + 4) * 3 > pool.pos.length || this.i + 12 > pool.index.length) grow();
    const n = this.n++;
    P.set(x, y, z); N.set(nx, ny, nz);
    if (!this.identity) { P.applyMatrix4(this.m); N.transformDirection(this.m); }
    pool.pos[n * 3] = P.x; pool.pos[n * 3 + 1] = P.y; pool.pos[n * 3 + 2] = P.z;
    pool.nor[n * 4] = N.x * 127; pool.nor[n * 4 + 1] = N.y * 127; pool.nor[n * 4 + 2] = N.z * 127;
    pool.uv[n * 2] = u + this.uo; pool.uv[n * 2 + 1] = w + this.vo;
    // Splash-back: everything near the ground is a little filthy.
    const g = this.ground ? this.ground * (1 - smooth(0, 1.25, P.y)) : 0;
    pool.tint[n * 4] = this.rgb[0]; pool.tint[n * 4 + 1] = this.rgb[1]; pool.tint[n * 4 + 2] = this.rgb[2];
    pool.tint[n * 4 + 3] = Math.min(255, Math.max(dirt, g) * 255);
    pool.surf[n * 4] = this.layer; pool.surf[n * 4 + 1] = this.extra; pool.surf[n * 4 + 2] = this.seed; pool.surf[n * 4 + 3] = 255;
    return n;
  }
  tri(a, b, c) { const k = pool.index; k[this.i++] = a; k[this.i++] = b; k[this.i++] = c; }
  /** Counter-clockwise corners as arrays. uv: optional [[u, v] x4]; dirt: optional per corner. */
  quad(a, b, c, d, uv, dirt) {
    A.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); B.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    C.crossVectors(A, B);
    if (C.lengthSq() < 1e-12) { B.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); C.crossVectors(A, B); }
    C.normalize();
    const nx = C.x, ny = C.y, nz = C.z;
    if (Math.abs(ny) > 0.92) { T.set(1, 0, 0); S.set(0, 0, ny > 0 ? -1 : 1); }
    else { T.set(nz, 0, -nx).normalize(); S.crossVectors(C, T); }
    const pts = [a, b, c, d], first = this.n;
    for (let i = 0; i < 4; i++) {
      const p = pts[i];
      const u = uv ? uv[i][0] : p[0] * T.x + p[1] * T.y + p[2] * T.z, w = uv ? uv[i][1] : p[0] * S.x + p[1] * S.y + p[2] * S.z;
      this.vert(p[0], p[1], p[2], nx, ny, nz, u, w, dirt ? dirt[i] : this.dirt);
    }
    this.tri(first, first + 1, first + 2); this.tri(first, first + 2, first + 3);
    return this;
  }
  /**
   * Box by centre and size. skip: any of "x X y Y z Z" (lower case is the
   * negative side). bevel softens the visible edges with real chamfers.
   */
  box(x, y, z, w, h, d, { skip = "", bevel = 0, ry = 0, rx = 0, rz = 0 } = {}) {
    const turned = ry || rx || rz;
    if (turned) { this.push(x, y, z, ry, rx, rz); x = y = z = 0; }
    const a = w / 2, b = h / 2, c = d / 2, k = this.bevels ? Math.min(bevel, a * 0.6, b * 0.6, c * 0.6) : 0;
    // Timber and metal run their grain along the longest side.
    const tall = this.grain && h > w && h > d, deep = this.grain && d > w && d > h;
    const uo = this.uo, vo = this.vo;
    if (this.grain) { this.uo += (x * 1.7 + y * 2.3 + z * 1.3) % 5; this.vo += (x * 2.9 + y * 0.7 + z * 3.1) % 5; }
    const face = (nx, ny, nz, ux, uy, uz, vx, vy, vz, off, hu, hv, turn) => {
      const first = this.n, su = hu - k, sv = hv - k;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const px = x + nx * off + ux * s * su + vx * t * sv, py = y + ny * off + uy * s * su + vy * t * sv, pz = z + nz * off + uz * s * su + vz * t * sv;
        const u = px * ux + py * uy + pz * uz, q = px * vx + py * vy + pz * vz;
        this.vert(px, py, pz, nx, ny, nz, turn ? q : u, turn ? u : q);
      }
      this.tri(first, first + 1, first + 2); this.tri(first, first + 2, first + 3);
    };
    if (!skip.includes("Z")) face(0, 0, 1, 1, 0, 0, 0, 1, 0, c, a, b, tall);
    if (!skip.includes("z")) face(0, 0, -1, -1, 0, 0, 0, 1, 0, c, a, b, tall);
    if (!skip.includes("X")) face(1, 0, 0, 0, 0, -1, 0, 1, 0, a, c, b, tall);
    if (!skip.includes("x")) face(-1, 0, 0, 0, 0, 1, 0, 1, 0, a, c, b, tall);
    if (!skip.includes("Y")) face(0, 1, 0, 1, 0, 0, 0, 0, -1, b, a, c, deep);
    if (!skip.includes("y")) face(0, -1, 0, 1, 0, 0, 0, 0, 1, b, a, c, deep);
    if (k) {
      const edge = (p, q, r, s) => this.quad(p, q, r, s);
      const X = x + a, x0 = x - a, Y = y + b, y0 = y - b, Z = z + c, z0 = z - c;
      if (!/[ZY]/.test(skip)) edge([x0 + k, Y - k, Z], [X - k, Y - k, Z], [X - k, Y, Z - k], [x0 + k, Y, Z - k]);
      if (!/[zY]/.test(skip)) edge([X - k, Y - k, z0], [x0 + k, Y - k, z0], [x0 + k, Y, z0 + k], [X - k, Y, z0 + k]);
      if (!/[XY]/.test(skip)) edge([X, Y - k, Z - k], [X, Y - k, z0 + k], [X - k, Y, z0 + k], [X - k, Y, Z - k]);
      if (!/[xY]/.test(skip)) edge([x0, Y - k, z0 + k], [x0, Y - k, Z - k], [x0 + k, Y, Z - k], [x0 + k, Y, z0 + k]);
      if (!/[XZ]/.test(skip)) edge([X - k, y0 + k, Z], [X, y0 + k, Z - k], [X, Y - k, Z - k], [X - k, Y - k, Z]);
      if (!/[xZ]/.test(skip)) edge([x0, y0 + k, Z - k], [x0 + k, y0 + k, Z], [x0 + k, Y - k, Z], [x0, Y - k, Z - k]);
      if (!/[Xz]/.test(skip)) edge([X, y0 + k, z0 + k], [X - k, y0 + k, z0], [X - k, Y - k, z0], [X, Y - k, z0 + k]);
      if (!/[xz]/.test(skip)) edge([x0 + k, y0 + k, z0], [x0, y0 + k, z0 + k], [x0, Y - k, z0 + k], [x0 + k, Y - k, z0]);
      if (!/[Zy]/.test(skip)) edge([x0 + k, y0, Z - k], [X - k, y0, Z - k], [X - k, y0 + k, Z], [x0 + k, y0 + k, Z]);
    }
    this.uo = uo; this.vo = vo;
    if (turned) this.pop();
    return this;
  }
  /** Straight or tapered drum standing on y. arc in radians; caps optional. */
  drum(x, y, z, r0, r1, h, seg = 10, { top = true, bottom = false, from = 0, arc = Math.PI * 2, flip = false } = {}) {
    seg = sides(seg);
    const slope = (r0 - r1) / Math.max(h, 1e-4), nl = 1 / Math.hypot(1, slope), first = this.n, sign = flip ? -1 : 1;
    const girth = Math.max(r0, r1) * arc, turn = this.grain;
    for (let i = 0; i <= seg; i++) {
      const a = from + arc * i / seg, s = Math.sin(a), c = Math.cos(a), u = girth * i / seg;
      this.vert(x + s * r0, y, z + c * r0, s * nl * sign, slope * nl * sign, c * nl * sign, turn ? 0 : u, turn ? u : 0);
      this.vert(x + s * r1, y + h, z + c * r1, s * nl * sign, slope * nl * sign, c * nl * sign, turn ? h : u, turn ? u : h);
    }
    for (let i = 0; i < seg; i++) {
      const k = first + i * 2;
      if (flip) { this.tri(k, k + 1, k + 2); this.tri(k + 1, k + 3, k + 2); } else { this.tri(k, k + 2, k + 1); this.tri(k + 1, k + 2, k + 3); }
    }
    for (const [on, r, py, ny] of [[top, r1, y + h, 1], [bottom, r0, y, -1]]) {
      if (!on || r < 1e-3) continue;
      const mid = this.vert(x, py, z, 0, ny, 0, x, z);
      for (let i = 0; i <= seg; i++) { const a = from + arc * i / seg; this.vert(x + Math.sin(a) * r, py, z + Math.cos(a) * r, 0, ny, 0, x + Math.sin(a) * r, z + Math.cos(a) * r); }
      for (let i = 1; i <= seg; i++) ny > 0 ? this.tri(mid, mid + i, mid + i + 1) : this.tri(mid, mid + i + 1, mid + i);
    }
    return this;
  }
  /** Turned profile: [[radius, y], ...] bottom to top. */
  lathe(x, y, z, profile, seg = 12) {
    seg = sides(seg);
    // One girth for the whole profile: courses taper with the shape instead of shearing.
    const first = this.n, rows = profile.length, girth = Math.max(0.05, ...profile.map(p => p[0]));
    let along = 0;
    for (let j = 0; j < rows; j++) {
      const [r, h] = profile[j], prev = profile[Math.max(0, j - 1)], next = profile[Math.min(rows - 1, j + 1)];
      let ny = prev[0] - next[0], nr = next[1] - prev[1];
      const l = Math.hypot(ny, nr) || 1; ny /= l; nr /= l;
      if (j) along += Math.hypot(r - prev[0], h - prev[1]);
      for (let i = 0; i <= seg; i++) {
        const a = Math.PI * 2 * i / seg, s = Math.sin(a), c = Math.cos(a);
        this.vert(x + s * r, y + h, z + c * r, s * nr, ny, c * nr, a * girth, along);
      }
    }
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < seg; i++) {
      const k = first + j * (seg + 1) + i, u = k + seg + 1;
      this.tri(k, k + 1, u); this.tri(u, k + 1, u + 1);
    }
    return this;
  }
  /** Round bar between two points. */
  rod(ax, ay, az, bx, by, bz, r = 0.02, seg = 5) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz);
    if (l < 1e-4) return this;
    const pitch = Math.acos(Math.max(-1, Math.min(1, dy / l))), yaw = Math.atan2(dx, dz);
    this.push(ax, ay, az, yaw, pitch);
    this.drum(0, 0, 0, r, r, l, seg, { top: false });
    return this.pop();
  }
  /** Sagging rope or wire. */
  rope(a, b, sag, r = 0.012, parts = 8) {
    let p = a;
    for (let i = 1; i <= parts; i++) {
      const t = i / parts, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
      this.rod(...p, ...q, r, 3); p = q;
    }
    return this;
  }
  /** Loose leaves around a point: small folded blades, no alpha needed. */
  leaves(x, y, z, rx, ry, rz, count, size, rand, tints, sway = 0.35) {
    count = Math.round(count * budget.leaves); size /= Math.sqrt(budget.leaves);
    for (let i = 0; i < count; i++) {
      this.use(L.leaf, tints[Math.floor(rand() * tints.length)], { sway: sway * (0.4 + rand() * 0.6), seed: Math.floor(rand() * 255), ground: 0, vary: (rand() - 0.5) * 0.4 });
      const a = rand() * 6.283, b = Math.acos(rand() * 1.6 - 0.6), r = 0.55 + 0.45 * Math.sqrt(rand());
      const px = x + Math.sin(b) * Math.cos(a) * rx * r, py = y + Math.cos(b) * ry * r, pz = z + Math.sin(b) * Math.sin(a) * rz * r;
      this.leaf(px, py, pz, rand() * 6.283, (rand() - 0.3) * 1.5, size * (0.65 + rand() * 0.7));
    }
    return this;
  }
  leaf(x, y, z, yaw, tilt, s) {
    const c = Math.cos(yaw), n = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), w = s * 0.36;
    const tip = [x + n * ct * s, y + st * s, z + c * ct * s], mid = [x + n * ct * s * 0.45, y + st * s * 0.45 + s * 0.05, z + c * ct * s * 0.45];
    this.quad([x, y, z], [mid[0] + c * w, mid[1] - s * 0.10, mid[2] - n * w], tip, [mid[0] - c * w, mid[1] - s * 0.10, mid[2] + n * w]);
    const k = this.n - 4;
    this.tri(k, k + 2, k + 1); this.tri(k, k + 3, k + 2);
  }
  /** Copy in a finished Shape geometry, or fold a plain one at real size with box-mapped UVs. */
  append(geometry, matrix, rect = null) {
    const { position, normal, uv, aTint, aSurf } = geometry.attributes, first = this.n, count = position.count;
    const keep = [this.m, this.identity, this.uo, this.vo];
    // Scale goes into the vertices so UVs stay in metres; the rest is rigid.
    matrix.decompose(moved, turned, scaled);
    this.m = this.identity ? new THREE.Matrix4().compose(moved, turned, one) : new THREE.Matrix4().multiplyMatrices(this.m, rigid.compose(moved, turned, one));
    this.identity = false; this.uo = this.vo = 0;
    const { x: sx, y: sy, z: sz } = scaled;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(P), w = size.x * Math.abs(sx), h = size.y * Math.abs(sy), l = size.z * Math.abs(sz);
    const tall = this.grain && h > w && h > l, deep = this.grain && !tall && l > w, offset = this.grain ? this.seed * 0.13 : 0;
    for (let k = 0; k < count; k++) {
      const x = position.getX(k) * sx, y = position.getY(k) * sy, z = position.getZ(k) * sz;
      let nx = normal.getX(k) / sx, ny = normal.getY(k) / sy, nz = normal.getZ(k) / sz;
      const q = Math.hypot(nx, ny, nz) || 1; nx /= q; ny /= q; nz /= q;
      let a, b;
      if (aSurf) { a = uv.getX(k); b = uv.getY(k); }
      else if (rect) { a = rect[0] + (rect[2] - rect[0]) * uv.getX(k); b = rect[1] + (rect[3] - rect[1]) * uv.getY(k); }
      else {
        const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), flat = ay > ax && ay > az;
        a = flat ? (deep ? z : x) : ax > az ? z : x; b = flat ? (deep ? x : z) : y;
        if (tall && !flat) [a, b] = [b, a];
        a += offset; b += offset;
      }
      const n = this.vert(x, y, z, nx, ny, nz, a, b);
      if (aSurf) for (let c = 0; c < 4; c++) { pool.tint[n * 4 + c] = aTint.array[k * 4 + c]; pool.surf[n * 4 + c] = aSurf.array[k * 4 + c]; }
    }
    const index = geometry.index, total = index ? index.count : count, mirrored = sx * sy * sz < 0;
    for (let k = 0; k < total; k += 3) {
      if (this.i + 3 > pool.index.length) grow();
      const [a, b, c] = index ? [index.getX(k), index.getX(k + 1), index.getX(k + 2)] : [k, k + 1, k + 2];
      mirrored ? this.tri(first + a, first + c, first + b) : this.tri(first + a, first + b, first + c);
    }
    [this.m, this.identity, this.uo, this.vo] = keep;
    return this;
  }
  get triangles() { return this.i / 3; }
  /** warp(p): optional in-place nudge that makes old walls lean and roofs sag. */
  geometry(warp) {
    const { n, i } = this, g = new THREE.BufferGeometry(), pos = pool.pos.slice(0, n * 3);
    if (warp) for (let k = 0; k < n; k++) { P.fromArray(pos, k * 3); warp(P); P.toArray(pos, k * 3); }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(pool.nor.slice(0, n * 4), 4, true));
    g.setAttribute("uv", new THREE.BufferAttribute(pool.uv.slice(0, n * 2), 2));
    g.setAttribute("aTint", new THREE.BufferAttribute(pool.tint.slice(0, n * 4), 4, true));
    g.setAttribute("aSurf", new THREE.BufferAttribute(pool.surf.slice(0, n * 4), 4));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? pool.index.slice(0, i) : new Uint16Array(pool.index.subarray(0, i)), 1));
    g.userData.owned = true;
    return g;
  }
}
