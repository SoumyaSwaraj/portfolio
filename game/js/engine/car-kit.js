// Hard-surface modelling kit. Vehicles are described as smooth parametric
// surfaces that are trimmed exactly along window, arch and lamp outlines, then
// packed into one lean vertex format so a whole machine is a single draw.
import * as THREE from "three";

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Smooth 1D profile through [x, y] keys. Monotone cubic, then blurred over `blur` units so curvature is continuous. */
export function curve(keys, blur = 0) {
  const n = keys.length, N = 256, x0 = keys[0][0], x1 = keys[n - 1][0], span = x1 - x0 || 1;
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0] || 1e-6));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] || 0 : i === n - 1 ? d[n - 2] || 0 : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  let table = new Float32Array(N + 1);
  for (let k = 0, i = 0; k <= N; k++) {
    const x = x0 + span * k / N;
    while (i < n - 2 && x > keys[i + 1][0]) i++;
    if (n === 1) { table[k] = keys[0][1]; continue; }
    const h = keys[i + 1][0] - keys[i][0] || 1e-6, t = clamp((x - keys[i][0]) / h), t2 = t * t, t3 = t2 * t;
    table[k] = (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
  }
  const r = Math.round(blur / span * N / 3);
  for (let pass = 0; pass < 3 && r > 0; pass++) {
    const next = new Float32Array(N + 1);
    for (let k = 0; k <= N; k++) {
      // Shrink the window at the ends so the end points stay where they were put.
      const w = Math.min(r, k, N - k);
      let s = 0;
      for (let j = -w; j <= w; j++) s += table[k + j];
      next[k] = s / (2 * w + 1);
    }
    table = next;
  }
  return x => {
    const f = clamp((x - x0) / span) * N, i = Math.min(N - 1, f | 0), t = f - i;
    const a = table[Math.max(0, i - 1)], b = table[i], c = table[i + 1], e = table[Math.min(N, i + 2)];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - e + t * (3 * (b - c) + e - a)));
  };
}

/** Signed distance to a polygon with rounded corners, positive inside. */
export function polygon(points, round = 0) {
  const n = points.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = points[i], b = points[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const p = area > 0 ? points : points.slice().reverse();
  // Inset by the radius, then grow back: corners become arcs.
  const inner = round ? p.map((q, i) => {
    const a = p[(i + n - 1) % n], c = p[(i + 1) % n];
    const l1 = Math.hypot(q[0] - a[0], q[1] - a[1]), l2 = Math.hypot(c[0] - q[0], c[1] - q[1]);
    const n1 = [-(q[1] - a[1]) / l1, (q[0] - a[0]) / l1], n2 = [-(c[1] - q[1]) / l2, (c[0] - q[0]) / l2];
    const k = round / Math.max(0.55, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [q[0] + (n1[0] + n2[0]) * k, q[1] + (n1[1] + n2[1]) * k];
  }) : p;
  return (x, y) => {
    let best = Infinity, inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [ax, ay] = inner[j], [bx, by] = inner[i], dx = bx - ax, dy = by - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1e-9));
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
      if ((ay > y) !== (by > y) && x < ax + (y - ay) / (by - ay) * dx) inside = !inside;
    }
    return (inside ? best : -best) + round;
  };
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tmpA = V(), tmpB = V(), tmpC = V(), nA = V(), nB = V();
const tint = new THREE.Color();
const linear = c => (Array.isArray(c) ? c : tint.set(c).toArray());

