// Turns a car specification (a handful of profile curves plus trim lists) into
// geometry: one smooth skin with real openings for glass, arches, lamps and
// grilles, an interior behind the glass, and a wheel.
import * as THREE from "three";
import { Kit, curve, polygon, clamp, lerp, smooth } from "./car-kit.js";
import { LAMP } from "./car-paint.js";

const V3 = THREE.Vector3;
export const M = {
  panel: { c: 0xffffff, r: 0.3, p: 1 }, coat: { c: 0xffffff, r: 0.3, p: 0.5 },
  chrome: { c: 0xd4d6d8, r: 0.1, m: 1 }, alloy: { c: 0xa9acb0, r: 0.3, m: 1 }, steel: { c: 0x8a8c8f, r: 0.38, m: 1 }, disc: { c: 0x77797c, r: 0.26, m: 1 },
  plastic: { c: 0x17181a, r: 0.62 }, gloss: { c: 0x08090a, r: 0.08 }, black: { c: 0x090a0b, r: 0.8 }, rubber: { c: 0x101011, r: 0.86 }, carbon: { c: 0x131417, r: 0.28 },
  trim: { c: 0x24262a, r: 0.85 }, headliner: { c: 0x7c776c, r: 0.95 }, dash: { c: 0x1b1c1f, r: 0.7 }, plate: { c: 0xd9d8cf, r: 0.4 }, reflector: { c: 0xb9c0c6, r: 0.16, m: 1 },
};
const lamp = (c, l, r = 0.1) => ({ c, r, l });

