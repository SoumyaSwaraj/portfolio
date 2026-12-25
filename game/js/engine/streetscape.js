// Paving, kerbs, drains, lamps and the clutter of a lived-in town.
import * as THREE from "three";
import { L, surfaceMaterial } from "./materials.js";
import { Shape } from "./shape.js";
import { heightAt, rng } from "./world-map.js";
import { ROADS, HILL_ROADS, BUILDINGS, GUILD_PLOT, BIRD_PLOT, nearestStreet } from "../streets.js";
import { pick, JOINERY } from "./architecture.js";
import * as P from "./props.js";

const WALK = 0.85, ROAD_Y = 0.02, WALK_Y = 0.045, SQUARE = 14, CELL = 34;
const inside = (x, z, r, pad = 0) => Math.abs(x - r.x) <= r.w / 2 + pad && Math.abs(z - r.z) <= r.d / 2 + pad;
// Driven part of a street: full length, minus a footway on both sides.
const lanes = ROADS.map(r => (r.w > r.d ? { x: r.x, z: r.z, w: r.w, d: r.d - WALK * 2 } : { x: r.x, z: r.z, w: r.w - WALK * 2, d: r.d }));
const square = { x: 0, z: 0, w: SQUARE * 2, d: SQUARE * 2 };
const KINDS = { none: 0, lane: 1, walk: 2, square: 3 };

function kindAt(x, z) {
  if (inside(x, z, square)) return KINDS.square;
  if (lanes.some(r => inside(x, z, r))) return KINDS.lane;
  return ROADS.some(r => inside(x, z, r)) ? KINDS.walk : KINDS.none;
}
export function onPaving(x, z, pad = 0) { return inside(x, z, square, pad) || ROADS.some(r => inside(x, z, r, pad)); }

function grid() {
  const xs = [-SQUARE, SQUARE], zs = [-SQUARE, SQUARE];
  ROADS.forEach((r, i) => {
    const l = lanes[i];
    xs.push(r.x - r.w / 2, r.x + r.w / 2, l.x - l.w / 2, l.x + l.w / 2); zs.push(r.z - r.d / 2, r.z + r.d / 2, l.z - l.d / 2, l.z + l.d / 2);
    // A crown line down the middle carries the wear gradient.
    if (r.w > r.d) zs.push(r.z); else xs.push(r.x);
  });
  const tidy = list => [...new Set(list.map(v => Math.round(v * 100) / 100))].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 0.02);
  return [tidy(xs), tidy(zs)];
}

export function buildPaving() {
  const S = new Shape(), [X, Z] = grid(), nx = X.length - 1, nz = Z.length - 1, kind = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) kind[j * nx + i] = kindAt((X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2);
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : kind[j * nx + i]);
  // Dirt settles in the gutters; wheels keep the crown clean.
  const wear = (x, z) => { let d = 9; for (const l of lanes) if (inside(x, z, l, 0.02)) d = Math.min(d, Math.min(l.w, l.d) / 2 - (l.w > l.d ? Math.abs(z - l.z) : Math.abs(x - l.x)));
    return d > 8 ? 0.35 : 0.62 - 0.45 * Math.min(1, Math.abs(d) / 2); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = kind[j * nx + i];
    if (!k) continue;
    // Long runs are joined, then cut to 12 m so the wear keeps some detail.
    let e = i; while (e + 1 < nx && at(e + 1, j) === k && X[e + 2] - X[i] < 12) e++;
    const [x0, x1, z0, z1] = [X[i], X[e + 1], Z[j], Z[j + 1]], walk = k === KINDS.walk, y = walk ? WALK_Y : k === KINDS.square ? 0.03 : ROAD_Y;
    S.use(walk ? L.flagstone : L.cobble, walk ? 0xe9dfd0 : 0xffffff, { ground: 0 });
    S.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], null, walk ? [0.4, 0.4, 0.4, 0.4] : [wear(x0, z1), wear(x1, z1), wear(x1, z0), wear(x0, z0)]);
    for (let q = i; q <= e; q++) kind[j * nx + q] |= 128;
    i = e;
  }
  for (let n = 0; n < kind.length; n++) kind[n] &= 127;
  kerbs(S, X, Z, at, nx, nz);
  squarePattern(S);
  footpaths(S);
  ironwork(S);
  hillRoads(S);
  return S;
}

