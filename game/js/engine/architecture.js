// Procedural coastal-town architecture. A building spec (footprint, floors,
// style, roof, palette) becomes one merged mesh at two levels of detail.
// Local space: origin at the footprint centre on the ground, front faces +z.
import { L } from "./materials.js";
import { Shape } from "./shape.js";
import { rng, noise } from "./world-map.js";

const F = 3.2, BAY = 3.2, DEEP = 0.24, HALL = 1.92, DOOR = 1.34, DOOR_H = 2.28;
export const CEILING = 3.08;

const LIMEWASH = [0xe2c594, 0xe9e0cd, 0xdcae92, 0xece8df, 0xc9d0bb, 0xccd0ca, 0xdfc0ad, 0xd6cdb9, 0xe6d2a6, 0xd3a27c, 0xe4d9c6, 0xcfc3b8];
const JOINERY = [0x3c5546, 0x5a7482, 0x54392b, 0x567672, 0x6a312b, 0x83857d, 0x2f4152, 0x7a6a4a, 0x46543c, 0x8c9a94];
const DOORS = [0x35503f, 0x3a4f60, 0x5b2f28, 0x4d3626, 0x2f3b36, 0x6e5a34, 0x51636a];
const FRAMES = [0xe9e5da, 0xe9e5da, 0xdcd6c6, 0x4b3a2c, 0x3f5145];
const IVY = [0x3f5a22, 0x4d6b2a, 0x35501f, 0x5d7a33, 0x2f4720];
const BLOOMS = [0xb8323e, 0xd86a86, 0xe9e3dd, 0x8f4aa0, 0xe0a13a];
const STONE = 0xc6b89e, IRON = 0x26282a, OAK = 0x5c4632, OAK_DARK = 0x3d2e21, OAK_GREY = 0x8b7d6a;

export function hashText(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

/** Every choice that gives a building its character, fixed by its id. */
export function describe(spec) {
  const r = rng(hashText(spec.id) ^ 0x5bd1), style = spec.hall ? "civic" : spec.kind === "hangar" ? "hangar" : spec.kind === "archive" ? "archive" : spec.style || "cottage";
  const wash = LIMEWASH[(spec.palette * 2 + Math.floor(r() * 5)) % LIMEWASH.length];
  const d = {
    id: spec.id, name: spec.name, kind: spec.kind, style, w: spec.w, d: spec.d, floors: spec.floors, h: spec.h, cols: spec.cols, rows: spec.rows, r,
    wash, shutter: pick(r, JOINERY), door: pick(r, DOORS), frame: pick(r, FRAMES),
    wall: r() < 0.3 ? "plasterworn" : "plaster", lower: null, lowerTint: 0xffffff, plinth: "rubble", plinthH: 0.42 + r() * 0.4,
    winW: 0.94 + r() * 0.16, winH: 1.32 + r() * 0.22, sill: 0.95, arch: r() < 0.3, bars: 2 + Math.floor(r() * 2), shutters: r() < 0.8, surround: r() < 0.55,
    quoins: false, timber: false, jetty: 0, cornice: false, balcony: false, shopfront: !!spec.shop, ivy: r() < 0.4, boxes: r() < 0.55,
    roof: { type: spec.roof === "flat" ? "flat" : "gable", layer: "rooftile", tint: pick(r, [0xffffff, 0xf2dccb, 0xffe9d8, 0xe3d0c4, 0xfff2e6]), pitch: spec.roof === "steep" ? 0.86 : 0.64, along: spec.w >= spec.d * 1.15 || r() < 0.55 ? "x" : "z", dormers: 0 },
    lean: (r() - 0.5) * 0.05, sag: 0.05 + r() * 0.07, chimneys: 1 + (r() < 0.4),
  };
  if (style === "cottage") {
    if (r() < 0.55) { d.wall = "rubble"; d.wash = 0xf4ecdd; d.lower = null; }
    d.ivy = r() < 0.7; d.boxes = true; d.winH = 1.18 + r() * 0.12; d.arch = false; d.surround = d.wall === "rubble";
    if (spec.roof === "steep") d.roof.dormers = 1 + Math.floor(r() * 2);
  } else if (style === "timber") {
    d.timber = true; d.jetty = 0.26; d.shutters = r() < 0.25; d.bars = 4; d.frame = 0x4b3a2c; d.surround = false; d.arch = false;
    d.lower = pick(r, ["rubble", "brick", "plaster"]); d.lowerTint = d.lower === "plaster" ? wash : 0xf0e6da; d.wash = pick(r, [0xe9e0cd, 0xe2c594, 0xece8df, 0xdcc7a2]);
    if (spec.roof === "steep") d.roof.dormers = 2;
  } else if (style === "townhouse") {
    d.quoins = true; d.cornice = true; d.balcony = true; d.winH = 1.62; d.sill = 0.82; d.shutters = true; d.surround = true;
    if (spec.roof === "steep") { d.roof.layer = "slate"; d.roof.tint = 0xffffff; d.roof.dormers = 2; d.roof.type = "hip"; }
  } else if (style === "stone") {
    d.wall = "ashlar"; d.wash = pick(r, [0xffffff, 0xf0e6d6, 0xe6dfd2]); d.quoins = true; d.cornice = true; d.surround = true; d.arch = true; d.shutters = r() < 0.6;
  } else if (style === "shop") {
    d.shopfront = true; d.cornice = true; d.balcony = spec.id === "bakery" ? false : r() < 0.6; d.quoins = r() < 0.5; d.winH = 1.5;
    if (r() < 0.4) { d.wall = "brick"; d.wash = 0xf2e4da; d.surround = true; }
    if (spec.roof === "steep") d.roof.dormers = 2;
  } else if (style === "archive") {
    d.wall = "ashlar"; d.wash = 0xf4ecdf; d.quoins = false; d.cornice = true; d.arch = true; d.surround = true; d.shutters = false; d.winW = 1.18; d.winH = 1.5; d.sill = 0.8; d.bars = 4; d.boxes = d.ivy = false;
    d.roof = { ...d.roof, type: "hip", layer: "slate", tint: 0xffffff, pitch: 0.5 }; d.frame = 0x3b4a42; d.balcony = false;
  } else if (style === "hangar") {
    d.shutters = d.boxes = d.ivy = d.balcony = false; d.wall = "brick"; d.wash = 0xeadbd0; d.roof.type = "vault"; d.chimneys = 0; d.arch = false; d.surround = false; d.frame = 0x3a4540; d.bars = 4;
  } else if (style === "civic") {
    d.wall = "ashlar"; d.wash = 0xfaf2e4; d.shutters = d.boxes = d.ivy = d.balcony = false; d.cornice = true; d.arch = true; d.surround = true; d.winW = 1.25; d.winH = 1.8; d.sill = 0.85; d.bars = 4; d.frame = 0xe9e5da; d.chimneys = 0; d.plinth = "limestone"; d.lean = 0; d.sag = 0;
  }
  if (spec.kind === "hut") { d.wall = "oak"; d.wash = OAK_GREY; d.plinthH = 0.15; d.surround = d.arch = d.quoins = d.cornice = d.balcony = false; }
  if (spec.look) Object.assign(d, spec.look, { roof: { ...d.roof, ...spec.look.roof } });
  if (d.wall === "rubble" || d.wall === "ashlar") d.plinth = d.wall === "ashlar" ? "limestone" : "rubble";
  return d;
}

// Where openings go. Shared by both levels of detail, so the swap is invisible.
function layout(d) {
  const r = rng(hashText(d.id) ^ 0x77), faces = [];
  for (let k = 0; k < 4; k++) {
    const long = k % 2 === 0, bays = long ? d.cols : d.rows, half = (long ? d.w : d.d) / 2, off = (long ? d.d : d.w) / 2;
    const face = { k, ry: [0, Math.PI / 2, Math.PI, -Math.PI / 2][k], half, off, open: [] };
    for (let f = 0; f < d.floors; f++) for (let b = 0; b < bays; b++) {
      const s = -half + (b + 0.5) * (half * 2 / bays), mid = b === Math.floor(bays / 2);
      if (k === 0 && f === 0 && mid) { face.open.push({ kind: "door", s: 0, w: DOOR, y0: 0, y1: DOOR_H, f }); continue; }
      if (k === 0 && f === 0 && d.shopfront) { face.open.push({ kind: "shop", s, w: Math.min(2.35, half * 2 / bays - 0.7), y0: 0.62, y1: 2.42, f }); continue; }
      if (k === 0 && f === 0 && d.style === "hangar") continue;
      if (k === 0 && f === 1 && mid && d.balcony) { face.open.push({ kind: "french", s, w: 1.16, y0: f * F + 0.12, y1: f * F + 2.32, f }); continue; }
      if (k !== 0 && r() < (d.style === "civic" || d.style === "archive" ? 0 : k === 2 ? 0.34 : 0.2)) continue;
      const shift = d.style === "cottage" ? (r() - 0.5) * 0.5 : 0, small = d.style === "cottage" && r() < 0.2;
      const h = (f && d.style !== "archive" ? d.winH * 0.93 : d.winH) * (small ? 0.7 : 1), w = d.winW * (small ? 0.75 : 1), y0 = f * F + d.sill + (small ? 0.35 : 0);
      face.open.push({ kind: "window", s: s + shift, w, y0, y1: y0 + h, rise: d.arch && f === 0 ? w * (d.style === "civic" || d.style === "archive" ? 0.5 : 0.16) : 0, f });
    }
    faces.push(face);
  }
  return faces;
}

const TAU = Math.PI * 2;
const uniq = list => [...new Set(list.map(n => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);

/** Wall with real holes: grid cells around the openings, reveals and arched heads. */
export function wall(S, half, y0, y1, holes, fine) {
  const xs = [-half, half], ys = [y0, y1, y1 - 0.45];
  if (y0 < 0.1) ys.push(0.35, 0.8, 1.3);
  for (const o of holes) {
    const top = o.y1 + (o.rise || 0);
    xs.push(o.s - o.w / 2, o.s + o.w / 2); ys.push(o.y0, top);
    if (fine) { xs.push(o.s - o.w / 2 - 0.3, o.s + o.w / 2 + 0.3); ys.push(Math.max(y0, o.y0 - 0.95)); }
  }
  const X = uniq(xs).filter(x => Math.abs(x) <= half + 1e-3), Y = uniq(ys).filter(y => y >= y0 - 1e-3 && y <= y1 + 1e-3);
  const base = S.dirt;
  const stain = (x, y) => {
    let s = Math.max(base, y > y1 - 0.1 ? 0.5 : 0);
    for (const o of holes) if (Math.abs(x - o.s) < o.w / 2 + 0.05 && y <= o.y0 + 0.01 && y > o.y0 - 0.94) s = Math.max(s, 0.85 * (1 - (o.y0 - y) / 0.95));
    return s;
  };
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
    const [a, b, c, e] = [X[i], X[i + 1], Y[j], Y[j + 1]], mx = (a + b) / 2, my = (c + e) / 2;
    if (holes.some(o => Math.abs(mx - o.s) < o.w / 2 && my > o.y0 && my < o.y1 + (o.rise || 0))) continue;
    S.quad([a, c, 0], [b, c, 0], [b, e, 0], [a, e, 0], null, [stain(a, c), stain(b, c), stain(b, e), stain(a, e)]);
  }
  for (const o of holes) {
    const a = o.s - o.w / 2, b = o.s + o.w / 2, z = -DEEP;
    S.quad([a, o.y0, 0], [a, o.y0, z], [a, o.y1, z], [a, o.y1, 0]);
    S.quad([b, o.y0, z], [b, o.y0, 0], [b, o.y1, 0], [b, o.y1, z]);
    if (o.y0 > 0.05) S.quad([a, o.y0, 0], [b, o.y0, 0], [b, o.y0, z], [a, o.y0, z]);
    if (!o.rise) { S.quad([a, o.y1, z], [b, o.y1, z], [b, o.y1, 0], [a, o.y1, 0]); continue; }
    const n = 8, top = o.y1 + o.rise, at = i => { const t = Math.PI * (1 - i / n); return [o.s + Math.cos(t) * o.w / 2, o.y1 + Math.sin(t) * o.rise]; };
    for (let i = 0; i < n; i++) {
      const p = at(i), q = at(i + 1);
      S.quad([p[0], p[1], 0], [q[0], q[1], 0], [q[0], top, 0], [p[0], top, 0]);
      S.quad([p[0], p[1], z], [q[0], q[1], z], [q[0], q[1], 0], [p[0], p[1], 0]);
    }
  }
}

export function glass(S, s, y0, y1, w, z, seed, dirt = 0.12, tint = 0xffffff) {
  S.use(L.glass, tint, { sway: w / 2 * 50 / 255, seed, ground: 0, dirt });
  const h = (y0 + y1) / 2, a = w / 2;
  S.quad([s - a, y0, z], [s + a, y0, z], [s + a, y1, z], [s - a, y1, z], [[-a, y0 - h], [a, y0 - h], [a, y1 - h], [-a, y1 - h]]);
}

/** Box-section member seen from the front only: face plus the two sides that catch light. */
function bar(S, x, y, z, w, h, d) { S.box(x, y, z, w, h, d, { skip: "z" }); }

function shutterLeaf(S, x, y0, h, w, z, angle, tint, seed) {
  // Hinged at x; angle 0 lies flat on the wall, folding outwards from there.
  const side = Math.sign(w), W = Math.abs(w);
  S.push(x, y0, z, side * -angle).use(L.paint, tint, { seed, dirt: 0.25 });
  const t = 0.035, c = side * W / 2;
  bar(S, side * 0.035, h / 2, t / 2, 0.07, h, t); bar(S, side * (W - 0.035), h / 2, t / 2, 0.07, h, t);
  for (const y of [0.05, h * 0.5, h - 0.05]) bar(S, c, y, t / 2, W - 0.14, 0.09, t);
  const slats = Math.round(h / 0.085);
  for (let i = 1; i < slats; i++) {
    const y = i * h / slats, a = side * 0.07, b = side * (W - 0.07), [p, q] = a < b ? [a, b] : [b, a];
    if (Math.abs(y - h * 0.5) < 0.07 || y > h - 0.12) continue;
    S.quad([p, y - 0.03, t * 0.8], [q, y - 0.03, t * 0.8], [q, y + 0.035, 0.004], [p, y + 0.035, 0.004]);
  }
  S.quad([Math.min(0, side * W), 0, -0.002], [Math.min(0, side * W), h, -0.002], [Math.max(0, side * W), h, -0.002], [Math.max(0, side * W), 0, -0.002]);
  S.pop();
}

function windowUnit(S, d, o, r, k) {
  const { s, w, y0, y1, rise = 0 } = o, z = -DEEP + 0.03, h = y1 - y0, seed = Math.floor(r() * 250), top = y1 + rise;
  glass(S, s, y0, top, w, z - 0.02, seed);
  S.use(L.paint, d.frame, { seed, dirt: 0.12, ground: 0 });
  const t = 0.065, dp = 0.06;
  bar(S, s - w / 2 + t / 2, (y0 + y1) / 2, z, t, h, dp); bar(S, s + w / 2 - t / 2, (y0 + y1) / 2, z, t, h, dp);
  bar(S, s, y0 + t / 2, z, w, t, dp + 0.02);
  if (rise) {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1 - i / n), b = Math.PI * (1 - (i + 1) / n), f = q => 1 - t / (w / 2) * q;
      const at = (g, q) => [s + Math.cos(g) * w / 2 * f(q), y1 + Math.sin(g) * rise * (rise > w * 0.3 ? f(q) : 1) - (rise > w * 0.3 ? 0 : t * q), z + dp / 2];
      S.quad(at(a, 1), at(b, 1), at(b, 0), at(a, 0));
    }
    bar(S, s, y1, z, w, t * 0.9, dp);
  } else bar(S, s, y1 - t / 2, z, w, t, dp);
  bar(S, s, (y0 + top) / 2, z + 0.005, 0.075, top - y0 - 0.02, dp);
  const thin = 0.026;
  for (const c of [-1, 1]) {
    const cx = s + c * w * 0.25;
    if (d.bars > 3) bar(S, cx, (y0 + y1) / 2, z, thin, h, 0.03);
    for (let i = 1; i <= d.bars; i++) bar(S, cx, y0 + i * h / (d.bars + 1), z, w * 0.5 - 0.06, thin, 0.03);
  }
  // Sill, with a drip nose; stone in masonry walls, oak in timber ones.
  S.use(d.timber ? L.oak : L.limestone, d.timber ? OAK : STONE, { dirt: 0.3, ground: 0 });
  S.box(s, y0 - 0.045, 0.02, w + 0.22, 0.09, 0.2, { bevel: 0.015, skip: "z" });
  if (d.surround) {
    S.use(L.limestone, STONE, { dirt: 0.15, ground: 0.4 });
    const b = 0.13, p = 0.03;
    S.box(s - w / 2 - b / 2, (y0 + y1) / 2, p / 2, b, h, p, { skip: "zyY" }); S.box(s + w / 2 + b / 2, (y0 + y1) / 2, p / 2, b, h, p, { skip: "zyY" });
    if (rise) archBand(S, s, y1, w / 2, rise, b, p + 0.012);
    else S.box(s, y1 + b / 2 + 0.01, p / 2 + 0.01, w + b * 2 + 0.06, b + 0.02, p + 0.02, { skip: "z" });
  } else if (d.wall === "brick" && !rise) {
    S.use(L.brick, 0xe2cabd, { dirt: 0.1 });
    for (let i = 0, n = Math.round(w / 0.085) + 2; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.082;
      S.box(s + x, y1 + 0.12, 0.006, 0.07, 0.23, 0.03, { skip: "zyY", rz: -x * 0.16 });
    }
  }
  if (d.shutters && !d.timber && w < 1.25 && o.f < 3) {
    const lazy = r() < 0.12, sw = w / 2 - 0.01;
    shutterLeaf(S, s - w / 2 - 0.01, y0 - 0.01, h, -sw, 0.045, lazy ? 1.1 + r() * 0.6 : 0.04 + r() * 0.12, d.shutter, seed);
    if (r() > 0.03) shutterLeaf(S, s + w / 2 + 0.01, y0 - 0.01, h, sw, 0.045, r() < 0.1 ? 0.9 + r() * 0.8 : 0.04 + r() * 0.12, d.shutter, seed + 1);
  }
  if (d.boxes && k !== 2 && r() < 0.5) flowerBox(S, s, y0 - 0.02, 0.2, w + 0.02, r);
}

