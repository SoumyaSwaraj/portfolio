// Houses and landmarks on the endless islands. The ground itself comes from
// engine/world-map.js; this module only decides what people built on it.
// Every building is one of a few prototypes made while loading, so flying
// from island to island never builds geometry.
import * as THREE from "three";
import { UNIT } from "../streets.js";
import { SEA_Y, MAIN_RADIUS, WORLD_SEED, BIOMES, groundAt, heightAt, islandInCell, islandsNear, rng } from "../engine/world-map.js";
import { surfaceMaterial } from "../engine/materials.js";
import { buildHouse } from "../engine/architecture.js";
import { beacon, lighthouse, namePost, pier, ruin, LIGHT_Y, PIER } from "../engine/landmarks.js";
import { townSigns } from "../engine/signs.js";
import { U } from "../engine/env.js";
import { furnishGeneratedHouse, houseWalls, toWorldBoxes } from "./house-interiors.js";

export const MAIN_ISLAND_EXTENT = 330;
export const MAIN_ISLAND_RADIUS = 330;
export const OCEAN_Y = SEA_Y;
export { WORLD_SEED };

const HOME = MAIN_RADIUS + 110;                                   // the town looks after itself inside this
const REACH = 1500, DROP = 1750, HOUSE_IN = 190, HOUSE_OUT = 240, FULL = { low: 26, medium: 45, high: 70, ultra: 110 };

// ---- Prototypes ----------------------------------------------------------
const THATCH = { layer: "oak", tint: 0xa58c5c }, STRAW_WALL = 0xa89878;
const PLANS = {
  tropical: [
    { name: "Hut", kind: "hut", cols: 3, rows: 3, floors: 1, style: "cottage", roof: "steep", look: { wash: STRAW_WALL, ivy: false, chimneys: 0, roof: { ...THATCH, pitch: 0.95, dormers: 0 } } },
    { name: "Beach House", kind: "hut", cols: 3, rows: 4, floors: 1, style: "cottage", roof: "gable", look: { wash: 0x7fa09a, ivy: false, chimneys: 0, roof: { ...THATCH, pitch: 0.8, dormers: 0 } } },
  ],
  temperate: [
    { name: "Cottage", kind: "home", cols: 3, rows: 3, floors: 2, style: "cottage", roof: "steep" },
    { name: "Farmhouse", kind: "home", cols: 3, rows: 4, floors: 2, style: "timber", roof: "gable" },
  ],
  alpine: [
    { name: "Chalet", kind: "hut", cols: 3, rows: 4, floors: 2, style: "cottage", roof: "gable", look: { wash: 0x75624c, plinth: "rubble", plinthH: 1.1, ivy: false, balcony: true, roof: { layer: "slate", tint: 0xffffff, pitch: 0.5 } } },
    { name: "Lodge", kind: "home", cols: 3, rows: 3, floors: 2, style: "stone", roof: "steep", look: { wall: "rubble", wash: 0xe8ecf0, roof: { layer: "slate", tint: 0xffffff } } },
  ],
  volcanic: [
    { name: "Stone House", kind: "home", cols: 3, rows: 3, floors: 2, style: "cottage", roof: "gable", look: { wall: "rubble", wash: 0x9a948e, surround: true, ivy: false } },
  ],
  arid: [
    { name: "Courtyard House", kind: "home", cols: 3, rows: 3, floors: 2, style: "stone", roof: "flat", look: { wall: "plasterworn", wash: 0xdcb98a, quoins: false, cornice: false, ivy: false, shutter: 0x3f7380 } },
    { name: "White House", kind: "home", cols: 3, rows: 4, floors: 1, style: "cottage", roof: "flat", look: { wall: "plaster", wash: 0xece6d8, ivy: false, shutter: 0x2f5f86, door: 0x2f5f86 } },
  ],
};
let kit = null;

async function buildKit(onProgress) {
  const houses = {}, both = make => { const near = make(true), far = make(false); return { near: near.geometry, far: far.geometry, lamps: near.lamps }; };
  let slice = performance.now(), done = 0;
  const breathe = async () => { onProgress?.(++done / 14); if (performance.now() - slice > 14) { await new Promise(r => setTimeout(r)); slice = performance.now(); } };
  for (const biome of BIOMES) {
    houses[biome] = [];
    for (const plan of PLANS[biome]) {
      const id = `${biome}-${plan.name}`, spec = { ...plan, id, proto: id, palette: houses[biome].length * 2 + 1, w: plan.cols * UNIT, d: plan.rows * UNIT, h: plan.floors * UNIT };
      const near = buildHouse(spec), far = buildHouse(spec, { lod: 1 });
      await breathe();
      const room = furnishGeneratedHouse(null, spec, { generated: true });
      houses[biome].push({ spec, near: near.geometry, far: far.geometry, lamps: near.lamps, smoke: near.smoke, room });
      await breathe();
    }
  }
  kit = { houses, pier: both(pier), lighthouse: both(lighthouse), ruin: both(ruin), beacon: both(beacon) };
  const signs = townSigns();
  // Island names are pairs from two short lists: draw each word once.
  const words = new Set();
  for (let ix = -8; ix < 8; ix++) for (let iz = -8; iz < 8; iz++) islandInCell(ix, iz)?.name.split(" ").forEach(w => words.add(w));
  words.forEach(w => signs?.rect(w, "word"));
  signs?.flush();
}

