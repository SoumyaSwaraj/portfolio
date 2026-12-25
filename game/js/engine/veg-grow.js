// Grows plant meshes. Pure and deterministic, so the worker at run time and the
// offline impostor bake get the same trees from the same seeds.
//
// Vertex layout: position f32x3, uv f32x2 (tiles for bark, atlas for leaves),
// normal i8x4 (xyz, w = sky visibility), misc u8x4 (0 = leaf or bark layer + 1,
// flutter, phase, shade).
import { rng, noise } from "./world-map.js";
import { SPRAY, BARK, TREES } from "./veg-species.js";

const TAU = Math.PI * 2;
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.sqrt(dot(a, a));
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sphere = rand => { const y = rand() * 2 - 1, a = rand() * TAU, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; };
const perp = d => norm(Math.abs(d[1]) < 0.9 ? cross(d, [0, 1, 0]) : cross(d, [1, 0, 0]));

class Builder {
  constructor() { this.p = []; this.u = []; this.n = []; this.m = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(p, n, u, v, layer, flutter = 0, phase = 0, shade = 128) {
    this.p.push(p[0], p[1], p[2]); this.u.push(u, v);
    this.n.push(n[0], n[1], n[2], 1); this.m.push(layer, flutter, phase, shade);
    return this.count - 1;
  }
  /** Winds each triangle to face the way its first vertex points. */
  tri(a, b, c) {
    const p = this.p, i = a * 3, j = b * 3, k = c * 3, o = a * 4, ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2], vx = p[k] - p[i], vy = p[k + 1] - p[i + 1], vz = p[k + 2] - p[i + 2];
    const s = (uy * vz - uz * vy) * this.n[o] + (uz * vx - ux * vz) * this.n[o + 1] + (ux * vy - uy * vx) * this.n[o + 2];
    if (s < 0) this.i.push(a, c, b); else this.i.push(a, b, c);
  }
  finish(visibility) {
    const count = this.count, normal = new Int8Array(count * 4);
    for (let i = 0; i < count; i++) {
      const o = i * 4, l = Math.hypot(this.n[o], this.n[o + 1], this.n[o + 2]) || 1;
      for (let k = 0; k < 3; k++) normal[o + k] = Math.round(this.n[o + k] / l * 127);
      const ao = visibility ? visibility(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], normal[o] / 127, normal[o + 1] / 127, normal[o + 2] / 127) : this.n[o + 3];
      normal[o + 3] = Math.round(Math.max(0, Math.min(1, ao)) * 127);
    }
    let r = 0, h = 0;
    for (let i = 0; i < count; i++) { r = Math.max(r, Math.hypot(this.p[i * 3], this.p[i * 3 + 2])); h = Math.max(h, this.p[i * 3 + 1]); }
    return { position: new Float32Array(this.p), uv: new Float32Array(this.u), normal, misc: new Uint8Array(this.m),
      index: count < 65536 ? new Uint16Array(this.i) : new Uint32Array(this.i), radius: r, height: h };
  }
}

/** Tube along points {p, r}. Trunks flare into root buttresses where they meet the ground. */
function tube(b, pts, layer, { sides, tile = 1.1, flare = 0, phase = 0, flutter = 0, cap = false, seed = 1, wobble = 0 }) {
  if (pts.length < 2) return;
  let dir = norm(sub(pts[1].p, pts[0].p)), side = perp(dir), v = 0, prev = -1;
  const around = Math.max(1, Math.round(TAU * pts[0].r / tile));
  for (let i = 0; i < pts.length; i++) {
    const next = i < pts.length - 1 ? norm(sub(pts[i + 1].p, pts[i].p)) : dir;
    const mid = norm(add(dir, next));
    side = norm(sub(side, [mid[0] * dot(side, mid), mid[1] * dot(side, mid), mid[2] * dot(side, mid)]));
    const up = cross(mid, side);
    if (i) v += len(sub(pts[i].p, pts[i - 1].p)) * around / (TAU * Math.max(0.02, (pts[i].r + pts[i - 1].r) / 2));
    const ring = b.count;
    for (let s = 0; s <= sides; s++) {
      const a = s / sides * TAU, c = Math.cos(a), t = Math.sin(a);
      const n = add([side[0] * c, side[1] * c, side[2] * c], up, t);
      let r = pts[i].r;
      if (flare) {
        const h = Math.max(0, pts[i].p[1]);
        r *= 1 + flare * Math.exp(-h / 0.32) * (0.75 + 0.55 * Math.sin(a * 5 + seed) * Math.sin(a * 2 + seed * 1.7));
      }
      if (wobble) r *= 1 + wobble * (noise(c * 1.4 + 9 + seed, t * 1.4 + pts[i].p[1] * 1.3 + i * 0.01, 5) - 0.5);
      b.vert(add(pts[i].p, n, r), n, s / sides * around, v, layer, flutter, phase, 128);
    }
    if (prev >= 0) for (let s = 0; s < sides; s++) {
      b.tri(prev + s, ring + s, prev + s + 1); b.tri(prev + s + 1, ring + s, ring + s + 1);
    }
    prev = ring; dir = next;
  }
  if (cap) for (const end of [0, pts.length - 1]) {
    const d = norm(sub(pts[end].p, pts[end ? end - 1 : 1].p)), c = b.vert(pts[end].p, d, 0.5, 0.5, BARK.willow + 1, 0, 0, 175), s0 = b.count, q = perp(d), w = cross(d, q);
    for (let s = 0; s <= sides; s++) {
      const a = s / sides * TAU, k = [Math.cos(a), Math.sin(a)];
      b.vert(add(add(pts[end].p, q, k[0] * pts[end].r), w, k[1] * pts[end].r), d, 0.5 + k[0] * 0.12, 0.5 + k[1] * 0.12, BARK.willow + 1, 0, 0, 160);
      if (s) b.tri(c, s0 + s - 1, s0 + s);
    }
  }
}

/** One textured spray: stem at `p`, growing along `d`, face towards `n`. */
function spray(b, region, p, d, n, w, h, { shade = 128, phase = 0, soft = null, bend = 0, lift = 0 } = {}) {
  const [u0, v0, u1, v1] = region, side = norm(cross(d, n)), face = cross(side, d);
  const rows = bend ? 2 : 1, base = b.count;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, c = add(add(p, d, h * (t - 0.02)), face, -bend * h * t * t + lift);
    for (let s = -1; s <= 1; s += 2) {
      const q = add(c, side, s * w / 2);
      b.vert(q, soft ? soft(q, face) : face, s < 0 ? u0 : u1, v1 + (v0 - v1) * t, 0, 40 + 215 * t, phase, shade);
    }
    if (i) { const k = base + i * 2; b.tri(k - 2, k - 1, k); b.tri(k, k - 1, k + 1); }
  }
}