function kerbs(S, X, Z, at, nx, nz) {
  const stone = (ax, az, bx, bz, edge) => {
    // Kerb against the road, thin edging against the grass.
    const l = Math.hypot(bx - ax, bz - az), w = edge ? 0.12 : 0.17, h = edge ? 0.07 : 0.085, n = Math.max(1, Math.round(l / 4.4));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, long = Math.abs(bx - ax) > Math.abs(bz - az), len = l / n - 0.015;
      S.use(L.limestone, edge ? 0x9c917c : 0xaea28c, { ground: 0, dirt: 0.5, vary: ((i * 13) % 7 - 3) * 0.03 });
      S.box(ax + (bx - ax) * t, h / 2, az + (bz - az) * t, long ? len : w, h, long ? w : len, { skip: "y", bevel: edge ? 0 : 0.025 });
    }
  };
  const want = (a, b) => (a === b ? 0 : a && b ? ((a === KINDS.walk) !== (b === KINDS.walk) ? 1 : 0) : 2);
  for (let i = 1; i < nx; i++) for (let j = 0; j < nz; j++) {
    const w = want(at(i - 1, j), at(i, j));
    if (!w) continue;
    let e = j; while (e + 1 < nz && want(at(i - 1, e + 1), at(i, e + 1)) === w) e++;
    stone(X[i], Z[j], X[i], Z[e + 1], w === 2); j = e;
  }
  for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) {
    const w = want(at(i, j - 1), at(i, j));
    if (!w) continue;
    let e = i; while (e + 1 < nx && want(at(e + 1, j - 1), at(e + 1, j)) === w) e++;
    stone(X[i], Z[j], X[e + 1], Z[j], w === 2); i = e;
  }
}

/** Rings and rays of dressed stone around the statue. */
function squarePattern(S) {
  const y = 0.041, ring = (r0, r1, n, layer, tint) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, p = (r, t) => [Math.sin(t) * r, y, Math.cos(t) * r];
      S.use(layer, tint, { ground: 0, dirt: 0.3 });
      const v = r1 - r0, u = r1 * (b - a), o = i * u;
      S.quad(p(r1, a), p(r1, b), p(r0, b), p(r0, a), [[o, 0], [o + u, 0], [o + u, v], [o, v]]);
    }
  };
  ring(1.7, 3.3, 40, L.flagstone, 0xf6ecdc); ring(3.3, 3.55, 40, L.limestone, 0x8d8270);
  ring(7.6, 7.85, 64, L.limestone, 0x8d8270); ring(7.85, 8.9, 64, L.flagstone, 0xe6dccb); ring(8.9, 9.15, 64, L.limestone, 0x8d8270);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), w = 0.3;
    S.use(L.limestone, 0xa09583, { ground: 0, dirt: 0.35 });
    S.quad([s * 7.6 - c * w, y, c * 7.6 + s * w], [s * 7.6 + c * w, y, c * 7.6 - s * w], [s * 3.55 + c * w, y, c * 3.55 - s * w], [s * 3.55 - c * w, y, c * 3.55 + s * w]);
  }
}

function footpaths(S) {
  const path = (x, z0, z1, w) => {
    if (z1 - z0 < 0.1) return;
    S.use(L.flagstone, 0xe9dfd0, { ground: 0, dirt: 0.45 }).quad([x - w / 2, 0.034, z1], [x + w / 2, 0.034, z1], [x + w / 2, 0.034, z0], [x - w / 2, 0.034, z0]);
    S.use(L.limestone, 0x9c917c, { ground: 0, dirt: 0.5 });
    for (const c of [-1, 1]) S.box(x + c * w / 2, 0.035, (z0 + z1) / 2, 0.11, 0.07, z1 - z0, { skip: "y" });
  };
  for (const b of BUILDINGS) { const edge = b.z + b.d / 2; path(b.x, edge, nearestStreet({ x: b.x, z: edge + 1.7 }).z - 3.2, b.castle ? 3.8 : b.hall ? 4.6 : 2.2); }
  path(GUILD_PLOT.x, GUILD_PLOT.z + GUILD_PLOT.d / 2, -3.2, 2.6);
  // Forecourt under the portico.
  const h = BUILDINGS.find(b => b.hall), f = h.z + h.d / 2;
  S.use(L.flagstone, 0xf2e8d8, { ground: 0, dirt: 0.35 }).quad([-9, 0.03, f + 4.4], [9, 0.03, f + 4.4], [9, 0.03, f], [-9, 0.03, f]);
}

