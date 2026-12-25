// Decides what grows where. Pure functions of the world map, so the worker, the
// main thread fallback and tests agree. All heights come from heightAt.
import {
  heightAt, normalAt, surfaceAt, biomeAt, roadAt, islandInCell, islandsNear, noise, hash32, rng, smooth, clamp,
  SEA_Y, CELL, RUNWAY, MAIN_RADIUS,
} from "./world-map.js";
import { ROADS, HILL_ROADS, BUILDINGS, GUILD_PLOT, BIRD_PLOT, nearestStreet } from "../streets.js";
import { makeNoise } from "./terrain.worker.js";
import { MOUTHS, mouthDistance } from "./caves-map.js";
import { TREES, TREE_INDEX as T, PROP_INDEX as P, DECALS } from "./veg-species.js";

export const TREE_CELL = 96, FLOOR_CELL = 24;
export const STRIDE = 9; // x, y, z, scale, yaw, tint, dryness, snow or moss, kind
export const GROUND = { MEADOW: 0, DUNE: 1, DAISY: 2, POPPY: 3, HEATHER: 4, REED: 5, LAWN: 6, BORDER: 7 };

// ---- Climate: the same noise the ground shader paints litter and straw with --
const N = 256;
let field = null;
function tap(u, v, c) {
  field ??= makeNoise(N);
  const x = (u - Math.floor(u)) * N - 0.5, y = (v - Math.floor(v)) * N - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
  const at = (p, q) => field[(((q + N) % N) * N + (p + N) % N) * 4 + c];
  return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
}
export function climate(x, z, out = {}) {
  const u2 = z * 0.0093 + 0.37, v2 = x * 0.0093 + 0.37;
  out.broad = tap(x * 0.00137, z * 0.00137, 0);
  out.mid = tap(u2, v2, 0);
  out.wood = smooth(0.49, 0.62, tap(u2, v2, 2) * 0.6 + tap(x * 0.00137, z * 0.00137, 1) * 0.45);
  out.dry = smooth(0.42, 0.72, out.broad * 0.55 + out.mid * 0.35 + 0.09);
  return out;
}

// ---- Keep-outs ------------------------------------------------------------
const toSegment = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
let extra = []; // {x, z, r} circles handed in by the game
export function setKeepOut(list) { extra = list || []; }
/** True when a plant with `pad` metres of clearance may stand here. */
function open(x, z, pad, tall) {
  for (const c of extra) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return false;
  if (Math.hypot(x, z) < MAIN_RADIUS + 230) {
    const dx = Math.abs(x - RUNWAY.x), dz = Math.abs(z - RUNWAY.z), half = RUNWAY.length / 2;
    if (dx < RUNWAY.half + pad + 1.5 && dz < half + pad + 3) return false;
    // Nothing tall on the airfield, its apron, or under the approach.
    if (tall && ((dx < 47 && dz < half + 22) || (dx < 24 + (dz - half) * 0.16 && dz < half + 210))) return false;
    if (Math.abs(x - 205) < 14 && Math.abs(z - 24) < 18) return false;
    if (Math.abs(x) < 24 && z < -140 && mouthDistance(x, z) < (pad < 0.5 ? 1 : 6)) return false;
    if (Math.hypot(x, z) > 86 && roadAt(x, z, pad)) return false;
    if (Math.hypot(x, z) < 122) for (const r of HILL_ROADS) if (toSegment(x, z, r.ax, r.az, r.bx, r.bz) < r.half + pad) return false;
    return true;
  }
  const isle = islandInCell(Math.floor(x / CELL), Math.floor(z / CELL));
  if (!isle) return true;
  for (const p of isle.pads) if (Math.hypot(x - p.x, z - p.z) < p.r + pad) return false;
  for (const r of isle.roads) if (toSegment(x, z, r.ax, r.az, r.bx, r.bz) < r.half + pad) return false;
  return true;
}

