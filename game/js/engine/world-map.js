// The single source of truth for ground shape. Pure functions, no THREE and no
// DOM, so the main thread, the streaming worker and node tests share one map.
// Units are metres. +x is east, +z is south, y is up.
import { ROADS as TOWN_ROADS, HILL_ROADS, GUILD_PLOT, BIRD_PLOT } from "../streets.js";

export const SEA_Y = -3;
export const WORLD_SEED = 0x51a7a11;
export const MAIN_RADIUS = 300;
export const CELL = 640;
export const RUNWAY = { x: 226, z: 10, half: 11, length: 270, yaw: 0, y: 2.4 };
export const BEACH = { x: 0, z: 262, y: SEA_Y + 1.2, width: 240 };

export const HILLS = [
  { id: "south", x: 0, z: 98, r: 24, h: 7.4 },
  { id: "west", x: -96, z: 62, r: 22, h: 6.6 },
  { id: "east", x: 98, z: 36, r: 21, h: 6.8 },
  { id: "northwest", x: -94, z: -58, r: 20, h: 6.2 },
  { id: "northeast", x: 96, z: -54, r: 20, h: 6.4 },
];

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smooth(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function hash32(ix, iz, seed = WORLD_SEED) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + (seed | 0)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Value noise with analytic derivatives. The derivatives drive the erosion
// term below: steep places receive less fine detail, as weathered slopes do.
const D = { v: 0, x: 0, z: 0 };
function noised(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const dx = 30 * fx * fx * (fx * (fx - 2) + 1), dz = 30 * fz * fz * (fz * (fz - 2) + 1);
  const s = 1 / 4294967296;
  const a = hash32(ix, iz, seed) * s, b = hash32(ix + 1, iz, seed) * s;
  const c = hash32(ix, iz + 1, seed) * s, d = hash32(ix + 1, iz + 1, seed) * s;
  const k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  D.v = a + k1 * ux + k2 * uz + k4 * ux * uz;
  D.x = dx * (k1 + k4 * uz);
  D.z = dz * (k2 + k4 * ux);
  return D;
}
export function noise(x, z, seed = 7) { return noised(x, z, seed).v; }
export function fbm(x, z, octaves = 4, seed = 7) {
  let v = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    v += a * (noised(x, z, seed + i * 31).v * 2 - 1);
    const nx = 1.6 * x + 1.2 * z;
    z = -1.2 * x + 1.6 * z;
    x = nx;
    a *= 0.5;
  }
  return v;
}
// 0..~1. Eroded ridges: valleys stay smooth, crests carry the detail.
export function eroded(x, z, octaves = 6, seed = 19) {
  let v = 0, a = 0.5, dx = 0, dz = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noised(x, z, seed + i * 17);
    dx += n.x; dz += n.z;
    const ridge = 1 - Math.abs(n.v * 2 - 1);
    v += a * ridge / (1 + 0.55 * (dx * dx + dz * dz));
    const nx = 1.6 * x + 1.2 * z;
    z = -1.2 * x + 1.6 * z;
    x = nx;
    a *= 0.5;
  }
  return v;
}

// ---- Town plateau -------------------------------------------------------
function segment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return { t, d: Math.hypot(x - ax - dx * t, z - az - dz * t) };
}
const s01 = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

function townFlat(x, z) {
  const r = Math.hypot(x, z);
  if (r < 70) return 1;
  for (const road of TOWN_ROADS) {
    if (Math.abs(x - road.x) <= road.w / 2 + 1.1 && Math.abs(z - road.z) <= road.d / 2 + 1.1) return 1;
  }
  if (Math.abs(x) < 22 && z < -54 && z > -102) return 1;
  if (Math.abs(x - 68) < 28 && z > 40 && z < 84) return 1;
  for (const plot of [GUILD_PLOT, BIRD_PLOT]) {
    if (Math.abs(x - plot.x) < plot.w / 2 + 3 && Math.abs(z - plot.z) < plot.d / 2 + 3) return 1;
  }
  return r > 84 ? 0 : 1 - (r - 70) / 14;
}
/** Height inside the town. Vehicles, tests and hill roads depend on it: keep it exact. */
export function townHeight(x, z) {
  let h = 0;
  for (const hill of HILLS) {
    const d = Math.hypot(x - hill.x, z - hill.z);
    if (d < hill.r) h = Math.max(h, hill.h * s01(1 - d / hill.r));
  }
  if (h) h *= 1 - townFlat(x, z);
  for (const road of HILL_ROADS) {
    const hit = segment(x, z, road.ax, road.az, road.bx, road.bz);
    if (hit.d >= road.half + 5) continue;
    const blend = 1 - s01((hit.d - road.half) / 5);
    h = h * (1 - blend) + s01(hit.t) * road.peak * blend;
  }
  return h;
}