// ---- Siting --------------------------------------------------------------
/** First point from (x, z) along a heading where the beach meets a given height. */
function shoreAlong(x, z, dx, dz, height, reach) {
  for (let r = 4; r < reach; r += 2) if (heightAt(x + dx * r, z + dz * r) < height) return r;
  return null;
}
const steepness = (x, z, e) => { const h = heightAt(x, z); return Math.max(Math.abs(heightAt(x + e, z) - h), Math.abs(heightAt(x - e, z) - h), Math.abs(heightAt(x, z + e) - h), Math.abs(heightAt(x, z - e) - h)); };

function plan(isle) {
  const r = rng(isle.seed ^ 0x9e37), kits = kit.houses[isle.biome], out = { houses: [], parts: [], pier: null, light: null, post: null };
  isle.pads.forEach((pad, i) => {
    const proto = kits[(i + isle.seed) % kits.length];
    // Front doors look out to sea.
    out.houses.push({ proto, x: pad.x, y: pad.y, z: pad.z, yaw: Math.atan2(Math.cos(pad.yaw), Math.sin(pad.yaw)), id: `${isle.id}-house-${i}` });
  });
  const lead = out.houses[0];
  if (lead) {
    const dx = Math.sin(lead.yaw), dz = Math.cos(lead.yaw), far = shoreAlong(lead.x, lead.z, dx, dz, SEA_Y + 0.55, 140);
    const door = lead.proto.spec.d / 2 + 1.4, stones = [], side = 2.1, c = Math.cos(lead.yaw), s = Math.sin(lead.yaw);
    if (far && heightAt(lead.x + dx * (far + 14), lead.z + dz * (far + 14)) < SEA_Y - 1) {
      out.pier = { x: lead.x + dx * far, z: lead.z + dz * far, y: SEA_Y + 1.15, yaw: lead.yaw };
      out.parts.push({ kind: "pier", ...out.pier });
    }
    const px = lead.x + dx * (door + 1.8) + c * side, pz = lead.z + dz * (door + 1.8) - s * side, py = heightAt(px, pz);
    for (let k = door + 0.6; k < Math.min(far || 26, 60) - 1; k += 0.95) {
      const w = Math.sin(k * 0.35) * 0.5, lx = -side + w, lz = k - door - 1.8, x = px + c * lx + s * lz, z = pz - s * lx + c * lz;
      if (steepness(x, z, 0.8) < 0.5) stones.push([lx, heightAt(x, z) - py + 0.02, lz]);
    }
    out.post = { x: px, y: py, z: pz, yaw: lead.yaw, stones };
  }
  const clear = (x, z, d) => isle.pads.every(p => Math.hypot(p.x - x, p.z - z) > d) && (!out.pier || Math.hypot(out.pier.x - x, out.pier.z - z) > d);
  const site = (lo, hi, from, to, grade, e) => {
    for (let k = 0; k < 40; k++) {
      const a = r() * Math.PI * 2, d = isle.radius * (from + r() * (to - from)), x = isle.x + Math.cos(a) * d, z = isle.z + Math.sin(a) * d, h = heightAt(x, z);
      if (h > lo && h < hi && steepness(x, z, e) < grade && clear(x, z, 22)) return { x, y: h, z, yaw: Math.atan2(Math.cos(a), Math.sin(a)) };
    }
    return null;
  };
  if (isle.seed % 5 < 2) { const s = site(SEA_Y + 2.5, 14, 0.62, 1.05, 1.5, 3); if (s) { out.parts.push({ kind: "lighthouse", ...s }); out.light = s; } }
  if (isle.biome === "arid" || isle.biome === "temperate" || isle.seed % 4 === 0) { const s = site(2, 40, 0.25, 0.7, 1.1, 5); if (s) out.parts.push({ kind: "ruin", ...s }); }
  if (isle.biome === "alpine" || isle.biome === "volcanic" || isle.seed % 7 === 0) { const s = site(16, 90, 0.15, 0.6, 1.4, 2.4); if (s) out.parts.push({ kind: "beacon", ...s }); }
  return out;
}