export class Kit {
  constructor(q = 1) {
    this.q = q;
    this.pos = []; this.nrm = []; this.col = []; this.surf = []; this.anim = []; this.idx = [];
    this.m = new THREE.Matrix4(); this.nm = new THREE.Matrix3(); this.stack = [];
    this.spin = null;
    this.use({ c: 0x808080 });
  }
  /** Surface properties for everything that follows. c colour, r roughness, m metalness, p paint (1 body panel, 0.5 painted part), l light channel. */
  use({ c = 0x808080, r = 0.5, m = 0, p = 0, l = 0, ao = 1 }) {
    this.mat = { c: linear(c), r, m, p, l, ao };
    return this;
  }
  seg(n, min = 3) { return Math.max(min, Math.round(n * Math.sqrt(this.q))); }
  at(x, y, z, fn, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    const old = this.m;
    this.m = old.clone().multiply(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), V(sx, sy, sz)));
    this.nm.getNormalMatrix(this.m);
    fn(this);
    this.m = old;
    this.nm.getNormalMatrix(old);
    return this;
  }
  mirror(fn) {
    const v0 = this.pos.length / 3, i0 = this.idx.length;
    fn(this);
    const v1 = this.pos.length / 3, i1 = this.idx.length, d = v1 - v0;
    for (let i = v0; i < v1; i++) {
      this.pos.push(-this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      this.nrm.push(-this.nrm[i * 3], this.nrm[i * 3 + 1], this.nrm[i * 3 + 2]);
      for (let j = 0; j < 4; j++) { this.col.push(this.col[i * 4 + j]); this.surf.push(this.surf[i * 4 + j]); }
      this.anim.push(-this.anim[i * 4], this.anim[i * 4 + 1], this.anim[i * 4 + 2], this.anim[i * 4 + 3]);
    }
    for (let i = i0; i < i1; i += 3) this.idx.push(this.idx[i] + d, this.idx[i + 2] + d, this.idx[i + 1] + d);
    return this;
  }
  /** Vertices inside fn turn about (x, y, z). rate > 0: rad/s about +y. rate < 0: leg swing about x. Used by the swarm shader. */
  spinning(x, y, z, rate, fn) {
    const old = this.spin;
    tmpA.set(x, y, z).applyMatrix4(this.m);
    this.spin = [tmpA.x, tmpA.y, tmpA.z, rate];
    fn(this);
    this.spin = old;
    return this;
  }
  vert(x, y, z, nx, ny, nz) {
    const e = this.m.elements, n = this.nm.elements;
    this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    const ax = n[0] * nx + n[3] * ny + n[6] * nz, ay = n[1] * nx + n[4] * ny + n[7] * nz, az = n[2] * nx + n[5] * ny + n[8] * nz;
    const l = 1 / (Math.hypot(ax, ay, az) || 1), t = this.mat;
    this.nrm.push(ax * l, ay * l, az * l);
    this.col.push(t.c[0], t.c[1], t.c[2], t.ao);
    this.surf.push(t.r, t.m, t.p, t.l / 15);
    if (this.spin) this.anim.push(...this.spin); else this.anim.push(0, 0, 0, 0);
    return this.pos.length / 3 - 1;
  }
  // Winding follows the vertex normals, so no caller has to think about it.
  tri(a, b, c) {
    if (a === b || b === c || a === c) return;
    const p = this.pos, n = this.nrm;
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    if (x * x + y * y + z * z < 1e-16) return;
    const s = x * (n[a * 3] + n[b * 3] + n[c * 3]) + y * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) + z * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
    if (s >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }

  /**
   * S(u, v, out) sampled at parameter lists us and vs. keep(p, u, v) > 0 stays;
   * the boundary is solved on the true surface, so cut edges are smooth at any
   * grid density. Returns the boundary as [p0, n0, p1, n1, kept] segments, kept being a point on the surviving side.
   */
  surface(S, us, vs, { keep = null, flip = false, offset = 0, face = null } = {}) {
    if (typeof us === "number") us = Array.from({ length: us + 1 }, (_, i) => i / us);
    if (typeof vs === "number") vs = Array.from({ length: vs + 1 }, (_, i) => i / vs);
    const U0 = us[0], U1 = us[us.length - 1], V0 = vs[0], V1 = vs[vs.length - 1];
    const eu = (U1 - U0) * 4e-4, ev = (V1 - V0) * 4e-4, q = V();
    let sg = 1;
    const point = (u, v) => {
      // Differentiate a hair inside the edges, where poles and rims are still defined.
      const cu = clamp(u, Math.min(U0, U1) + Math.abs(eu) * 1.5, Math.max(U0, U1) - Math.abs(eu) * 1.5);
      const cv = clamp(v, Math.min(V0, V1) + Math.abs(ev) * 1.5, Math.max(V0, V1) - Math.abs(ev) * 1.5);
      S(cu + eu, cv, tmpA); S(cu - eu, cv, tmpB); nA.subVectors(tmpA, tmpB);
      S(cu, cv + ev, tmpA); S(cu, cv - ev, tmpB); nB.subVectors(tmpA, tmpB);
      const n = V().crossVectors(nA, nB).normalize().multiplyScalar(sg), p = V();
      S(u, v, p);
      return { p: offset ? p.addScaledVector(n, offset) : p, n, u, v };
    };
    const nu = us.length, nv = vs.length, grid = new Array(nu * nv), f = new Float32Array(nu * nv).fill(1), cut = new Map(), edge = [];
    // Normals point away from the middle of the shape, or towards `face` for flat pieces.
    const probe = [], mid = V();
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) { const w = point(U0 + (U1 - U0) * i / 8, V0 + (V1 - V0) * j / 8); probe.push(w); mid.addScaledVector(w.p, 1 / 49); }
    const vote = probe.reduce((s, w) => s + (face ? w.n.x * face[0] + w.n.y * face[1] + w.n.z * face[2] : w.n.dot(q.subVectors(w.p, mid))), 0);
    if ((vote < 0) !== flip) sg = -1;
    if (keep) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { S(us[i], vs[j], q); f[i * nv + j] = keep(q, us[i], vs[j]); }
    const vertex = k => {
      if (grid[k] === undefined) { const w = point(us[(k / nv) | 0], vs[k % nv]); w.i = this.vert(w.p.x, w.p.y, w.p.z, w.n.x, w.n.y, w.n.z); grid[k] = w; }
      return grid[k];
    };
    const crossing = (a, b) => {
      const key = a < b ? a * nu * nv + b : b * nu * nv + a;
      if (cut.has(key)) return cut.get(key);
      let [ui, uo, vi, vo] = [us[(a / nv) | 0], us[(b / nv) | 0], vs[a % nv], vs[b % nv]];
      for (let s = 0; s < 9; s++) {
        const um = (ui + uo) / 2, vm = (vi + vo) / 2;
        S(um, vm, q);
        if (keep(q, um, vm) > 0) { ui = um; vi = vm; } else { uo = um; vo = vm; }
      }
      const w = point(ui, vi);
      w.i = this.vert(w.p.x, w.p.y, w.p.z, w.n.x, w.n.y, w.n.z);
      cut.set(key, w);
      return w;
    };
    const clipTri = (a, b, c) => {
      const ks = [a, b, c], inside = ks.map(k => f[k] > 0), count = inside.filter(Boolean).length;
      if (!count) return;
      if (count === 3) { this.tri(vertex(a).i, vertex(b).i, vertex(c).i); return; }
      const lone = inside.indexOf(count === 1), k0 = ks[lone], k1 = ks[(lone + 1) % 3], k2 = ks[(lone + 2) % 3];
      const x1 = count === 1 ? crossing(k0, k1) : crossing(k1, k0), x2 = count === 1 ? crossing(k0, k2) : crossing(k2, k0);
      if (count === 1) this.tri(vertex(k0).i, x1.i, x2.i);
      else { this.tri(x1.i, vertex(k1).i, vertex(k2).i); this.tri(x1.i, vertex(k2).i, x2.i); }
      edge.push([x1.p, x1.n, x2.p, x2.n, vertex(count === 1 ? k0 : k1).p]);
    };
    for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) {
      const a = i * nv + j, b = a + nv, c = b + 1, d = a + 1;
      if (f[a] > 0 && f[b] > 0 && f[c] > 0 && f[d] > 0) this.quad(vertex(a).i, vertex(b).i, vertex(c).i, vertex(d).i);
      else if ((i + j) & 1) { clipTri(a, b, c); clipTri(a, c, d); } else { clipTri(a, b, d); clipTri(b, c, d); }
    }
    return edge;
  }
  /** Wall behind a cut edge: along -normal, or along a fixed direction. */
  rim(edge, depth, dir = null) {
    for (const [p0, n0, p1, n1, kept] of edge) {
      const d0 = dir || n0, d1 = dir || n1;
      tmpA.subVectors(p1, p0); tmpB.crossVectors(tmpA, d0);
      if (tmpB.lengthSq() < 1e-14) continue;
      tmpB.normalize();
      const s = dir ? 1 : -1;
      const g = tmpC.subVectors(p0, kept).dot(tmpB) > 0 ? 1 : -1;
      const a = this.vert(p0.x, p0.y, p0.z, tmpB.x * g, tmpB.y * g, tmpB.z * g), b = this.vert(p1.x, p1.y, p1.z, tmpB.x * g, tmpB.y * g, tmpB.z * g);
      const c = this.vert(p1.x + d1.x * s * depth, p1.y + d1.y * s * depth, p1.z + d1.z * s * depth, tmpB.x * g, tmpB.y * g, tmpB.z * g);
      const d = this.vert(p0.x + d0.x * s * depth, p0.y + d0.y * s * depth, p0.z + d0.z * s * depth, tmpB.x * g, tmpB.y * g, tmpB.z * g);
      this.quad(a, b, c, d);
    }
  }
  /** Rounded trim or rubber seal lying on a cut edge. */
  bead(edge, width, lift = 0.003) {
    for (const [p0, n0, p1, n1] of edge) {
      tmpA.subVectors(p1, p0);
      if (tmpA.lengthSq() < 1e-10) continue;
      const row = [];
      for (const [p, n] of [[p0, n0], [p1, n1]]) {
        tmpB.crossVectors(tmpA, n).normalize();
        for (const k of [-1, 0, 1]) {
          tmpC.copy(n).addScaledVector(tmpB, k * 1.1).normalize();
          const h = k ? -lift * 0.6 : lift;
          row.push(this.vert(p.x + tmpB.x * k * width / 2 + n.x * h, p.y + tmpB.y * k * width / 2 + n.y * h, p.z + tmpB.z * k * width / 2 + n.z * h, tmpC.x, tmpC.y, tmpC.z));
        }
      }
      this.quad(row[0], row[3], row[4], row[1]); this.quad(row[1], row[4], row[5], row[2]);
    }
  }

  /** Revolve [radius, height] points. Edges sharper than about 35 degrees stay crisp. axis: "x" | "y" | "z". */
  lathe(profile, segments = 24, axis = "y", arc = Math.PI * 2, start = 0) {
    const seg = this.seg(segments, 6), put = axis === "y" ? (r, h, c, s) => [r * c, h, r * s] : axis === "z" ? (r, h, c, s) => [r * c, r * s, h] : (r, h, c, s) => [h, r * c, r * s];
    let area = 0;
    const loop = [...profile, [0, profile[profile.length - 1][1]], [0, profile[0][1]]];
    loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length]; area += a[0] * b[1] - b[0] * a[1]; });
    if (Math.abs(area) < 1e-9 && !this._both) { this._both = true; this.lathe(profile, segments, axis, arc, start); this.lathe(profile.slice().reverse(), segments, axis, arc, start); this._both = false; return this; }
    if (area < -1e-9) profile = profile.slice().reverse();
    const normals = [];
    for (let i = 0; i < profile.length - 1; i++) {
      const dr = profile[i + 1][0] - profile[i][0], dh = profile[i + 1][1] - profile[i][1], l = Math.hypot(dr, dh) || 1;
      normals.push([dh / l, -dr / l]);
    }
    for (let i = 0; i < profile.length - 1; i++) {
      if (Math.hypot(profile[i + 1][0] - profile[i][0], profile[i + 1][1] - profile[i][1]) < 1e-6) continue;
      const near = (n, o) => (o && n[0] * o[0] + n[1] * o[1] > 0.8 ? [n[0] + o[0], n[1] + o[1]] : n);
      const na = near(normals[i], normals[i - 1]), nb = near(normals[i], normals[i + 1]), rows = [];
      for (let s = 0; s <= seg; s++) {
        const a = start + arc * s / seg, c = Math.cos(a), t = Math.sin(a);
        rows.push([this.vert(...put(profile[i][0], profile[i][1], c, t), ...put(na[0], na[1], c, t)), this.vert(...put(profile[i + 1][0], profile[i + 1][1], c, t), ...put(nb[0], nb[1], c, t))]);
      }
      for (let s = 0; s < seg; s++) this.quad(rows[s][0], rows[s][1], rows[s + 1][1], rows[s + 1][0]);
    }
    return this;
  }
  cyl(r, h, segments = 16, axis = "y", bevel = Math.min(r, h) * 0.12, r2 = r) {
    return this.lathe([[0, -h / 2], [r - bevel, -h / 2], [r, -h / 2 + bevel], [r2, h / 2 - bevel], [r2 - bevel, h / 2], [0, h / 2]], segments, axis);
  }
  ball(r, segments = 14, sx = 1, sy = 1, sz = 1) {
    this.surface((u, v, o) => { const a = u * Math.PI * 2, b = v * Math.PI; o.set(Math.cos(a) * Math.sin(b) * r * sx, Math.cos(b) * r * sy, Math.sin(a) * Math.sin(b) * r * sz); }, this.seg(segments, 6), this.seg(segments / 2, 4));
    return this;
  }
  /** Box with chamfers that shade as rounded edges. */
  box(w, h, d, r = 0.012) {
    const s = [w / 2, h / 2, d / 2];
    r = Math.min(r, s[0] * 0.9, s[1] * 0.9, s[2] * 0.9);
    if (this.q < 0.3) r = 0;
    const id = {};
    for (const X of [-1, 1]) for (const Y of [-1, 1]) for (const Z of [-1, 1]) id[[X, Y, Z]] = [
      this.vert(X * s[0], Y * (s[1] - r), Z * (s[2] - r), X, 0, 0), this.vert(X * (s[0] - r), Y * s[1], Z * (s[2] - r), 0, Y, 0), this.vert(X * (s[0] - r), Y * (s[1] - r), Z * s[2], 0, 0, Z)];
    for (const k of [-1, 1]) {
      this.quad(id[[k, -1, -1]][0], id[[k, 1, -1]][0], id[[k, 1, 1]][0], id[[k, -1, 1]][0]);
      this.quad(id[[-1, k, -1]][1], id[[1, k, -1]][1], id[[1, k, 1]][1], id[[-1, k, 1]][1]);
      this.quad(id[[-1, -1, k]][2], id[[1, -1, k]][2], id[[1, 1, k]][2], id[[-1, 1, k]][2]);
      if (!r) continue;
      for (const l of [-1, 1]) {
        this.quad(id[[k, l, -1]][0], id[[k, l, 1]][0], id[[k, l, 1]][1], id[[k, l, -1]][1]);
        this.quad(id[[k, -1, l]][0], id[[k, 1, l]][0], id[[k, 1, l]][2], id[[k, -1, l]][2]);
        this.quad(id[[-1, k, l]][1], id[[1, k, l]][1], id[[1, k, l]][2], id[[-1, k, l]][2]);
        for (const t of [-1, 1]) this.tri(...id[[k, l, t]]);
      }
    }
    return this;
  }
  /** Swept round (or flattened) tube through points. radius may be a function of t. */
  tube(points, radius, segments = 8, { closed = false, flat = 1, up = V(0, 1, 0), cap = true, steps = 4 } = {}) {
    const pts = points.map(p => (p.isVector3 ? p : V(...p))), seg = this.seg(segments, 3);
    const path = pts.length > 2 ? new THREE.CatmullRomCurve3(pts, closed, "centripetal").getPoints(Math.max(2, Math.round(pts.length * steps * Math.sqrt(this.q)))) : pts;
    const rings = [], n = path.length;
    let side = null;
    for (let i = 0; i < n; i++) {
      const t = V().subVectors(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]).normalize();
      if (closed && (i === 0 || i === n - 1)) t.subVectors(path[1], path[n - 2]).normalize();
      if (!side) { side = V().crossVectors(up, t); if (side.lengthSq() < 1e-4) side.set(1, 0, 0).cross(t); side.normalize(); }
      else side.addScaledVector(t, -side.dot(t)).normalize();
      const b = V().crossVectors(t, side), r = typeof radius === "function" ? radius(i / (n - 1)) : radius, ring = [];
      for (let s = 0; s <= seg; s++) {
        const a = s / seg * Math.PI * 2, c = Math.cos(a), k = Math.sin(a);
        ring.push(this.vert(path[i].x + (side.x * c + b.x * k * flat) * r, path[i].y + (side.y * c + b.y * k * flat) * r, path[i].z + (side.z * c + b.z * k * flat) * r,
          side.x * c * flat + b.x * k, side.y * c * flat + b.y * k, side.z * c * flat + b.z * k));
      }
      rings.push(ring);
      if (cap && !closed && (i === 0 || i === n - 1)) {
        const g = i ? 1 : -1, o = this.vert(path[i].x, path[i].y, path[i].z, t.x * g, t.y * g, t.z * g), rim = ring.map((_, s) => {
          const k = ring[s] * 3; return this.pos.slice(k, k + 3);
        });
        const old = this.m, nm = this.nm.clone(); this.m = new THREE.Matrix4();
        const wn = t.clone().multiplyScalar(g).applyMatrix3(nm).normalize(); this.nm.identity();
        const ids = rim.map(p => this.vert(p[0], p[1], p[2], wn.x, wn.y, wn.z));
        this.m = old; this.nm.copy(nm);
        for (let s = 0; s < seg; s++) this.tri(o, ids[s], ids[s + 1]);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < seg; s++) this.quad(rings[i][s], rings[i + 1][s], rings[i + 1][s + 1], rings[i][s + 1]);
    return this;
  }
  /** Extrude a 2D outline (x, y) along z with a soft edge. */
  plate(outline, depth, bevel = 0.004) {
    const n = outline.length;
    let area = 0;
    for (let i = 0; i < n; i++) { const a = outline[i], b = outline[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const pts = area > 0 ? outline : outline.slice().reverse(), faces = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
    const inset = pts.map((p, i) => {
      const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], x = c[1] - a[1], y = a[0] - c[0], l = Math.hypot(x, y) || 1;
      return [p[0] - x / l * bevel, p[1] - y / l * bevel, x / l, y / l];
    });
    for (const s of [1, -1]) {
      const cap = inset.map(p => this.vert(p[0], p[1], s * depth / 2, 0, 0, s));
      for (const [a, b, c] of faces) this.tri(cap[a], cap[b], cap[c]);
      const side = pts.map((p, i) => this.vert(p[0], p[1], s * (depth / 2 - bevel), inset[i][2], inset[i][3], 0));
      for (let i = 0; i < n; i++) this.quad(cap[i], cap[(i + 1) % n], side[(i + 1) % n], side[i]);
      if (s > 0) this._side = side; else for (let i = 0; i < n; i++) this.quad(side[i], side[(i + 1) % n], this._side[(i + 1) % n], this._side[i]);
    }
    return this;
  }
  /** Superellipse body along z. stations: [z, centreY, halfWidth, up, down, exponent]. */
  fuse(stations, nu, nv, opts = {}) {
    const S = fuselage(stations, opts.blur);
    return this.surface(S, opts.us || this.seg(nu, 5), opts.vs || this.seg(nv, 6), opts);
  }
  /** Aerofoil loft. stations: {x, y, z (leading edge), c chord, t thickness, a twist, k camber}. */
  wing(stations, { nu = 0, nv = 18, cap = 0.5, keep = null } = {}) {
    const st = stations.map(s => ({ y: 0, z: 0, t: 0.12, a: 0, k: 0.02, ...s }));
    const last = st[st.length - 1], tip = [];
    const span = Math.hypot(last.x - st[0].x, last.y - st[0].y) || 1, w = last.c * last.t * cap;
    for (const f of [0.35, 0.7, 0.92, 1]) {
      const r = Math.sqrt(1 - f * f), c = last.c * (0.82 + 0.18 * r);
      tip.push({ ...last, x: last.x + (last.x - st[0].x) / span * w * f, y: last.y + (last.y - st[0].y) / span * w * f, z: last.z - (last.c - c) * 0.45, c, t: last.t * r });
    }
    const all = cap ? [...st, ...tip] : st, n = all.length;
    const S = (u, v, o) => {
      const f = clamp(u) * (n - 1), i = Math.min(n - 2, f | 0), t = f - i, a = all[i], b = all[i + 1];
      const c = lerp(a.c, b.c, t), th = lerp(a.t, b.t, t), tw = lerp(a.a, b.a, t), k = lerp(a.k, b.k, t);
      const ang = v * Math.PI * 2, x = (1 + Math.cos(ang)) / 2, up = ang < Math.PI ? 1 : -1;
      const y = up * th * 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x) + 4 * k * x * (1 - x) + up * 0.002 * x;
      const q = (x - 0.3) * c, h = y * c;
      o.set(lerp(a.x, b.x, t), lerp(a.y, b.y, t) + h * Math.cos(tw) + q * Math.sin(-tw), lerp(a.z, b.z, t) - 0.3 * c - q * Math.cos(tw) - h * Math.sin(tw));
    };
    const us = [];
    for (let i = 0; i < n - 1; i++) { const parts = i < st.length - 1 ? Math.max(1, Math.round((nu || 1) * Math.sqrt(this.q))) : 1; for (let j = 0; j < parts; j++) us.push((i + j / parts) / (n - 1)); }
    us.push(1);
    return this.surface(S, us, this.seg(nv, 8), { keep });
  }

  get triangles() { return this.idx.length / 3; }

  geometry({ ao = true, ground = null, occluders = null, cell = 0 } = {}) {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3;
    const pos = new Float32Array(this.pos);
    const nrm = new Int8Array(n * 4), col = new Uint8Array(n * 4), surf = new Uint8Array(n * 4);
    const shade = ao ? bakeAO(pos, this.nrm, this.idx, { ground, occluders, cell }) : null;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 3; j++) { nrm[i * 4 + j] = Math.round(this.nrm[i * 3 + j] * 127); col[i * 4 + j] = Math.round(Math.sqrt(clamp(this.col[i * 4 + j])) * 255); }
      col[i * 4 + 3] = Math.round(clamp(this.col[i * 4 + 3] * (shade ? shade[i] : 1)) * 255);
      for (let j = 0; j < 4; j++) surf[i * 4 + j] = Math.round(clamp(this.surf[i * 4 + j]) * 255);
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 4, true));
    g.setAttribute("aCol", new THREE.BufferAttribute(col, 4, true));
    g.setAttribute("aSurf", new THREE.BufferAttribute(surf, 4, true));
    if (this.anim.some(Boolean)) g.setAttribute("aAnim", new THREE.BufferAttribute(new Float32Array(this.anim), 4));
    g.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Parameter surface for a fuselage or nacelle; also usable for placing details. */