// ---- Main island --------------------------------------------------------
function mainShore(x, z) {
  const a = Math.atan2(z, x);
  const c = Math.cos(a), s = Math.sin(a);
  const wobble = fbm(c * 2.3 + 5, s * 2.3 + 5, 4, 101) * 58;
  // East shelf carries the runway; a bay bites into the southern beach.
  return MAIN_RADIUS + wobble + 26 * Math.exp(-((a / 0.62) ** 2)) - 16 * Math.exp(-(((a - Math.PI / 2) / 0.34) ** 2));
}

// Turn distance inland into a coast: shelf, breaker bar, beach berm, dune, cliff.
function coast(inland, cliff, rough) {
  if (inland < 0) {
    const d = -inland;
    return SEA_Y - Math.min(34, d * lerp(0.055, 0.3, cliff) + d * d * 0.00035) + rough * Math.min(1, d / 40) * (1 - smooth(70, 170, d));
  }
  const beach = SEA_Y + 3.4 * (1 - Math.exp(-inland * 0.034)) + 0.55 * Math.exp(-(((inland - 34) / 9) ** 2));
  const wall = SEA_Y + 13 * s01(inland / 13) + 3 * s01((inland - 13) / 40);
  return lerp(beach, wall, cliff);
}

function mainOuter(x, z) {
  const r = Math.hypot(x, z);
  const inland = mainShore(x, z) - r;
  const north = smooth(-70, -190, z);
  const west = Math.exp(-(((x + 205) / 62) ** 2) - (((z - 20) / 95) ** 2));
  const cliffs = clamp(north * 0.95 + west * 0.8, 0, 1) * smooth(0.36, 0.56, noise(x * 0.012, z * 0.012, 55) + north * 0.16);
  let h = coast(inland, cliffs, fbm(x * 0.03, z * 0.03, 3, 77) * 2.4);
  const land = s01((inland - 30) / 70);
  if (land > 0) {
    h += land * (3.2 + fbm(x * 0.011, z * 0.011, 5, 23) * 7.5 + fbm(x * 0.05, z * 0.05, 3, 29) * 0.9);
    const massif = Math.exp(-(((x + 18) / 118) ** 2) - (((z + 232) / 62) ** 2));
    if (massif > 0.02) h += land * massif * (18 + eroded(x * 0.0105, z * 0.0105, 7, 19) * 96);
    if (west > 0.03) h += land * west * eroded(x * 0.014 + 9, z * 0.014, 6, 41) * 42;
    const knoll = Math.exp(-(((x - 150) / 46) ** 2) - (((z - 190) / 34) ** 2));
    if (knoll > 0.04) h += land * knoll * eroded(x * 0.02, z * 0.02 + 4, 5, 61) * 17;
  }
  h = lerp(h, SEA_Y - 34, smooth(430, 528, r));
  const dx = Math.max(0, Math.abs(x - RUNWAY.x) - 26), dz = Math.max(0, Math.abs(z - RUNWAY.z) - RUNWAY.length / 2 - 8);
  const pad = 1 - s01(Math.hypot(dx, dz) / 26);
  return lerp(h, RUNWAY.y, pad);
}

/** Main island ground before any country road is cut into it. */
export function mainBase(x, z) {
  const r = Math.hypot(x, z);
  if (r < 112) return townHeight(x, z);
  const t = smooth(112, 148, r);
  return t >= 1 ? mainOuter(x, z) : lerp(townHeight(x, z), mainOuter(x, z), t);
}