function ironwork(S) {
  const r = rng(0xd8a1);
  for (const road of ROADS) {
    const long = road.w > road.d, len = long ? road.w : road.d, half = (long ? road.d : road.w) / 2 - WALK;
    for (let s = 8; s < len - 6; s += 17) {
      const o = -len / 2 + s + r() * 3, x = long ? road.x + o : road.x - half + 0.22, z = long ? road.z + half - 0.22 : road.z + o;
      if (inside(x, z, square, 1) || kindAt(x, z) !== KINDS.lane) continue;
      // Gully grate in the gutter.
      S.use(L.metal, 0x33312f, { ground: 0, dirt: 0.5 }).box(x, 0.026, z, 0.42, 0.02, 0.42, { skip: "y" });
      S.use(L.metal, 0x0b0b0b, { ground: 0 });
      for (let i = 0; i < 5; i++) S.box(x - 0.14 + i * 0.07, 0.037, z, 0.032, 0.003, 0.32, { skip: "y" });
      if (r() < 0.45) S.use(L.metal, 0x4a4743, { ground: 0, dirt: 0.45 }).drum(road.x + (long ? o + 5 : 0.4), 0.018, road.z + (long ? 0.5 : o + 5), 0.33, 0.33, 0.012, 18);
      if (r() < 0.5) {
        // A trench dug up and relaid by somebody in a hurry.
        const w = 0.8 + r() * 0.9, d = 1 + r() * 2.2, px = road.x + (long ? o + 9 : (r() - 0.5) * 2), pz = road.z + (long ? (r() - 0.5) * 2 : o + 9);
        if (kindAt(px, pz) === KINDS.lane) S.use(r() < 0.5 ? L.flagstone : L.oldbrick, r() < 0.5 ? 0xb8aea0 : 0xd8cabc, { ground: 0, dirt: 0.5 }).quad([px - w / 2, 0.03, pz + d / 2], [px + w / 2, 0.03, pz + d / 2], [px + w / 2, 0.03, pz - d / 2], [px - w / 2, 0.03, pz - d / 2]);
      }
    }
  }
}

function hillRoads(S) {
  for (const road of HILL_ROADS) {
    const dx = road.bx - road.ax, dz = road.bz - road.az, len = Math.hypot(dx, dz), n = Math.ceil(len / 1.2), rx = dz / len, rz = -dx / len, W = road.half * 0.82, across = [-1, -0.5, 0, 0.5, 1];
    const at = (i, a) => { const t = i / n, x = road.ax + dx * t - rx * a * W, z = road.az + dz * t - rz * a * W; return [x, heightAt(x, z) + 0.05, z]; };
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      const d = a => 0.2 + 0.5 * Math.abs(a);
      S.use(L.cobble, 0xf0e6d6, { ground: 0 });
      const u = a => a * W, v0 = i / n * len, v1 = (i + 1) / n * len, a0 = across[k], a1 = across[k + 1];
      S.quad(at(i, a1), at(i, a0), at(i + 1, a0), at(i + 1, a1), [[u(a1), v0], [u(a0), v0], [u(a0), v1], [u(a1), v1]], [d(a1), d(a0), d(a0), d(a1)]);
    }
  }
}