// ---- Town -----------------------------------------------------------------
const PLAZA = 15.5, SCENERY = [[-24, -6.4, 4], [-10, 12, 3], [13, 13, 3], [-15, 13, 3], [23, 7, 3.4], [-22, 7, 3.4], [-12.2, 20, 3.6], [14.5, 9, 4]];
const inRect = (x, z, r, pad) => Math.abs(x - r.x) < r.w / 2 + pad && Math.abs(z - r.z) < r.d / 2 + pad;
/** Clear of paving, houses, their doorsteps, plots, hill roads and street furniture. */
export function townClear(x, z, pad, wall = pad) {
  if (Math.abs(x) < PLAZA + pad && Math.abs(z) < PLAZA + pad) return false;
  if (ROADS.some(r => inRect(x, z, r, pad)) || BUILDINGS.some(b => inRect(x, z, b, wall))) return false;
  if ([GUILD_PLOT, BIRD_PLOT].some(p => inRect(x, z, p, pad + 0.6))) return false;
  if (SCENERY.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + pad)) return false;
  for (const b of BUILDINGS) { // the path from each front door to its kerb
    const edge = b.z + b.d / 2, kerb = nearestStreet({ x: b.x, z: edge + 1.7 }).z;
    if (Math.abs(x - b.x) < (b.castle ? 2.6 : 1.7) + pad && z > edge - 0.5 && z < Math.max(kerb, edge + 2) + 0.5) return false;
  }
  return !HILL_ROADS.some(r => toSegment(x, z, r.ax, r.az, r.bx, r.bz) < r.half + pad);
}
let town = null;
/** Street trees, garden hedges and flower beds: [{kind, id, x, y, z, yaw, scale, tint}]. */
export function townPlants() {
  if (town) return town;
  const list = [], rand = rng(20240), trees = [];
  const plant = (kind, id, x, z, yaw, scale) => list.push({ kind, id, x, y: heightAt(x, z), z, yaw, scale, tint: 0.25 + rand() * 0.5 });
  const tree = (id, x, z, scale, gap) => {
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < gap)) return false;
    trees.push({ x, z }); plant("tree", id, x, z, rand() * 6.28, scale);
    return true;
  };
  for (const [x, z] of [[-9.6, -52], [9.6, -52], [-12.2, -24.5], [12.2, -24.5], [-12.6, -90], [12.6, -90], [-12.4, -70], [12.4, -70]]) if (townClear(x, z, 0.5, 0.9)) tree("cypress", x, z, 0.6 + rand() * 0.14, 2);
  for (const road of ROADS) {
    const along = road.w > road.d, length = Math.max(road.w, road.d) - road.width, n = Math.floor(length / 11);
    for (let i = 0; i <= n; i++) for (const side of [-1, 1]) {
      const t = (i + 0.5) / (n + 1) * length - length / 2 + (rand() - 0.5) * 2, o = side * (road.width / 2 + 1.35);
      const x = road.x + (along ? t : o), z = road.z + (along ? o : t);
      if (townClear(x, z, 1.05, 2.5)) tree(rand() < 0.62 ? "linden-b" : "linden-a", x, z, 0.62 + rand() * 0.2, 9);
    }
  }
  for (let i = 0; i < 900; i++) { // gardens and green corners
    const a = rand() * 6.283, r = Math.sqrt(rand()) * 100, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!townClear(x, z, 1.6, 3)) continue;
    const pick = rand(), rim = r > 80;
    if (rim || rand() < 0.16) tree(pick < 0.3 ? "oak-b" : pick < 0.5 ? "birch-b" : pick < 0.66 ? "stonepine-b" : pick < 0.88 ? "linden-a" : "cypress", x, z, 0.66 + rand() * 0.3, rim ? 5.4 : 11);
    else if (rand() < 0.2) plant("tree", "bush", x, z, rand() * 6.28, 0.45 + rand() * 0.25);
  }
  for (const b of BUILDINGS) {
    if (b.castle || b.hall) continue;
    // Hedges close the garden on both flanks and either side of the path.
    for (const s of [-1, 1]) {
      for (let k = 0; k * 2 + 2.9 < b.d; k++) { const x = b.x + s * (b.w / 2 + 1.75), z = b.z - b.d / 2 + 1.3 + k * 2; if (townClear(x, z, 0.75, 1.1) && townClear(x, z + 0.9, 0.5, 1)) plant("prop", "hedge", x, z, Math.PI / 2, 1); }
      const x = b.x + s * (b.w / 2 - 0.95), z = b.z + b.d / 2 + 1.15;
      if (b.cols > 3 && townClear(x, z, 0.35, 0.7)) plant("prop", "hedge", x, z, 0, 0.8);
    }
  }
  return town = list;
}
const BEDS = BUILDINGS.filter(b => !b.castle).flatMap((b, i) => [-1, 1].map(s => ({ x: b.x + s * (b.w / 4 + 0.8), z: b.z + b.d / 2 + 0.75, w: b.w / 2 - 1.7, d: 0.9, type: GROUND.BORDER })));