// ---- Country roads and race circuit ------------------------------------
function catmull(points, closed, step = 4) {
  const out = [], n = points.length;
  const at = i => points[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const parts = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < parts; k++) {
      const t = k / parts, t2 = t * t, t3 = t2 * t;
      const f = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  if (!closed) out.push(points[n - 1].slice());
  return out;
}
const COUNTRY = [
  { id: "circuit", closed: true, half: 5.2, pts: [
    [0, 206], [58, 210], [108, 196], [142, 158], [172, 118], [178, 62], [168, 8], [178, -52], [170, -112],
    [128, -150], [84, -140], [52, -156], [6, -142], [-46, -132], [-92, -152], [-146, -138], [-168, -92],
    [-152, -46], [-168, 2], [-158, 50], [-184, 98], [-160, 146], [-112, 158], [-86, 192], [-44, 200],
  ] },
  { id: "beach-road", half: 3.8, pts: [[0, 98], [3, 128], [-3, 166], [0, 206]] },
  { id: "west-road", half: 3.6, pts: [[-96, 62], [-112, 79], [-130, 82], [-143, 66], [-158, 50]] },
  { id: "air-road", half: 3.8, pts: [[98, 36], [124, 48], [150, 36], [172, 28]] },
  { id: "forest-road", half: 3.6, pts: [[-94, -58], [-112, -66], [-132, -52], [-152, -46]] },
  { id: "cliff-road", half: 3.6, pts: [[96, -54], [120, -66], [148, -56], [178, -52]] },
  { id: "base-road", half: 3.8, pts: [[172, 28], [190, 26], [206, 24]] },
  { id: "boardwalk", half: 2.6, pts: [[0, 206], [2, 224], [0, 240]] },
];

const BUCKET = 32;
const buckets = new Map();
export const COUNTRY_ROADS = [];
function nearestRoadY(x, z) { const hit = roadAt(x, z, 9); return hit ? hit.y : null; }
for (const spec of COUNTRY) {
  const line = catmull(spec.pts, spec.closed);
  const n = line.length;
  let y = line.map(([x, z]) => Math.max(SEA_Y + 1.6, mainBase(x, z)));
  const first = spec.closed ? null : nearestRoadY(...line[0]) ?? mainBase(...line[0]);
  const last = spec.closed ? null : nearestRoadY(...line[n - 1]) ?? y[n - 1];
  // Where a spur overlaps an older road it lies in that road's bed, so junctions are flat.
  const bed = line.map(([x, z]) => { const hit = spec.closed ? null : roadAt(x, z, spec.half + 5); return hit ? hit.y : null; });
  for (let pass = 0; pass < (spec.closed ? 170 : 500); pass++) {
    const next = y.slice();
    for (let i = 0; i < n; i++) {
      const a = spec.closed ? y[(i + n - 1) % n] : y[Math.max(0, i - 1)];
      const b = spec.closed ? y[(i + 1) % n] : y[Math.min(n - 1, i + 1)];
      next[i] = (a + y[i] * 2 + b) / 4;
    }
    if (!spec.closed) { next[0] = first; next[n - 1] = last; }
    for (let i = 0; i < n; i++) if (bed[i] !== null) next[i] = bed[i];
    y = next;
  }
  let length = 0;
  const points = line.map(([x, z], i) => {
    if (i) length += Math.hypot(x - line[i - 1][0], z - line[i - 1][1]);
    return { x, z, y: y[i], s: length };
  });
  if (spec.closed) length += Math.hypot(line[0][0] - line[n - 1][0], line[0][1] - line[n - 1][1]);
  const road = { id: spec.id, closed: !!spec.closed, half: spec.half, points, length };
  COUNTRY_ROADS.push(road);
  const count = spec.closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i], b = points[(i + 1) % n], pad = spec.half + 16;
    for (let bx = Math.floor((Math.min(a.x, b.x) - pad) / BUCKET); bx <= Math.floor((Math.max(a.x, b.x) + pad) / BUCKET); bx++) {
      for (let bz = Math.floor((Math.min(a.z, b.z) - pad) / BUCKET); bz <= Math.floor((Math.max(a.z, b.z) + pad) / BUCKET); bz++) {
        const key = bx * 4096 + bz;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push({ road, a, b, i });
      }
    }
  }
}
/** Closest country road within `reach` metres of its edge: {road, i, t, d, y, half} or null. */
export function roadAt(x, z, reach = 0) {
  const list = buckets.get(Math.floor(x / BUCKET) * 4096 + Math.floor(z / BUCKET));
  if (!list) return null;
  let best = null;
  for (const s of list) {
    const hit = segment(x, z, s.a.x, s.a.z, s.b.x, s.b.z);
    if (hit.d > s.road.half + reach || (best && hit.d - s.road.half >= best.d - best.half)) continue;
    best = { road: s.road, i: s.i, t: hit.t, d: hit.d, y: lerp(s.a.y, s.b.y, hit.t), half: s.road.half };
  }
  return best;
}
export const CIRCUIT = COUNTRY_ROADS[0];