const BEAM = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uNight: U.uNight },
  vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "precision highp float; varying vec2 v; uniform float uNight; void main() { float e = sin(v.x * 3.14159); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * e * e * pow(1.0 - v.y, 2.2) * 0.5 * uNight, 1.0); }",
});
/** Two crossed fans to either side: reads as a shaft of light from any angle. */
function beamGeometry() {
  const g = new THREE.BufferGeometry(), p = [], t = [], ix = [];
  for (const c of [-1, 1]) for (const up of [0, 1]) {
    const n = p.length / 3, a = 0.25, b = 7;
    for (const [side, far] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { const w = side * (far ? b : a); p.push(up ? 0 : w, up ? w : 0, c * (far ? 95 : 0.6)); t.push(side * 0.5 + 0.5, far); }
    ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(t, 2)); g.setIndex(ix);
  return g;
}

/**
 * host: {scene, quality?, lampPool?: () => pool, onHouseReady(house), onHouseDisposed(house), onProgress?}
 */
export function createProceduralIslands(host = {}) {
  const { scene } = host;
  if (!scene) throw new Error("createProceduralIslands needs host.scene");
  const root = new THREE.Group(), active = new Map(), outdoor = surfaceMaterial(), pool = () => host.lampPool?.();
  const full = () => FULL[host.quality?.tier || (host.mobile ? "low" : "medium")];
  root.name = "procedural-islands";
  scene.add(root);
  let near = [], scanX = Infinity, scanZ = Infinity, lastMs = 0, builds = 0, disposals = 0, px = 0, pz = 0, spin = 0, beamGeo = null;
  const ready = kit ? Promise.resolve() : buildKit(host.onProgress);

  const place = (geometry, at) => {
    const m = new THREE.Mesh(geometry, outdoor);
    m.position.set(at.x, at.y, at.z); m.rotation.y = at.yaw || 0; m.castShadow = m.receiveShadow = true;
    return m;
  };
  function raise(isle) {
    const { houses, parts, pier: jetty, light, post } = plan(isle), group = new THREE.Group(), rec = { isle, id: isle.id, group, houses: [], swaps: [], pier: jetty, beam: null };
    group.name = isle.id;
    for (const h of houses) {
      const { proto } = h, mesh = place(proto.far, h);
      group.add(mesh);
      const c = Math.cos(h.yaw), s = Math.sin(h.yaw), out = proto.spec.d / 2 + 1.7, world = l => ({ ...l, x: h.x + l.x * c + l.z * s, y: h.y + l.y, z: h.z - l.x * s + l.z * c });
      const spec = { ...proto.spec, id: h.id, name: `${isle.name} ${proto.spec.name}`, x: h.x, z: h.z, yaw: h.yaw };
      rec.houses.push({
        mesh, proto, lit: false, live: false, world, lampId: `isle-${h.id}`,
        house: { id: h.id, islandId: isle.id, islandName: isle.name, name: spec.name, spec, group: null, interior: null, furnishRoot: null, origin: { x: h.x, y: h.y, z: h.z }, yaw: h.yaw, door: { x: h.x + s * out, y: h.y, z: h.z + c * out }, walls: toWorldBoxes(houseWalls(spec), spec, h.y) },
      });
    }
    for (const p of parts) {
      const set = kit[p.kind], mesh = place(set.far, p);
      group.add(mesh); rec.swaps.push({ mesh, set, x: p.x, z: p.z, size: p.kind === "pier" ? 1 : 1.5, reach: p.kind === "lighthouse" ? Infinity : p.kind === "pier" ? 420 : 700 });
      if (set.lamps.length) { const c = Math.cos(p.yaw), s = Math.sin(p.yaw); (rec.lamps ||= []).push(...set.lamps.map(l => ({ ...l, x: p.x + l.x * c + l.z * s, y: p.y + l.y, z: p.z - l.x * s + l.z * c }))); }
    }
    if (post) { const mesh = place(namePost(isle.name, townSigns()?.rect, post.stones), post); group.add(mesh); rec.post = mesh; }
    if (light) {
      const beam = new THREE.Mesh(beamGeo ||= beamGeometry(), BEAM);
      beam.position.set(light.x, light.y + LIGHT_Y, light.z); beam.visible = false; group.add(beam); rec.beam = beam;
    }
    root.add(group); active.set(isle.id, rec); builds++;
  }
  function open(h) {
    const { house } = h, g = new THREE.Group(), room = new THREE.Group();
    g.position.set(house.origin.x, house.origin.y, house.origin.z); g.rotation.y = house.yaw;
    room.name = "interior"; room.userData.interior = true; room.visible = false; g.add(room); root.add(g);
    Object.assign(house, { group: g, interior: room, furnishRoot: room, furnished: null });
    h.live = true;
    host.onHouseReady?.(house);
  }
  function close(h) {
    if (!h.live) return;
    pool()?.remove(h.lampId);
    host.onHouseDisposed?.(h.house);
    root.remove(h.house.group);
    Object.assign(h.house, { group: null, interior: null, furnishRoot: null });
    h.live = h.lit = false;
  }
  function drop(rec) {
    rec.houses.forEach(close);
    pool()?.remove(rec.id);
    rec.post?.geometry.dispose();
    root.remove(rec.group); active.delete(rec.id); disposals++;
  }
  const live = function* () { for (const rec of active.values()) for (const h of rec.houses) if (h.live) yield h.house; };

  return {
    ready: () => ready,
    /** At most one island is raised or one house opened per call. */
    update(x, z, dt = 0.016) {
      const t0 = performance.now();
      px = x; pz = z; spin += dt * 0.55;
      if (!kit) return 0;
      if (Math.hypot(x - scanX, z - scanZ) > 60) {
        scanX = x; scanZ = z; near = islandsNear(x, z, REACH);
        for (const rec of active.values()) if (Math.hypot(rec.isle.x - x, rec.isle.z - z) > DROP) drop(rec);
      }
      let busy = false;
      const next = near.find(i => !active.has(i.id));
      if (next) { raise(next); busy = true; }
      const reach = full(), night = U.uNight.value > 0.05;
      for (const rec of active.values()) {
        for (const h of rec.houses) {
          const { origin } = h.house, d = Math.hypot(origin.x - x, origin.z - z), geo = d < (h.mesh.geometry === h.proto.near ? reach * 1.15 : reach) ? h.proto.near : h.proto.far;
          if (h.mesh.geometry !== geo) h.mesh.geometry = geo;
          if (!h.live && d < HOUSE_IN && !busy) { open(h); busy = true; } else if (h.live && d > HOUSE_OUT) close(h);
          if (!h.live) continue;
          const inside = d < h.proto.spec.d / 2 + 13;
          h.house.interior.visible = inside;
          if (inside !== h.lit) { h.lit = inside; if (inside) pool()?.add(h.lampId, [...h.proto.lamps.map(l => h.world({ ...l, power: 1.2 })), ...(h.house.furnished?.lights || []).map(h.world)]); else pool()?.remove(h.lampId); }
        }
        let nearby = false;
        for (const s of rec.swaps) {
          const d = Math.hypot(s.x - x, s.z - z), geo = d < reach * s.size ? s.set.near : s.set.far;
          if (s.mesh.geometry !== geo) s.mesh.geometry = geo;
          s.mesh.visible = d < s.reach; nearby ||= d < 60;
        }
        if (rec.lamps && nearby !== !!rec.lit) { rec.lit = nearby; if (nearby) pool()?.add(rec.id, rec.lamps); else pool()?.remove(rec.id); }
        if (rec.post) rec.post.visible = Math.hypot(rec.post.position.x - x, rec.post.position.z - z) < 160;
        if (rec.beam) { rec.beam.visible = night; rec.beam.rotation.y = spin + rec.isle.seed % 6; }
      }
      return (lastMs = performance.now() - t0);
    },
    /** Walkable height on an island or jetty, null over water and at home. */
    groundHeight(x, z) {
      if (Math.hypot(x, z) < HOME) return null;
      const ground = groundAt(x, z);
      for (const { pier: p } of active.values()) {
        if (!p) continue;
        const dx = x - p.x, dz = z - p.z, c = Math.cos(p.yaw), s = Math.sin(p.yaw), across = dx * c - dz * s, along = dx * s + dz * c;
        if (along > -3 && along < PIER.length && Math.abs(across) < (along > PIER.length - 5 ? PIER.head : PIER.half)) return Math.max(p.y, ground ?? p.y);
      }
      return ground;
    },
    getIslandCount: () => active.size,
    getNearestIsland(x, z) {
      const isle = islandsNear(x, z, 2600)[0];
      return isle ? { id: isle.id, name: isle.name, x: isle.x, z: isle.z, radius: isle.radius, biome: isle.biome, houses: isle.pads.length, loaded: active.has(isle.id), distance: Math.hypot(isle.x - x, isle.z - z) } : null;
    },
    getHouses: () => [...live()],
    getDebugSummary() {
      return {
        loaded: active.size, pending: near.filter(i => !active.has(i.id)).length, kitsReady: !!kit, lastUpdateMs: +lastMs.toFixed(3), builds, disposals, player: { x: px, z: pz },
        islands: [...active.values()].map(r => ({ id: r.id, name: r.isle.name, biome: r.isle.biome, x: +r.isle.x.toFixed(1), z: +r.isle.z.toFixed(1), radius: +r.isle.radius.toFixed(1), houses: r.houses.length, detail: r.houses.some(h => h.live) })),
        exclusionRadius: MAIN_ISLAND_RADIUS, oceanY: OCEAN_Y,
      };
    },
    dispose() { [...active.values()].forEach(drop); beamGeo?.dispose(); scene.remove(root); },
  };
}