/** Coarse leaf-density grid, marched towards the sky for baked occlusion. */
class Crown {
  constructor(r, h, n = 14) {
    this.n = n; this.r = r; this.h = h; this.d = new Float32Array(n * n * n);
    this.dirs = [];
    for (let i = 0; i < 13; i++) {
      const y = 1 - (i + 0.5) / 13 * 1.35, a = i * 2.39996, q = Math.sqrt(Math.max(0, 1 - y * y));
      this.dirs.push([Math.cos(a) * q, y, Math.sin(a) * q]);
    }
  }
  at(x, y, z) {
    const n = this.n, i = Math.floor((x / this.r * 0.5 + 0.5) * n), j = Math.floor(y / this.h * n), k = Math.floor((z / this.r * 0.5 + 0.5) * n);
    return i < 0 || j < 0 || k < 0 || i >= n || j >= n || k >= n ? -1 : (k * n + j) * n + i;
  }
  put(p, area) { const i = this.at(...p); if (i >= 0) this.d[i] += area; }
  visibility(strength) {
    const n = this.n, volume = (2 * this.r / n) ** 2 * (this.h / n), step = Math.min(2 * this.r, this.h) / n;
    const k = strength * 0.5 * step / volume;
    return (x, y, z, nx, ny, nz) => {
      let sum = 0, weight = 0;
      for (const d of this.dirs) {
        const w = 0.35 + Math.max(0, d[0] * nx + d[1] * ny + d[2] * nz);
        let depth = 0, px = x + d[0] * step * 0.8, py = y + d[1] * step * 0.8, pz = z + d[2] * step * 0.8;
        for (let s = 0; s < 9; s++) {
          const i = this.at(px, py, pz);
          if (i >= 0) depth += this.d[i]; else if (py > this.h) break;
          px += d[0] * step; py += d[1] * step; pz += d[2] * step;
        }
        sum += w * Math.exp(-depth * k); weight += w;
      }
      return 0.2 + 0.8 * sum / weight;
    };
  }
}

/** Space colonisation: branches race towards free light inside an envelope. */
function colonise(rand, { points, start, reach, kill, step, tropism = 0, jitter = 0.12, limit = 2600 }) {
  const nodes = start.map(s => ({ p: s.p, parent: s.parent, kids: [], dir: s.dir || [0, 1, 0] }));
  nodes.forEach((n, i) => { if (n.parent >= 0) nodes[n.parent].kids.push(i); });
  const near = new Int32Array(points.length).fill(-1), best = new Float32Array(points.length).fill(1e9), alive = new Uint8Array(points.length).fill(1);
  let seen = 0;
  for (let round = 0; round < 140 && nodes.length < limit; round++) {
    for (; seen < nodes.length; seen++) {
      const n = nodes[seen].p;
      for (let i = 0; i < points.length; i++) {
        if (!alive[i]) continue;
        const q = points[i], d = (q[0] - n[0]) ** 2 + (q[1] - n[1]) ** 2 + (q[2] - n[2]) ** 2;
        if (d < best[i]) { best[i] = d; near[i] = seen; }
        if (d < kill * kill) alive[i] = 0;
      }
    }
    const pull = new Map();
    for (let i = 0; i < points.length; i++) {
      if (!alive[i] || best[i] > reach * reach) continue;
      const d = norm(sub(points[i], nodes[near[i]].p)), sum = pull.get(near[i]);
      if (sum) { sum[0] += d[0]; sum[1] += d[1]; sum[2] += d[2]; } else pull.set(near[i], d);
    }
    if (!pull.size) break;
    let grown = 0;
    for (const [id, sum] of pull) {
      if (nodes[id].kids.length > 3) continue;
      let d = add(norm(sum), nodes[id].dir, 0.45);
      d = norm(add(add(d, sphere(rand), jitter), [0, 1, 0], tropism));
      const p = add(nodes[id].p, d, step);
      if (nodes[id].kids.some(k => len(sub(nodes[k].p, p)) < step * 0.35)) continue;
      nodes[id].kids.push(nodes.length);
      nodes.push({ p, parent: id, kids: [], dir: d }); grown++;
    }
    if (!grown) break;
  }
  return nodes;
}

// Thickness by the pipe model, then straighten the zigzag of discrete growth.
function thicken(nodes, trunk, tip = 0.007, e = 2.25) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.w = n.kids.length ? n.kids.reduce((s, k) => s + nodes[k].w, 0) : 1;
    n.depth = n.kids.length ? 1 + Math.max(...n.kids.map(k => nodes[k].depth)) : 0;
  }
  const scale = (trunk - tip) / (nodes[0].w ** (1 / e) - 1 || 1);
  for (const n of nodes) n.r = tip + (n.w ** (1 / e) - 1) * scale;
  for (let pass = 0; pass < 3; pass++) for (const n of nodes) {
    if (n.parent < 0 || !n.kids.length) continue;
    const main = n.kids.reduce((a, k) => nodes[k].w > nodes[a].w ? k : a, n.kids[0]);
    n.p = mix3(n.p, mix3(nodes[n.parent].p, nodes[main].p, 0.5), 0.5);
  }
}