// ---- Set pieces on the main island ----------------------------------------
// Ferns and roots hang about the dry cave door, set back from the way in.
const mine = MOUTHS.find(m => m.id === "mine"), frame = [];
for (let i = 0; i < 15; i++) {
  const a = Math.atan2(mine.nz, mine.nx) + Math.PI + (i / 14 - 0.5) * 4.1, r = mine.r + 0.9 + (i * 0.618 % 1) * 1.8, x = Math.cos(a) * r, z = Math.sin(a) * r;
  frame.push(i % 3 === 1 ? ["roots", x, z, Math.atan2(-x, -z), 0.8 + (i * 0.37 % 1) * 0.6] : ["fern", x, z, i * 2.4, 0.8 + (i * 0.71 % 1) * 0.6]);
}
export const PLACES = [
  { id: "cave", x: mine.x, z: mine.z, r: mine.r + 6, items: frame },
  { id: "picnic", x: 34, z: 152, r: 12, items: [["log", -3.2, 1.2, 0.5, 0.8], ["log", 3, 2.4, 2.4, 0.72], ["stump", 0.4, -2.8, 0, 0.9], ["rocks", 0, 0.4, 0, 0.72], ["rocks", 0.2, 0.2, 2.1, 0.6], ["boulder-b", 6.4, -3.4, 0.7, 0.9]] },
  { id: "gully", x: -128, z: 92, r: 6, items: [["log", 0, 0, 0.9, 2.1], ["boulder-a", 3.6, 2.4, 1, 1], ["boulder-b", -3.8, -1.6, 2.2, 1.2], ["slab", 2.4, -3.4, 0.3, 1.1], ["rocks", -1.4, 1.8, 0, 1.4], ["rocks", 1.8, -0.8, 1.7, 1.3], ["fern", 2.8, 0.8, 0, 1.3], ["fern", -2.6, 1.9, 1, 1.5], ["fern", -1.8, -2.4, 2, 1.2]] },
  { id: "wreck", x: -62, z: 248, r: 9, items: [["wreck", 0, 0, 0.7, 1], ["driftwood", 4.4, 2.2, 0.4, 1], ["driftwood", -3.8, 3.4, 2.1, 0.8], ["rocks", 3, -2.6, 0, 1]] },
  { id: "cairn", x: 150, z: 190, r: 7, items: [["cairn", 0, 0, 0, 1], ["slab", 3.2, 1.8, 0.4, 1.3], ["rocks", 0.6, 0.9, 0, 1.2], ["boulder-b", -3.6, -2.2, 1.4, 1.1]] },
];

const GULLY = PLACES.find(p => p.id === "gully");

// ---- Trees and boulders, one 96 m cell ------------------------------------
const GAP = TREES.map(t => ({ oak: 3.5, linden: 2.3, birch: 1.7, stonepine: 3, spruce: 1.8, cypress: 1.1, palm: 1.7, acacia: 2.7, snag: 1.7, bush: 0.9 })[t.kind]);
const pickFrom = (rand, list) => { let s = 0; for (let i = 1; i < list.length; i += 2) s += list[i]; let r = rand() * s; for (let i = 0; i < list.length; i += 2) if ((r -= list[i + 1]) <= 0) return list[i]; return list[0]; };