// ---- Furniture -----------------------------------------------------------
const homes = BUILDINGS.filter(b => !b.castle);
export function clearOf(x, z, pad = 0.6) {
  if (onPaving(x, z, pad)) return false;
  if (BUILDINGS.some(b => inside(x, z, b, pad))) return false;
  if (Math.abs(x) < 21 && Math.abs(z + 78) < 21) return false;
  if (HILL_ROADS.some(h => { const dx = h.bx - h.ax, dz = h.bz - h.az, t = Math.max(0, Math.min(1, ((x - h.ax) * dx + (z - h.az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - h.ax - dx * t, z - h.az - dz * t) < h.half + pad; })) return false;
  return ![GUILD_PLOT, BIRD_PLOT].some(p => inside(x, z, p, pad));
}

const GOODS = [0xb4402c, 0xd99a2e, 0x7d8f3a, 0xc8662a, 0x8e2f3f, 0xb8a24a];

/** Lay out every prop. Returns shapes by map cell, lamp positions and low walls. */
export function furnishStreets(signs) {
  const lamps = [], walls = [], list = [], r = rng(0x70b1);
  const put = (x, z, yaw, draw, hw = 0, hd = hw, far = false) => {
    list.push({ x, z, yaw, draw, far });
    // Low enough to stop a walker without dragging the camera around.
    if (hw) { const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)), w = hw * c + hd * s, d = hw * s + hd * c; walls.push({ minX: x - w, maxX: x + w, minZ: z - d, maxZ: z + d, minY: 0, maxY: 1.05, prop: true }); }
  };
  const lampAt = (x, z) => { if (lamps.some(l => Math.hypot(l.x - x, l.z - z) < 8)) return; put(x, z, 0, S => P.streetLamp(S, null), 0.14, 0.14, true); lamps.push({ x, y: 3.32, z }); };
  const nearDoor = (x, z, d = 1.5) => BUILDINGS.some(b => Math.abs(x - b.x) < d && z > b.z + b.d / 2 - 0.2 && z < b.z + b.d / 2 + 9);

  for (const [x, z] of [[-9.6, -9.6], [9.6, -9.6], [-9.6, 9.9], [9.6, 9.9], [-5.4, -24.2], [5.4, -24.2], [-3.4, -57.2], [3.4, -57.2]]) lampAt(x, z);
  for (const road of ROADS) {
    const long = road.w > road.d, len = long ? road.w : road.d, half = (long ? road.d : road.w) / 2;
    for (let s = 7, side = 1; s < len - 4; s += 13.5, side = -side) {
      const o = -len / 2 + s, x = long ? road.x + o : road.x + side * (half + 0.32), z = long ? road.z + side * (half + 0.32) : road.z + o;
      if (ROADS.some(q => q !== road && inside(x, z, q, 0.3)) || inside(x, z, square, 0.5) || BUILDINGS.some(b => inside(x, z, b, 0.7)) || nearDoor(x, z)) continue;
      lampAt(x, z);
    }
  }
  // The square.
  for (const [x, z, yaw] of [[-11.6, -4.6, 1.571], [-11.6, 4.8, 1.571], [11.6, -4.6, -1.571], [11.6, 4.6, -1.571], [-4.6, -11.8, 0], [4.6, -11.8, 0]]) put(x, z, yaw, S => P.bench(S), 0.85, 0.3);
  for (const [x, z, tints, g] of [[-10.7, 12.2, [0xa83a2c, 0xe9e0cc], 0], [12.2, 12.4, [0x3f6b4c, 0xe9e0cc], 2], [-11.2, -11, [0xc08a3a, 0xece3cf], 1], [11.2, -11, [0x3d6680, 0xece3cf], 3], [23.2, 7.3, [0x8a4a52, 0xe9dfcb], 4]])
    put(x, z, z > 8 ? 0 : z < 0 ? 0 : 0, S => P.marketStall(S, rng(x * 91 + z), tints, [GOODS[g % 6], GOODS[(g + 2) % 6], GOODS[(g + 3) % 6]]), 1.25, 0.85, true);
  for (const [x, z, yaw] of [[-8.2, -12.6, 0], [8.2, -12.6, 0], [-12.8, 8.2, 1.571], [12.8, 0.4, 1.571]]) put(x, z, yaw, S => P.planter(S, rng(x * 7 + z * 13), 1.5), 0.78, 0.32);
  put(-8.4, 13.2, 0.35, S => P.noticeBoard(S, signs, "Town news"), 0.8, 0.12);
  put(-24, -6.4, 0, S => P.fountain(S), 2.2, 2.2, true);
  put(24.6, 49.8, 0.3, S => P.well(S, r), 0.85, 0.85, true);
  put(-15, 13.4, 0.8, S => P.handcart(S, rng(5)), 0.6, 0.9);
  for (const [x, z, labels] of [
    [4.4, 19.4, [["Town Hall", Math.PI], ["Swaraj Keep", Math.PI + 0.2], ["Beach", 0]]], [-20.1, 3.9, [["Weapons Guild", -Math.PI / 2], ["Archive", -1.1], ["Square", Math.PI / 2]]],
    [20.1, 3.9, [["Bird Lawn", Math.PI / 2], ["JustEdit Studio", 1.1], ["Square", -Math.PI / 2]]], [59.9, 51.6, [["Aerodrome", 1.2], ["Harbour Road", -Math.PI / 2]]], [-4.4, 51.4, [["Lantern Inn", 1.6], ["withicons Shop", -1.6], ["Beach", 0]]],
  ]) put(x, z, 0, S => P.signpost(S, signs, labels), 0.1);
  // Washing across the lanes between neighbours.
  for (const [ax, z, bx, y] of [[-36, 16.8, -28.8, 4.7], [-38.2, -45, -31.8, 4.6], [31.8, -45.2, 38.2, 4.6], [-30.2, 64.6, -21.8, 4.7], [21.8, 63.6, 30.2, 4.6], [31.8, -23.4, 36, 4.8]])
    list.push({ x: (ax + bx) / 2, z, yaw: 0, draw: S => P.laundry(S, rng(ax * 17), [(ax - bx) / 2, y, 0], [(bx - ax) / 2, y + 0.15, 0.3]) });
  // Along the walls of every house: the things people leave outside.
  for (const b of homes) {
    const q = rng(Math.round(b.x * 71 + b.z * 37) ^ 0x5ca1e), front = b.z + b.d / 2;
    const beside = (side, along) => [b.x + side * (b.w / 2 + 0.55), b.z + along * b.d * 0.36, side * Math.PI / 2];
    for (const side of [-1, 1]) {
      const [x, z, yaw] = beside(side, q() * 2 - 1);
      if (!clearOf(x, z, 0.35)) continue;
      const roll = q(), seed = Math.floor(q() * 1e6);
      if (roll < 0.22) put(x + side * 0.05, z, yaw, S => P.logPile(S, rng(seed)), 0.95, 0.3);
      else if (roll < 0.42) put(x - side * 0.22, z, yaw, S => { S.push(0, 0, 0, 0, -0.16); P.bicycle(S, pick(rng(seed), JOINERY)); S.pop(); }, 0.85, 0.14);
      else if (roll < 0.66) put(x, z, yaw, S => { const k = rng(seed); P.barrel(S, k); S.push(0.72, 0, 0.05, 0.3); P.crate(S, k); S.pop().push(0.7, 0.46, 0.02, 0.1); P.crate(S, k, 0.5, 0.34); S.pop(); }, 0.75, 0.35);
      else if (roll < 0.84) put(x, z, yaw, S => P.bench(S), 0.85, 0.3);
      else put(x, z, yaw, S => P.planter(S, rng(seed), 1.2), 0.62, 0.3);
    }
    if (b.shop || b.kind === "inn") {
      for (const c of [-1, 1]) {
        const x = b.x + c * b.w * 0.33, z = front + 1.05, seed = Math.floor(q() * 1e6);
        if (!clearOf(x, z, 0.1)) continue;
        if (b.kind === "bakery" || b.kind === "inn") put(x, z + 0.25, 0, S => P.cafeTable(S, rng(seed), pick(rng(seed), JOINERY)), 0.4, 0.4);
        else put(x, z - 0.35, 0, S => { const k = rng(seed); P.fruitCrate(S, k, pick(k, GOODS)); S.push(0.66, 0, 0.04, 0.08); P.fruitCrate(S, k, pick(k, GOODS)); S.pop(); }, 0.65, 0.3);
      }
      put(b.x + 1.75, front + 1.5, -0.25, S => P.aBoard(S, signs, "Today"), 0.3, 0.25);
    }
    if (b.kind === "hangar") {
      for (const [dx, dz, t] of [[-6.6, 1, 0x3f5a6a], [-6, 1.35, 0x8a4030], [-6.7, 1.75, 0x5d6b4a]]) put(b.x + dx, front + dz, 0, S => P.oilDrum(S, t), 0.3);
      put(b.x + 6.6, front + 1.2, 0.2, S => { const k = rng(8); P.crate(S, k, 0.9, 0.6); S.push(0.1, 0.6, 0, 0.3); P.crate(S, k, 0.7, 0.45); S.pop(); }, 0.55, 0.45);
    }
  }
  return { list, lamps, walls };
}

/** Merge props into map cells: {mesh, x, z, r} each, full clutter near and only the big pieces far away. */
export function buildFurniture(list) {
  const cells = new Map(), out = [];
  for (const p of list) { const key = `${Math.floor(p.x / CELL)}:${Math.floor(p.z / CELL)}:${p.far ? 1 : 0}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(p); }
  for (const group of cells.values()) {
    const S = new Shape();
    let x = 0, z = 0;
    for (const p of group) { x += p.x / group.length; z += p.z / group.length; }
    for (const p of group) { S.push(p.x - x, heightAt(p.x, p.z), p.z - z, p.yaw); p.draw(S); S.pop(); }
    const mesh = new THREE.Mesh(S.geometry(), surfaceMaterial());
    mesh.position.set(x, 0, z); mesh.castShadow = mesh.receiveShadow = true; mesh.name = "street-furniture";
    mesh.geometry.computeBoundingSphere();
    out.push({ mesh, x, z, far: group[0].far, r: mesh.geometry.boundingSphere.radius });
  }
  return out;
}