function archBand(S, s, y, a, rise, band, z) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const g0 = Math.PI * (1 - i / n) - 0.012, g1 = Math.PI * (1 - (i + 1) / n) + 0.012, key = i === (n - 1) / 2 ? 1.35 : 1, zz = z * (key > 1 ? 1.7 : 1);
    const p = (g, k) => [s + Math.cos(g) * (a + band * k), y + Math.sin(g) * (rise + band * k)];
    const [A, B, C, D] = [p(g0, 0), p(g1, 0), p(g1, key), p(g0, key)];
    S.quad([...A, zz], [...B, zz], [...C, zz], [...D, zz]);
    S.quad([...D, zz], [...C, zz], [...C, 0], [...D, 0]);
    S.quad([...B, zz], [...A, zz], [...A, 0], [...B, 0]);
  }
}

export function flowerBox(S, x, y, z, w, r, h = 0.17) {
  S.use(L.oak, OAK, { dirt: 0.3, ground: 0 }).box(x, y - h / 2 + 0.06, z, w, h, 0.19, { bevel: 0.01 });
  const bloom = [pick(r, BLOOMS), pick(r, BLOOMS)];
  S.leaves(x, y + 0.12, z + 0.01, w * 0.48, 0.13, 0.12, Math.round(w * 46), 0.085, r, IVY, 0.12);
  S.leaves(x, y + 0.19, z + 0.03, w * 0.47, 0.12, 0.13, Math.round(w * 26), 0.05, r, bloom, 0.12);
  S.leaves(x, y - 0.04, z + 0.10, w * 0.46, 0.12, 0.05, Math.round(w * 14), 0.075, r, IVY, 0.18);
}