function limbs(b, nodes, layer, { min, detail, tile, flare = 0.7, seed }) {
  const stack = [[0, -1]];
  while (stack.length) {
    const [root, from] = stack.pop();
    const chain = from >= 0 ? [{ p: nodes[from].p, r: Math.min(nodes[root].r * 1.15, nodes[from].r) }] : [];
    let id = root;
    for (;;) {
      const n = nodes[id];
      chain.push({ p: n.p, r: n.r });
      if (!n.kids.length) break;
      const main = n.kids.reduce((a, k) => nodes[k].w > nodes[a].w ? k : a, n.kids[0]);
      for (const k of n.kids) if (k !== main && nodes[k].r >= min) stack.push([k, id]);
      if (nodes[main].r < min) { chain.push({ p: nodes[main].p, r: nodes[main].r * 0.6 }); break; }
      id = main;
    }
    const thick = chain[0].r, kept = [chain[0]];
    for (let i = 1; i < chain.length - 1; i++) {
      const a = kept[kept.length - 1], d1 = norm(sub(chain[i].p, a.p)), d2 = norm(sub(chain[i + 1].p, chain[i].p));
      if (dot(d1, d2) < 1 - 0.02 / detail || a.r - chain[i].r > thick * 0.22 / detail || (from < 0 && chain[i].p[1] < 1.2 && detail >= 1)) kept.push(chain[i]);
    }
    kept.push(chain[chain.length - 1]);
    const sides = Math.max(3, Math.min(12, Math.round((3 + thick * 34) * detail)));
    tube(b, kept, layer, { sides, tile, flare: from < 0 ? flare : 0, phase: Math.floor(Math.abs(chain[0].p[0] * 37 + chain[0].p[2] * 91) % 255), seed, wobble: thick > 0.12 ? 0.22 : 0 });
  }
}

const scatterIn = (rand, count, sample) => { const out = []; for (let i = 0; i < count; i++) out.push(sample(rand)); return out; };
function stem(rand, h, lean, step, bend = 0.06) {
  const out = [{ p: [0, -0.35, 0], parent: -1 }];
  let p = [0, -0.35, 0], d = norm([lean * (rand() - 0.5) * 2, 1, lean * (rand() - 0.5) * 2]);
  while (p[1] < h) {
    d = norm([d[0] + (rand() - 0.5) * bend, d[1] + 0.03, d[2] + (rand() - 0.5) * bend]);
    p = add(p, d, step);
    out.push({ p, parent: out.length - 1, dir: d });
  }
  return out;
}

// Leaf sprays on outer twigs. The far mesh keeps one in `skip`, made larger.
function foliage(b, nodes, rand, crown, o) {
  const { region, size, per, skip, grow, droop = 0, up = 0.35, outer = 5, centre, radii, softness = 0.7, bend = 0, aspect = 1, along = 0.7 } = o;
  const soft = (q, face) => {
    const out = norm([(q[0] - centre[0]) / radii[0] ** 2, (q[1] - centre[1]) / radii[1] ** 2, (q[2] - centre[2]) / radii[2] ** 2]);
    const f = dot(face, out) < 0 ? [-face[0], -face[1], -face[2]] : face;
    return norm(mix3(f, out, softness));
  };
  let k = 0;
  for (const n of nodes) {
    if (n.parent < 0 || n.depth > outer) continue;
    const count = Math.floor(per + rand());
    for (let c = 0; c < count; c++) {
      const s = sphere(rand), roll = sphere(rand), shade = 96 + rand() * 64, phase = rand() * 255, sz = size * (0.72 + rand() * 0.56), at = rand();
      if (k++ % skip) continue;
      const out = norm([n.p[0] - centre[0], (n.p[1] - centre[1]) * 0.6, n.p[2] - centre[2]]);
      let d = norm(add(add(add(n.dir, s, 0.85), out, along), [0, 1, 0], -droop));
      const face = norm(add(add(roll, out, 0.5), [0, 1, 0], up));
      const p = mix3(nodes[n.parent].p, n.p, at), w = sz * grow;
      spray(b, region, p, d, face, w * aspect, w, { shade, phase, soft, bend });
      crown.put(add(p, d, w * 0.5), w * w * aspect * 0.42);
    }
  }
}

const blobs = (rand, list) => { // points inside a union of ellipsoids, denser near their skin
  const total = list.reduce((s, b) => s + b.r[0] * b.r[1] * b.r[2], 0);
  return () => {
    let t = rand() * total, i = 0;
    while (i < list.length - 1 && (t -= list[i].r[0] * list[i].r[1] * list[i].r[2]) > 0) i++;
    const d = sphere(rand), r = (0.25 + 0.75 * rand()) ** 0.45, b = list[i];
    return [b.c[0] + d[0] * r * b.r[0], b.c[1] + d[1] * r * b.r[1], b.c[2] + d[2] * r * b.r[2]];
  };
};
function crownBlobs(rand, h, base, spread, n, low = 0.34, flat = 0.72) {
  const list = [{ c: [0, base + (h - base) * 0.55, 0], r: [spread * 0.62, (h - base) * 0.42, spread * 0.62] }];
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rand() * 0.8, y = base + (h - base) * (low + rand() * (0.92 - low)), k = Math.sin(Math.min(1, (h - y) / (h - base) * 1.25 + 0.12) * Math.PI * 0.5);
    const r = spread * (0.3 + rand() * 0.16);
    list.push({ c: [Math.cos(a) * spread * 0.66 * k, Math.min(y, h - r * flat), Math.sin(a) * spread * 0.66 * k], r: [r, r * flat, r] });
  }
  return list;
}