/** Species mix as [index, weight, ...] and the chance that a spot is taken. */
function habitat(biome, x, z, h, slope, c, surface) {
  const y = h - SEA_Y, near = noise(x * 0.028, z * 0.028, 71), wood = c.wood;
  if (surface === "sand") {
    if (biome === "alpine" || (biome === "volcanic" && near < 0.6)) return null;
    // Palms gather along the top of the beach.
    const p = smooth(1.75, 2.6, y) * smooth(0.42, 0.62, near) * (biome === "arid" ? 0.25 : biome === "temperate" ? 0.12 : 1);
    return { p: p * 0.5, mix: [T["palm-a"], 1.3, T["palm-b"], 1, T.bush, 0.35] };
  }
  if (biome === "tropical") {
    const shore = smooth(9, 3.5, y);
    return { p: Math.max(wood * 0.92, shore * smooth(0.36, 0.55, near) * 0.5, 0.05), mix: [T["palm-a"], 1.1 + shore * 2, T["palm-b"], 0.9 + shore, T["linden-a"], 1.1 * (1 - shore), T["linden-b"], 0.8 * (1 - shore), T["oak-b"], 0.3 * (1 - shore), T.bush, 1.6] };
  }
  if (biome === "arid") return { p: 0.035 + 0.16 * wood * smooth(0.4, 0.6, near), mix: [T.acacia, 1, T.bush, 1.5, T.snag, 0.12, T.cypress, y > 14 ? 0.1 : 0] };
  if (biome === "volcanic") {
    if (surface === "ash") return { p: 0.02 * smooth(48, 25, h), mix: [T.snag, 1, T.bush, 0.6] };
    return { p: 0.08 + 0.55 * wood, mix: [T["palm-b"], 0.5, T["stonepine-b"], 1, T["linden-b"], 0.7, T.bush, 1.6, T.snag, 0.18] };
  }
  if (biome === "alpine") {
    const line = smooth(74, 50, h + (near - 0.5) * 26);
    return { p: (0.1 + 0.8 * smooth(0.25, 0.55, wood + near * 0.4)) * line, mix: [T["spruce-a"], 1.5 * line, T["spruce-b"], 1.2, T["birch-b"], h < 16 ? 0.5 : 0, T.snag, 0.05 + 0.2 * (1 - line), T.bush, 0.35] };
  }
  // Main island and temperate isles share one flora.
  const coast = smooth(8.5, 4.5, y), up = smooth(16, 30, h + (near - 0.5) * 14), line = smooth(72, 52, h + (near - 0.5) * 24);
  const south = biome === "main" ? smooth(60, 150, z) : 0.4, grove = smooth(0.52, 0.66, near);
  const p = Math.max(wood * 0.9, up * 0.62 * smooth(0.2, 0.5, wood + near * 0.6), coast * grove * 0.35, 0.028) * line;
  return { p, mix: [
    T["oak-a"], 0.85 * (1 - up) * (1 - coast), T["oak-b"], 0.95 * (1 - up) * (1 - coast * 0.7), T["linden-a"], 0.6 * (1 - up) * (1 - coast), T["linden-b"], 0.5 * (1 - up) * (1 - coast),
    T["birch-a"], 0.9 * smooth(0.5, 0.35, near) * (1 - coast), T["birch-b"], 0.8 * smooth(0.55, 0.35, near) * (1 - coast * 0.7),
    T["stonepine-a"], (0.35 + 1.6 * coast) * south * (1 - up), T["stonepine-b"], (0.3 + 1.4 * coast) * south * (1 - up),
    T["spruce-a"], 2.6 * up, T["spruce-b"], 2.2 * up, T.cypress, 0.14 * south * (1 - up), T.snag, 0.05 + 0.12 * up, T.bush, 1.1 + 0.8 * coast - 0.5 * up,
  ] };
}