/** Half-body surface S(z, v): v runs from the roof centreline over the shoulder to the floor centreline. */
export function bodySurface(s, q = 1) {
  const C = {};
  const [zR, zF] = s.z;
  for (const key of ["top", "crown", "belt", "wBelt", "wRoof", "wMax", "yMax", "wLow", "yLow", "wSill", "ySill", "floor", "bend"]) {
    const v = s[key]; C[key] = typeof v === "number" ? () => v : curve(v.slice().sort((a, b) => a[0] - b[0]), key === "top" ? s.topBlur ?? 0.07 : key === "bend" ? 0.2 : s.blur ?? 0.12);
  }
  const N = 12, memo = new Map(), sq = s.square ?? 0.5, flare = s.flare || 0, wh = s.wheels;
  const section = z => {
    const key = z;
    let c = memo.get(key);
    if (c) return c;
    if (memo.size > 12) memo.clear();
    const top = C.top(z), crown = C.crown(z), wr = C.wRoof(z), yr = top - crown, wb = C.wBelt(z), yb = C.belt(z), wm = C.wMax(z), ym = C.yMax(z), ws = C.wSill(z), ys = C.ySill(z), fl = C.floor(z), wl = C.wLow(z), yl = C.yLow(z);
    c = [0, top, wr * 0.5, top - crown * 0.22, wr * (0.86 + 0.08 * sq), yr + crown * 0.2, wr * 1.015, yr - 0.03 - 0.02 * crown, lerp(wr, wb, 0.5), lerp(yr, yb, 0.5), wb * 0.992, yb + 0.035, wb + 0.012, yb - 0.02, wm, ym, wl, yl, ws, ys, ws - 0.07, fl, 0, fl - 0.005];
    // Ends: the section closes like a pillow whose corner radius is set by the spec.
    const e = z > 0 ? s.front : s.rear, d = z > 0 ? zF - z : z - zR;
    const tx = clamp(1 - d / e.lx), ty = clamp(1 - d / e.ly);
    c.fx = Math.pow(Math.max(0, 1 - tx ** e.nx), 1 / e.nx); c.fy = Math.pow(Math.max(0, 1 - ty ** e.ny), 1 / e.ny); c.ey = e.y; c.bend = C.bend(z);
    memo.set(key, c);
    return c;
  };
  const S = (z, v, o) => {
    const c = section(z), f = clamp(v) * (N - 1), i = Math.min(N - 2, f | 0), t = f - i, t2 = t * t, t3 = t2 * t;
    const b0 = (1 - 3 * t + 3 * t2 - t3) / 6, b1 = (4 - 6 * t2 + 3 * t3) / 6, b2 = (1 + 3 * t + 3 * t2 - 3 * t3) / 6, b3 = t3 / 6;
    const i0 = i === 0 ? 1 : i - 1, s0 = i === 0 ? -1 : 1, i3 = i === N - 2 ? N - 2 : i + 2, s3 = i === N - 2 ? -1 : 1;
    let x = b0 * c[i0 * 2] * s0 + b1 * c[i * 2] + b2 * c[i * 2 + 2] + b3 * c[i3 * 2] * s3;
    let y = b0 * c[i0 * 2 + 1] + b1 * c[i * 2 + 1] + b2 * c[i * 2 + 3] + b3 * c[i3 * 2 + 1];
    x *= c.fx; y = c.ey + (y - c.ey) * c.fy;
    let zz = z - c.bend * x * x;
    const low = smooth(s.lineY ?? 0.8, (s.lineY ?? 0.8) - 0.1, y);
    if (flare && x > 0.3) {
      // Arches swell the panel around each wheel.
      const h = Math.min(Math.hypot(zz - wh.zf, y - wh.r), Math.hypot(zz - wh.zr, y - wh.r)) - s.arch;
      if (h < 0.2) x += flare * smooth(0.2, s.flareLip ?? 0.03, h) * smooth(0.35, 0.6, x);
    }
    if (s.waist && x > 0.4) x -= s.waist * low * smooth(0.34, 0.5, y) * smooth(wh.zr + s.arch, wh.zr + s.arch + 0.35, zz) * smooth(wh.zf - s.arch, wh.zf - s.arch - 0.35, zz) * (1 - ((y - 0.5) / 0.4) ** 2);
    o.set(x, y, zz);
    s.shape?.(o);
    return o;
  };
  // Lookup of a point on the skin by projection, for mounting lamps, handles and trim.
  let cloud = null;
  const probe = (axis, a, b, side = 1) => {
    if (!cloud) {
      cloud = [];
      const A = new V3(), B = new V3(), D = new V3();
      const nz = q > 0.5 ? 80 : 40, nj = q > 0.5 ? 48 : 26;
      for (let i = 0; i <= nz; i++) for (let j = 0; j <= nj; j++) {
        const z = lerp(zR + 1e-3, zF - 1e-3, 0.5 - 0.5 * Math.cos(i / nz * Math.PI)), v = j / nj, p = S(z, v, new V3());
        S(z + 1e-3, v, A); S(z - 1e-3, v, B); A.sub(B); S(z, Math.min(1, v + 1e-3), B); S(z, Math.max(0, v - 1e-3), D); B.sub(D);
        const n = B.clone().cross(A).normalize();
        cloud.push({ p, n, z, v });
      }
      // The roof faces up; everything else follows from that.
      if (cloud.reduce((t, c) => t + c.n.y * (c.v < 0.3 ? 1 : 0), 0) < 0) for (const c of cloud) c.n.negate();
    }
    const want = axis === "x" ? c => c.n.x > 0.35 : axis === "y" ? c => c.n.y > 0.25 : c => c.n.z * side > 0.12;
    const dist = p => (axis === "x" ? Math.hypot(p.z - a, p.y - b) : axis === "y" ? Math.hypot(p.x - a, p.z - b) : Math.hypot(p.x - a, p.y - b));
    let best = null, bd = Infinity;
    for (const c of cloud) if (want(c)) { const d = dist(c.p) - (axis === "z" ? c.p.z * side * 0.02 : 0); if (d < bd) { bd = d; best = c; } }
    // Walk in the square root of the distance to the bumper, where the skin is evenly spaced.
    const front = best.z > 0, half = (zF - zR) / 2, toZ = w => (front ? zF - w * w : zR + w * w);
    let w = Math.sqrt(front ? zF - best.z : best.z - zR), v = best.v, sw = 0.05, sv = 0.012; const q3 = new V3();
    bd = dist(best.p);
    for (let i = 0; i < 60 && bd > 2e-4; i++) {
      let moved = false;
      for (const [dw, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const w1 = clamp(w + dw * sw, 0.001, Math.sqrt(half * 2)), v1 = clamp(v + dv * sv), d = dist(S(toZ(w1), v1, q3));
        if (d < bd) { bd = d; w = w1; v = v1; moved = true; }
      }
      if (!moved) { sw *= 0.5; sv *= 0.5; }
    }
    const z = toZ(w);
    return { p: S(z, v, new V3()), n: best.n.clone() };
  };
  return { S, probe, zR, zF };
}

function rows(s, q) {
  const [zR, zF] = s.z, ends = [0, 0.0006, 0.003, 0.009, 0.02, 0.036, 0.058, 0.088, 0.125], out = [];
  const pick = q > 0.6 ? ends : q > 0.2 ? ends.filter((_, i) => i % 2 === 0) : [0, 0.004, 0.05];
  for (const e of pick) out.push(zR + e);
  const a = zR + pick[pick.length - 1], b = zF - pick[pick.length - 1], n = Math.round((b - a) / (q > 0.6 ? 0.075 : q > 0.2 ? 0.15 : 0.23));
  for (let i = 1; i < n; i++) out.push(lerp(a, b, i / n));
  for (const e of pick.slice().reverse()) out.push(zF - e);
  return out;
}

/** Tyre, rim and brake disc around the x axis; outer face towards +x. */
export function buildWheel(k, s) {
  const r = s.r, w = s.w, rim = s.rim ?? r * 0.68, fine = k.q > 0.5, h = w / 2;
  k.use(M.rubber);
  const tread = fine ? [[r - 0.004, -h * 0.8], [r, -h * 0.72], [r, -h * 0.42], [r - 0.008, -h * 0.4], [r - 0.008, -h * 0.34], [r, -h * 0.32], [r, -h * 0.04], [r - 0.008, -h * 0.03], [r - 0.008, h * 0.03], [r, h * 0.04], [r, h * 0.32], [r - 0.008, h * 0.34], [r - 0.008, h * 0.4], [r, h * 0.42], [r, h * 0.72], [r - 0.004, h * 0.8]] : [[r, -h * 0.75], [r, h * 0.75]];
  const wall = lerp(rim, r, 0.5);
  k.lathe([[rim * 0.97, -h * 0.8], [rim * 1.03, -h * 0.94], [wall, -h], [r - 0.022, -h * 0.93], ...tread, [r - 0.022, h * 0.93], [wall, h], [rim * 1.03, h * 0.94], [rim * 0.97, h * 0.8]], fine ? 36 : 16, "x");
  if (fine) {
    if (s.whitewall) k.use({ c: 0xcfcabb, r: 0.75 }).lathe([[lerp(rim, r, 0.3), h * 0.985 + 0.002], [lerp(rim, r, 0.56), h + 0.002]], 40, "x");
    // Shoulder blocks give the tyre a cut edge in silhouette and in raking light.
    k.use(M.rubber); const n = 26;
    for (let i = 0; i < n; i++) for (const e of [-1, 1]) k.at(0, 0, 0, k => k.at(e * h * 0.83, r - 0.0065, 0, k => k.box(h * 0.22, 0.012, r * 0.14, 0), 0, e * 0.25, -e * 0.35), (i + (e > 0 ? 0.5 : 0)) / n * Math.PI * 2);
  }
  const mat = s.mat || M.alloy, face = h * (s.face ?? 0.62);
  k.use(mat).lathe([[rim * 0.93, -h * 0.8], [rim * 0.9, -h * 0.5], [rim * 0.86, face * 0.4], [rim * 0.92, h * 0.66], [rim * 0.985, h * 0.86], [rim * 1.0, h * 0.9], [rim * 0.97, h * 0.8]], fine ? 40 : 18, "x");
  k.use(M.black).lathe([[0, -h * 0.35], [rim * 0.9, -h * 0.35]], 20, "x");
  const dr = rim * 0.76;
  k.use(M.disc).lathe([[rim * 0.3, 0.012], [dr, 0.012], [dr, -0.012], [rim * 0.3, -0.012]], fine ? 36 : 14, "x");
  k.use(M.plastic).at(0.0, 0, 0, k => k.cyl(rim * 0.31, h * 0.6, 14, "x"));
  const c = (k, x, r1, t) => k.use(mat).lathe([[0, x + t], [r1 * 0.72, x + t], [r1, x + t * 0.35], [r1 * 1.06, x - t]], fine ? 22 : 10, "x");
  if (s.style === "steel") {
    // Pressed steel with slots and a domed cap.
    k.use(s.mat || M.coat).lathe([[0, face * 0.7], [rim * 0.34, face * 0.72], [rim * 0.44, face * 0.86], [rim * 0.6, face * 0.8], [rim * 0.8, face * 0.3], [rim * 0.9, face * 0.42]], fine ? 32 : 14, "x");
    if (fine) { k.use(M.black); for (let i = 0; i < 12; i++) k.at(0, 0, 0, k => k.at(face * 0.52, rim * 0.72, 0, k => k.ball(0.021, 8, 0.4, 0.75, 1.5), 0, 0, -0.95), i / 12 * Math.PI * 2); }
    k.use(M.chrome).lathe([[0, face * 0.92 + 0.02], [rim * 0.16, face * 0.92 + 0.014], [rim * 0.3, face * 0.8], [rim * 0.33, face * 0.7]], fine ? 26 : 10, "x"); k.lathe([[rim * 0.95, h * 0.84], [rim * 1.005, h * 0.92], [rim * 1.03, h * 0.88]], fine ? 40 : 14, "x");
  } else if (s.style === "cap") {
    k.use(M.chrome).lathe([[0, face], [rim * 0.3, face * 0.98], [rim * 0.5, face * 0.78], [rim * 0.93, face * 0.7]], 26, "x");
  } else {
    const n = s.spokes || 10, twin = s.style === "twin", sw = (s.spokeWidth ?? 0.032);
    for (let i = 0; i < n; i++) k.at(0, 0, 0, k => {
      k.use(mat);
      for (const o of twin ? [-1, 1] : [0]) k.tube([[face * 0.75, rim * 0.14, o * 0.006], [face * (s.dish ?? 1), rim * 0.52, o * 0.022], [h * 0.72, rim * 0.93, o * 0.042]], sw * (twin ? 0.5 : 0.62), fine ? 6 : 4, { flat: 0.62, up: new V3(0, 0, 1), cap: false, steps: fine ? 3 : 1 });
    }, i / n * Math.PI * 2);
    c(k, face * 0.8, rim * 0.2, h * 0.14);
    if (fine) { k.use(M.steel); for (let i = 0; i < 5; i++) k.at(0, 0, 0, k => k.at(face * 0.8 + h * 0.12, rim * 0.12, 0, k => k.cyl(0.009, 0.02, 6, "x")), i / 5 * Math.PI * 2); k.use(s.capColor ? { c: s.capColor, r: 0.3 } : M.gloss).at(face * 0.8 + h * 0.15, 0, 0, k => k.cyl(rim * 0.075, 0.012, 14, "x")); }
  }
}

function seat(k, cloth, w = 0.46) {
  if (k.q < 0.5) { k.use(cloth).box(w, 0.16, 0.5, 0); k.at(0, 0.34, -0.27, k => k.box(w * 0.94, 0.66, 0.12, 0), -0.24); return; }
  k.use(cloth).box(w, 0.14, 0.5, 0.05); k.at(0, 0.04, 0.02, k => { for (const s of [-1, 1]) k.at(s * w * 0.42, 0.03, 0, k => k.box(w * 0.18, 0.13, 0.48, 0.045)); });
  k.at(0, 0.32, -0.27, k => { k.box(w * 0.94, 0.58, 0.12, 0.055); for (const s of [-1, 1]) k.at(s * w * 0.4, -0.02, 0.045, k => k.box(w * 0.17, 0.46, 0.12, 0.045)); if (w < 0.8) k.at(0, 0.39, 0.01, k => k.box(w * 0.54, 0.16, 0.09, 0.04)); }, -0.24);
}

/** Emits a complete car into `k` (solid) and `g` (glass, or null to paint glass as gloss black for far detail). */
export function buildCar(k, g, s, { wheelsIn = false } = {}) {
  const body = bodySurface(s, k.q), { S, probe } = body, fine = k.q > 0.5, far = !g, wh = s.wheels, us = rows(s, k.q);
  const vs = (() => { const n = k.q > 0.6 ? 38 : k.q > 0.2 ? 20 : 13; return Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return t < 0.82 ? t / 0.82 * 0.86 : 0.86 + (t - 0.82) / 0.18 * 0.14; }); })();
  // Openings.
  const archY = wh.r + (s.archUp ?? 0.01), archIn = wh.x - 0.2;
  const arch = p => (p.x > archIn && p.y < archY + s.arch ? s.arch - Math.min(Math.hypot(p.z - wh.zf, p.y - archY), Math.hypot(p.z - wh.zr, p.y - archY)) : -1);
  const windows = (s.windows || []).map(w => polygon(w, 0.035)), wr = p => p.x / Math.max(0.1, s.screenWidth ? s.screenWidth(p) : 1);
  const screen = s.screen ? p => { const [z0, z1, hw, y0] = s.screen, r = 0.05; const a = Math.min(z0 - 0.0 - p.z, p.z - z1), b = hw(p) - p.x; return p.y > y0 ? (a < r && b < r ? r - Math.hypot(r - a, r - b) : Math.min(a, b)) : -1; } : () => -1;
  const back = s.back ? p => { const [z0, z1, hw, y0] = s.back, r = 0.05; const a = Math.min(z0 - p.z, p.z - z1), b = hw(p) - p.x; return p.y > y0 ? (a < r && b < r ? r - Math.hypot(r - a, r - b) : Math.min(a, b)) : -1; } : () => -1;
  const side = p => { let m = -1; if (p.x > 0.35) for (const w of windows) m = Math.max(m, w(p.z, p.y)); return m; };
  const glass = p => Math.max(screen(p), back(p), side(p));
  // Nose and tail openings are sunk straight back, which keeps their walls clean where the skin curls.
  const sunk = (d, depth) => (z, v, o) => { S(z, v, o); o.z -= d * depth; return o; }, unsink = (f, d, depth) => p => { p.z += d * depth; const h = f(p); p.z -= d * depth; return h; };
  const lamps = (s.lamps || []).filter(l => l.poly).map(l => ({ ...l, in: polygon(l.poly, l.round ?? 0.025) }));
  const vents = (s.vents || []).map(v => ({ ...v, in: polygon(v.poly, v.round ?? 0.03) }));
  const end = l => p => ((l.rear ? p.z < 0 : p.z > 0) && Math.abs(p.z) > (l.minZ ?? Math.abs(s.z[l.rear ? 0 : 1]) - (l.rear ? 0.36 : 0.5)) ? l.in(p.x, p.y) : -1);
  const place = v => (v.on === "side" ? p => (p.x > 0.4 ? v.in(p.z, p.y) : -1) : v.on === "top" ? p => (p.y > (v.minY ?? 0.5) ? v.in(p.z, p.x) : -1) : end(v));
  const holes = [...lamps.map(end), ...vents.map(place)];
  const cut = p => { let m = Math.max(arch(p), glass(p)); for (const h of holes) m = Math.max(m, h(p)); return m; };

  const us2 = us.filter((_, i) => i % 3 === 0 || i === us.length - 1), vs2 = vs.filter((_, i) => i % 2 === 0 || i === vs.length - 1);
  k.mirror(k => {
    const edge = k.use(M.panel).surface(S, us, vs, { keep: far ? p => -arch(p) : p => -cut(p) });
    if (s.roofColor) k.use({ ...M.coat, c: s.roofColor, p: s.roofPaint ?? 0 }).surface(S, us, vs, { offset: 0.0015, keep: far ? p => p.y - s.roofFrom : p => Math.min(p.y - s.roofFrom, -cut(p)) });
    if (far) {
      k.use(M.gloss).surface(S, us, vs, { keep: glass, offset: 0.002 });
      for (const l of lamps) k.use(lamp(l.color ?? 0xd9e2ea, LAMP[l.lamp || "head"])).surface(S, us, vs, { keep: end(l), offset: 0.002 });
      for (const v of vents) k.use(M.black).surface(S, us, vs, { keep: place(v), offset: 0.002 });
      return;
    }
    const archEdge = edge.filter(e => Math.abs(arch(e[0])) < 0.004 && Math.abs(arch(e[2])) < 0.004), glassEdge = edge.filter(e => Math.abs(glass(e[0])) < 0.004), other = edge.filter(e => !archEdge.includes(e) && !glassEdge.includes(e));
    const ends = [...lamps, ...vents.filter(v => !v.on)].map(end), isEnd = e => ends.some(f => Math.abs(f(e[0])) < 0.004);
    k.use(M.black).rim(archEdge, 0.3, new V3(-1, 0, 0));
    if (s.archTrim) k.use(M.plastic).bead(archEdge, s.archTrim, 0.012); else k.use(M.coat).bead(archEdge, 0.016, 0.004);
    k.use(M.black); for (const z of [wh.zf, wh.zr]) k.at(wh.x - 0.24, archY, z, k => k.lathe([[0, 0], [s.arch * 1.02, 0]], 20, "x"));
    k.use(s.chromeGlass ? M.chrome : M.gloss).bead(glassEdge, s.chromeGlass ? 0.02 : 0.026, s.chromeGlass ? 0.007 : 0.002); if (fine) k.use(M.rubber).rim(glassEdge, 0.02);
    for (const [list, dir] of [[other.filter(e => e[0].z > 0 && isEnd(e)), 1], [other.filter(e => e[0].z < 0 && isEnd(e)), -1], [other.filter(e => !isEnd(e)), 0]]) {
      const v = dir ? new V3(0, 0, -dir) : null;
      if (fine) k.use(M.coat).rim(list, 0.012, v); k.use(M.black).rim(list, 0.075, v);
    }
    // Lamps: a dark recess, lamp units, then the clear cover cut from the same skin.
    for (const l of lamps) {
      const inside = end(l), rear = l.rear;
      k.use(rear ? { c: 0x2a0505, r: 0.35 } : { c: 0x1a1c1f, r: 0.25, m: 0.5 }).surface(sunk(rear ? -1 : 1, l.depth ?? 0.045), us, vs, { keep: unsink(p => inside(p) + 0.012, rear ? -1 : 1, l.depth ?? 0.045) });
      for (const u of l.units || []) {
        const at = probe("z", u[0], u[1], rear ? -1 : 1), r = u[2], d = rear ? -1 : 1;
        k.at(at.p.x, at.p.y, at.p.z - d * (l.depth ?? 0.045) * 0.55, k => {
          if (rear) k.use(lamp(l.color ?? 0xc3140c, LAMP[l.lamp || "tail"])).box(r * 2, u[3] ?? r * 0.6, 0.02, 0.006);
          else { k.use(M.reflector).lathe([[r, 0.012], [r * 0.86, -0.008], [r * 0.5, -0.02]], 20, "z"); k.use(lamp(0xe4ecf4, LAMP.head)).ball(r * 0.66, 14, 1, 1, 0.45); }
        });
      }
      for (const u of l.strips || []) {
        const pts = u.map(([x, y]) => { const a = probe("z", x, y, rear ? -1 : 1); return [a.p.x, a.p.y, a.p.z - (rear ? -1 : 1) * 0.016]; });
        k.use(lamp(l.color ?? (rear ? 0xd0150c : 0xeef3f8), LAMP[l.lamp || (rear ? "tail" : "head")])).tube(pts, 0.0085, 6, { steps: 5 });
      }
      g.mirror(g => g.use(rear ? { c: 0x6e0705, r: 0.05, l: LAMP.tail } : { c: 0xffffff, r: 0.03 }).surface(S, us, vs, { keep: inside, offset: -0.001 }));
    }
    for (const v of vents) {
      const d = v.on ? 0 : v.rear ? -1 : 1, depth = v.depth ?? 0.06, near = place(v);
      if (d) k.use({ c: v.color ?? 0x0b0c0d, r: 0.7 }).surface(sunk(d, depth), us, vs, { keep: unsink(p => near(p) + 0.012, d, depth) });
      else k.use({ c: v.color ?? 0x0b0c0d, r: 0.7 }).surface(S, us, vs, { keep: p => near(p) + 0.03, offset: -depth });
      if (v.bars && fine) for (let i = 0; i < v.bars; i++) {
        const ys = v.poly.map(q => q[1]), y = lerp(Math.min(...ys), Math.max(...ys), (i + 0.5) / v.bars), w = Math.max(...v.poly.map(q => q[0])), pts = [];
        // Bars bow with the nose: a parabola through two solid readings of the skin.
        const x1 = w * 0.45, x2 = w * 0.92, d = v.rear ? -1 : 1, z1 = probe("z", x1, y, d).p.z, z2 = probe("z", x2, y, d).p.z, bow = (z2 - z1) / (x2 * x2 - x1 * x1);
        for (let j = 0; j <= 6; j++) { const x = w * 1.02 * j / 6; if (v.in(x, y) > -0.004 || j === 0) pts.push([x, y, z1 + bow * (x * x - x1 * x1) - d * 0.016]); }
        if (pts.length > 2) k.use(v.barMat || M.chrome).tube(pts, v.barSize ?? 0.0055, 5, { flat: 0.7, cap: false });
      }
      // Honeycomb is drawn by the shader: material channel p = 0.1 marks it.
      if (v.mesh) k.use({ c: 0x2b2d30, r: 0.45, m: 0.7, p: 0.1 }).surface(d ? sunk(d, 0.014) : S, us, vs, { keep: d ? unsink(near, d, 0.014) : near, offset: d ? 0 : -0.014 });
      if (v.frame) k.use(v.frame).bead(other.filter(e => Math.abs(place(v)(e[0])) < 0.004), v.frameSize ?? 0.022, 0.008);
    }
    // Trim panels behind the glass: doors, pillars, roof lining.
    const cabin = p => Math.min(p.z - (s.cabin[0]), s.cabin[1] - p.z, p.y - 0.3);
    k.use(M.trim).surface(S, us2, vs2, { offset: 0.03, flip: true, keep: p => Math.min(cabin(p), (s.belt0 ?? 0.86) - p.y) });
    k.use(M.headliner).surface(S, us2, vs2, { offset: 0.022, flip: true, keep: p => Math.min(cabin(p), p.y - (s.belt0 ?? 0.86), -glass(p)) });
  });
  if (!far) g.mirror(g => g.use({ c: 0xffffff, r: 0.02 }).surface(S, us, vs, { keep: glass, offset: -0.012 }));

  const mount = (axis, a, b, sideSign) => probe(axis, a, b, sideSign);
  const kitApi = { S, probe: mount, fine, far, lamp, s, us, vs };
  if (!far) interior(k, s, probe);
  if (fine || k.q > 0.2) trims(k, s, kitApi);
  s.extra?.(k, kitApi, g);
  if (wheelsIn) for (const [x, z] of [[1, wh.zf], [-1, wh.zf], [1, wh.zr], [-1, wh.zr]]) k.at(x * wh.x, wh.r, z, k => buildWheel(k, { ...wh, style: "cap" }), 0, x < 0 ? Math.PI : 0);
  return kitApi;
}