const PLANTS = {
  oak(rand, t, b, lod) {
    const h = t.h, list = crownBlobs(rand, h, h * 0.2, h * 0.47, 10, 0.16, 0.8);
    const nodes = colonise(rand, { points: scatterIn(rand, 620, blobs(rand, list)), start: stem(rand, h * 0.2, 0.1, 0.32, 0.12), reach: h * 0.42, kill: h * 0.055, step: h * 0.031, tropism: 0.04, jitter: 0.22 });
    thicken(nodes, t.trunk * 1.02);
    limbs(b, nodes, BARK.oak + 1, { min: lod ? 0.05 : 0.02, detail: lod ? 0.5 : 1, tile: 1.3, flare: 0.8, seed: t.seed });
    const crown = new Crown(h * 0.62, h);
    foliage(b, nodes, rand, crown, { region: SPRAY.oak, size: 1.4, per: 2.1, skip: lod ? 3 : 1, grow: lod ? 1.55 : 1, centre: [0, h * 0.5, 0], radii: [h * 0.5, h * 0.42, h * 0.5], outer: 4, bend: lod ? 0 : 0.12 });
    return crown.visibility(0.62);
  },
  linden(rand, t, b, lod) {
    const h = t.h, base = h * 0.22, r = h * 0.3;
    const list = [{ c: [0, base + (h - base) * 0.42, 0], r: [r, (h - base) * 0.4, r] }, { c: [0, base + (h - base) * 0.7, 0], r: [r * 0.74, (h - base) * 0.3, r * 0.74] }];
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + rand(); list.push({ c: [Math.cos(a) * r * 0.7, base + (h - base) * (0.24 + 0.09 * i), Math.sin(a) * r * 0.7], r: [r * 0.45, r * 0.4, r * 0.45] }); }
    const nodes = colonise(rand, { points: scatterIn(rand, 560, blobs(rand, list)), start: stem(rand, h * 0.55, 0.04, 0.3, 0.05), reach: h * 0.3, kill: h * 0.05, step: h * 0.029, tropism: 0.12, jitter: 0.18 });
    thicken(nodes, t.trunk);
    limbs(b, nodes, BARK.willow + 1, { min: lod ? 0.04 : 0.015, detail: lod ? 0.5 : 1, tile: 0.9, flare: 0.5, seed: t.seed });
    const crown = new Crown(r * 1.35, h);
    foliage(b, nodes, rand, crown, { region: SPRAY.ash, size: 1.15, per: 2.1, skip: lod ? 3 : 1, grow: lod ? 1.55 : 1, centre: [0, h * 0.52, 0], radii: [r, h * 0.42, r], outer: 4, bend: lod ? 0 : 0.18, droop: 0.15 });
    return crown.visibility(0.6);
  },
  birch(rand, t, b, lod) {
    const h = t.h, base = h * 0.24, r = h * 0.2, list = [];
    for (let i = 0; i < 9; i++) { const k = i / 8, a = i * 2.4 + rand(), y = base + (h - base) * (0.1 + 0.82 * k), w = r * (1.02 - 0.72 * k * k); list.push({ c: [Math.cos(a) * w * 0.5, y, Math.sin(a) * w * 0.5], r: [w * 0.62, h * 0.085, w * 0.62] }); }
    const nodes = colonise(rand, { points: scatterIn(rand, 430, blobs(rand, list)), start: stem(rand, h * 0.86, 0.09, 0.3, 0.07), reach: h * 0.2, kill: h * 0.04, step: h * 0.026, tropism: 0.1, jitter: 0.2 });
    thicken(nodes, t.trunk, 0.005, 1.9);
    limbs(b, nodes, BARK.birch + 1, { min: lod ? 0.03 : 0.012, detail: lod ? 0.55 : 1, tile: 1.05, flare: 0.35, seed: t.seed });
    const crown = new Crown(r * 1.5, h);
    foliage(b, nodes, rand, crown, { region: SPRAY.birch, size: 1.05, per: 1.7, skip: lod ? 3 : 1, grow: lod ? 1.5 : 1, centre: [0, h * 0.5, 0], radii: [r, h * 0.45, r], outer: 5, droop: 0.95, up: 0.05, along: 0.35, bend: lod ? 0 : 0.1 });
    return crown.visibility(0.5);
  },
  stonepine(rand, t, b, lod) {
    const h = t.h, y = h * 0.84, spread = h * 0.43, list = [];
    for (let i = 0; i < 13; i++) { const a = i * 2.39996 + rand() * 0.6, q = Math.sqrt((i + 0.4) / 13), r = spread * (0.27 + rand() * 0.1); list.push({ c: [Math.cos(a) * spread * 0.82 * q, y + h * 0.1 * (1 - q * q) + (rand() - 0.5) * h * 0.04, Math.sin(a) * spread * 0.82 * q], r: [r, r * 0.62, r] }); }
    const nodes = colonise(rand, { points: scatterIn(rand, 520, blobs(rand, list)), start: stem(rand, h * 0.5, 0.26, 0.34, 0.14), reach: h * 0.5, kill: h * 0.045, step: h * 0.03, tropism: 0.05, jitter: 0.16 });
    thicken(nodes, t.trunk);
    limbs(b, nodes, BARK.pine + 1, { min: lod ? 0.05 : 0.018, detail: lod ? 0.55 : 1, tile: 1.9, flare: 0.35, seed: t.seed });
    const crown = new Crown(spread * 1.15, h * 1.04);
    foliage(b, nodes, rand, crown, { region: SPRAY.stonepine, size: 1.0, per: 3.1, skip: lod ? 3 : 1, grow: lod ? 1.55 : 1, centre: [0, h * 0.72, 0], radii: [spread, h * 0.19, spread], outer: 3, up: 0.2, droop: -0.55, along: 0.35, softness: 0.62 });
    return crown.visibility(0.75);
  },
  acacia(rand, t, b, lod) {
    const h = t.h, spread = h * 0.62, list = [];
    for (let i = 0; i < 11; i++) { const a = i * 2.39996 + rand(), q = Math.sqrt((i + 0.4) / 11), r = spread * (0.24 + rand() * 0.12); list.push({ c: [Math.cos(a) * spread * 0.86 * q, h * (0.9 - 0.1 * q * q + (rand() - 0.5) * 0.09), Math.sin(a) * spread * 0.86 * q], r: [r, r * 0.24, r] }); }
    const nodes = colonise(rand, { points: scatterIn(rand, 420, blobs(rand, list)), start: stem(rand, h * 0.24, 0.3, 0.22, 0.25), reach: h * 0.8, kill: h * 0.06, step: h * 0.036, tropism: 0, jitter: 0.26 });
    thicken(nodes, t.trunk);
    limbs(b, nodes, BARK.willow + 1, { min: lod ? 0.03 : 0.012, detail: lod ? 0.55 : 1, tile: 0.9, flare: 0.5, seed: t.seed });
    const crown = new Crown(spread * 1.15, h * 1.05);
    foliage(b, nodes, rand, crown, { region: SPRAY.ash, size: 0.72, per: 3.4, skip: lod ? 3 : 1, grow: lod ? 1.5 : 1, centre: [0, h * 0.66, 0], radii: [spread, h * 0.3, spread], outer: 3, up: 0.9, along: 0.7, softness: 0.55 });
    return crown.visibility(0.55);
  },
  snag(rand, t, b, lod) {
    const h = t.h, list = crownBlobs(rand, h, h * 0.35, h * 0.36, 5, 0.15);
    const nodes = colonise(rand, { points: scatterIn(rand, 210, blobs(rand, list)), start: stem(rand, h * 0.72, 0.16, 0.32, 0.1), reach: h * 0.4, kill: h * 0.06, step: h * 0.034, tropism: 0.05, jitter: 0.42 });
    thicken(nodes, t.trunk, 0.012, 2.3);
    limbs(b, nodes, BARK.willow + 1, { min: lod ? 0.03 : 0.012, detail: lod ? 0.6 : 1.1, tile: 1, flare: 0.8, seed: t.seed });
    return () => 0.92;
  },
  spruce(rand, t, b, lod) {
    const h = t.h, trunk = [], r = h * 0.2;
    for (let y = -0.3; y < h; y += h / 14) trunk.push({ p: [Math.sin(y * 0.4) * 0.05, y, Math.cos(y * 0.33) * 0.05], r: t.trunk * (1 - Math.max(0, y) / h) ** 0.85 + 0.012 });
    tube(b, trunk, BARK.pine + 1, { sides: lod ? 6 : 10, tile: 1.6, flare: 0.5, seed: t.seed, wobble: 0.1 });
    const crown = new Crown(r * 1.35, h * 1.03), axis = [0, 0, 0];
    const soft = (q, face) => norm(mix3(face[1] < 0 ? [-face[0], -face[1], -face[2]] : face, norm([q[0] - axis[0], r * 0.55, q[2] - axis[2]]), 0.6));
    let y = h * 0.055, spin = 0;
    while (y < h * 0.985) {
      const k = y / h, L = r * (1 - k) ** 0.78 * (k < 0.12 ? 0.6 + k * 3.3 : 1) + 0.16, n = Math.max(3, Math.round((lod ? 5 : 6.4) * (1 - k * 0.45)));
      spin += 0.9;
      for (let i = 0; i < n; i++) {
        const a = spin + i / n * TAU + (rand() - 0.5) * 0.55, l = L * (0.72 + rand() * 0.42), lift = 0.42 * k - 0.1 - 0.16 * (1 - k), yy = y + (rand() - 0.5) * h * 0.03;
        const side = [Math.cos(a), 0, Math.sin(a)];
        // A bough sags from the trunk and its tip turns up again.
        const at = s => [side[0] * l * s, yy + l * (lift * s - 0.34 * s * (1 - k) + 0.24 * s * s * s), side[2] * l * s];
        if (!lod && k < 0.8 && i % 2 === 0) tube(b, [0, 0.4, 0.8].map(s => ({ p: at(s), r: 0.03 * (1 - s) * (1 - k) + 0.007 })), BARK.pine + 1, { sides: 3, tile: 0.5 });
        const parts = Math.max(1, Math.round(l / (lod ? 1.7 : 0.85)));
        for (let c = 0; c < parts; c++) {
          const s0 = c / parts * 0.86, p = at(s0), d = norm(sub(at(Math.min(1.05, s0 + 0.3)), p)), sz = Math.max(l * (parts > 1 ? 0.62 : 1.02) * (1 - s0 * 0.25), 0.5);
          const shade = 100 + rand() * 56, phase = rand() * 255, tilt = (rand() - 0.5) * 0.7, fan = c % 2 ? 0.5 : -0.5;
          for (const f of lod || c ? [parts > 1 ? fan * 0.7 : 0] : [-0.42, 0.42]) {
            const dd = norm(add(d, [-side[2], 0, side[0]], f)), up = norm(add([0, 1, 0], [-side[2], 0, side[0]], tilt));
            spray(b, SPRAY.spruce, p, dd, up, sz * (lod ? 1.15 : 0.92), sz * 1.05, { shade, phase, soft, bend: 0.12 });
            crown.put(add(p, dd, sz * 0.5), sz * sz * 0.4);
          }
          const hang = norm(add(add(d, [0, -1, 0], 0.55 + rand() * 0.5), sphere(rand), 0.25)), hs = sz * (0.62 + rand() * 0.25);
          spray(b, SPRAY.spruce, add(p, d, sz * 0.12), hang, norm(add([-side[2], 0, side[0]], sphere(rand), 0.35)), hs * 1.05, hs, { shade: shade * 0.86, phase, soft });
        }
      }
      y += h * (lod ? 0.044 : 0.033) * (1 - k * 0.4);
    }
    for (let i = 0; i < 3; i++) spray(b, SPRAY.spruce, [0, h * 0.94, 0], [0, 1, 0], [Math.cos(i * 1.05), 0, Math.sin(i * 1.05)], h * 0.05, h * 0.08, { soft, shade: 140 });
    return crown.visibility(0.5);
  },
  cypress(rand, t, b, lod) {
    const h = t.h, r = h * 0.066;
    tube(b, [-0.3, 0.3, 0.9, h * 0.3].map((y, i) => ({ p: [0, y, 0], r: t.trunk * (1 - i * 0.16) })), BARK.willow + 1, { sides: lod ? 5 : 9, tile: 0.8, flare: 0.5, seed: 3 });
    const crown = new Crown(r * 1.5, h * 1.04);
    const soft = (q, face) => norm(mix3(dot(face, [q[0], 0, q[2]]) < 0 ? [-face[0], -face[1], -face[2]] : face, norm([q[0], r * 0.25, q[2]]), 0.68));
    const count = lod ? 210 : 640;
    for (let i = 0; i < count; i++) {
      const k = (i + rand()) / count, a = i * 2.39996 + rand(), y = h * (0.05 + 0.9 * k);
      const w = r * Math.min(1, (k * 5 + 0.42)) * (1 - k ** 2.6) ** 0.7 * (0.82 + 0.3 * noise(Math.cos(a) * 2 + 7, y * 0.9 + Math.sin(a) * 2, 9)) + 0.06;
      const s = (lod ? 1.72 : 1) * (0.56 + rand() * 0.3) * (1 - k * 0.45), rr = w * (0.45 + 0.4 * rand());
      const p = [Math.cos(a) * rr, y - s * 0.35, Math.sin(a) * rr], d = norm([Math.cos(a) * 0.24, 1, Math.sin(a) * 0.24]);
      const n = norm(add([Math.cos(a), 0.1, Math.sin(a)], sphere(rand), 0.75));
      spray(b, SPRAY.cypress, p, d, n, s * 0.62, s, { shade: 96 + rand() * 64, phase: rand() * 255, soft });
      crown.put(add(p, d, s / 2), s * s * 0.3);
    }
    return crown.visibility(0.6);
  },
  palm(rand, t, b, lod) {
    const h = t.h, lean = 0.12 + rand() * 0.16, a0 = rand() * TAU, pts = [];
    for (let i = 0; i <= (lod ? 6 : 12); i++) {
      const k = i / (lod ? 6 : 12), x = lean * h * (1 - (1 - k) ** 1.8) * 0.8;
      pts.push({ p: [Math.cos(a0) * x, -0.3 + (h * 0.8 + 0.3) * k, Math.sin(a0) * x], r: t.trunk * (1.12 - 0.42 * k + 0.45 * Math.exp(-k * 14)) });
    }
    tube(b, pts, BARK.palm + 1, { sides: lod ? 6 : 10, tile: 1.05, seed: 2, wobble: 0.08 });
    const top = pts[pts.length - 1].p, R = 1.3 + h * 0.27, crown = new Crown(R * 1.2, h * 1.2), n = lod ? 19 : 27;
    const segs = lod ? 4 : 7, [u0, v0, u1, v1] = SPRAY.palm;
    for (let i = 0; i < n; i++) {
      const k = i / n, a = i * 2.39996, dry = k > 0.88;
      const rise = dry ? -0.85 : 1.25 - k * 1.55, l = R * (0.86 + rand() * 0.26) * (k < 0.12 ? 0.7 : 1), sag = dry ? 0.5 : 0.75 + 0.45 * rand(), twist = (rand() - 0.5) * 0.7;
      let p = add(top, [Math.cos(a) * 0.1, 0.1 - k * 0.22, Math.sin(a) * 0.1]), pitch = rise;
      const base = b.count, shade = dry ? 20 : 110 + rand() * 40, phase = rand() * 255, w = R * 0.235;
      for (let s = 0; s <= segs; s++) {
        const q = s / segs, d = [Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch)];
        let side = [-Math.sin(a), 0, Math.cos(a)];
        const up = cross(side, d), roll = twist * q;
        side = norm(add([side[0] * Math.cos(roll), side[1] * Math.cos(roll), side[2] * Math.cos(roll)], up, Math.sin(roll)));
        const n2 = norm(cross(side, d)), v = v1 + (v0 - v1) * q, flutter = 30 + 225 * q;
        const nn = norm(add(n2, [0, 1, 0], 0.4));
        for (const e of [-1, 0, 1]) b.vert(add(add(p, side, e * w), n2, e ? -w * 0.34 : 0), norm(add(nn, side, e * 0.45)), u0 + (u1 - u0) * (0.5 + e * 0.5), v, 0, flutter, phase, shade);
        if (s) for (const e of [0, 1]) { const c = base + s * 3 + e; b.tri(c - 3, c - 2, c); b.tri(c, c - 2, c + 1); }
        p = add(p, d, l / segs); pitch -= sag * (0.35 + q) * 1.55 / segs;
        crown.put(p, w * l / segs * 0.7);
      }
    }
    if (!lod) for (let i = 0; i < 7; i++) { // coconuts
      const a = i * 0.9, c = add(top, [Math.cos(a) * 0.24, -0.18 - (i % 2) * 0.12, Math.sin(a) * 0.24]);
      tube(b, [[-0.13, 0.03], [-0.08, 0.1], [0, 0.125], [0.08, 0.1], [0.13, 0.03]].map(([y, r]) => ({ p: add(c, [0, y, 0]), r })), BARK.palm + 1, { sides: 7, tile: 0.5 });
    }
    return crown.visibility(0.42);
  },
  bush(rand, t, b, lod) { return shrub(rand, b, t.h, t.h * 0.62, SPRAY.shrub, lod ? 60 : 230, lod ? 1.6 : 1, 0.46); },
};

