// The shape of the world below, as one signed distance field: negative in the
// open, positive in rock. Pure and worker-safe, like world-map.js. The cave mesh
// is baked from this field, so what you walk on is what you see. Terrain cuts
// the mouths out of the ground; the cave mesh fills them.
import { SEA_Y, clamp, lerp, smooth, heightAt } from "./world-map.js";

export const CAVE_MOUTHS = [
  { id: "mine", x: 0, z: -157, y: 16.4, r: 5.5, nx: 0, nz: 1 },  // dry hillside door beside the circuit
  { id: "sea", x: 0, z: -308, y: -8, r: 9, nx: 0, nz: -1 },      // drowned arch under the north cliffs
];
/** Set true together with createCaves() in engine/index.js. Until then the ground stays whole. */
export const CAVES_OPEN = false;
/** What the terrain cuts. A sealed mouth has a negative radius, wide enough to beat the noise on
 * the terrain's cut edge, small enough to keep the ferns placed around the door together. */
export const MOUTHS = CAVE_MOUTHS.map(m => (CAVES_OPEN ? m : { ...m, r: -3 }));

const gap = (list, x, z) => { let best = Infinity; for (const m of list) best = Math.min(best, Math.hypot(x - m.x, z - m.z) - m.r); return best; };
/** Distance in metres to the nearest open mouth's edge; negative inside the opening. */
export const mouthDistance = (x, z) => gap(MOUTHS, x, z);
/** The same for the caves themselves, open or sealed. */
export const caveMouthDistance = (x, z) => gap(CAVE_MOUTHS, x, z);

export const CAVE_BOX = { x0: -78, x1: 72, y0: -20, y1: 38, z0: -319, z1: -149 };
export const CAVERN = { x: -6, y: 2, z: -224, rx: 36, ry: 22, rz: 29 };
export const ISLET = { x: -14, z: -230, y: -1.5, r: 8.5 };
export const GROTTO = { x: -58, y: 2, z: -222, rx: 13, ry: 10, rz: 12 };
export const HALL = { x: 48, y: 2.5, z: -226, rx: 17, ry: 9, rz: 15 };
export const REFUGE = { x: 4, y: -4, z: -274, rx: 9, ry: 5.4, rz: 8 };    // air pocket halfway to the sea
/** Shaft that lets the day in above the islet. Its mouth is hidden under the forest. */
export const SHAFT = { ax: -14.5, ay: 18, az: -231, bx: -10, by: 33, bz: -225, ra: 5.2, rb: 3.6 };

// Tunnels: polylines of [x, y, z, radius]. `floor` is how far below the axis the ground lies.
export const GALLERY = [[0, 15.7, -156, 2.7], [0, 15.5, -161, 2.6], [4, 14.6, -170, 2.6], [10, 12.8, -180, 2.7], [12.5, 10.5, -189, 2.8], [8, 8.6, -197, 3.6], [5, 8.6, -201, 4.4], [13, 7.1, -204, 3.3]];
const TUNNELS = [
  { pts: GALLERY, floor: 1.95, rough: 0.35 },
  { pts: [[23, 2.6, -216, 3.4], [31, 2.2, -221, 3], [38, 2, -224, 3.6]], floor: 2.2, rough: 0.8 },
  { pts: [[-36, 1.2, -217, 3.6], [-43, 1, -219, 2.7], [-50, 1.2, -221, 3.4]], floor: 1.9, rough: 0.8 },
  { pts: [[-2, -9, -244, 5], [-7, -10, -257, 4], [0, -9, -268, 4.4], [2, -9.6, -282, 4], [0, -9.4, -297, 4.1], [0, -8.7, -309, 5]], floor: 3.6, rough: 0.9 },
  { pts: [[-26, -8, -236, 3.4], [-42, -9, -240, 2.7], [-57, -6.5, -229, 3]], floor: 2.4, rough: 0.8 },
  { pts: [[45, -5.5, -236, 2.6], [36, -9, -250, 2.7], [20, -9.6, -263, 2.6], [6, -9, -272, 3]], floor: 2.3, rough: 0.8 },
];
/** Ledge and ramp from the gallery down to the east shore: [x, z, y, half width]. */
export const RAMP = [[5, -201, 6.4, 3.4], [13, -203.5, 4.8, 2.3], [20, -208.5, 2.4, 2.4], [24, -215, 0.5, 3]];
/** Columns that join floor and ceiling: [x, z, radius]. */
export const COLUMNS = [[-27, -210, 1.7], [11, -238, 2], [-33, -232, 1.5], [15.5, -224, 1.2], [-13, -250, 1.5], [41, -232, 1], [54, -219, 1.3], [-63, -216, 0.9]];
/** Great stalagmites: [x, z, height, radius at the foot]. */
export const SPIRES = [[-31, -219, 6.5, 2.2], [-24, -243, 11, 2.4], [2, -216, 9.5, 2.2], [20, -219, 3.4, 1.3], [17, -233, 12, 2.6], [57, -233, 3.2, 1.3], [45, -217, 2.4, 1.1], [-52, -229, 5, 1.5], [-21, -203, 4.5, 1.9], [-8, -238, 7, 2]];