const treeVar = { dry: 0, snow: 0 };
function treeCell(cx, cz, density) {
  const x0 = cx * TREE_CELL, z0 = cz * TREE_CELL, trees = [], rocks = [], rand = rng(hash32(cx, cz, 0x7ee5)), c = {};
  const grid = new Map(), key = (x, z) => Math.floor(x / 4) * 8192 + Math.floor(z / 4);
  const free = (x, z, r) => {
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const q of grid.get(key(x + i * 4, z + j * 4)) || []) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < ((q[2] + r) * 0.62) ** 2) return false;
    return true;
  };
  const claim = (x, z, r) => { const k = key(x, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, z, r]); };
  const inside = (x, z) => x >= x0 && x < x0 + TREE_CELL && z >= z0 && z < z0 + TREE_CELL;
  if (Math.abs(x0 + 48) < 200 && Math.abs(z0 + 48) < 200) for (const t of townPlants()) if (inside(t.x, t.z)) {
    if (t.kind === "tree") { trees.push(t.x, t.y - 0.05, t.z, t.scale, t.yaw, t.tint, 0, 0, T[t.id]); claim(t.x, t.z, 2); }
    else rocks.push(t.x, t.y - 0.03, t.z, t.scale, t.yaw, t.tint, 0, 0, P[t.id]);
  }
  for (const v of PLACES) for (const [id, dx, dz, yaw, scale] of v.items) if (inside(v.x + dx, v.z + dz)) {
    const x = v.x + dx, z = v.z + dz;
    rocks.push(x, (id === "log" && v.id === "gully" ? Math.max(heightAt(x - 3, z - 3), heightAt(x + 3, z + 3)) + 0.05 : heightAt(x, z)) - 0.06 * scale, z, scale, yaw, 0.5, 0, 0.7, P[id]);
  }
  const step = 3.3 / Math.sqrt(Math.max(1, density)), n = Math.floor(TREE_CELL / step), keep = Math.min(1, density);
  for (let i = 0; i < n * n; i++) {
    const x = x0 + (i % n + 0.12 + rand() * 0.76) * TREE_CELL / n, z = z0 + (Math.floor(i / n) + 0.12 + rand() * 0.76) * TREE_CELL / n;
    const r1 = rand(), r2 = rand(), r3 = rand(), r4 = rand(), r5 = rand(), r6 = rand();
    if (r6 > keep) continue;
    climate(x, z, c);
    if (r1 > 0.95 || (Math.hypot(x, z) < 104)) continue;
    const h = heightAt(x, z);
    if (h < SEA_Y + 1.5) continue;
    const slope = 1 - normalAt(x, z, 1.2).y, biome = biomeAt(x, z);
    // Boulders break out of steep ground and collect at its foot.
    const rubble = smooth(0.1, 0.24, slope) * smooth(0.45, 0.24, slope) * smooth(0.46, 0.66, noise(x * 0.045, z * 0.045, 33));
    if (r5 < rubble * 0.2 + 0.0015) {
      const s = 0.42 + 2.3 * r2 ** 3.2 * (0.35 + rubble);
      if (open(x, z, s + 0.6, false) && free(x, z, s * 1.1)) { rocks.push(x, h - s * 0.2, z, s, r3 * 6.28, r4, 0, biome === "arid" || biome === "volcanic" ? 0 : clamp(0.25 + c.wood, 0, 1), r5 * 1e5 % 1 < 0.42 ? P["boulder-a"] : r5 * 1e5 % 1 < 0.75 ? P["boulder-b"] : P.slab); claim(x, z, s); }
      continue;
    }
    const surface = surfaceAt(x, z, h, slope);
    if (surface === "rock" || surface === "snow" || surface === "asphalt" || surface === "wood" || surface === "cobble") { if (!(biome === "alpine" && surface === "rock" && slope < 0.36)) continue; }
    const site = habitat(biome, x, z, h, slope, c, surface);
    if (!site || r1 > site.p * (1 - smooth(0.2, 0.34, slope))) continue;
    const kind = pickFrom(() => r2, site.mix), bush = kind === T.bush, gap = GAP[kind];
    const scale = bush ? 0.45 + r3 * 0.75 : 0.74 + 0.5 * r3 ** 1.4;
    if (!open(x, z, bush ? 1.5 : 2.6, !bush) || !free(x, z, gap * scale)) continue;
    if (PLACES.some(v => Math.hypot(x - v.x, z - v.z) < v.r + (bush ? 0 : 1.5))) continue;
    claim(x, z, gap * scale);
    treeVar.dry = biome === "arid" ? 0.35 + r4 * 0.4 : Math.max(0, r4 * 1.6 - 1.42 + c.dry * 0.18);
    treeVar.snow = biome === "alpine" ? smooth(34, 58, h + r4 * 12) : 0;
    trees.push(x, h - 0.12 - slope * 0.5, z, scale, r4 * 6.283, clamp(0.5 + (r3 - 0.5) * 0.7 + (c.broad - 0.5) * 0.9, 0, 1), treeVar.dry, treeVar.snow, kind);
  }
  return { trees: new Float32Array(trees), rocks: new Float32Array(rocks) };
}