function shrub(rand, b, h, r, region, count, grow, sprayH = 0.62) {
  const crown = new Crown(r * 1.4, h * 1.1), centre = [0, h * 0.3, 0];
  const soft = (q, face) => norm(mix3(face, norm([q[0] / r, (q[1] - centre[1]) / h * 1.3, q[2] / r]), 0.72));
  for (let i = 0; i < count; i++) {
    const s = sphere(rand); s[1] = Math.abs(s[1]) * 1.1 - 0.12;
    const lump = 0.72 + 0.5 * noise(s[0] * 2.1 + 5, s[2] * 2.1 + s[1] * 1.7 + 5, 13), q = (0.45 + 0.4 * rand()) * lump;
    const p = [s[0] * r * q, Math.max(0.02, h * 0.18 + s[1] * h * 0.72 * q), s[2] * r * q], d = norm(add(add(s, sphere(rand), 0.4), [0, 1, 0], 0.45));
    const z = sprayH * grow * (0.75 + rand() * 0.5);
    spray(b, region, p, d, norm(add(sphere(rand), s, 0.7)), z, z, { soft, shade: 96 + rand() * 64, phase: rand() * 255 });
    crown.put(add(p, d, z / 2), z * z * 0.45);
  }
  return crown.visibility(0.55);
}