function interior(k, s, probe) {
  const i = s.interior, fine = k.q > 0.5, [z0, z1] = s.cabin, w = s.cabinWidth ?? 0.62, cloth = i.cloth || { c: 0x2a2523, r: 0.8 };
  k.use(M.trim).at(0, i.floor ?? 0.26, (z0 + z1) / 2, k => k.box(w * 2.1, 0.03, z1 - z0 - 0.06, 0));
  k.at(0, i.floor + 0.13, (z0 + z1) / 2 - 0.1, k => k.box(0.2, 0.24, (z1 - z0) * 0.62, 0.05));
  for (const [x, y, z, sw] of i.seats) k.at(x, y, z, k => seat(k, cloth, sw));
  // Dashboard with a cowl over the dials; right-hand drive.
  const [dy, dz] = i.dash, dw = i.dashWidth ?? 2 * Math.min(w * 1.02, Math.min(probe("x", dz + 0.12, dy + 0.08).p.x, probe("x", dz + 0.12, dy - 0.04).p.x) - 0.09);
  k.use(i.dashMat || M.dash).at(0, dy, dz, k => { k.box(dw, 0.2, 0.34, 0.07); k.at(0, -0.17, 0.08, k => k.box(dw * 0.98, 0.26, 0.24, 0.05)); k.at(-i.wheelX, 0.105, -0.05, k => k.box(0.36, 0.07, 0.24, 0.03)); });
  if (!fine) return;
  if (i.wood) k.use({ c: 0x4a2712, r: 0.22 }).at(0, dy + 0.01, dz - 0.171, k => k.box(dw * 0.96, 0.13, 0.012, 0.004));
  k.use(lamp(0x4c6272, LAMP.dash)).at(-i.wheelX, dy + 0.075, dz - 0.178, k => { for (const x of [-0.075, 0.075]) k.at(x, 0, 0, k => k.lathe([[0.047, 0], [0.052, 0]], 18, "z")); if (!i.wood) k.at(i.wheelX, 0.0, 0.0, k => k.box(0.22, 0.1, 0.006, 0.002)); });
  if (fine) { k.use(M.plastic); for (const x of [-0.3, 0.0, 0.3]) k.at(x + 0.02, dy - 0.02, dz - 0.178, k => k.box(0.12, 0.035, 0.01, 0.003)); }
  if (!s.hero) k.at(-i.wheelX, i.wheel[0], i.wheel[1], k => steeringWheel(k, i.wood), -0.42);
  k.use(M.plastic).at(0, i.floor + 0.26, dz - 0.5, k => { k.tube([[0, 0, 0], [0, 0.12, -0.01]], 0.01, 6); k.at(0, 0.14, -0.01, k => k.ball(0.024, 10)); });
  k.use(M.gloss).at(0, i.mirrorY ?? dy + 0.33, i.mirrorZ ?? dz - 0.35, k => k.box(0.2, 0.055, 0.025, 0.01));
  for (const f of i.extra || []) f(k);
}
/** Seated figure in overalls and a full-face helmet, arms reaching for a wheel or bars at (0, reachY, reachZ). */
export function driverFigure(k, { suit = 0x1d2733, helmet = 0xe9e4d8, stripe = 0xb8301c, reachY = 0.02, reachZ = 0.42, grip = 0.15, legs = true } = {}) {
  const cloth = { c: suit, r: 0.9 };
  k.use(cloth).surface((u, v, o) => { const a = v * Math.PI * 2, y = -0.3 + u * 0.56, w = u < 0.8 ? 0.155 + 0.07 * Math.sin(u * 2.4) : lerp(0.222, 0.055, (u - 0.8) / 0.2), c = Math.cos(a), s = Math.sin(a); o.set(Math.sign(c) * Math.abs(c) ** 0.8 * w, y, Math.sign(s) * Math.abs(s) ** 0.8 * w * 0.58 - 0.05 + u * 0.02); }, k.seg(12), k.seg(16));
  k.mirror(k => {
    k.use(cloth).tube([[0.19, 0.13, -0.03], [0.265, -0.06, 0.1], [grip, reachY, reachZ]], t => 0.055 - t * 0.02, 9); k.use(M.plastic).at(grip, reachY, reachZ, k => k.ball(0.043, 9, 1, 1.1, 0.9));
    if (legs) { k.use(cloth).tube([[0.09, -0.27, 0], [0.13, -0.2, 0.36], [0.12, -0.46, 0.68]], t => 0.085 - t * 0.03, 9); k.use(M.plastic).at(0.12, -0.5, 0.74, k => k.box(0.09, 0.08, 0.24, 0.03)); }
  });
  k.at(0, 0.37, 0.0, k => { k.use({ c: helmet, r: 0.16 }).ball(0.133, 20, 0.92, 1.06, 1.12); k.use({ c: stripe, r: 0.16 }).at(0, 0.004, -0.002, k => k.ball(0.134, 18, 0.24, 1.06, 1.12)); const B = (r, w) => (u, v, o) => { const a = u * Math.PI * 2, b = v * Math.PI; o.set(Math.cos(a) * Math.sin(b) * r * w, Math.cos(b) * r * 1.06, Math.sin(a) * Math.sin(b) * r * 1.12); };
    k.use(M.gloss).surface(B(0.1355, 0.93), k.seg(24), k.seg(16), { keep: p => Math.min(p.z - 0.035, 0.04 - Math.abs(p.y - 0.018)) }); k.use({ c: helmet, r: 0.2 }).at(0, -0.075, 0.09, k => k.box(0.15, 0.075, 0.11, 0.035)); });
}
export function steeringWheel(k, wood) {
  k.use(wood ? { c: 0x3a1d0d, r: 0.25 } : M.plastic).tube(Array.from({ length: 13 }, (_, j) => { const a = j / 12 * Math.PI * 2; return [Math.cos(a) * 0.178, Math.sin(a) * 0.178, 0]; }), 0.014, 8, { closed: true });
  k.use(wood ? M.chrome : M.plastic); for (const a of [0, Math.PI, -Math.PI / 2]) k.tube([[0, 0, 0.03], [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0]], 0.013, 6, { flat: 0.4, up: new V3(0, 0, 1) });
  k.at(0, 0, 0.03, k => k.cyl(0.045, 0.03, 16, "z")); k.use(M.plastic).at(0, 0, 0.12, k => k.cyl(0.025, 0.18, 8, "z"));
}