// ---- Endless islands ----------------------------------------------------
export const BIOMES = ["tropical", "temperate", "alpine", "volcanic", "arid"];
const NAME_A = ["Linden", "Cedar", "Willow", "Amber", "Birch", "Harbor", "Pine", "Rose", "Mill", "Chapel", "Garden", "Eastwind", "Northlight", "Southmere", "Westbrook", "Hillcrest", "Wellspring", "Cobble", "Fern", "Goldleaf", "Quiet", "Bright", "Lantern", "Orchard", "Mira", "Nia", "Tomas", "Lea", "Otto", "Bram", "Rhea", "Soren", "Ivory", "Copper", "Maple", "Hazel", "Coral"];
const NAME_B = ["Reach", "Shoal", "Cay", "Landing", "Isle", "Bank", "Quay", "Hollow", "Cove", "Haven", "Gate", "Wharf", "Rock", "Point"];
const isles = new Map();
/** Deterministic island for a 640 m cell, or null for open water. */
export function islandInCell(ix, iz) {
  const key = `${ix}:${iz}`;
  if (isles.has(key)) return isles.get(key);
  if (isles.size > 4000) isles.clear();
  const seed = hash32(ix, iz);
  const rand = rng(seed);
  let isle = null;
  const present = rand() < 0.86;
  const radius = 85 + rand() ** 1.4 * 150;
  // The wobbling shore can reach a quarter past the radius; keep all of it in the cell.
  const pad = radius * 1.24 + 18, room = CELL - 2 * pad;
  const x = ix * CELL + pad + rand() * room;
  const z = iz * CELL + pad + rand() * room;
  if (present && Math.hypot(x, z) - radius * 1.25 > MAIN_RADIUS + 110) {
    const biome = BIOMES[Math.floor(rand() * BIOMES.length)];
    const peak = { tropical: 34, temperate: 44, alpine: 104, volcanic: 88, arid: 52 }[biome] * (0.55 + 0.6 * radius / 235);
    isle = { id: `isle-${ix}-${iz}`, ix, iz, x, z, radius, seed, biome, peak, yaw: rand() * Math.PI * 2, pads: [], roads: [],
      name: `${NAME_A[seed % NAME_A.length]} ${NAME_B[(seed >>> 8) % NAME_B.length]}` };
    // House pads sit on the gentlest shelf between beach and mountain.
    const want = biome === "volcanic" ? 1 : radius < 110 ? 1 : 2 + (rand() < 0.4);
    for (let tries = 0; tries < 60 && isle.pads.length < want; tries++) {
      const a = isle.yaw + rand() * 2.4, rr = radius * (0.5 + rand() * 0.24);
      const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
      if (isle.pads.some(p => Math.hypot(p.x - px, p.z - pz) < 26)) continue;
      const h = isleBase(isle, px, pz);
      const grade = Math.max(Math.abs(isleBase(isle, px + 9, pz) - h), Math.abs(isleBase(isle, px, pz + 9) - h), Math.abs(isleBase(isle, px - 9, pz) - h));
      if (h < SEA_Y + 2.4 || grade > (tries < 40 ? 2.4 : 5)) continue;
      isle.pads.push({ x: px, z: pz, y: h, r: 11, yaw: a });
    }
    for (let i = 1; i < isle.pads.length; i++) {
      const a = isle.pads[i - 1], b = isle.pads[i];
      isle.roads.push({ ax: a.x, az: a.z, ay: a.y, bx: b.x, bz: b.z, by: b.y, half: 1.7 });
    }
  }
  isles.set(key, isle);
  return isle;
}
function isleBase(isle, x, z) {
  const dx = x - isle.x, dz = z - isle.z, r = Math.hypot(dx, dz);
  const a = Math.atan2(dz, dx), s = isle.seed % 997;
  const shore = isle.radius * (1 + fbm(Math.cos(a) * 1.7 + s, Math.sin(a) * 1.7 + s, 4, isle.seed & 0xffff) * 0.52);
  const inland = shore - r;
  if (inland < -260) return SEA_Y - 34;
  const ox = x + s * 13, oz = z - s * 7;
  const cliff = smooth(0.52, 0.66, noise(ox * 0.011, oz * 0.011, 55)) * (isle.biome === "tropical" ? 0.45 : 1);
  let h = coast(inland, cliff, fbm(ox * 0.03, oz * 0.03, 3, 77) * 2.4);
  const land = s01((inland - 24) / 46);
  if (land <= 0) return h;
  h += land * (2.2 + fbm(ox * 0.013, oz * 0.013, 4, 23) * 5.5 + fbm(ox * 0.05, oz * 0.05, 3, 29) * 0.8);
  const core = s01((inland - 30) / (shore * 0.72));
  if (isle.biome === "volcanic") {
    const cone = core * isle.peak * (0.72 + 0.42 * eroded(ox * 0.013, oz * 0.013, 6, 19));
    const rim = r / (isle.radius * 0.17);
    h += rim < 1 ? Math.min(cone, isle.peak * (0.62 + 0.2 * rim * rim)) : cone;
  } else if (isle.biome === "arid") {
    const m = core * eroded(ox * 0.009, oz * 0.009, 5, 19) * 1.5;
    const strata = 5, k = m * strata, f = k - Math.floor(k);
    h += isle.peak * ((Math.floor(k) + s01((f - 0.3) / 0.45)) / strata * 0.8 + m * 0.2);
  } else {
    const sharp = isle.biome === "alpine" ? 1.35 : 1.8;
    h += isle.peak * core ** sharp * (0.24 + 1.12 * eroded(ox * 0.0115, oz * 0.0115, 7, 19));
  }
  return h;
}
function isleHeight(isle, x, z) {
  let h = isleBase(isle, x, z);
  const edge = Math.min(x - isle.ix * CELL, (isle.ix + 1) * CELL - x, z - isle.iz * CELL, (isle.iz + 1) * CELL - z);
  if (edge < 60) h = lerp(SEA_Y - 34, h, smooth(0, 60, edge));
  for (const road of isle.roads) {
    const hit = segment(x, z, road.ax, road.az, road.bx, road.bz);
    if (hit.d < road.half + 9) h = lerp(h, lerp(road.ay, road.by, hit.t), 1 - s01((hit.d - road.half) / 9));
  }
  for (const pad of isle.pads) {
    const d = Math.hypot(x - pad.x, z - pad.z);
    if (d < pad.r + 12) h = lerp(h, pad.y, 1 - s01((d - pad.r) / 12));
  }
  return h;
}
/** Islands whose centre lies within `reach` metres, nearest first. */
export function islandsNear(x, z, reach) {
  const out = [];
  for (let ix = Math.floor((x - reach) / CELL); ix <= Math.floor((x + reach) / CELL); ix++) {
    for (let iz = Math.floor((z - reach) / CELL); iz <= Math.floor((z + reach) / CELL); iz++) {
      const isle = islandInCell(ix, iz);
      if (isle && Math.hypot(isle.x - x, isle.z - z) <= reach) out.push(isle);
    }
  }
  return out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
}