/** Creeper that climbs from the ground and thins out at the edges. */
function ivy(S, x, y, w, h, r, holes = []) {
  const clear = (px, py) => !holes.some(o => Math.abs(px - o.s) < o.w / 2 + 0.06 && py > o.y0 - 0.05 && py < o.y1 + (o.rise || 0) + 0.04);
  const stems = 3 + Math.floor(r() * 3);
  S.use(L.oak, OAK_DARK, { ground: 0.3 });
  for (let i = 0; i < stems; i++) {
    let px = x + (r() - 0.5) * w * 0.35, py = 0;
    while (py < h * 0.75) { const nx = px + (r() - 0.5) * 0.35, ny = py + 0.35 + r() * 0.3; if (clear(nx, ny) && clear(px, py)) S.rod(px, py, 0.02, nx, ny, 0.025, 0.014, 4); px = nx; py = ny; }
  }
  const n = Math.round(w * h * 95), spread = r() * 10;
  for (let i = 0; i < n; i++) {
    const u = (r() - 0.5) * 2, t = r(), wide = 0.45 + 0.6 * noise(t * 3.1 + spread, 0.5, 9) - 0.25 * t;
    if (Math.abs(u) > wide || noise(u * 2.2 + spread, t * 4, 5) < 0.30 + 0.25 * t) continue;
    if (!clear(x + u * w / 2, y + t * h)) continue;
    S.use(L.leaf, IVY[Math.floor(r() * IVY.length)], { sway: 0.06, seed: Math.floor(r() * 255), ground: 0, vary: (r() - 0.5) * 0.5 });
    S.leaf(x + u * w / 2, y + t * h, 0.03 + r() * 0.10, (r() - 0.5) * 1.6, -0.5 - r() * 0.9, 0.10 + r() * 0.07);
  }
}

function doorway(S, d, r, z) {
  // Passage through the thick wall into the room, floor to lintel.
  const a = DOOR / 2, in0 = z - DEEP, in1 = z - HALL, side = 1.15, top = 2.3;
  S.use(L.flagstone, 0xffffff, { ground: 0, dirt: 0.25 }).quad([-side, 0.035, z + 0.02], [side, 0.035, z + 0.02], [side, 0.035, in1], [-side, 0.035, in1]);
  S.use(L.plaster, 0x8f8878, { ground: 0.4, dirt: 0.2 });
  S.quad([-side, 0, in0], [-side, 0, in1], [-side, top, in1], [-side, top, in0]);
  S.quad([side, 0, in1], [side, 0, in0], [side, top, in0], [side, top, in1]);
  S.quad([-side, top, in1], [side, top, in1], [side, top, in0], [-side, top, in0]);
  S.quad([-a, 0, in0], [-side, 0, in0], [-side, top, in0], [-a, top, in0]);
  S.quad([side, 0, in0], [a, 0, in0], [a, top, in0], [side, top, in0]);
  // Stands in for the furnished room until it is worth drawing (seed 255 folds it away up close).
  S.use(L.glass, 0x9a8f80, { sway: 0.2, seed: d.closed ? 254 : 255, ground: 0, dirt: 0.4 });
  S.quad([-side, 0.02, in1 + 0.01], [side, 0.02, in1 + 0.01], [side, top, in1 + 0.01], [-side, top, in1 + 0.01], [[-side, -1], [side, -1], [side, 1.3], [-side, 1.3]]);
  // Panelled leaf, standing open against the passage wall.
  S.push(-a + 0.02, 0.04, in0 + (d.closed ? 0.05 : -0.02), d.closed ? 0 : 1.42).use(L.paint, d.door, { seed: 9, dirt: 0.2, ground: 0.5 });
  const W = DOOR - 0.06, H = DOOR_H - 0.08;
  S.box(W / 2, H / 2, 0, W, H, 0.05);
  for (const [px, py, pw, ph] of [[0.27, 0.42, 0.36, 0.5], [0.73, 0.42, 0.36, 0.5], [0.27, 1.45, 0.36, 1.1], [0.73, 1.45, 0.36, 1.1]]) {
    for (const f of [-1, 1]) S.box(px * W, py, f * 0.027, pw * W, ph, 0.018, { bevel: 0.008, skip: f > 0 ? "z" : "Z" });
  }
  S.use(L.brass, 0xb8924a, { ground: 0 }).drum(W - 0.09, 1.0, 0.03, 0.025, 0.025, 0.05, 6).drum(W - 0.09, 1.0, -0.06, 0.025, 0.025, 0.05, 6);
  S.pop();
  S.use(L.paint, d.frame === 0x4b3a2c ? OAK : d.frame, { dirt: 0.15 });
  bar(S, -a + 0.045, DOOR_H / 2, in0 + 0.05, 0.09, DOOR_H, 0.09); bar(S, a - 0.045, DOOR_H / 2, in0 + 0.05, 0.09, DOOR_H, 0.09); bar(S, 0, DOOR_H - 0.045, in0 + 0.05, DOOR, 0.09, 0.09);
  S.push(0, 0, z);
  S.use(L.limestone, 0xc9bda6, { dirt: 0.45 }).box(0, 0.02, 0.17, DOOR + 0.5, 0.05, 0.42, { bevel: 0.015, skip: "y" });
  const b = 0.19;
  if (d.timber) {
    S.use(L.oak, OAK, { dirt: 0.15 });
    S.box(-a - 0.1, DOOR_H / 2, 0.03, 0.2, DOOR_H, 0.12, { skip: "zy", bevel: 0.015 }); S.box(a + 0.1, DOOR_H / 2, 0.03, 0.2, DOOR_H, 0.12, { skip: "zy", bevel: 0.015 });
    S.box(0, DOOR_H + 0.13, 0.05, DOOR + 0.62, 0.26, 0.16, { skip: "z", bevel: 0.02 });
  } else {
    S.use(L.limestone, STONE, { dirt: 0.2 });
    for (const c of [-1, 1]) {
      for (let i = 0; i < 6; i++) { const h = DOOR_H / 6, wide = b + (i % 2) * 0.09; S.box(c * (a + wide / 2), h * (i + 0.5), 0.025, wide, h - 0.012, 0.09, { skip: "z", bevel: 0.012 }); }
    }
    S.box(0, DOOR_H + 0.14, 0.03, DOOR + b * 2 + 0.2, 0.28, 0.11, { skip: "z", bevel: 0.015 });
    if (d.style === "townhouse" || d.style === "stone" || d.style === "archive" || d.style === "civic") {
      S.box(0, DOOR_H + 0.33, 0.13, DOOR + b * 2 + 0.44, 0.1, 0.34, { skip: "z", bevel: 0.02 });
      for (const c of [-1, 1]) S.box(c * (a + 0.12), DOOR_H + 0.18, 0.13, 0.14, 0.24, 0.24, { skip: "z", bevel: 0.03 });
    } else if (!d.shopfront) {
      // Tiled hood on oak brackets.
      const w = DOOR + 0.9, y = DOOR_H + 0.42;
      S.use(L.oak, OAK, { ground: 0 });
      for (const c of [-1, 1]) { S.box(c * (a + 0.26), y + 0.02, 0.36, 0.09, 0.09, 0.72, { skip: "z" }); S.rod(c * (a + 0.26), y - 0.5, 0.04, c * (a + 0.26), y - 0.02, 0.6, 0.035, 4); }
      S.use(L.rooftile, d.roof.tint, { ground: 0, dirt: 0.15 });
      S.quad([-w / 2, y + 0.06, 0.82], [w / 2, y + 0.06, 0.82], [w / 2, y + 0.5, 0], [-w / 2, y + 0.5, 0]);
      tileNoses(S, -w / 2, w / 2, y + 0.055, 0.83, d.roof.tint);
      S.use(L.oak, OAK_DARK, { ground: 0 }).quad([-w / 2, y + 0.45, 0], [w / 2, y + 0.45, 0], [w / 2, y + 0.01, 0.82], [-w / 2, y + 0.01, 0.82]);
    }
  }
  S.pop();
}

/** Row of half-round tile ends along an eave: this silhouette sells the roof. */
function tileNoses(S, x0, x1, y, z, tint, step = 0.206) {
  S.use(L.rooftile, tint, { ground: 0, dirt: 0.1 });
  const n = Math.max(1, Math.round((x1 - x0) / step)), w = (x1 - x0) / n, r = w * 0.46;
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * w, hang = ((i * 7919) % 13) / 13 * 0.03;
    let p = [x - r, y - 0.02];
    for (let k = 1; k <= 4; k++) {
      const a = Math.PI * (1 - k / 4), q = [x + Math.cos(a) * r, y - 0.02 + Math.sin(a) * r * 0.75];
      S.quad([p[0], p[1], z + hang], [q[0], q[1], z + hang], [q[0], q[1] + 0.13, z - 0.22], [p[0], p[1] + 0.13, z - 0.22]);
      S.quad([p[0], p[1] - 0.018, z + hang], [q[0], q[1] - 0.018, z + hang], [q[0], q[1], z + hang], [p[0], p[1], z + hang]);
      p = q;
    }
  }
}

function lantern(S, x, y, z, lamps, s = 1) {
  S.use(L.metal, IRON, { ground: 0 });
  S.rod(x, y + 0.26 * s, z, x, y + 0.26 * s, z + 0.3 * s, 0.014 * s, 5); S.rod(x, y + 0.02 * s, z, x, y + 0.24 * s, z + 0.28 * s, 0.009 * s, 4);
  lanternHead(S, x, y - 0.12 * s, z + 0.3 * s, s);
  lamps?.push({ x, y, z: z + 0.3 * s });
}
export function lanternHead(S, x, y, z, s = 1) {
  S.use(L.lamp, 0xffffff, { ground: 0, seed: (x * 37 + z * 91) & 255 }).drum(x, y - 0.12 * s, z, 0.06 * s, 0.1 * s, 0.25 * s, 6, { top: false });
  S.use(L.metal, IRON, { ground: 0 });
  S.drum(x, y + 0.13 * s, z, 0.135 * s, 0.02 * s, 0.12 * s, 6, { top: false }).drum(x, y - 0.15 * s, z, 0.045 * s, 0.07 * s, 0.035 * s, 6, { bottom: true });
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, c = Math.sin(a), n = Math.cos(a); S.rod(x + c * 0.062 * s, y - 0.12 * s, z + n * 0.062 * s, x + c * 0.102 * s, y + 0.13 * s, z + n * 0.102 * s, 0.006 * s, 3); }
  S.drum(x, y + 0.24 * s, z, 0.018 * s, 0.01 * s, 0.05 * s, 5);
}