/** Mesh for an entry of TREES. lod 0 is the close mesh, 1 the reduced one. */
export function growTree(index, lod) {
  const t = TREES[index], b = new Builder();
  return b.finish(PLANTS[t.kind](rng(t.seed * 7919), t, b, lod));
}

// ---- Ground props -------------------------------------------------------
const FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].map(([ax, s]) => ({ ax, s }));
function boulder(b, seed, size, squash, cuts, n, at = [0, 0, 0]) {
  const rand = rng(seed), planes = [];
  for (let i = 0; i < cuts; i++) { const d = sphere(rand); d[1] = Math.abs(d[1]) * 0.8; planes.push({ d: norm(d), k: 0.55 + rand() * 0.3 }); }
  const shape = d => {
    let r = 1;
    for (const p of planes) { const c = dot(d, p.d); if (c > 0.05) r = Math.min(r, p.k / c); } // flat fracture faces
    const q = noise(d[0] * 1.7 + 8 + seed, d[2] * 1.7 + d[1] * 2.3 + 8, 3) - 0.5, f = noise(d[0] * 6 + 20, d[2] * 6 + d[1] * 7 + 20 + seed, 4) - 0.5;
    r *= 1 + q * 0.42 + f * 0.1;
    return [at[0] + d[0] * r * size, at[1] + d[1] * r * size * squash, at[2] + d[2] * r * size];
  };
  for (const f of FACES) { // cube sphere
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const q = [0, 0, 0]; q[f.ax] = f.s; q[(f.ax + 1) % 3] = Math.tan((i / n * 2 - 1) * Math.PI / 4) * f.s; q[(f.ax + 2) % 3] = Math.tan((j / n * 2 - 1) * Math.PI / 4);
      const d = norm(q), t1 = perp(d), t2 = cross(d, t1), e = 0.06, p = shape(d);
      const g = norm(cross(sub(shape(norm(add(d, t1, e))), shape(norm(add(d, t1, -e)))), sub(shape(norm(add(d, t2, e))), shape(norm(add(d, t2, -e))))));
      const o = dot(g, d) < 0 ? [-g[0], -g[1], -g[2]] : g, id = b.vert(p, o, p[0] - at[0], p[2] - at[2], BARK.rock + 1, 0, 0, 128);
      b.n[id * 4 + 3] = 0.42 + 0.58 * Math.min(1, Math.max(0, (p[1] - at[1]) / (size * squash) + 0.45));
      if (i && j) { const l = id - n - 1; b.tri(l - 1, l, id); b.tri(l - 1, id, id - 1); }
    }
  }
}
const PROP = {
  fern(b, lod) {
    const rand = rng(77), n = lod ? 7 : 11, segs = lod ? 2 : 4, [u0, v0, u1, v1] = SPRAY.fern;
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996, l = 0.62 + rand() * 0.3; let p = [Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03], pitch = 1.15 - (i / n) * 0.45;
      const base = b.count, shade = 105 + rand() * 50, phase = rand() * 255, side = [-Math.sin(a), 0, Math.cos(a)];
      for (let s = 0; s <= segs; s++) {
        const q = s / segs, d = [Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch)], up = cross(side, d);
        for (const e of [-1, 1]) {
          const id = b.vert(add(p, side, e * l * 0.27), norm(add(up[1] < 0 ? [-up[0], -up[1], -up[2]] : up, [Math.cos(a) * 0.5, 0.9, Math.sin(a) * 0.5])), e < 0 ? u0 : u1, v1 + (v0 - v1) * q, 0, 40 + q * 180, phase, shade);
          b.n[id * 4 + 3] = 0.35 + 0.65 * q;
        }
        if (s) { const k = base + s * 2; b.tri(k - 2, k - 1, k); b.tri(k, k - 1, k + 1); }
        p = add(p, d, l / segs); pitch -= 1.75 / segs * (0.5 + q);
      }
    }
  },
  // A clipped two-metre run, repeated along garden edges.
  hedge(b, lod) {
    const rand = rng(91), L = 2.05, H = 1.05, W = 0.62, count = lod ? 90 : 300, g = lod ? 1.6 : 1;
    // A dark leafy core closes the gaps between the outer sprays.
    const [u0, v0, u1, v1] = SPRAY.shrub, us = u => u0 + (u1 - u0) * (0.42 + 0.16 * u), vs = v => v1 + (v0 - v1) * (0.12 + 0.16 * v), x = L / 2 - 0.03, y = H - 0.13, z = W / 2 - 0.12;
    for (const [n, a, c, d, e] of [[[0, 0, 1], [-x, 0, z], [x, 0, z], [-x, y, z], [x, y, z]], [[0, 0, -1], [x, 0, -z], [-x, 0, -z], [x, y, -z], [-x, y, -z]], [[0, 1, 0], [-x, y, z], [x, y, z], [-x, y, -z], [x, y, -z]], [[1, 0, 0], [x, 0, z], [x, 0, -z], [x, y, z], [x, y, -z]], [[-1, 0, 0], [-x, 0, -z], [-x, 0, z], [-x, y, -z], [-x, y, z]]]) {
      const k = b.count; [a, c, d, e].forEach((p, i) => { b.vert(p, n, us(i % 2), vs(i >> 1), 0, 0, 0, 60); }); b.tri(k, k + 1, k + 2); b.tri(k + 2, k + 1, k + 3);
    }
    for (let i = 0; i < count; i++) {
      const top = rand() < 0.34, s = rand() < 0.5 ? -1 : 1, x = (rand() - 0.5) * L;
      const p = top ? [x, H - 0.14, (rand() - 0.5) * W * 0.9] : [x, 0.03 + rand() * (H - 0.16), s * (W / 2 - 0.1)];
      const n = top ? [0, 1, 0] : [0, 0.12, s], d = norm(add(add(n, sphere(rand), 0.9), [0, 1, 0], 0.35)), z = 0.32 * g * (0.8 + rand() * 0.4);
      const soft = (q, f) => norm(mix3(dot(f, n) < 0 ? [-f[0], -f[1], -f[2]] : f, n, 0.72));
      const base = b.count; spray(b, SPRAY.shrub, p, d, norm(add(n, sphere(rand), 0.7)), z, z, { soft, shade: 90 + rand() * 60, phase: rand() * 255 });
      for (let k = base; k < b.count; k++) { b.n[k * 4 + 3] = 0.3 + 0.7 * Math.min(1, Math.max(0, b.p[k * 3 + 1] / H)) ** 0.8; b.m[k * 4 + 1] *= 0.25; }
    }
  },
  "boulder-a"(b, lod) { boulder(b, 5, 1, 0.78, 7, lod ? 4 : 11); },
  "boulder-b"(b, lod) { boulder(b, 23, 1, 0.62, 9, lod ? 4 : 11); },
  slab(b, lod) { boulder(b, 42, 1, 0.34, 6, lod ? 4 : 10); },
  rocks(b, lod) {
    const rand = rng(15);
    for (let i = 0; i < (lod ? 6 : 13); i++) { const a = rand() * TAU, r = Math.sqrt(rand()) * 0.95, s = 0.05 + 0.2 * rand() ** 2.2; boulder(b, 60 + i, s, 0.62, 4, lod ? 1 : s > 0.13 ? 4 : 2, [Math.cos(a) * r, s * 0.12, Math.sin(a) * r]); }
  },
  log(b, lod) {
    const pts = [];
    for (let i = 0; i <= 8; i++) pts.push({ p: [Math.sin(i * 0.7) * 0.05, 0.2 + Math.sin(i * 0.5) * 0.03, (i / 8 - 0.5) * 4.2], r: 0.26 - i * 0.009 });
    tube(b, pts, BARK.oak + 1, { sides: lod ? 6 : 12, tile: 0.9, cap: true, wobble: 0.35, seed: 4 });
    for (const [z, a, l] of [[-0.7, 0.6, 0.7], [0.9, 2.4, 0.45], [1.6, 1.3, 0.9]]) {
      const d = [Math.cos(a), Math.sin(a) * 0.8 + 0.2, 0.35], p = [0, 0.2, z];
      tube(b, [0, 0.5, 1].map(k => ({ p: add(p, d, 0.1 + l * k), r: 0.075 * (1 - k * 0.55) })), BARK.oak + 1, { sides: lod ? 3 : 6, tile: 0.6, cap: !lod });
    }
  },
  stump(b, lod) {
    tube(b, [[-0.2, 0.34], [0, 0.32], [0.12, 0.29], [0.3, 0.27], [0.52, 0.265]].map(([y, r]) => ({ p: [y * 0.05, y, 0], r })), BARK.oak + 1, { sides: lod ? 7 : 14, tile: 1, flare: 0.9, cap: true, seed: 8, wobble: 0.25 });
  },
  driftwood(b, lod) {
    const rand = rng(33);
    const limb = (p, d, l, r, depth) => {
      const pts = []; let q = p;
      for (let i = 0; i <= 6; i++) { pts.push({ p: q, r: r * (1 - i / 6 * 0.8) }); d = norm([d[0] + (rand() - 0.5) * 0.45, d[1] * 0.8 + (rand() - 0.5) * 0.22 + (q[1] < 0.1 ? 0.12 : -0.03), d[2] + (rand() - 0.5) * 0.45]); q = add(q, d, l / 6); }
      tube(b, pts, BARK.willow + 1, { sides: lod ? 4 : Math.max(5, Math.round(r * 90)), tile: 0.7, wobble: 0.5, seed: depth * 7 + 1, cap: !lod && depth === 0 });
      if (depth < (lod ? 1 : 2)) for (let k = 0; k < 3; k++) { const s = pts[1 + k * 2 % 5]; limb(s.p, norm(add(d, sphere(rand), 0.95)), l * (0.32 + rand() * 0.25), s.r * 0.6, depth + 1); }
    };
    limb([0, 0.08, -1.1], [0.15, 0.05, 1], 2.5, 0.13, 0);
    for (let i = 2; i < b.m.length; i++) if (i % 4 === 3) b.m[i] = 200;
  },
};
// Ribs and torn planking of a small fishing boat, half swallowed by the sand.
PROP.wreck = (b, lod) => {
  const rand = rng(12), L = 3.1, layer = BARK.willow + 1, n = lod ? 7 : 13;
  const hull = (t, a) => { const w = 1.15 * (1 - Math.abs(t) ** 2.6), s = Math.sin(a), sheer = 0.35 * t * t; return [w * Math.sign(s) * Math.abs(s) ** 0.75, 0.05 + sheer + (1 - Math.cos(a)) * 0.82 - 0.35 + 0.1 * t, t * L]; };
  const flat = (p, q, r, w, th) => { // a plank as a thin box along p..q with its broad side towards r
    const d = norm(sub(q, p)), s = norm(cross(d, r)), f = norm(cross(s, d));
    for (const [n1, u, hu, hn] of [[f, s, w, th], [[-f[0], -f[1], -f[2]], s, w, th], [s, f, th, w], [[-s[0], -s[1], -s[2]], f, th, w]]) {
      const k = b.count, l = len(sub(q, p));
      for (const [e, g] of [[0, -1], [0, 1], [1, -1], [1, 1]]) b.vert(add(add(e ? q : p, u, g * hu), n1, hn), n1, (g * hu) * 1.2 + rand() * 0.02, e * l * 0.6, layer, 0, 0, 120 + rand() * 60);
      b.tri(k, k + 1, k + 2); b.tri(k + 2, k + 1, k + 3);
    }
  };
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) * 2 - 1) * 0.94;
    for (const s of [-1, 1]) { const top = (0.55 + rand() * 0.95) * (s > 0 ? 1 : 0.72), pts = []; for (let k = 0; k <= 5; k++) pts.push({ p: hull(t, s * top * k / 5), r: 0.045 * (1 - k * 0.07) }); tube(b, pts, layer, { sides: lod ? 3 : 5, tile: 0.5, wobble: 0.4, seed: i }); }
  }
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const a = s * (0.2 + k * 0.2); for (let j = 0; j < 8; j++) { if (rand() < 0.22 + k * 0.09) continue; const t0 = j / 4 - 1, p = hull(t0 * 0.97, a), q = hull((t0 + 0.25) * 0.97, a); flat(p, q, [p[0], 0.4, 0], 0.095, 0.014); } }
  tube(b, [-1.04, -0.6, 0, 0.6, 1.02].map(t => ({ p: [0, -0.33 + 0.4 * t * t + 0.1 * t, t * L], r: 0.07 })), layer, { sides: 5, tile: 0.5 });
  tube(b, [0, 0.4, 0.8, 1.25].map(k => ({ p: [0.02, 0.1 + k, L * 1.02 + k * 0.22], r: 0.075 - k * 0.015 })), layer, { sides: 5, tile: 0.5, cap: true });
};
// Surface roots creeping out from a bank and diving back into the soil.
PROP.roots = (b, lod) => {
  const rand = rng(27);
  for (let i = 0; i < (lod ? 6 : 10); i++) {
    let a = (i / 10 - 0.5) * 2.6 + rand() * 0.3, x = 0, z = 0; const pts = [], l = 1.1 + rand() * 1.5, r = 0.035 + rand() * 0.06, n = lod ? 5 : 9;
    for (let k = 0; k <= n; k++) { const t = k / n; pts.push({ p: [x, 0.5 * (1 - t) ** 3 + 0.05 * Math.sin(t * 9 + i) - 0.1 * t * t, z], r: r * (1 - t * 0.8) }); a += (rand() - 0.5) * 0.75; x += Math.sin(a) * l / n; z += Math.cos(a) * l / n; }
    tube(b, pts, BARK.oak + 1, { sides: lod ? 3 : 6, tile: 0.4, wobble: 0.5, seed: i });
  }
};
PROP.cairn = (b, lod) => {
  const rand = rng(6); let y = 0;
  for (let i = 0; i < 9; i++) { const s = 0.62 * (1 - i * 0.085); boulder(b, 300 + i, s, 0.32, 5, lod ? 3 : 7, [(rand() - 0.5) * 0.12, y + s * 0.2, (rand() - 0.5) * 0.12]); y += s * 0.5; }
};
export function growProp(id, lod) {
  const b = new Builder();
  PROP[id](b, lod);
  return b.finish();
}