for (const t of TUNNELS) {
  t.segs = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < t.pts.length; i++) {
    const [x, y, z, r] = t.pts[i], n = t.pts[i + 1];
    x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r);
    if (n) { const dx = n[0] - x, dy = n[1] - y, dz = n[2] - z; t.segs.push({ x, y, z, r, dx, dy, dz, dr: n[3] - r, l2: dx * dx + dy * dy + dz * dz }); }
  }
  t.box = [x0, x1, y0, y1, z0, z1];
}

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);

// Lattice noise from a wrapped table: a third of the cost of hashing.
const N = 32, table = new Float32Array(N * N * N);
{ let s = 0x2f6e2b1; for (let i = 0; i < table.length; i++) { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; table[i] = ((s ^ (s >>> 13)) >>> 0) / 2147483648 - 1; } }
export function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const x0 = ix & 31, x1 = (ix + 1) & 31, y0 = (iy & 31) * 32, y1 = ((iy + 1) & 31) * 32, z0 = (iz & 31) * 1024, z1 = ((iz + 1) & 31) * 1024;
  const a = table[x0 + y0 + z0], b = table[x1 + y0 + z0], c = table[x0 + y1 + z0], d = table[x1 + y1 + z0];
  const e = table[x0 + y0 + z1], f = table[x1 + y0 + z1], g = table[x0 + y1 + z1], h = table[x1 + y1 + z1];
  const p = a + (b - a) * fx, q = c + (d - c) * fx, r = e + (f - e) * fx, s = g + (h - g) * fx;
  const u = p + (q - p) * fy, v = r + (s - r) * fy;
  return u + (v - u) * fz;
}