function shopFront(S, d, o, r, signs) {
  const { s, w, y0, y1 } = o, z = -0.16, seed = Math.floor(r() * 200);
  glass(S, s, y0, y1, w, z, seed, 0.05);
  S.use(L.paint, d.shutter, { seed, dirt: 0.15 });
  const t = 0.09;
  bar(S, s - w / 2 + t / 2, (y0 + y1) / 2, z + 0.04, t, y1 - y0, 0.09); bar(S, s + w / 2 - t / 2, (y0 + y1) / 2, z + 0.04, t, y1 - y0, 0.09);
  bar(S, s, y1 - t / 2, z + 0.04, w, t, 0.09); bar(S, s, y0 + t / 2, z + 0.05, w, t, 0.12);
  for (const c of [-1 / 6, 1 / 6]) bar(S, s + c * w, (y0 + y1) / 2, z + 0.03, 0.05, y1 - y0, 0.06);
  bar(S, s, y1 - 0.42, z + 0.03, w, 0.045, 0.06);
  // Stall riser and pilasters stand proud of the wall.
  S.box(s, y0 / 2, 0.03, w + 0.24, y0, 0.07, { skip: "zy" });
  for (const c of [-1, 0, 1]) S.box(s + c * w * 0.33, y0 * 0.52, 0.075, w * 0.27, y0 * 0.6, 0.025, { skip: "z", bevel: 0.01 });
  S.box(s, y0 + 0.02, 0.06, w + 0.3, 0.07, 0.2, { skip: "z", bevel: 0.012 });
  for (const c of [-1, 1]) S.box(s + c * (w / 2 + 0.12), 1.32, 0.05, 0.2, 2.64, 0.1, { skip: "zy", bevel: 0.012 });
}

function fascia(S, d, signs, awn) {
  const half = d.w / 2 - 0.25, y = 2.86;
  S.use(L.paint, d.shutter, { dirt: 0.15, ground: 0 });
  S.box(0, y, 0.07, half * 2, 0.44, 0.14, { skip: "z", bevel: 0.015 });
  S.box(0, y + 0.27, 0.13, half * 2 + 0.16, 0.1, 0.28, { skip: "z", bevel: 0.03 });
  S.box(0, y - 0.24, 0.09, half * 2 + 0.06, 0.05, 0.2, { skip: "z", bevel: 0.015 });
  for (const c of [-1, 1]) S.box(c * half, y - 0.02, 0.14, 0.2, 0.56, 0.26, { skip: "z", bevel: 0.03 });
  if (signs) sign(S, signs(d.name, "fascia"), 0, y, 0.146, Math.min(half * 1.5, 4.6), 0.34);
  if (awn) awning(S, 0, 2.6, 0.12, Math.min(d.w * 0.62, 5.4), 1.35, awn);
}
export function sign(S, rect, x, y, z, w, h, glow = 0.5) {
  if (!rect) return;
  const [u0, v0, u1, v1] = rect;
  S.use(L.sign, 0xffffff, { ground: 0, sway: glow });
  S.quad([x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
}

export function awning(S, x, y, z, w, reach, tints) {
  const n = Math.round(w / 0.3), drop = 0.62;
  const at = t => [y - drop * t - 0.06 * Math.sin(t * Math.PI), z + reach * t];
  for (let i = 0; i < n; i++) {
    const a = x - w / 2 + i * w / n, b = a + w / n;
    S.use(L.canvas, tints[i % tints.length], { ground: 0, dirt: 0.12, sway: 0.02 });
    for (let k = 0; k < 3; k++) { const [y0, z0] = at(k / 3), [y1, z1] = at((k + 1) / 3); S.quad([a, y1, z1], [b, y1, z1], [b, y0, z0], [a, y0, z0]); S.quad([a, y0 - 0.01, z0], [b, y0 - 0.01, z0], [b, y1 - 0.01, z1], [a, y1 - 0.01, z1]); }
    const [ye, ze] = at(1), m = (a + b) / 2;
    S.use(L.canvas, tints[i % tints.length], { ground: 0, dirt: 0.2, sway: 0.16 });
    for (const f of [0, 1]) {
      const zz = ze + 0.004 - f * 0.008, p = [[a, ye - 0.15, zz], [m, ye - 0.23, zz], [b, ye - 0.15, zz]];
      if (f) { S.quad([b, ye, zz], [m, ye, zz], p[1], p[2]); S.quad([m, ye, zz], [a, ye, zz], p[0], p[1]); } else { S.quad(p[0], p[1], [m, ye, zz], [a, ye, zz]); S.quad(p[1], p[2], [b, ye, zz], [m, ye, zz]); }
    }
  }
  S.use(L.metal, IRON, { ground: 0 });
  for (const c of [-1, 1]) S.rod(x + c * (w / 2 - 0.05), y - 0.75, z - 0.06, x + c * (w / 2 - 0.05), y - drop - 0.02, z + reach - 0.03, 0.013, 5);
  S.rod(x - w / 2, y - drop, z + reach, x + w / 2, y - drop, z + reach, 0.016, 5);
}

function balcony(S, y, w, depth = 0.95) {
  S.use(L.limestone, STONE, { dirt: 0.35, ground: 0 }).box(0, y - 0.07, depth / 2, w, 0.14, depth, { bevel: 0.025, skip: "z" });
  for (const c of [-1, 1]) { const x = c * (w / 2 - 0.3); S.box(x, y - 0.26, 0.2, 0.16, 0.26, 0.4, { bevel: 0.04, skip: "z" }); S.box(x, y - 0.18, 0.5, 0.15, 0.12, 0.3, { bevel: 0.04 }); }
  S.use(L.metal, IRON, { ground: 0 });
  const rail = (ax, az, bx, bz) => {
    const n = Math.max(2, Math.round(Math.hypot(bx - ax, bz - az) / 0.115));
    for (const h of [0.08, 0.96]) S.rod(ax, y + h, az, bx, y + h, bz, h > 0.5 ? 0.021 : 0.012, 5);
    S.rod(ax, y + 0.80, az, bx, y + 0.80, bz, 0.008, 4);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      S.rod(x, y, z, x, y + 0.95, z, i % n ? 0.0075 : 0.017, 4);
      if (i % 3 === 1) S.drum(x, y + 0.42, z, 0.02, 0.02, 0.05, 5);
    }
  };
  const a = w / 2 - 0.05, z = depth - 0.05;
  rail(-a, 0, -a, z); rail(-a, z, a, z); rail(a, z, a, 0);
}

function timberFrame(S, half, bays, y0, y1, holes, r, corner) {
  const t = 0.05, W = 0.21, post = (x, w = W) => S.box(x, (y0 + y1) / 2, t / 2, w, y1 - y0, t, { skip: "zyY", bevel: 0.012 });
  S.use(L.oak, OAK, { dirt: 0.15, ground: 0.4 });
  S.box(0, y0 + 0.12, t / 2 + 0.012, half * 2 + 0.05, 0.24, t + 0.03, { skip: "z", bevel: 0.015 });
  S.box(0, y1 - 0.1, t / 2 + 0.006, half * 2 + 0.02, 0.2, t + 0.012, { skip: "z", bevel: 0.015 });
  for (let i = 0; i <= bays; i++) post(Math.max(-half + 0.12, Math.min(half - 0.12, -half + i * half * 2 / bays)), i % bays ? W : 0.26);
  const run = (ax, ay, bx, by, w = 0.17) => { const l = Math.hypot(bx - ax, by - ay); S.box((ax + bx) / 2, (ay + by) / 2, t / 2 - 0.006, l, w, t, { skip: "zxX", rz: Math.atan2(by - ay, bx - ax) }); };
  for (let i = 0; i < bays; i++) {
    const a = -half + i * half * 2 / bays + W / 2, b = -half + (i + 1) * half * 2 / bays - W / 2, o = holes.find(q => q.s > a && q.s < b);
    if (o) {
      const l = o.s - o.w / 2 - 0.09, q = o.s + o.w / 2 + 0.09;
      post(l, 0.16); post(q, 0.16);
      run(l, o.y0 - 0.13, q, o.y0 - 0.13); run(l, o.y1 + 0.09, q, o.y1 + 0.09);
      if (i === 0 || i === bays - 1) { run(a, y0 + 0.3, l - 0.05, o.y0 + 0.2, 0.15); run(q + 0.05, o.y0 + 0.2, b, y0 + 0.3, 0.15); }
    } else {
      const c = (y0 + y1) / 2;
      if (r() < 0.5) { run(a, y0 + 0.25, b, y1 - 0.25); run(a, y1 - 0.25, b, y0 + 0.25); } else { run(a, c, b, c); post((a + b) / 2, 0.15); run(a, c + 0.95, (a + b) / 2, c + 0.05, 0.14); run((a + b) / 2, c + 0.05, b, c + 0.95, 0.14); }
    }
  }
}

function quoins(S, half, y0, y1, side = 0.42) {
  S.use(L.limestone, STONE, { dirt: 0.15, ground: 0.6 });
  const n = Math.round((y1 - y0) / 0.36), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) for (const c of [-1, 1]) {
    const w = i % 2 ? side : side * 0.62;
    S.box(c * (half - w / 2 + 0.02), y0 + (i + 0.5) * h, 0.012, w, h - 0.014, 0.05, { skip: "z", bevel: 0.014 });
  }
}

function cornice(S, half, y, deep = 0.3) {
  S.use(L.limestone, STONE, { dirt: 0.3, ground: 0 });
  S.box(0, y - 0.2, deep * 0.25, half * 2 + deep * 0.5, 0.14, deep * 0.5, { skip: "z", bevel: 0.03 });
  S.box(0, y - 0.07, deep * 0.5, half * 2 + deep, 0.12, deep, { skip: "z", bevel: 0.025 });
}