// ---- Undergrowth and debris, one 24 m cell --------------------------------
function floorCell(cx, cz, density) {
  const x0 = cx * FLOOR_CELL, z0 = cz * FLOOR_CELL, props = [], decals = [], rand = rng(hash32(cx, cz, 0xf100)), c = {};
  if (Math.hypot(x0 + 12, z0 + 12) < 92) return { props: new Float32Array(0), decals: new Float32Array(0) };
  const n = Math.round(15 * Math.sqrt(density)), e = FLOOR_CELL / n;
  for (let i = 0; i < n * n; i++) {
    const x = x0 + (i % n + rand()) * e, z = z0 + (Math.floor(i / n) + rand()) * e, r = rand(), q = rand(), s = rand(), w = rand();
    const h = heightAt(x, z), y = h - SEA_Y;
    if (y < 0.12 || y > 95 || Math.hypot(x, z) < 104) continue;
    const g = normalAt(x, z, 0.8), slope = 1 - g.y;
    if (slope > 0.4 || !open(x, z, 0.9, false)) continue;
    climate(x, z, c);
    const biome = biomeAt(x, z), surface = surfaceAt(x, z, h, slope), green = biome !== "arid" && biome !== "volcanic";
    const decal = (id, scale) => decals.push(x, h, z, scale, q * 6.283, g.x, g.z, 0.3 + 0.7 * s, DECALS.indexOf(id));
    const prop = (id, scale, sink, moss = 0) => props.push(x, h - sink, z, scale, q * 6.283, w, 0, moss, P[id]);
    if (surface === "sand") {
      const line = Math.exp(-(((y - 0.78 - noise(x * 0.05, z * 0.05, 8) * 0.55) / 0.13) ** 2)); // last night's high tide
      if (r < line * 0.5) decal(q < 0.55 ? "wrack" : "shells", 0.7 + s * 0.9);
      else if (r < line * 0.5 + 0.022) decal("shells", 0.5 + s * 0.6);
      else if (y > 0.9 && y < 2.4 && r > 0.9935) prop("driftwood", 0.45 + s * 0.65, 0.04);
      else if (r > 0.985) prop("rocks", 0.4 + s * 0.7, 0.05);
      continue;
    }
    if (surface === "rock" || surface === "dirt" || surface === "ash") {
      if (r < 0.1 + slope * 0.35) prop("rocks", 0.6 + s * 1.1, 0.05, green ? 0.4 * c.wood : 0);
      else if (r > 0.99) prop(q < 0.5 ? "boulder-b" : "slab", 0.24 + s * 0.4, 0.06, green ? 0.6 : 0);
      continue;
    }
    if (surface !== "grass") continue;
    const wood = c.wood;
    if (r < wood * 0.34) decal(q < 0.68 ? "litter" : "twigs", 0.8 + s * 1.1);
    else if (r < wood * (0.34 + 0.3 * smooth(0.42, 0.62, noise(x * 0.09, z * 0.09, 14)))) prop("fern", 0.6 + s * 0.6, 0.02);
    else if (r > 0.9965) prop("log", 0.5 + s * 0.55, 0.08, 0.8);
    else if (r > 0.993 && wood > 0.3) prop("stump", 0.7 + s * 0.7, 0.04, 0.8);
    else if (r > 0.984) prop("rocks", 0.5 + s * 0.8, 0.05, 0.6);
    else if (r > 0.979) prop(q < 0.5 ? "boulder-b" : "slab", 0.22 + s * 0.42, 0.07, 0.8);
  }
  return { props: new Float32Array(props), decals: new Float32Array(decals) };
}