/** Ground or seabed height at any point in the endless world. */
export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  if (r < MAIN_RADIUS + 230) {
    const base = mainBase(x, z);
    if (r < 90 || r > 260) return base;
    const hit = roadAt(x, z, 14);
    if (!hit) return base;
    const w = 1 - s01((hit.d - hit.half - 0.8) / 12);
    // Hand over to the town's own hill road across the first metres of a spur.
    return lerp(base, hit.y, w * smooth(94, 108, r));
  }
  const isle = islandInCell(Math.floor(x / CELL), Math.floor(z / CELL));
  return isle ? isleHeight(isle, x, z) : SEA_Y - 34;
}
export function normalAt(x, z, e = 0.6) {
  const nx = heightAt(x - e, z) - heightAt(x + e, z), nz = heightAt(x, z - e) - heightAt(x, z + e), ny = 2 * e;
  const l = 1 / Math.hypot(nx, ny, nz);
  return { x: nx * l, y: ny * l, z: nz * l };
}
/** Walkable ground, or null over water. */
export function groundAt(x, z) {
  const h = heightAt(x, z);
  return h > SEA_Y - 0.45 ? h : null;
}
export function biomeAt(x, z) {
  if (Math.hypot(x, z) < MAIN_RADIUS + 230) return "main";
  return islandInCell(Math.floor(x / CELL), Math.floor(z / CELL))?.biome || "ocean";
}
/** Dominant material, for planting, footsteps, tyre grip and dust. */
export function surfaceAt(x, z, h = heightAt(x, z), slope = 1 - normalAt(x, z).y) {
  const biome = biomeAt(x, z);
  if (h < SEA_Y) return "water";
  if (biome === "main") {
    if (Math.hypot(x, z) < 108) return townFlat(x, z) && TOWN_ROADS.some(s => Math.abs(x - s.x) <= s.w / 2 && Math.abs(z - s.z) <= s.d / 2) ? "cobble" : "grass";
    if (Math.abs(x - RUNWAY.x) < RUNWAY.half && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2) return "asphalt";
    const hit = roadAt(x, z);
    if (hit) return hit.road.id === "boardwalk" ? "wood" : "asphalt";
  }
  if (slope > 0.3) return "rock";
  if (h < SEA_Y + 3.1 + noise(x * 0.06, z * 0.06, 3) * 0.9) return "sand";
  if (biome === "alpine" && h > 46 + noise(x * 0.03, z * 0.03, 5) * 16) return "snow";
  if (biome === "volcanic") return h > 24 ? "ash" : "grass";
  if (biome === "arid") return slope > 0.12 ? "rock" : "dirt";
  return slope > 0.2 ? "dirt" : "grass";
}