// ---- Roofs ---------------------------------------------------------------
/** Tiled slope between an eave line and a ridge line, dipping a little mid-span. */
function slope(S, d, e0, e1, r1, r0, parts = 8) {
  S.use(L[d.roof.layer], d.roof.tint, { ground: 0, dirt: 0.12 });
  // Thatch is timber grain turned to run down the slope.
  const wide = Math.hypot(e1[0] - e0[0], e1[2] - e0[2]) / parts, deep = Math.hypot(r0[0] - e0[0], r0[1] - e0[1], r0[2] - e0[2]) / 3;
  const straw = d.roof.layer === "oak" && ((i, j) => [[j * deep, i * wide], [j * deep, (i + 1) * wide], [(j + 1) * deep, (i + 1) * wide], [(j + 1) * deep, i * wide]].map(p => [p[0] * 0.5, p[1] * 1.4]));
  const mix = (a, b, t) => a.map((q, i) => q + (b[i] - a[i]) * t), rows = 3;
  const at = (i, j) => { const p = mix(mix(e0, e1, i / parts), mix(r0, r1, i / parts), j / rows); return p; };
  for (let i = 0; i < parts; i++) for (let j = 0; j < rows; j++) S.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), straw && straw(i, j), [j ? 0.12 : 0.35, j ? 0.12 : 0.35, 0.12, 0.12]);
}
function ridgeCaps(S, d, a, b, step = 0.38) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(l / step)), slate = d.roof.layer === "slate";
  S.use(slate ? L.metal : L[d.roof.layer], slate ? 0x6d7274 : d.roof.tint, { ground: 0, dirt: 0.2 });
  const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]), pitch = -Math.asin((b[1] - a[1]) / l);
  S.push(...a, yaw, pitch + Math.PI / 2);
  for (let i = 0; i < n; i++) S.drum(0, i * l / n, -0.02, 0.135, 0.12, l / n + 0.03, 6, { from: Math.PI / 2, arc: Math.PI, top: false });
  S.pop();
}
function gutter(S, x0, x1, y, z) {
  S.use(L.paint, 0x4c5250, { ground: 0, dirt: 0.3 });
  S.push(x0, y, z, Math.PI / 2, Math.PI / 2).drum(0, 0, 0, 0.065, 0.065, x1 - x0, 6, { from: -Math.PI / 2, arc: Math.PI, top: false }).pop();
  S.push(x0, y, z, Math.PI / 2, Math.PI / 2).drum(0, 0, 0, 0.055, 0.055, x1 - x0, 6, { from: -Math.PI / 2, arc: Math.PI, top: false, flip: true }).pop();
}
function downpipe(S, x, y, z, reach) {
  S.use(L.paint, 0x4c5250, { ground: 0.6, dirt: 0.25 });
  S.rod(x, y - 0.03, z + reach, x, y - 0.42, z + 0.09, 0.04, 6); S.rod(x, y - 0.42, z + 0.09, x, 0.12, z + 0.09, 0.04, 6); S.rod(x, 0.14, z + 0.09, x, 0.05, z + 0.24, 0.04, 6);
  for (let h = 1; h < y - 0.5; h += 1.7) S.box(x, h, z + 0.06, 0.13, 0.05, 0.12);
}

export function chimney(S, x, y, z, h, r, smoke) {
  const w = 0.62 + r() * 0.2, dp = 0.5;
  S.use(r() < 0.6 ? L.brick : L.rubble, 0xeadbcf, { ground: 0, dirt: 0.3 }).box(x, y + h / 2, z, w, h, dp, { skip: "yY" });
  S.use(L.limestone, 0xb9ab94, { ground: 0, dirt: 0.5 }).box(x, y + h * 0.82, z, w + 0.1, 0.07, dp + 0.1, { bevel: 0.015 }).box(x, y + h + 0.04, z, w + 0.18, 0.1, dp + 0.18, { bevel: 0.03 });
  S.use(L.limestone, 0xa5573a, { ground: 0, dirt: 0.55 });
  const pots = 1 + (r() < 0.6);
  for (let i = 0; i < pots; i++) S.lathe(x + (i - (pots - 1) / 2) * 0.32, y + h + 0.08, z, [[0.12, 0], [0.1, 0.3], [0.135, 0.38], [0.125, 0.44], [0.07, 0.44]], 8);
  smoke?.push({ x, y: y + h + 0.6, z });
}

function pitchedRoof(S, d, _r, fine, out) {
  const r = rng(hashText(d.id) ^ 0xf00f); // own stream, so both levels of detail agree
  const { roof } = d, j = d.jetty, X = d.w / 2 + j, Z = d.d / 2 + j, y = d.h, along = roof.along === "x";
  // Work with the ridge along local x and turn the whole roof when it runs along z.
  const half = along ? X : Z, span = along ? Z : X, eave = 0.42, verge = roof.type === "hip" ? eave : 0.3, rise = span * roof.pitch, k = roof.pitch;
  S.push(0, 0, 0, along ? 0 : Math.PI / 2);
  const E = half + verge, zE = span + eave, yE = y - eave * k + 0.1, yR = y + rise + 0.1, R = roof.type === "hip" ? Math.max(0.4, half - span * 0.8) : E;
  for (const s of [1, -1]) {
    S.push(0, 0, 0, s > 0 ? 0 : Math.PI);
    slope(S, d, [-E, yE, zE], [E, yE, zE], [R, yR, 0], [-R, yR, 0], fine ? 8 : 2);
    if (roof.type === "hip") {
      S.push(0, 0, 0, Math.PI / 2);
      slope(S, d, [-zE, yE, E], [zE, yE, E], [0.001, yR, R], [-0.001, yR, R], fine ? 5 : 1);
      if (fine) { if (roof.layer === "rooftile") tileNoses(S, -zE, zE, yE, E + 0.02, roof.tint); gutter(S, -zE, zE, yE - 0.05, E + 0.07); }
      S.pop();
    }
    // Underside, fascia and rafter feet keep the eaves from looking like paper.
    S.use(L.oak, OAK_DARK, { ground: 0, dirt: 0.1 });
    S.quad([-E, yE - 0.09, zE], [-E, y + 0.02, span - 0.1], [E, y + 0.02, span - 0.1], [E, yE - 0.09, zE]);
    if (roof.layer === "slate" || !fine) S.use(L.paint, 0xd9d3c4, { ground: 0, dirt: 0.3 });
    S.quad([-E, yE - 0.12, zE - 0.01], [E, yE - 0.12, zE - 0.01], [E, yE, zE - 0.01], [-E, yE, zE - 0.01]);
    if (fine) {
      S.use(L.oak, OAK, { ground: 0 });
      for (let x = -half + 0.25; x < half; x += 0.62) S.box(x, y - 0.14, span + eave * 0.42, 0.09, 0.12, eave * 0.8, { skip: "zY", rx: Math.atan(k) });
      if (roof.layer === "rooftile") tileNoses(S, -E, E, yE, zE + 0.02, roof.tint);
      gutter(S, -E, E, yE - 0.05, zE + 0.075);
      downpipe(S, (s > 0 ? 1 : -1) * (half - 0.3), yE, span, eave + 0.05);
    }
    S.pop();
  }
  if (roof.type !== "hip") {
    // Gable triangles carry a small attic light and barge boards.
    for (const s of [1, -1]) {
      S.push(0, 0, 0, s * Math.PI / 2).push(0, 0, half);
      const body = d.timber ? "plaster" : d.wall === "plasterworn" ? "plaster" : d.wall;
      S.use(body, d.wash, { ground: 0, dirt: 0.2 });
      S.quad([-span, y - 0.01, 0], [span, y - 0.01, 0], [0, y + rise, 0], [0, y + rise, 0], [[-span, y], [span, y], [0, y + rise], [0, y + rise]]);
      if (fine) {
        if (d.timber) { S.use(L.oak, OAK, { ground: 0 }); S.box(0, y + rise * 0.45, 0.025, 0.2, rise * 0.9, 0.05, { skip: "z" }); S.box(0, y + rise * 0.4, 0.022, span * 1.16, 0.18, 0.05, { skip: "z" }); for (const c of [-1, 1]) S.box(c * span * 0.42, y + rise * 0.2, 0.022, 0.16, rise * 0.42, 0.05, { skip: "z", rz: c * 0.25 }); }
        else { glass(S, 0, y + 0.55, y + 1.15, 0.6, 0.012, 77); S.use(L.limestone, STONE, { ground: 0, dirt: 0.2 }); S.box(0, y + 0.5, 0.05, 0.8, 0.08, 0.12, { skip: "z" }); for (const c of [-1, 1]) S.box(c * 0.35, y + 0.85, 0.025, 0.1, 0.62, 0.05, { skip: "z" }); S.box(0, y + 1.2, 0.03, 0.8, 0.1, 0.06, { skip: "z" }); S.use(L.paint, d.frame, { ground: 0 }); bar(S, 0, y + 0.85, 0.02, 0.05, 0.6, 0.03); bar(S, 0, y + 0.85, 0.02, 0.6, 0.04, 0.03); }
      }
      S.use(L.oak, d.timber ? OAK : OAK_DARK, { ground: 0 });
      const l = Math.hypot(zE, yR - yE);
      for (const c of [-1, 1]) S.box(c * zE / 2, (yE + yR) / 2 - 0.1, verge - 0.02, l, 0.2, 0.045, { rz: -c * Math.atan2(yR - yE, zE) });
      S.quad([-zE, yE - 0.12, verge], [0, yR - 0.12, verge], [0, yR - 0.12, 0], [-zE, yE - 0.12, 0]); S.quad([0, yR - 0.12, verge], [zE, yE - 0.12, verge], [zE, yE - 0.12, 0], [0, yR - 0.12, 0]);
      S.pop().pop();
    }
  }
  if (fine) {
    ridgeCaps(S, d, [-R, yR - 0.02, 0], [R, yR - 0.02, 0]);
    if (roof.type === "hip") for (const a of [-1, 1]) for (const b of [-1, 1]) ridgeCaps(S, d, [a * E, yE, b * zE], [a * R, yR - 0.02, 0]);
  }
  for (let i = 0; i < roof.dormers; i++) {
    const x = roof.dormers === 1 ? half * 0.1 : (i - (roof.dormers - 1) / 2) * half * 0.92;
    dormer(S, d, x, y + 0.5 * k + 0.1, span - 0.5, k, r, fine);
  }
  for (let i = 0; i < d.chimneys; i++) {
    const x = (i ? -1 : 1) * half * (0.45 + r() * 0.3), z = (r() - 0.5) * span * 0.5, base = y + (span - Math.abs(z)) * k - 0.5;
    chimney(S, x, base, z, yR + 0.75 - base, r, out?.smoke);
  }
  S.pop();
}