// ---- Ground map for grass: height, cover, type + dryness, tint ------------
export const TILE = 32;
function groundTile(tx, tz, spacing) {
  const out = new Float32Array(TILE * TILE * 4), c = {};
  let any = false;
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
    const x = (tx * TILE + i + 0.5) * spacing, z = (tz * TILE + j + 0.5) * spacing, o = (j * TILE + i) * 4, h = heightAt(x, z), r = Math.hypot(x, z);
    out[o] = h;
    if (h < SEA_Y + 0.2) continue;
    climate(x, z, c);
    const patch = noise(x * 0.09, z * 0.09, 44), drift = noise(x * 0.034 + 9, z * 0.034, 45);
    let cover = 0, type = GROUND.MEADOW, dry = c.dry;
    if (r < 100) {
      cover = townClear(x, z, 0.35, 0.45) ? 0.95 : 0; type = r > 84 ? GROUND.MEADOW : GROUND.LAWN; dry *= r > 84 ? 0.6 : 0.15;
      if (cover) { const bed = BEDS.find(b => inRect(x, z, b, 0.2)); if (bed) { type = bed.type; cover = 1; } }
    } else {
      const slope = 1 - normalAt(x, z, 1).y, surface = surfaceAt(x, z, h, slope), biome = biomeAt(x, z), y = h - SEA_Y;
      if (surface === "grass" || (surface === "dirt" && biome !== "arid" && slope < 0.27)) {
        cover = (1 - c.wood * 0.62) * (surface === "dirt" ? 0.55 : 1) * smooth(0.12, 0.34, patch + 0.12) * (biome === "alpine" ? smooth(52, 34, h) : 1) * (biome === "volcanic" ? 0.6 : 1);
        const flowers = biome === "arid" || biome === "volcanic" ? 0 : (1 - c.wood) * (1 - c.dry * 0.5);
        if (h > 17 + patch * 10 && biome !== "tropical") type = drift > 0.42 ? GROUND.HEATHER : GROUND.MEADOW;
        else if (flowers > 0.45 && drift > 0.62) type = GROUND.DAISY;
        else if (flowers > 0.3 && drift < 0.33 && h < 14) type = GROUND.POPPY;
        if (y < 4.6 && patch > 0.44) type = GROUND.DUNE;
      } else if (surface === "sand") { // marram on the dunes, thinning towards the sea
        cover = smooth(1.9, 2.9, y) * smooth(0.46, 0.62, patch) * (biome === "arid" ? 0.5 : 1); type = GROUND.DUNE; dry = 0.5 + c.dry * 0.4;
      } else if (biome === "arid" && slope < 0.2) { cover = 0.34 * smooth(0.5, 0.66, patch); type = GROUND.DUNE; dry = 0.95; }
      if (cover && !open(x, z, 0.25, false)) cover = 0;
      if (cover && type === GROUND.MEADOW && !open(x, z, 3, false)) type = GROUND.LAWN; // mown verges
      if (Math.abs(x - GULLY.x) < 9 && Math.abs(z - GULLY.z) < 9 && patch > 0.4 && Math.hypot(x - GULLY.x, z - GULLY.z) > 3) { type = GROUND.REED; cover = Math.max(cover, 0.7); }
    }
    if (cover > 0.03) any = true; else cover = 0;
    out[o + 1] = cover; out[o + 2] = type * 2 + clamp(dry, 0, 0.99); out[o + 3] = c.mid * 0.65 + c.broad * 0.35;
  }
  return { data: out, any };
}

/** Is there any land within a square? Lets the caller skip open sea for free. */
export function landIn(x, z, size) {
  const reach = size * 0.71, cx = x + size / 2, cz = z + size / 2;
  if (Math.hypot(cx, cz) < MAIN_RADIUS + 75 + reach) return true;
  return islandsNear(cx, cz, reach + 380).some(i => Math.hypot(i.x - cx, i.z - cz) < i.radius * 1.35 + reach);
}
export const run = job => job.type === "trees" ? treeCell(job.cx, job.cz, job.density) : job.type === "floor" ? floorCell(job.cx, job.cz, job.density) : groundTile(job.cx, job.cz, job.spacing);