export function fuselage(stations, blur = 0) {
  const z = stations.map(s => s[0]), f = [1, 2, 3, 4, 5].map(j => curve(stations.map((s, i) => [i, s[j] ?? 2]), blur)), zc = curve(stations.map((s, i) => [i, s[0]]), blur), n = z.length - 1;
  return (u, v, o) => {
    const t = u * n, a = v * Math.PI * 2, c = Math.sin(a), s = Math.cos(a), e = 2 / f[4](t);
    const up = s > 0 ? f[2](t) : f[3](t);
    o.set(Math.sign(c) * Math.abs(c) ** e * f[1](t), f[0](t) + Math.sign(s) * Math.abs(s) ** e * up, zc(t));
  };
}

// Ambient occlusion from a coarse voxel copy of the model. It darkens wheel
// wells, footwells, intakes and wing roots, which is most of what makes a small
// object look solid, for about ten milliseconds once.
const RAYS = Array.from({ length: 14 }, (_, i) => { const y = 1 - (i + 0.5) / 14 * 0.92, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)]; });
function bakeAO(pos, nrm, idx, { ground, occluders, cell }) {
  const n = pos.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], sets = [{ pos, idx }, ...(occluders || [])];
  for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const c = cell || size / 72, d = [0, 1, 2].map(j => Math.min(96, Math.ceil((hi[j] - lo[j]) / c) + 3)), vox = new Uint8Array(d[0] * d[1] * d[2]);
  const at = (x, y, z) => {
    const i = ((x - lo[0]) / c + 1) | 0, j = ((y - lo[1]) / c + 1) | 0, k = ((z - lo[2]) / c + 1) | 0;
    return i < 0 || j < 0 || k < 0 || i >= d[0] || j >= d[1] || k >= d[2] ? -1 : (i * d[1] + j) * d[2] + k;
  };
  for (const s of sets) for (let t = 0; t < s.idx.length; t += 3) {
    const [a, b, e] = [s.idx[t] * 3, s.idx[t + 1] * 3, s.idx[t + 2] * 3], p = s.pos;
    const l = Math.max(Math.abs(p[a] - p[b]), Math.abs(p[a + 1] - p[b + 1]), Math.abs(p[a + 2] - p[b + 2]), Math.abs(p[a] - p[e]), Math.abs(p[a + 1] - p[e + 1]), Math.abs(p[a + 2] - p[e + 2]), Math.abs(p[b] - p[e]), Math.abs(p[b + 1] - p[e + 1]), Math.abs(p[b + 2] - p[e + 2]));
    const m = Math.max(1, Math.min(40, Math.ceil(l / c * 1.3)));
    for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) {
      const u = i / m, v = j / m, w = 1 - u - v, k = at(p[a] * w + p[b] * u + p[e] * v, p[a + 1] * w + p[b + 1] * u + p[e + 1] * v, p[a + 2] * w + p[b + 2] * u + p[e + 2] * v);
      if (k >= 0) vox[k] = 1;
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    // Tangent frame (Duff et al.).
    const s = nz < 0 ? -1 : 1, a = -1 / (s + nz), b = nx * ny * a;
    const t1 = [1 + s * nx * nx * a, s * b, -s * nx], t2 = [b, s + ny * ny * a, -ny];
    let open = 0, total = 0;
    for (const [rx, ry, rz] of RAYS) {
      const dx = t1[0] * rx + t2[0] * rz + nx * ry, dy = t1[1] * rx + t2[1] * rz + ny * ry, dz = t1[2] * rx + t2[2] * rz + nz * ry;
      let vis = 1;
      for (let k = 0; k < 7; k++) {
        const r = c * (1.9 + k * 1.25 + k * k * 0.16), py = y + dy * r;
        if (ground !== null && py < ground) { vis = Math.min(vis, 0.45 + 0.08 * k); break; }
        const o = at(x + dx * r, py, z + dz * r);
        if (o < 0) break;
        if (vox[o]) { vis = 0.06 + k * 0.1; break; }
      }
      open += vis * ry; total += ry;
    }
    out[i] = Math.min(1, open / total * 1.12);
  }
  return out;
}