function dormer(S, d, x, y, z, k, r, fine) {
  const w = 1.25, h = 1.25, back = h / k + 0.2;
  S.push(x, y, z);
  S.use(d.roof.layer === "slate" ? L.slate : L.plaster, d.roof.layer === "slate" ? 0xffffff : d.wash, { ground: 0, dirt: 0.25 });
  for (const c of [-1, 1]) {
    const p = [[c * w / 2, 0, 0], [c * w / 2, h, 0], [c * w / 2, h, -back], [c * w / 2, 0, 0]];
    c > 0 ? S.quad(p[0], p[2], p[1], p[1]) : S.quad(p[0], p[1], p[2], p[2]);
  }
  S.quad([-w / 2, -0.3, 0], [w / 2, -0.3, 0], [w / 2, h, 0], [-w / 2, h, 0]);
  S.quad([-w / 2, h, 0], [w / 2, h, 0], [0, h + 0.55, 0], [0, h + 0.55, 0]);
  glass(S, 0, 0.12, h - 0.02, w - 0.36, 0.012, Math.floor(r() * 200));
  S.use(L.paint, d.frame, { ground: 0, dirt: 0.15 });
  for (const c of [-1, 1]) bar(S, c * (w / 2 - 0.12), h / 2, 0.03, 0.13, h, 0.06);
  bar(S, 0, 0.07, 0.05, w, 0.09, 0.1); bar(S, 0, h - 0.02, 0.03, w, 0.1, 0.06);
  if (fine) { bar(S, 0, h / 2, 0.025, 0.05, h, 0.04); bar(S, 0, h * 0.5, 0.025, w - 0.3, 0.03, 0.03); }
  const roofY = h + 0.6, e = w / 2 + 0.18, b2 = (roofY + 0.05) / k + 0.1;
  S.use(L[d.roof.layer], d.roof.tint, { ground: 0, dirt: 0.15 });
  S.quad([-e, h - 0.08, 0.2], [0, roofY, 0.2], [0, roofY, -b2], [-e, h - 0.08, -b2 + 0.7]);
  S.quad([0, roofY, 0.2], [e, h - 0.08, 0.2], [e, h - 0.08, -b2 + 0.7], [0, roofY, -b2]);
  S.use(L.paint, d.frame, { ground: 0 });
  for (const c of [-1, 1]) S.box(c * e / 2, (roofY + h - 0.08) / 2 - 0.05, 0.19, Math.hypot(e, roofY - h + 0.08), 0.1, 0.03, { rz: -c * Math.atan2(roofY - h + 0.08, e) });
  if (fine) ridgeCaps(S, d, [0, roofY, 0.2], [0, roofY, -b2]);
  S.pop();
}

function flatRoof(S, d, _r, fine, out) {
  const r = rng(hashText(d.id) ^ 0xf00f);
  const X = d.w / 2, Z = d.d / 2, y = d.h, p = 0.85, t = 0.3;
  S.use(L.flagstone, 0xd9c8b4, { ground: 0, dirt: 0.35 }).quad([-X, y + 0.1, Z], [X, y + 0.1, Z], [X, y + 0.1, -Z], [-X, y + 0.1, -Z]);
  for (let k = 0; k < 4; k++) {
    const half = k % 2 ? Z : X, off = k % 2 ? X : Z;
    S.push(0, 0, 0, k * Math.PI / 2).push(0, 0, off);
    S.use(d.wall === "plasterworn" ? "plaster" : d.wall, d.wash, { ground: 0, dirt: 0.25 });
    S.quad([-half, y, 0], [half, y, 0], [half, y + p, 0], [-half, y + p, 0], null, [0.4, 0.4, 0.55, 0.55]);
    S.quad([half - t, y, -t], [-half + t, y, -t], [-half + t, y + p, -t], [half - t, y + p, -t]);
    S.use(L.limestone, STONE, { ground: 0, dirt: 0.45 });
    if (fine) { const n = Math.round(half * 2 / 0.9); for (let i = 0; i < n; i++) S.box(-half + (i + 0.5) * half * 2 / n, y + p + 0.05, -t / 2, half * 2 / n - 0.012, 0.1, t + 0.14, { bevel: 0.02, skip: "y" }); }
    else S.box(0, y + p + 0.05, -t / 2, half * 2 + 0.14, 0.1, t + 0.14, { skip: "y" });
    S.pop().pop();
  }
  for (let i = 0; i < d.chimneys; i++) chimney(S, (i ? -1 : 1) * X * 0.62, y + 0.1, -Z * 0.5 + i * Z * 0.4, 1.9, r, out?.smoke);
  if (!fine) return;
  // A lived-in terrace: stair hut, pots, a pergola.
  S.use(d.wall === "ashlar" ? L.plaster : L[d.wall], d.wash, { ground: 0, dirt: 0.3 }).box(-X * 0.5, y + 1.2, -Z * 0.55, 2.1, 2.2, 2.0, { skip: "y" });
  S.use(L.rooftile, d.roof.tint, { ground: 0 }).box(-X * 0.5, y + 2.36, -Z * 0.55, 2.5, 0.12, 2.4, { skip: "y", rx: 0.06 });
  S.use(L.paint, d.shutter, { ground: 0 }).box(-X * 0.5, y + 1.05, -Z * 0.55 + 1.02, 0.85, 1.9, 0.05);
  const px = X * 0.35, pz = Z * 0.35;
  S.use(L.oak, OAK_GREY, { ground: 0 });
  for (const a of [-1.3, 1.3]) for (const b of [-1, 1]) S.box(px + a, y + 1.2, pz + b, 0.11, 2.2, 0.11, { skip: "y" });
  for (const b of [-1, 1]) S.box(px, y + 2.34, pz + b, 3.2, 0.12, 0.09);
  for (let i = -6; i <= 6; i++) S.box(px + i * 0.24, y + 2.44, pz, 0.05, 0.08, 2.7);
  S.leaves(px, y + 2.52, pz, 1.7, 0.16, 1.3, 260, 0.17, r, IVY, 0.2);
  for (let i = 0; i < 4; i++) pot(S, (r() - 0.5) * X * 1.6, y + 0.1, Z - 0.65, 0.2 + r() * 0.08, r);
}

export function pot(S, x, y, z, s, r, tall = false) {
  S.use(L.limestone, pick(r, [0xa5573a, 0x97502f, 0xb0694a]), { ground: y < 0.3 ? 0.5 : 0, dirt: 0.25 });
  S.lathe(x, y, z, [[s * 0.62, 0], [s * 0.95, s * 1.35], [s * 1.1, s * 1.4], [s * 1.1, s * 1.65], [s * 0.92, s * 1.65], [s * 0.88, s * 1.45]], 12);
  S.use(L.oak, 0x2c2118, { ground: 0 }).drum(x, y + s * 1.4, z, s * 0.9, s * 0.9, 0.02, 10);
  const lift = tall ? s * 3.4 : s * 2.1;
  if (tall) S.use(L.oak, OAK_DARK, { ground: 0 }).rod(x, y + s, z, x, y + lift, z, 0.025, 5);
  S.leaves(x, y + lift, z, s * 1.35, s * (tall ? 1.5 : 0.9), s * 1.35, tall ? 170 : 90, s * 0.55, r, IVY, 0.25);
  if (!tall && r() < 0.7) S.leaves(x, y + lift + s * 0.2, z, s * 1.35, s * 0.85, s * 1.35, 45, s * 0.3, r, [pick(r, BLOOMS)], 0.25);
}

function vaultRoof(S, d, fine) {
  const X = d.w / 2 + 0.25, Z = d.d / 2 + 0.35, y = d.h - 0.35, rise = 2.5, n = fine ? 18 : 8;
  const at = i => { const a = Math.PI * (1 - i / n); return [Math.cos(a) * X, y + Math.sin(a) * rise]; };
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = at(i), q = at(i + 1), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    S.use(L.metal, 0x8a918e, { ground: 0, dirt: 0.32, vary: ((i * 7) % 5 - 2) * 0.03 });
    S.quad([p[0], p[1], Z], [q[0], q[1], Z], [q[0], q[1], -Z], [p[0], p[1], -Z], [[along, 0], [along + l, 0], [along + l, Z * 2], [along, Z * 2]]);
    if (fine) { const m = Math.atan2(q[1] - p[1], q[0] - p[0]); for (const f of [0.02, 0.5]) S.box(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f + 0.03, 0, 0.035, 0.07, Z * 2, { rz: m }); }
    along += l;
    S.quad([q[0], q[1] - 0.05, Z], [p[0], p[1] - 0.05, Z], [p[0], p[1] - 0.05, -Z], [q[0], q[1] - 0.05, -Z]);
    S.use(L.paint, 0x3c4a47, { ground: 0, dirt: 0.3 });
    for (const s of [1, -1]) { const a = [p[0], p[1] - 0.2, s * Z], b = [q[0], q[1] - 0.2, s * Z], c = [q[0], q[1] + 0.09, s * Z], e = [p[0], p[1] + 0.09, s * Z]; s > 0 ? S.quad(a, b, c, e) : S.quad(b, a, e, c); }
    for (const s of [1, -1]) {
      const z = s * (d.d / 2 + 0.01), base = d.h - 0.4;
      S.use(L.paint, 0x5c6f6c, { ground: 0, dirt: 0.3 });
      const a = [p[0], Math.max(base, p[1] - 0.05), z], b = [q[0], Math.max(base, q[1] - 0.05), z], c = [q[0], base, z], e = [p[0], base, z];
      s > 0 ? S.quad(e, c, b, a) : S.quad(a, b, c, e);
    }
  }
  if (!fine) return;
  S.use(L.metal, IRON, { ground: 0 }).rod(-X * 0.8, y + 1.4, Z * 0.6, -X * 0.8, y + 5, Z * 0.6, 0.035, 6);
  for (let i = 0; i < 5; i++) S.use(L.canvas, i % 2 ? 0xe8e2d4 : 0xc2512e, { ground: 0, sway: 0.25 + i * 0.16 }).push(-X * 0.8 + 0.1 + i * 0.34, y + 4.75 - i * 0.05, Z * 0.6, 0, 0, -Math.PI / 2).drum(0, 0, 0, 0.27 - i * 0.03, 0.24 - i * 0.03, 0.34, 8, { top: false }).pop();
}