function ellipsoid(x, y, z, e) {
  const px = (x - e.x) / e.rx, py = (y - e.y) / e.ry, pz = (z - e.z) / e.rz, k0 = Math.sqrt(px * px + py * py + pz * pz);
  const gx = px / e.rx, gy = py / e.ry, gz = pz / e.rz, k1 = Math.sqrt(gx * gx + gy * gy + gz * gz);
  return k1 < 1e-6 ? -Math.min(e.rx, e.ry, e.rz) : k0 * (k0 - 1) / k1;
}
/** Ground of the great cavern: lake basin, islet, shores and the ramp along the south wall. */
export function basin(x, z) {
  const rough = noise3(x * 0.16, 3.3, z * 0.16);
  let h = -12.5 + rough * 1.6 + 3 * smooth(-228, -206, z);
  h = lerp(h, 0.3 + rough * 0.5, smooth(17, 24, x + rough * 1.5));                                // east shore
  h = lerp(h, -0.9 + rough * 0.4, smooth(-28.5, -35, x + rough));                                 // west landing
  h = lerp(h, -0.4 + rough * 0.6, smooth(-13, -19, x) * smooth(-211, -205, z + rough));           // south-west beach
  const d = Math.hypot(x - ISLET.x, (z - ISLET.z) * 1.12) + rough * 1.2;
  h = Math.max(h, ISLET.y + 0.9 * smooth(6, 0, d) - Math.max(0, d - 4.4) * 0.42 - Math.max(0, d - 8) * 1.3);
  for (let i = 0; i < RAMP.length - 1; i++) {
    const a = RAMP[i], b = RAMP[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
    const off = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - lerp(a[3], b[3], t);
    h = Math.max(h, lerp(a[2], b[2], t) - Math.max(0, off) * 3.2);
  }
  return h;
}

/** Signed distance to the rock, roughly metric. Negative where a body can be. */
export function caveSdf(x, y, z) {
  const b = CAVE_BOX;
  if (x < b.x0 || x > b.x1 || y > b.y1 || y < b.y0 || z < b.z0 || z > b.z1) return 6;
  let d = 50, rough = 1;
  // Great cavern
  const c = ellipsoid(x, y, z, CAVERN);
  if (c < 6 || (y > 18 && Math.hypot(x + 12, z + 228) < 12)) {
    d = c;
    const s = SHAFT, sx = s.bx - s.ax, sy = s.by - s.ay, sz = s.bz - s.az, t = clamp(((x - s.ax) * sx + (y - s.ay) * sy + (z - s.az) * sz) / (sx * sx + sy * sy + sz * sz), 0, 1);
    d = smin(d, Math.hypot(x - s.ax - sx * t, y - s.ay - sy * t, z - s.az - sz * t) - lerp(s.ra, s.rb, t), 4);
    if (y < 9) d = smax(d, (basin(x, z) - y) * 0.8, 2.2);
  }
  const g = ellipsoid(x, y, z, GROTTO);
  if (g < 5) {
    const pool = smooth(8.5, 4, Math.hypot(x + 57, (z + 227) * 1.2)), f = -1.6 + noise3(x * 0.3, 9.1, z * 0.3) * 0.5 - 5.6 * pool;
    d = smin(d, smax(g, (f - y) * 0.85, 1.6), 2);
  }
  const m = ellipsoid(x, y, z, HALL);
  if (m < 5) {
    const pool = smooth(6, 2.5, Math.hypot(x - 45, z + 236)), f = -0.5 + noise3(x * 0.2, 5.7, z * 0.2) * 0.9 - 7 * pool;
    d = smin(d, smax(m, (f - y) * 0.85, 1.8), 2);
  }
  const r = ellipsoid(x, y, z, REFUGE);
  if (r < 5) d = smin(d, r, 2.5);
  for (const t of TUNNELS) {
    const o = t.box;
    if (x < o[0] - 4 || x > o[1] + 4 || y < o[2] - 4 || y > o[3] + 4 || z < o[4] - 4 || z > o[5] + 4) continue;
    let best = 50, ground = 0;
    for (const s of t.segs) {
      const px = x - s.x, py = y - s.y, pz = z - s.z, k = clamp((px * s.dx + py * s.dy + pz * s.dz) / s.l2, 0, 1);
      const q = Math.hypot(px - s.dx * k, py - s.dy * k, pz - s.dz * k) - s.r - s.dr * k;
      if (q < best) { best = q; ground = s.y + s.dy * k - t.floor * (s.r + s.dr * k) / t.pts[0][3]; }
    }
    if (best > 5) continue;
    if (best < d) rough = lerp(t.rough, rough, smooth(0, 3, d - best));
    d = smin(d, smax(best, ground - y, 0.9), 1.8);
  }
  if (d > 4) return Math.min(d, 6);
  // Columns and great stalagmites are rock put back into the open.
  if (d < 1) {
    for (const [cx, cz, cr] of COLUMNS) {
      const q = Math.hypot(x - cx, z - cz);
      if (q > cr * 2.6 + 2) continue;
      const mid = cx < -40 ? 2 : cx > 30 ? 2 : 3, h = Math.abs(y - mid), flare = cr * (0.6 + 0.0075 * h * h) + 0.42 * noise3(x * 1.15, y * 0.16, z * 1.15);
      d = smax(d, (Math.min(flare, cr * 2.6) - q) * 0.85, 1.6);
    }
    for (const [sx, sz, sh, sr] of SPIRES) {
      const q = Math.hypot(x - sx, z - sz);
      if (q > sr + 3) continue;
      const foot = sx < -40 ? -3 : sx > 30 ? -0.8 : basin(sx, sz) - 0.5, k = clamp((y - foot) / (sh + 0.5), 0, 1.4);
      d = smax(d, (sr * Math.max(0.0, 1 - k) ** 0.7 - 0.05 - q) * 0.8 - Math.max(0, k - 1) * 3, 0.9);
    }
  }
  // Weathering: broad bulges, scallops, and beds of harder rock standing proud.
  // Floors stay calmer than walls so feet stay level.
  const n1 = noise3(x * 0.115 + 7, y * 0.15, z * 0.115), n2 = noise3(x * 0.33, y * 0.4 + 4, z * 0.33 + 2), n3 = noise3(x * 0.8 + 1, y * 0.9, z * 0.8);
  const bed = y * 0.47 + n1 * 1.9 + n2 * 0.35, ledge = Math.abs(bed - Math.floor(bed) - 0.5) * 2;
  return d + rough * (n1 * 1.05 + n2 * 0.42 + n3 * 0.13 + (ledge - 0.5) * 0.3);
}

/**
 * The same field with the outside added at the mouths: open air above ground,
 * the mine's approach cutting, and the sea arch standing in the shallows.
 */
export function caveField(x, y, z) {
  let d = caveSdf(x, y, z);
  const mine = Math.hypot(x, z + 157), sea = Math.hypot(x, z + 308);
  if (mine < 9) {
    const ground = heightAt(x, z) - 0.4 * smooth(6.0, 6.9, mine), bump = noise3(x * 0.6, y * 0.7, z * 0.6) * 0.22;
    // Cutting: level ground from the road side up to the rock face.
    const side = Math.abs(x) - 2.7 - Math.max(0, y - 13.8) * 0.2, end = -157.3 - z + bump + Math.max(0, y - 14) * 0.12;
    const cut = Math.max(side + bump, end, 13.75 + noise3(x * 0.7, 1, z * 0.7) * 0.06 - y);
    d = Math.min(d, Math.max((ground - y) * 0.75, -9), cut * 0.9);
  } else if (sea < 16) {
    let ground = heightAt(x, z) - 0.4 * smooth(9.4, 10.4, sea);
    const bump = noise3(x * 0.35, y * 0.4, z * 0.35) * 0.9 + noise3(x * 0.9, y, z * 0.9) * 0.3;
    // A trench brings the seabed down to the tunnel, and a stump of cliff arches over it.
    const trench = Math.max(Math.abs(x) - 4.4 - Math.max(0, y + 9) * 0.35 + bump * 0.5, lerp(-12.4, -8.1, smooth(-302, -317, z)) - y, z + 299);
    const arch = Math.max(Math.abs(z + 303.2 + bump * 0.6) - 2.5 + Math.max(0, y) * 0.22, Math.hypot(x, (y + 9) * 0.62) - 8.3 + bump, y - 3.6 + bump);
    const span = Math.hypot(x * 0.95, (y + 9.5) * 0.72) - 5.2 + bump * 0.5;
    const open = Math.min((ground - y) * 0.75, trench * 0.85);
    d = Math.min(d, Math.max(open, -Math.max(arch, -span) * 0.8));
  }
  return d;
}

export const ROOMS = ["gallery", "cavern", "grotto", "hall", "tunnel", "refuge", "arch"];
/** Which part of the caves a point belongs to. */
export function roomAt(x, y, z) {
  if (z < -293) return "arch";
  if (z > -199 || (z > -203 && y > 5 && x > -2)) return z > -199 && y < 5 && x < 2 ? "cavern" : "gallery";
  if (x < -44 && ellipsoid(x, y, z, GROTTO) < 1.6) return "grotto";
  if (x > 33 && ellipsoid(x, y, z, HALL) < 1.6) return "hall";
  if (ellipsoid(x, y, z, REFUGE) < 0.6 && y > -8.5) return "refuge";
  if (y < -3.6 && (z < -249 || x < -34 || x > 30)) return "tunnel";
  return "cavern";
}

const field = (x, y, z) => (caveMouthDistance(x, z) < 0 ? caveField : caveSdf)(x, y, z);
/** March from open space until rock, then close in on the surface. dir is -1 for the floor, 1 for the roof. */
function surface(x, y, z, dir, d) {
  let a = y, step = Math.max(-d * 0.7, 0.12);
  for (let i = 0; i < 48; i++) {
    const next = a + dir * step, v = field(x, next, z);
    if (v >= 0) {
      let lo = a, hi = next;
      for (let k = 0; k < 7; k++) { const mid = (lo + hi) / 2; if (field(x, mid, z) < 0) lo = mid; else hi = mid; }
      return (lo + hi) / 2;
    }
    a = next; step = Math.max(-v * 0.7, 0.12);
    if (a > 60) return Infinity;
  }
  return a;
}
/**
 * Floor and roof around a point inside the caves, or null in rock and outdoors.
 * Feet may rest on the floor: a point up to a step below it still counts.
 */
export function caveAt(x, y, z, out = { floor: 0, ceiling: 0, room: "" }) {
  const b = CAVE_BOX;
  if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1 || z < b.z0 || z > b.z1) return null;
  const mouth = caveMouthDistance(x, z) < 0;
  // Standing on the hillside above, even right beside a mouth, is not being inside.
  if (!mouth && (z > -160 || z < -300) && y > heightAt(x, z) - 1) return null;
  let at = y + 0.45, d = field(x, at, z);
  if (d >= 0) { at = y + 1.1; d = field(x, at, z); if (d >= 0) return null; }
  out.floor = surface(x, at, z, -1, d);
  out.ceiling = surface(x, at, z, 1, d);
  out.room = roomAt(x, y, z);
  return out;
}
/** Push a sphere out of the rock. Returns true and writes x, y, z and the wall normal when it touched. */
export function cavePush(p, r, n = null) {
  const d = field(p.x, p.y, p.z);
  if (d < -r || d >= 6) return false;
  const e = 0.12, gx = field(p.x + e, p.y, p.z) - field(p.x - e, p.y, p.z), gy = field(p.x, p.y + e, p.z) - field(p.x, p.y - e, p.z), gz = field(p.x, p.y, p.z + e) - field(p.x, p.y, p.z - e);
  const l = Math.hypot(gx, gy, gz) || 1, k = (d + r) / l;
  p.x -= gx * k; p.y -= gy * k; p.z -= gz * k;
  if (n) { n.x = -gx / l; n.y = -gy / l; n.z = -gz / l; }
  return true;
}
/** Shortest clear distance from a to b through the caves, for the camera. Returns 0..1. */
export function caveClear(ax, ay, az, bx, by, bz, r = 0.3) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz);
  if (l < 1e-3) return 1;
  let t = 0;
  for (let i = 0; i < 24 && t < l; i++) {
    const d = -field(ax + dx * t / l, ay + dy * t / l, az + dz * t / l) - r;
    if (d < 0.02) return Math.max(0, t / l);
    t += Math.max(d * 0.8, 0.08);
  }
  return Math.min(1, t / l);
}
/** True where the surface is the calm underground lake rather than the open sea. */
export const lakeAt = (x, y, z) => z > -293 && z < -196 && x > CAVE_BOX.x0 && x < CAVE_BOX.x1 && y < SEA_Y + 40 && caveSdf(x, Math.min(y, SEA_Y), z) < 1.5;