function trims(k, s, { probe, fine }) {
  const wh = s.wheels;
  k.mirror(k => {
    // Door mirrors.
    if (s.mirror) {
      const [z, y] = s.mirror, a = probe("x", z, y), m = s.mirrorSize ?? 1;
      if (s.chromeMirror) { k.use(M.chrome).tube([[a.p.x - 0.01, y, z], [a.p.x + 0.07, y + 0.05, z + 0.01]], 0.009, 6); k.at(a.p.x + 0.09, y + 0.075, z, k => { k.ball(0.06, 14, 1, 1, 0.62); k.use(M.gloss).at(0, 0, -0.022, k => k.cyl(0.05, 0.02, 16, "z")); }); }
      else { k.use(M.plastic).tube([[a.p.x - 0.02, y - 0.02, z + 0.02], [a.p.x + 0.07 * m, y + 0.01, z]], 0.018, 6, { flat: 0.6 }); k.use(s.mirrorMat || M.coat).at(a.p.x + 0.12 * m, y + 0.055 * m, z, k => { k.surface((u, v, o) => { const b = u * Math.PI * 2, c = v * Math.PI / 2; o.set(Math.sign(Math.cos(b)) * Math.abs(Math.cos(b)) ** 0.6 * Math.sin(c) * 0.11 * m, Math.sign(Math.sin(b)) * Math.abs(Math.sin(b)) ** 0.6 * Math.sin(c) * 0.072 * m, Math.cos(c) * 0.085 * m - 0.03); }, k.seg(18), k.seg(6)); k.use(M.gloss).at(0, 0, -0.026, k => k.box(0.2 * m, 0.125 * m, 0.012, 0.005)); }); }
    }
    for (const [z, y] of fine ? s.handles || [] : []) { const a = probe("x", z, y); k.use(s.chromeHandles ? M.chrome : M.coat).at(a.p.x + 0.016, y, z, k => k.box(0.018, 0.024, 0.15, 0.008)); k.use(M.black).at(a.p.x - 0.004, y - 0.005, z + 0.01, k => k.box(0.012, 0.04, 0.1, 0.004)); }
    if (s.sideStrip) { const pts = []; const [z0, z1, y0, y1, r, mat] = s.sideStrip; for (let i = 0; i <= 10; i++) { const z = lerp(z0, z1, i / 10), y = lerp(y0, y1, i / 10), a = probe("x", z, y); pts.push([a.p.x + 0.004, y, a.p.z]); } k.use(mat || M.chrome).tube(pts, r, 6, { steps: 2 }); }
    if (s.wipers && fine) for (const [x0, z0, x1, z1] of s.wipers) { const a = probe("y", Math.abs(x0), z0), pts = [0, 0.33, 0.66, 1].map(t => { const x = lerp(x0, x1, t), z = lerp(z0, z1, t), q = probe("y", Math.abs(x), z); return [x, q.p.y + 0.012, z]; }); k.use(M.plastic).tube(pts, 0.006, 5); k.at(x0, a.p.y + 0.006, z0, k => k.cyl(0.014, 0.02, 8)); }
  });
  // Calipers sit still while the wheel turns.
  if (fine) for (const [z, big] of [[wh.zf, 1], [wh.zr, 0.85]]) k.mirror(k => k.at(wh.x + 0.004, wh.r, z, k => k.at(0, 0, 0, k => k.at(0, (wh.rim ?? wh.r * 0.68) * 0.62, 0, k => k.use({ c: s.caliper ?? 0x3a3c3f, r: 0.4 }).box(0.05, 0.075 * big, 0.15 * big, 0.014)), z > 0 ? -1.75 : 1.75)));
  for (const p of s.plates || []) { const a = probe("z", 0, p.y, p.rear ? -1 : 1), d = p.rear ? -1 : 1; k.at(0, p.y, a.p.z + d * (p.out ?? 0.012), k => { k.use(M.plastic).box(p.w * 1.03, p.h * 1.12, 0.012, 0.004); k.use(M.plate).at(0, 0, d * 0.008, k => k.box(p.w, p.h, 0.004, 0.001)); k.use(M.plastic); if (fine) { let x = -p.w * 0.32; for (const c of "S 2107") { if (c === " ") { x += p.w * 0.07; continue; } glyph(k, c, x * d * (p.rear ? 1 : 1), p.h * 0.56, d); x += p.w * 0.125; } } }, 0); }
  for (const [x, y, z, r, len, flat] of s.exhausts || []) for (const sx of x ? [1, -1] : [0]) { if (s.exhaustOneSide && sx < 0) continue; k.at(x * (sx || 1), y, z, k => { k.use(M.chrome).lathe([[r, len / 2], [r * 1.02, -len / 2], [r * 0.9, -len / 2], [r * 0.86, len * 0.3]], 18, "z"); k.use(M.black).at(0, 0, len * 0.2, k => k.cyl(r * 0.86, 0.01, 14, "z")); }, 0, 0, 0, 1, flat ?? 1, 1); }
}
// Seven-segment strokes are enough for a number plate at play distance.
const SEG = { S: "acdfg", 2: "abdeg", 1: "bc", 0: "abcdef", 7: "abc" };
function glyph(k, ch, x, h, d) {
  const w = h * 0.52, t = h * 0.15, on = SEG[ch] || "";
  const bar = (cx, cy, bw, bh) => k.at(x + cx * d, cy, d * 0.0112, k => k.box(bw, bh, 0.002, 0));
  if (on.includes("a")) bar(0, h / 2, w, t); if (on.includes("g")) bar(0, 0, w, t); if (on.includes("d")) bar(0, -h / 2, w, t);
  const l = -w / 2, r = w / 2;
  if (on.includes("f")) bar(l, h / 4, t, h / 2 + t); if (on.includes("e")) bar(l, -h / 4, t, h / 2 + t); if (on.includes("b")) bar(r, h / 4, t, h / 2 + t); if (on.includes("c")) bar(r, -h / 4, t, h / 2 + t);
}