function hangarFront(S, d, signs) {
  // Two sliding doors parked either side of the way in, on an exposed track.
  const z = 0.16, w = 2.95, h = 4.3;
  S.use(L.metal, IRON, { ground: 0, dirt: 0.3 }).box(0, h + 0.3, z + 0.02, d.w - 1.2, 0.16, 0.14, { skip: "z" });
  for (const c of [-1, 1]) for (let j = 0; j < 2; j++) {
    const x = c * (DOOR / 2 + 0.25 + w / 2 + j * (w + 0.06)), zz = z - j * 0.06;
    S.use(L.paint, 0x4f6661, { dirt: 0.35, seed: j }).box(x, h / 2 + 0.05, zz, w, h, 0.07, { skip: "z" });
    for (let i = 0; i < 9; i++) S.box(x - w / 2 + (i + 0.5) * w / 9, h / 2 + 0.05, zz + 0.045, w / 9 - 0.02, h - 0.1, 0.025, { skip: "zyY" });
    for (const y of [0.3, 2.2, h - 0.15]) S.box(x, y, zz + 0.07, w, 0.16, 0.03, { skip: "z", bevel: 0.008 });
    S.use(L.metal, IRON, { ground: 0 });
    for (const q of [-0.9, 0.9]) S.drum(x + q, h + 0.2, zz + 0.09, 0.09, 0.09, 0.03, 10);
    for (let i = 0; i < 3; i++) glass(S, x + (i - 1) * 0.8, 2.75, 3.75, 0.68, zz + 0.075, i * 9 + j);
    S.use(L.metal, 0x3a4540, { ground: 0 });
    for (let i = 0; i < 3; i++) { S.box(x + (i - 1) * 0.8, 3.25, zz + 0.085, 0.72, 0.035, 0.02); S.box(x + (i - 1) * 0.8, 3.25, zz + 0.085, 0.035, 1.0, 0.02); }
  }
  if (signs) sign(S, signs("SWARAJ AERODROME", "painted"), 0, 5.35, 0.06, 7.4, 0.8, 0.8);
}

const COLUMN = [[0.52, 0], [0.52, 0.12], [0.47, 0.2], [0.47, 0.3], [0.41, 0.36], [0.405, 1.6], [0.385, 3.2], [0.34, 5.0], [0.37, 5.04], [0.37, 5.12], [0.34, 5.16], [0.36, 5.26], [0.47, 5.4]];
export const PORTICO = { columns: [-7.1, -4.5, -1.95, 1.95, 4.5, 7.1], z: 2.7 };
function townHallFront(S, d, fine, signs) {
  const hd = d.d / 2, zc = hd + PORTICO.z, W = 8.1;
  const stone = (dirt = 0.15) => S.use(L.limestone, 0xe3d9c6, { dirt, ground: 0.5 });
  for (const x of PORTICO.columns) {
    stone().box(x, 0.16, zc, 1.12, 0.32, 1.12, { bevel: 0.03, skip: "y" });
    S.lathe(x, 0.32, zc, COLUMN, fine ? 20 : 8);
    stone(0.3).box(x, 5.8, zc, 1.05, 0.16, 1.05, { bevel: 0.03 });
    stone().box(x, 3, hd + 0.08, 0.8, 5.7, 0.16, { skip: "zy", bevel: 0.03 });
  }
  const deep = PORTICO.z + 0.6, z0 = hd + deep / 2;
  stone(0.3).box(0, 6.18, z0, W * 2, 0.6, deep, { skip: "z" }).box(0, 6.56, z0 + 0.08, W * 2 + 0.36, 0.16, deep + 0.16, { skip: "z", bevel: 0.04 }).box(0, 6.72, z0 + 0.18, W * 2 + 0.72, 0.18, deep + 0.36, { skip: "z", bevel: 0.05 });
  if (fine) for (let i = -40; i <= 40; i++) S.box(i * 0.2, 6.44, hd + deep + 0.05, 0.1, 0.09, 0.1, { skip: "zY" });
  const y = 6.8, rise = 2.5, f = hd + deep - 0.1, E = W + 0.3;
  S.use(L.ashlar, d.wash, { ground: 0, dirt: 0.15 }).quad([-E, y, f], [E, y, f], [0, y + rise, f], [0, y + rise, f], [[-E, y], [E, y], [0, y + rise], [0, y + rise]]);
  const l = Math.hypot(E, rise) + 0.35;
  for (const c of [-1, 1]) {
    stone(0.35).box(c * E / 2, y + rise / 2 + 0.12, f + 0.12, l, 0.24, 0.55, { rz: -c * Math.atan2(rise, E), bevel: 0.05 });
    S.use(L.slate, 0xffffff, { ground: 0, dirt: 0.2 });
    c < 0 ? S.quad([-E - 0.2, y + 0.2, f + 0.3], [0, y + rise + 0.28, f + 0.3], [0, y + rise + 0.28, hd - 2.6], [-E - 0.2, y + 0.2, hd - 2.6]) : S.quad([0, y + rise + 0.28, f + 0.3], [E + 0.2, y + 0.2, f + 0.3], [E + 0.2, y + 0.2, hd - 2.6], [0, y + rise + 0.28, hd - 2.6]);
  }
  stone(0.2).push(0, y + 0.98, f, 0, Math.PI / 2).drum(0, 0, 0, 0.98, 0.92, 0.16, fine ? 28 : 12).pop();
  if (signs) { sign(S, signs("", "clock"), 0, y + 0.98, f + 0.172, 1.66, 1.66, 0.9); sign(S, signs("TOWN HALL", "carved"), 0, 6.18, hd + deep + 0.012, 5.6, 0.46, 0.35); }
  // Clock tower: ashlar shaft, belfry with open arches, lead cupola.
  const T = 2.05, ty = d.h + 3.2, tz = -0.6;
  S.push(0, 0, tz);
  S.use(L.ashlar, d.wash, { ground: 0, dirt: 0.2 }).box(0, ty + 1.2, 0, T * 2, 8, T * 2, { skip: "yY" });
  stone(0.35).box(0, ty + 0.4, 0, T * 2 + 0.3, 0.3, T * 2 + 0.3, { bevel: 0.05 }).box(0, ty + 5.2, 0, T * 2 + 0.4, 0.3, T * 2 + 0.4, { bevel: 0.08 });
  for (let k = 0; k < 4; k++) {
    S.push(0, 0, 0, k * Math.PI / 2).push(0, ty, T);
    if (fine) quoins(S, T, 0.6, 5, 0.6);
    stone(0.2).push(0, 3.6, 0, 0, Math.PI / 2).drum(0, 0, 0, 1.1, 1.04, 0.14, fine ? 28 : 12).pop();
    if (signs) sign(S, signs("", "clock"), 0, 3.6, 0.152, 1.9, 1.9, 0.9);
    // Belfry piers and arch.
    S.use(L.ashlar, d.wash, { ground: 0, dirt: 0.25 });
    S.push(0, 5.35, -0.2);
    wall(S, T - 0.2, 0, 3.1, [{ s: 0, w: 1.7, y0: 0.35, y1: 1.55, rise: 0.85 }], false);
    S.pop();
    stone(0.4).box(0, 5.7, -0.15, 1.9, 0.12, 0.4, { bevel: 0.03 });
    S.pop().pop();
  }
  S.use(L.brass, 0x9a7a44, { ground: 0, dirt: 0.3 }).lathe(0, ty + 6.05, 0, [[0.62, 0], [0.6, 0.12], [0.45, 0.35], [0.36, 0.75], [0.2, 0.98], [0.05, 1.02]], 14);
  stone(0.4).box(0, ty + 8.55, 0, T * 2 + 0.5, 0.26, T * 2 + 0.5, { bevel: 0.08 });
  S.use(L.metal, 0x7f8f88, { ground: 0, dirt: 0.35 }).lathe(0, ty + 8.65, 0, [[2.15, 0], [2.02, 0.45], [1.7, 1.0], [1.15, 1.5], [0.62, 1.85], [0.4, 2.0], [0.42, 2.7], [0.5, 2.75], [0.3, 3.1], [0.05, 3.6]], fine ? 16 : 8);
  S.use(L.brass, 0xc9a256, { ground: 0 }).drum(0, ty + 12.2, 0, 0.02, 0.012, 1.3, 5);
  S.push(0, ty + 12.9, 0, 0.6).box(0.1, 0, 0, 0.9, 0.05, 0.02).box(-0.3, 0.12, 0, 0.35, 0.3, 0.02).box(0.52, 0, 0, 0.16, 0.16, 0.02, { rz: 0.785 }).pop();
  S.pop();
}

// ---- Assembly ------------------------------------------------------------
const AWNINGS = { studio: [0xb8452f, 0xe9e0cc], glyphs: [0x3f6f86, 0xe9e0cc], bakery: [0xc08a3a, 0xefe6d2], atelier: [0x4d6b4a, 0xe4dcc8], "row-b": [0x8d3a34, 0xe9dfcb] };

function facade(S, d, face, r, fine, signs, out) {
  const { half, off, k } = face, stoneBase = d.style !== "hangar";
  S.push(0, 0, 0, face.ry);
  for (let f = 0; f < d.floors; f++) {
    const j = f ? d.jetty : 0, H = half + j, y0 = f * F, y1 = (f + 1) * F, holes = face.open.filter(o => o.f === f);
    const lower = f === 0 && d.lower, layer = lower || (d.wall === "plasterworn" && f ? "plaster" : d.wall), tint = lower ? d.lowerTint : d.wash;
    S.push(0, 0, off + j);
    if (fine) {
      S.use(layer, tint, { dirt: 0.1 });
      wall(S, H, y0, y1, holes, true);
      for (const o of holes) {
        if (o.kind === "window") windowUnit(S, d, o, r, k);
        else if (o.kind === "shop") shopFront(S, d, o, r, signs);
        else if (o.kind === "french") { windowUnit(S, { ...d, bars: 3, boxes: false }, o, r, k); balcony(S, o.y0 - 0.02, 2.5); }
      }
      if (d.timber && (f || !d.lower)) timberFrame(S, H, k % 2 ? d.rows : d.cols, y0, y1, holes, r);
    } else {
      S.use(layer, tint, { dirt: 0.12 });
      S.quad([-H, y0, 0], [H, y0, 0], [H, Math.min(y0 + 1.2, y1), 0], [-H, Math.min(y0 + 1.2, y1), 0]); S.quad([-H, y0 + 1.2, 0], [H, y0 + 1.2, 0], [H, y1, 0], [-H, y1, 0], null, [0.12, 0.12, 0.4, 0.4]);
      for (const o of holes) shellOpening(S, d, o, r);
      if (d.timber && (f || !d.lower)) {
        S.use(L.oak, OAK, { ground: 0.3 });
        const bays = k % 2 ? d.rows : d.cols;
        for (let i = 0; i <= bays; i++) { const x = Math.max(-H + 0.12, Math.min(H - 0.12, -H + i * H * 2 / bays)); S.quad([x - 0.11, y0, 0.03], [x + 0.11, y0, 0.03], [x + 0.11, y1, 0.03], [x - 0.11, y1, 0.03]); }
        for (const y of [y0 + 0.12, y1 - 0.1]) S.quad([-H, y - 0.11, 0.035], [H, y - 0.11, 0.035], [H, y + 0.11, 0.035], [-H, y + 0.11, 0.035]);
      }
    }
    if (f && j) {
      // Jetty: joist ends under the overhang.
      S.use(L.oak, OAK_DARK, { ground: 0 }).quad([-H, y0, -j], [H, y0, -j], [H, y0, 0], [-H, y0, 0]);
      if (fine) { S.use(L.oak, OAK, { ground: 0 }); for (let x = -half + 0.2; x < half; x += 0.52) S.box(x, y0 - 0.08, -j / 2 + 0.02, 0.13, 0.16, j + 0.08, { skip: "zY", bevel: 0.015 }); }
    }
    S.pop();
  }
  S.push(0, 0, off);
  const cut = k === 0 ? DOOR / 2 + 0.2 : 0;
  if (stoneBase && !(k === 0 && d.shopfront) && d.plinthH > 0.2) {
    S.use(d.plinth, d.plinth === "limestone" ? 0xc4b79f : 0xe6ddd0, { dirt: 0.4, ground: 0.9 });
    const strip = (a, b) => S.box((a + b) / 2, d.plinthH / 2, 0.035, b - a, d.plinthH, 0.09, { skip: "zy", bevel: fine ? 0.02 : 0 });
    if (cut) { strip(-half - 0.08, -cut); strip(cut, half + 0.08); } else strip(-half - 0.08, half + 0.08);
  }
  if (fine) {
    if (d.quoins) quoins(S, half, d.plinthH > 0.2 ? d.plinthH : 0, d.h - (d.cornice ? 0.3 : 0));
    if (d.cornice && !d.timber) for (let f = 1; f < d.floors; f++) if (!(k === 0 && d.shopfront && f === 1)) S.use(L.limestone, STONE, { dirt: 0.4, ground: 0 }).box(0, f * F - 0.02, 0.035, half * 2 + 0.07, 0.16, 0.07, { skip: "z", bevel: 0.02 });
    if (d.style === "archive" || d.style === "civic") {
      const bays = k % 2 ? d.rows : d.cols;
      for (let i = 0; i <= bays; i++) {
        const x = Math.max(-half + 0.3, Math.min(half - 0.3, -half + i * half * 2 / bays));
        if (d.style === "civic" && k === 0 && Math.abs(x) < 8.2) continue;
        S.use(L.limestone, STONE, { dirt: 0.15, ground: 0.5 });
        S.box(x, d.h / 2 - 0.1, 0.07, 0.52, d.h - 0.5, 0.14, { skip: "zyY", bevel: 0.03 }); S.box(x, d.h - 0.44, 0.1, 0.68, 0.22, 0.2, { skip: "z", bevel: 0.03 }); S.box(x, 0.35, 0.1, 0.66, 0.7, 0.2, { skip: "zy", bevel: 0.03 });
      }
    }
  }
  if (d.cornice && !d.timber) cornice(S, half, d.h + 0.02, d.roof.type === "flat" ? 0.34 : 0.24);
  if (k === 0) {
    if (d.shopfront) fascia(S, d, fine ? signs : null, fine || d.roof ? AWNINGS[d.id] || [d.shutter, 0xe6ddc9] : null);
    if (d.style === "hangar") hangarFront(S, d, signs);
    if (fine && d.style === "archive" && signs) sign(S, signs("ACHIEVEMENT ARCHIVE", "carved"), 0, d.h - 0.52, 0.012, 7.2, 0.34, 0.3);
    if (fine && !d.shopfront && d.style !== "hangar") {
      if (signs && d.style !== "civic" && d.style !== "archive") sign(S, signs(d.name, "plate"), DOOR / 2 + 0.62, 1.62, 0.055, 0.52, 0.26, 0.2);
      lantern(S, -DOOR / 2 - 0.52, 2.2, 0.02, out.lamps);
    }
    if (fine && d.shopfront) for (const c of [-1, 1]) lantern(S, c * (half - 0.32), 3.42, 0.1, out.lamps, 1.1);
  }
  if (fine && d.ivy && (k === 0 || k === 1)) ivy(S, (k ? -1 : 1) * half * 0.66, 0, 2.4 + r() * 1.4, d.h * (0.6 + r() * 0.4), r, face.open);
  if (fine && k === 0 && d.kind === "inn") hangingSign(S, signs?.(d.name, "inn"), -half * 0.55, 3.5);
  if (fine && k === 0 && !d.shopfront && d.style !== "hangar" && d.style !== "civic") {
    for (const c of [-1, 1]) if (r() < 0.7) pot(S, c * (DOOR / 2 + 0.75 + r() * 0.2), 0, 0.42, 0.2 + r() * 0.07, r, r() < 0.4);
  }
  S.pop().pop();
}

function hangingSign(S, rect, x, y) {
  S.use(L.metal, IRON, { ground: 0 }).rod(x, y, 0, x, y, 1.25, 0.022, 5).rod(x, y - 0.45, 0, x, y - 0.03, 0.75, 0.014, 5);
  S.use(L.oak, OAK, { ground: 0 }).box(x, y - 0.55, 0.78, 0.07, 0.8, 0.92, { bevel: 0.015 });
  if (!rect) return;
  for (const c of [1, -1]) S.push(x, y - 0.55, 0.78, c * Math.PI / 2), sign(S, rect, 0, 0, 0.037, 0.8, 0.68, 0.8), S.pop();
}

/** Openings on the distant shell: a frame and a pane, nothing else. */
function shellOpening(S, d, o, r) {
  const { s, w, y0 } = o, y1 = o.y1 + (o.rise || 0), q = (a, b, c, e, z) => S.quad([a, c, z], [b, c, z], [b, e, z], [a, e, z]);
  if (o.kind === "door") { S.use(L.limestone, STONE, { ground: 0.5 }); q(s - w / 2 - 0.2, s + w / 2 + 0.2, 0, y1 + 0.28, 0.012); glass(S, s, 0, y1, w, 0.024, 3, 0.4, 0x9a8f80); return; }
  S.use(o.kind === "shop" ? L.paint : d.surround ? L.limestone : L.paint, o.kind === "shop" ? d.shutter : d.surround ? STONE : d.frame, { ground: 0.3 });
  const b = o.kind === "shop" ? 0.2 : 0.1;
  q(s - w / 2 - b, s + w / 2 + b, o.kind === "shop" ? 0 : y0 - 0.12, y1 + b, 0.012);
  glass(S, s, y0, y1, w - 0.1, 0.022, Math.floor(r() * 250));
  S.use(L.paint, d.frame, { ground: 0 }); q(s - 0.035, s + 0.035, y0, y1, 0.03);
  if (d.shutters && !d.timber && o.kind === "window") {
    S.use(L.paint, d.shutter, { dirt: 0.25 });
    q(s - w - 0.01, s - w / 2 - 0.01, y0, o.y1, 0.035); q(s + w / 2 + 0.01, s + w + 0.01, y0, o.y1, 0.035);
  }
}

/**
 * Build one house. lod 0 is the full building, lod 1 the shell seen from
 * across town. signs(text, kind) returns an atlas rectangle.
 * Returns {geometry, lamps, smoke, height}.
 */
export function buildHouse(spec, { lod = 0, signs = null } = {}) {
  const d = describe(spec), S = new Shape(lod ? { bevels: false } : {}), r = rng(hashText(spec.id) ^ 0x1234), fine = lod === 0, out = { lamps: [], smoke: [] };
  const flat = d.roof.type === "flat";
  for (const face of layout(d)) facade(S, d, face, r, fine, signs, out);
  if (fine) doorway(S, d, r, d.d / 2);
  if (d.roof.type === "vault") vaultRoof(S, d, fine);
  else if (flat) flatRoof(S, d, r, fine, out);
  else pitchedRoof(S, d, r, fine, out);
  if (d.style === "civic") townHallFront(S, d, fine, signs);
  if (d.id === "belfry" && fine) belfry(S, d);
  // Nothing old is straight: lean, sag and wander, all zero at the threshold.
  const ph = (hashText(d.id) % 100) / 10, top = d.h + 3;
  const warp = p => {
    const t = Math.max(0, p.y) / top;
    p.x += t * d.lean * 1.4 + Math.sin(p.z * 0.7 + ph) * 0.018 * t;
    p.z += Math.sin(p.x * 0.55 + ph * 2) * 0.026 * t * (1 - Math.abs(Math.sin(p.y)) * 0.3);
    if (p.y > d.h * 0.9) { const m = Math.max(0, 1 - (p.x * p.x) / (d.w * d.w * 0.25)); p.y -= d.sag * m * Math.min(1, (p.y - d.h * 0.9) / 2) + Math.sin(p.x * 1.1 + ph) * 0.012; }
  };
  const height = d.roof.type === "flat" ? d.h + 1 : d.h + Math.min(d.w, d.d) * 0.5 * d.roof.pitch + 1.2;
  return { geometry: S.geometry(d.style === "civic" ? null : warp), lamps: out.lamps, smoke: out.smoke, height, triangles: S.triangles };
}

function belfry(S, d) {
  const y = d.h + Math.min(d.w, d.d) / 2 * d.roof.pitch - 0.2;
  S.use(L.oak, OAK, { ground: 0 });
  for (const a of [-1, 1]) for (const b of [-1, 1]) S.box(a * 0.55, y + 0.9, b * 0.55, 0.14, 1.9, 0.14);
  S.box(0, y + 0.1, 0, 1.4, 0.5, 1.4).box(0, y + 1.85, 0, 1.5, 0.12, 1.5);
  S.use(L.brass, 0x9a7a44, { ground: 0 }).lathe(0, y + 0.95, 0, [[0.36, 0], [0.34, 0.08], [0.24, 0.25], [0.2, 0.5], [0.05, 0.62]], 12);
  S.use(L.rooftile, d.roof.tint, { ground: 0 }).drum(0, y + 1.9, 0, 1.2, 0.03, 1.15, 4, { from: Math.PI / 4, top: false });
}
export { IVY, BLOOMS, OAK, OAK_DARK, OAK_GREY, IRON, STONE, LIMEWASH, JOINERY, pick };
