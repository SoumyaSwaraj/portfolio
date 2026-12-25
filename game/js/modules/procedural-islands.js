/**
 * Infinite procedural islands for Welcome to the World of Swaraj.
 *
 * Reuses the main island's Kenney town kit, anime grass, cobble paving,
 * meadow tint, toon materials, cottage construction, trees, props, and
 * ridge shoreline. Does not own ocean, fog, near-shore of the main island,
 * sky, interiors furniture, or the wormhole button.
 *
 *   import { createProceduralIslands } from "./modules/procedural-islands.js";
 *   const islands = createProceduralIslands({ scene, mobile, onHouseReady, onHouseDisposed });
 *   await islands.ready();
 *   islands.update(playerX, playerZ, dt);
 *   const y = islands.groundHeight(x, z); // number on land, null over ocean
 */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { toon, meadowGradient } from "../toon.js";
import { loadKit, place, kitReady } from "../kit.js";
import { packInterior, mergeStatic } from "../batch.js";

import { UNIT } from "../streets.js";

export const MAIN_ISLAND_EXTENT = 120;
export const MAIN_ISLAND_RADIUS = 170;
export const OCEAN_Y = -0.7;
export const SKIRT_BOTTOM_Y = -1.55;
export const WATER_GAP = 22;
export const CHUNK_SIZE = 256;
export const WORLD_SEED = 0x51a7a11;

const WALL = 0.42;
const FACE = 0.5;
const LOAD_RADIUS = 520;
const UNLOAD_RADIUS = 680;
const DETAIL_RADIUS = 210;
const MAX_ACTIVE = 8;
const HOUSE_INTERIOR_NEAR = 28;

const TINTS = [0xfff1e4, 0xffe4d4, 0xf3eefc, 0xffe8ee, 0xeef8ea, 0xfff6e4];
const ROOF_TINTS = [0xffd2c4, 0xffc8b0, 0xd8e8ff, 0xffd0dc, 0xd8f0d4, 0xffe2c0];
const SIL_WALLS = [0xd4a888, 0xc99274, 0xb7a8c8, 0xc8989e, 0xa8bc96, 0xc8b08a];
const SIL_ROOFS = [0xb85a48, 0xa34e3e, 0x6d7ea8, 0xa85a68, 0x5f8a62, 0x8a6248];
const WALLPAPER = ["#f3e6d4", "#efe4f2", "#e7eef4", "#f6ead8", "#eaf3e4", "#f4e6ea"];

const TOWN_FILES = [
  "wall", "wall-wood", "wall-window-shutters", "wall-wood-window-shutters", "wall-window-glass",
  "wall-wood-window-glass", "wall-doorway-square", "wall-wood-door", "wall-door", "wall-corner",
  "wall-wood-corner", "wall-window-small", "wall-wood-window-small",
  "roof", "roof-left", "roof-right", "roof-gable", "roof-gable-end", "roof-high-gable",
  "roof-window", "roof-corner", "roof-point",
  "chimney", "lantern", "stall-red", "stall-green", "stall", "fountain-round-detail", "fountain-center",
  "hedge", "hedge-large", "tree", "tree-high", "tree-high-round", "tree-crooked",
  "banner-red", "banner-green", "cart", "fence", "pillar-stone", "pillar-wood",
  "stairs-wide-stone", "stairs-stone", "overhang", "balcony-wall-fence", "wall-arch",
].map((name) => `assets/models/town/${name}.glb`);

const CASTLE_FILES = ["tree-large"].map((name) => `assets/models/castle/${name}.glb`);

const NAME_A = [
  "Linden", "Cedar", "Willow", "Amber", "Birch", "Harbor", "Pine", "Rose",
  "Mill", "Chapel", "Garden", "Eastwind", "Northlight", "Southmere", "Westbrook",
  "Hillcrest", "Wellspring", "Cobble", "Meadow", "Fern", "Goldleaf", "Quiet",
  "Bright", "Lantern", "Orchard", "Mira", "Nia", "Tomas", "Lea", "Otto",
  "Bram", "Rhea", "Soren", "Ivory", "Copper", "Maple", "Hazel", "Coral",
];
const NAME_B = [
  "Reach", "Shoal", "Cay", "Landing", "Isle", "Bank", "Quay", "Hollow",
  "Cove", "Haven", "Gate", "Wharf", "Rock", "Meadow", "Harbor", "Point",
];

const HOUSE_SIZES = [
  { cols: 3, rows: 3, floors: 2 },
  { cols: 3, rows: 4, floors: 2 },
  { cols: 5, rows: 3, floors: 2 },
  { cols: 3, rows: 3, floors: 3 },
  { cols: 4, rows: 3, floors: 2 },
];
const HOUSE_STYLES = [
  { style: "cottage", roof: "gable" },
  { style: "timber", roof: "steep" },
  { style: "stone", roof: "flat" },
  { style: "townhouse", roof: "steep" },
  { style: "cottage", roof: "steep" },
  { style: "timber", roof: "gable" },
];

function hash32(ix, iz, seed) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + (seed | 0)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(t) {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function canvasTex(draw, w = 512, h = 512, repeat) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.owned = true;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

function animeGrass() {
  return canvasTex((g, w, h) => {
    g.fillStyle = "#7a965f";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 22; i++) {
      const x = (i * 97 + 18) % w;
      const y = (i * 61 + 11) % h;
      g.fillStyle = i % 3 === 0 ? "rgba(92, 118, 68, 0.40)" : i % 3 === 1 ? "rgba(162, 172, 108, 0.34)" : "rgba(118, 140, 78, 0.32)";
      g.beginPath();
      g.ellipse(x, y, 48 + (i % 5) * 10, 30 + (i % 4) * 7, (i % 6) * 0.35, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 28; i++) {
      const x = (i * 53 + 40) % w;
      const y = (i * 79 + 22) % h;
      g.fillStyle = i % 2 ? "rgba(104, 130, 72, 0.26)" : "rgba(176, 178, 116, 0.24)";
      g.beginPath();
      g.ellipse(x, y, 18 + (i % 4) * 5, 12 + (i % 3) * 4, (i % 5) * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 140; i++) {
      g.strokeStyle = i % 2 ? "rgba(82, 108, 64, 0.28)" : "rgba(184, 186, 122, 0.22)";
      g.lineWidth = 1;
      const x = (i * 29) % w;
      const y = (i * 61) % h;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 1.4, y - 5 - (i % 3));
      g.stroke();
    }
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? "rgba(206, 146, 148, 0.30)" : "rgba(222, 206, 132, 0.28)";
      g.beginPath();
      g.arc((i * 97) % w, (i * 53) % h, 1.3, 0, Math.PI * 2);
      g.fill();
    }
  }, 256, 256, [8, 8]);
}

function wallpaperTex(color) {
  return canvasTex((g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,0.18)";
    for (let y = 18; y < h; y += 34) {
      for (let x = 18; x < w; x += 34) {
        g.beginPath();
        g.arc(x + ((y / 34) % 2) * 16, y, 4, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = "#c4a07a";
    g.fillRect(0, h - 78, w, 78);
    g.fillStyle = "#8d6244";
    g.fillRect(0, h - 86, w, 8);
  }, 256, 256);
}

function woodFloorTex() {
  return canvasTex((g, w, h) => {
    g.fillStyle = "#c99662";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 18) {
      g.fillStyle = y % 36 === 0 ? "#d4a46e" : "#be8b56";
      g.fillRect(0, y, w, 16);
      g.strokeStyle = "rgba(90, 52, 28, 0.28)";
      g.beginPath();
      g.moveTo(0, y + 16);
      g.lineTo(w, y + 16);
      g.stroke();
    }
  }, 256, 256, [4, 4]);
}

function stoneFloorTex() {
  return canvasTex((g, w, h) => {
    g.fillStyle = "#b7aea2";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        g.fillStyle = (x + y) % 64 === 0 ? "#c8bfb2" : "#a89f93";
        g.fillRect(x + 1, y + 1, 30, 30);
      }
    }
  }, 256, 256, [5, 5]);
}

function grassTint(h, x = 0, z = 0) {
  const meadow = new THREE.Color(0x7d9a62);
  const slope = new THREE.Color(0x6f8d58);
  const dry = new THREE.Color(0x8f9468);
  const sand = new THREE.Color(0xc4a97a);
  const t = THREE.MathUtils.clamp((h - 0.2) / 6.2, 0, 1);
  const color = meadow.clone().lerp(slope, t * 0.55).lerp(dry, Math.max(0, t - 0.62) * 0.7);
  if (h < 0.18) color.lerp(sand, THREE.MathUtils.clamp((0.18 - h) / 0.28, 0, 1) * 0.72);
  const patch = Math.sin(x * 0.17 + z * 0.11) * 0.07
    + Math.sin(x * 0.07 - z * 0.13) * 0.05
    + Math.sin(x * 0.31 + z * 0.23) * 0.028;
  color.offsetHSL(0.022 * patch, 0.04 * patch, patch);
  return color;
}

function makeLabel(text) {
  const c = document.createElement("canvas");
  c.width = 768;
  c.height = 160;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(255,246,234,0.96)";
  g.strokeStyle = "#1a1424";
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(16, 28, 736, 104, 18);
  g.fill();
  g.stroke();
  g.fillStyle = "#1a1424";
  g.font = "700 52px Palatino Linotype, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 384, 82, 700);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.owned = true;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false }));
  sprite.material.userData.owned = true;
  sprite.scale.set(Math.max(7.2, text.length * 0.52), 1.55, 1);
  sprite.userData.owned = true;
  sprite.renderOrder = 2;
  return sprite;
}

function plaqueTexture(text) {
  return canvasTex((g, w, h) => {
    g.fillStyle = "#f7efe2";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#6a4330";
    g.lineWidth = 12;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = "#c9a86b";
    g.fillRect(10, 10, 14, h - 20);
    g.fillStyle = "#1a1424";
    g.font = "700 54px Palatino Linotype, Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2 + 6, h / 2, w - 56);
  }, 768, 192);
}

function ownGeo(mesh) {
  if (mesh?.geometry) mesh.geometry.userData.owned = true;
  return mesh;
}

function add(group, model) {
  if (model) group.add(model);
  return model;
}

function asInterior(obj) {
  if (obj) obj.userData.interior = true;
  return obj;
}

function usesWood(spec) {
  if (spec.style === "timber" || spec.style === "cottage") return true;
  if (spec.style === "stone" || spec.style === "civic" || spec.style === "townhouse" || spec.style === "shop") return false;
  if (spec.wood === false) return false;
  if (spec.wood === true) return true;
  return spec.palette % 2 === 0;
}

function wallName(spec, kind) {
  const wood = usesWood(spec);
  if (kind === "door") return "wall-doorway-square";
  if (kind === "window") return wood ? "wall-wood-window-shutters" : "wall-window-shutters";
  if (kind === "glass") return wood ? "wall-wood-window-glass" : "wall-window-glass";
  if (kind === "small") return wood ? "wall-wood-window-small" : "wall-window-small";
  return wood ? "wall-wood" : "wall";
}

function cornerName(spec) {
  return usesWood(spec) ? "wall-wood-corner" : "wall-corner";
}

function ridgeNoise(a, seed) {
  const wave = Math.sin(a * 3.1 + seed) * 0.42
    + Math.sin(a * 6.7 + seed * 1.7) * 0.26
    + Math.sin(a * 12.4 + seed * 0.6) * 0.18
    + Math.sin(a * 21.0 + seed * 2.2) * 0.12;
  const peak = Math.pow(Math.max(0, Math.sin(a * 5.3 + seed * 1.3)), 3) * 0.55
    + Math.pow(Math.max(0, Math.sin(a * 9.1 + seed * 0.7)), 4) * 0.35;
  return wave + peak;
}

function makeRidge(radius, height, thickness, segments, color, seed, haze) {
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const n = ridgeNoise(a, seed);
    const peak = Math.max(0.18, 0.52 + n);
    const r = radius + n * thickness * 0.35;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    positions.push(x, SKIRT_BOTTOM_Y, z);
    positions.push(x * 0.985, height * peak, z * 0.985);
    positions.push(Math.cos(a) * (r + thickness), SKIRT_BOTTOM_Y + 0.18, Math.sin(a) * (r + thickness));
  }
  for (let i = 0; i < segments; i++) {
    const b = i * 3;
    indices.push(b, b + 1, b + 3, b + 1, b + 4, b + 3);
    indices.push(b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.userData.owned = true;
  const mat = toon({ color });
  mat.fog = true;
  mat.userData.owned = true;
  if (haze) mat.color.lerp(new THREE.Color(0xf0d2c4), haze);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

function islandName(ix, iz, seed) {
  const h = hash32(ix, iz, seed ^ 0x51f15e);
  const a = NAME_A[h % NAME_A.length];
  const b = NAME_B[(h >>> 8) % NAME_B.length];
  const name = `${a} ${b}`;
  if (name.toLowerCase().includes("swaraj")) return `${a} Landing`;
  return name;
}

function chunkKey(ix, iz) {
  return `${ix}:${iz}`;
}

function chunkOf(x, z) {
  return { ix: Math.floor(x / CHUNK_SIZE), iz: Math.floor(z / CHUNK_SIZE) };
}

export function describeChunk(ix, iz, seed = WORLD_SEED) {
  const h = hash32(ix, iz, seed);
  const rand = mulberry32(h);
  if (rand() < 0.18) return null;
  const sizeRoll = rand();
  const radius = sizeRoll < 0.34 ? 26 + rand() * 8 : sizeRoll < 0.74 ? 36 + rand() * 10 : 48 + rand() * 14;
  const margin = radius + 18;
  const x = ix * CHUNK_SIZE + margin + rand() * Math.max(8, CHUNK_SIZE - margin * 2);
  const z = iz * CHUNK_SIZE + margin + rand() * Math.max(8, CHUNK_SIZE - margin * 2);
  if (Math.hypot(x, z) - radius < MAIN_ISLAND_RADIUS + WATER_GAP) return null;
  const houses = radius < 32 ? (rand() < 0.45 ? 0 : 1) : radius < 46 ? Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2);
  return {
    id: `isle-${ix}-${iz}`,
    ix,
    iz,
    x,
    z,
    radius,
    houses: Math.min(2, houses),
    seed: h,
    yaw: rand() * Math.PI * 2,
  };
}

function shoreRadius(island, angle) {
  const n = ridgeNoise(angle, island.seed * 0.0001);
  return island.radius * (0.90 + 0.08 * (0.5 + 0.5 * Math.sin(angle * 3 + island.seed)));
}

function localHeight(island, x, z) {
  const dx = x - island.x;
  const dz = z - island.z;
  const r = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);
  const shore = shoreRadius(island, angle);
  if (r > shore) return null;
  const inland = 1 - r / shore;
  let h = 0.08 + inland * 0.22;
  for (const hill of island.hills) {
    const d = Math.hypot(x - hill.x, z - hill.z);
    if (d >= hill.r) continue;
    h = Math.max(h, hill.h * smoothstep(1 - d / hill.r));
  }
  for (const pad of island.pads) {
    if (Math.abs(x - pad.x) < pad.w / 2 + 2.4 && Math.abs(z - pad.z) < pad.d / 2 + 2.4) {
      h = pad.y;
    }
  }
  if (island.road) {
    const hit = distToSegment(x, z, island.road.ax, island.road.az, island.road.bx, island.road.bz);
    if (hit.d < island.road.half + 3.2) {
      const blend = 1 - smoothstep((hit.d - island.road.half) / 3.2);
      h = h * (1 - blend) + island.road.y * blend;
    }
  }
  const beach = smoothstep((r / shore - 0.78) / 0.22);
  h = h * (1 - beach) + 0.04 * beach;
  return h;
}

function distToSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
  return { t, d: Math.hypot(x - ax - dx * t, z - az - dz * t) };
}

function plantHeight(island, x, z) {
  const reach = 0.9;
  const center = localHeight(island, x, z);
  if (center == null) return 0;
  const sample = (sx, sz) => {
    const y = localHeight(island, sx, sz);
    return y == null ? center : y;
  };
  const low = Math.min(center, sample(x + reach, z), sample(x - reach, z), sample(x, z + reach), sample(x, z - reach));
  const slope = center - low;
  const hillSink = center > 0.25 ? 0.48 : 0;
  return low - 0.06 - slope * 0.45 - hillSink;
}

function planIsland(desc) {
  const rand = mulberry32(desc.seed ^ 0x9e3779b9);
  const name = islandName(desc.ix, desc.iz, desc.seed);
  const hills = [];
  const hillCount = desc.radius > 44 ? 2 : 1;
  for (let i = 0; i < hillCount; i++) {
    const a = rand() * Math.PI * 2;
    const d = desc.radius * (0.18 + rand() * 0.28);
    hills.push({
      x: desc.x + Math.cos(a) * d,
      z: desc.z + Math.sin(a) * d,
      r: 10 + rand() * 8,
      h: 2.4 + rand() * 2.8,
    });
  }
  const houseCount = desc.houses;
  const houses = [];
  const pads = [];
  for (let i = 0; i < houseCount; i++) {
    const size = HOUSE_SIZES[Math.floor(rand() * HOUSE_SIZES.length)];
    const look = HOUSE_STYLES[Math.floor(rand() * HOUSE_STYLES.length)];
    const palette = Math.floor(rand() * 6);
    const w = size.cols * UNIT;
    const d = size.rows * UNIT;
    const h = size.floors * UNIT;
    const spread = desc.radius * 0.28;
    let hx = desc.x + (i === 0 ? -spread * 0.35 : spread * 0.55);
    let hz = desc.z + (i === 0 ? spread * 0.15 : -spread * 0.4);
    hx += (rand() - 0.5) * 4;
    hz += (rand() - 0.5) * 4;
    const yaw = (rand() - 0.5) * 0.35;
    const spec = {
      id: `${desc.id}-house-${i}`,
      name: `${name} ${i === 0 ? "Cottage" : "House"}`,
      x: hx,
      z: hz,
      yaw,
      cols: size.cols,
      rows: size.rows,
      floors: size.floors,
      w,
      d,
      h,
      palette,
      style: look.style,
      roof: look.roof,
      kind: "home",
      shop: look.style === "townhouse" && rand() > 0.55,
    };
    houses.push(spec);
    pads.push({ x: hx, z: hz, w: w + 2, d: d + 2, y: 0.12 });
  }
  const roadYaw = desc.yaw;
  const roadLen = desc.radius * 0.72;
  const road = {
    ax: desc.x - Math.sin(roadYaw) * roadLen,
    az: desc.z - Math.cos(roadYaw) * roadLen,
    bx: desc.x + Math.sin(roadYaw) * roadLen * 0.55,
    bz: desc.z + Math.cos(roadYaw) * roadLen * 0.55,
    half: 2.4,
    y: 0.12,
  };
  houses.forEach((spec) => {
    pads.find((p) => p.x === spec.x && p.z === spec.z).y = 0.12;
  });
  return { ...desc, name, hills, houses, pads, road, randSeed: desc.seed };
}

function buildTerrain(island, grassMap, mobile) {
  const size = island.radius * 2.15;
  const segs = mobile ? 22 : 32;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + island.x;
    const z = pos.getZ(i) + island.z;
    const dx = x - island.x;
    const dz = z - island.z;
    const r = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);
    const shore = shoreRadius(island, angle);
    let y = localHeight(island, x, z);
    if (y == null) {
      const edgeX = island.x + Math.cos(angle) * shore;
      const edgeZ = island.z + Math.sin(angle) * shore;
      y = localHeight(island, edgeX, edgeZ) ?? 0.04;
      const pull = Math.min(1, (r - shore) / 3.5);
      pos.setX(i, THREE.MathUtils.lerp(x, edgeX, pull) );
      pos.setZ(i, THREE.MathUtils.lerp(z, edgeZ, pull));
      y = THREE.MathUtils.lerp(y, 0.02, pull);
    } else {
      pos.setX(i, x);
      pos.setZ(i, z);
    }
    pos.setY(i, y);
    const tint = grassTint(y, x, z);
    colors.push(tint.r, tint.g, tint.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.userData.owned = true;
  const mat = toon({ map: grassMap, gradientMap: meadowGradient() });
  mat.vertexColors = true;
  mat.userData.owned = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = "island-terrain";
  return mesh;
}

function buildShore(island, mobile) {
  const group = new THREE.Group();
  group.name = "island-shore";
  const segments = mobile ? 28 : 40;
  const skirt = makeRidge(island.radius * 0.92, 1.15, 5.4, segments, 0xb59a72, island.seed * 0.0002, 0.06);
  const forest = makeRidge(island.radius * 0.86, 0.55, 3.2, segments, 0x6f8f62, island.seed * 0.0002 + 0.8, 0.04);
  forest.position.y = 0.12;
  group.add(skirt, forest);
  const sand = ownGeo(new THREE.Mesh(
    new THREE.RingGeometry(island.radius * 0.86, island.radius * 0.98, segments),
    toon({ color: 0xc4a97a }),
  ));
  sand.material.userData.owned = true;
  sand.rotation.x = -Math.PI / 2;
  sand.position.y = 0.03;
  sand.receiveShadow = true;
  group.add(sand);
  const cliff = ownGeo(new THREE.Mesh(
    new THREE.CylinderGeometry(island.radius * 0.93, island.radius * 1.02, 0.92, segments, 1, true),
    toon({ color: 0xb59a72 }),
  ));
  cliff.material.userData.owned = true;
  cliff.material.side = THREE.DoubleSide;
  cliff.position.y = OCEAN_Y - 0.08;
  group.add(cliff);
  return group;
}

function pavedMesh(cobbleMaterial, w, d, x, z, y, yaw = 0) {
  const geo = new THREE.PlaneGeometry(w, d);
  const { uv, position } = geo.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + position.getX(i)) / 3.4, (position.getY(i) - z) / 3.4);
  geo.userData.owned = true;
  const mesh = new THREE.Mesh(geo, cobbleMaterial);
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = yaw;
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  return mesh;
}

function buildRoads(island, cobbleMaterial) {
  const group = new THREE.Group();
  group.name = "island-roads";
  const road = island.road;
  const dx = road.bx - road.ax;
  const dz = road.bz - road.az;
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);
  group.add(pavedMesh(cobbleMaterial, road.half * 2, len, (road.ax + road.bx) / 2, (road.az + road.bz) / 2, road.y + 0.03, yaw));
  island.houses.forEach((spec) => {
    const edge = spec.z + spec.d / 2;
    const kerbZ = road.az + (road.bz - road.az) * 0.5;
    const length = Math.max(2.2, Math.abs(kerbZ - edge));
    group.add(pavedMesh(cobbleMaterial, 2.4, length, spec.x, (edge + kerbZ) / 2, 0.15));
  });
  return group;
}

function addInterior(group, spec, floorMap) {
  const halfW = spec.w / 2;
  const halfD = spec.d / 2;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.w - 0.55, spec.d - 0.55),
    toon({ map: spec.style === "stone" ? stoneFloorTex() : floorMap }),
  );
  floor.material.userData.owned = true;
  if (floor.material.map) floor.material.map.userData.owned = true;
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.05;
  floor.receiveShadow = true;
  group.add(asInterior(ownGeo(floor)));

  const paper = wallpaperTex(WALLPAPER[spec.palette || 0]);
  const inner = toon({ map: paper });
  inner.side = THREE.DoubleSide;
  inner.userData.owned = true;
  const insetWall = 1.92;
  const back = ownGeo(new THREE.Mesh(new THREE.PlaneGeometry(spec.w - 3.4, spec.h + 0.05), inner));
  back.position.set(0, spec.h / 2, -halfD + insetWall);
  group.add(asInterior(back));
  const left = ownGeo(new THREE.Mesh(new THREE.PlaneGeometry(spec.d - 3.4, spec.h + 0.05), inner));
  left.rotation.y = Math.PI / 2;
  left.position.set(-halfW + insetWall, spec.h / 2, 0);
  group.add(asInterior(left));
  const right = left.clone();
  right.rotation.y = -Math.PI / 2;
  right.position.set(halfW - insetWall, spec.h / 2, 0);
  group.add(asInterior(right));

  const ceil = ownGeo(new THREE.Mesh(
    new THREE.PlaneGeometry(spec.w - 3.35, spec.d - 3.35),
    toon({ color: 0xf7efe4 }),
  ));
  ceil.material.userData.owned = true;
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = spec.h - 0.28;
  ceil.material.side = THREE.DoubleSide;
  group.add(asInterior(ceil));
  const lid = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(spec.w - 3.15, 0.16, spec.d - 3.15),
    toon({ color: 0xf4eadc }),
  ));
  lid.material.userData.owned = true;
  lid.position.y = spec.h - 0.2;
  group.add(asInterior(lid));

  const gap = UNIT * 0.72;
  const side = (spec.w - gap) / 2;
  [-1, 1].forEach((sign) => {
    const panel = ownGeo(new THREE.Mesh(new THREE.PlaneGeometry(side - 0.1, spec.h + 0.05), inner));
    panel.position.set(sign * (gap / 2 + side / 2), spec.h / 2, halfD - 1.92);
    panel.rotation.y = Math.PI;
    group.add(asInterior(panel));
  });
  const lintel = ownGeo(new THREE.Mesh(new THREE.PlaneGeometry(gap + 0.08, Math.max(0.4, spec.h - 2.05)), inner));
  lintel.position.set(0, 2.05 + (spec.h - 2.05) / 2, halfD - 1.92);
  lintel.rotation.y = Math.PI;
  group.add(asInterior(lintel));

  const trim = toon({ color: 0xc4a07a });
  trim.userData.owned = true;
  const base = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(spec.w - 0.7, 0.12, spec.d - 0.7), trim));
  base.position.y = 0.08;
  group.add(asInterior(base));
  addShellBacks(group, spec);
}

function addShellBacks(group, spec) {
  const mat = toon({ color: 0xeadcc8 });
  mat.userData.owned = true;
  const h = Math.max(2.4, spec.h - 0.12);
  const t = 0.07;
  const inset = 1.68;
  const addBack = (w, d, x, z) => {
    const mesh = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
    mesh.position.set(x, h / 2, z);
    group.add(mesh);
  };
  addBack(spec.w - 0.72, t, 0, -spec.d / 2 + inset);
  addBack(t, spec.d - 0.72, -spec.w / 2 + inset, 0);
  addBack(t, spec.d - 0.72, spec.w / 2 - inset, 0);
  const gap = UNIT * 0.72;
  const side = (spec.w - gap) / 2;
  addBack(side - 0.08, t, -(gap / 2 + side / 2), spec.d / 2 - inset);
  addBack(side - 0.08, t, gap / 2 + side / 2, spec.d / 2 - inset);
}

function addRoofDeck(group, spec) {
  const tint = ROOF_TINTS[spec.palette || 0] || 0xc98472;
  const deck = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(spec.w + 0.2, 0.2, spec.d + 0.2),
    toon({ color: tint }),
  ));
  deck.material.userData.owned = true;
  deck.position.y = spec.h + 0.02;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
}

function addKitRoof(group, spec) {
  const cols = spec.cols;
  const rows = spec.rows;
  const halfW = (cols * UNIT) / 2;
  const halfD = (rows * UNIT) / 2;
  const y = spec.floors * UNIT - 0.02;
  addRoofDeck(group, spec);
  const tint = ROOF_TINTS[spec.palette || 0];
  const leftCols = Math.floor(cols / 2);
  for (let row = 0; row < rows; row++) {
    const z = -halfD + (row + 0.5) * UNIT;
    for (let i = 0; i < leftCols; i++) {
      const x = -halfW + (i + 0.5) * UNIT;
      const piece = row === Math.floor(rows / 2) && i === leftCols - 1 ? "roof-window" : "roof";
      add(group, place(`assets/models/town/${piece}.glb`, x, y, z, 0, UNIT, tint));
    }
    for (let i = 0; i < leftCols; i++) {
      const x = halfW - (i + 0.5) * UNIT;
      add(group, place("assets/models/town/roof.glb", x, y, z, Math.PI, UNIT, tint));
    }
    if (cols % 2 === 1) {
      add(group, place("assets/models/town/roof.glb", -UNIT * 0.28, y, z, 0, UNIT, tint));
      add(group, place("assets/models/town/roof.glb", UNIT * 0.28, y, z, Math.PI, UNIT, tint));
    }
  }
  add(group, place("assets/models/town/roof-gable-end.glb", 0, y, halfD - UNIT * 0.08, 0, UNIT, tint));
  add(group, place("assets/models/town/roof-gable-end.glb", 0, y, -halfD + UNIT * 0.08, Math.PI, UNIT, tint));
  add(group, place("assets/models/town/chimney.glb", spec.w * 0.22, y + 0.55, -spec.d * 0.08, 0, UNIT * 0.9));
}

function addFlatRoof(group, spec) {
  const tint = ROOF_TINTS[spec.palette || 0];
  addRoofDeck(group, spec);
  const slab = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.35, 0.28, spec.d + 0.35), toon({ color: tint })));
  slab.material.userData.owned = true;
  slab.position.y = spec.h + 0.16;
  slab.castShadow = true;
  group.add(slab);
  const lip = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.55, 0.16, spec.d + 0.55), toon({ color: tint })));
  lip.material.userData.owned = true;
  lip.position.y = spec.h + 0.34;
  group.add(lip);
  const parapet = toon({ color: 0xe7d3c0 });
  parapet.userData.owned = true;
  [[0, spec.d / 2 + 0.12, spec.w + 0.5, 0.16], [0, -spec.d / 2 - 0.12, spec.w + 0.5, 0.16], [spec.w / 2 + 0.12, 0, 0.16, spec.d + 0.5], [-spec.w / 2 - 0.12, 0, 0.16, spec.d + 0.5]].forEach(([x, z, w, d]) => {
    const rail = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(w, 0.42, d), parapet));
    rail.position.set(x, spec.h + 0.52, z);
    group.add(rail);
  });
  if (spec.style === "townhouse") {
    add(group, place("assets/models/town/chimney.glb", spec.w * 0.22, spec.h + 0.2, -spec.d * 0.1, 0, UNIT * 0.85));
  }
}

function dressOpenings(group, spec) {
  const halfW = spec.w / 2;
  const halfD = spec.d / 2;
  const glass = toon({ color: 0xf6d7a2 });
  glass.side = THREE.DoubleSide;
  glass.userData.owned = true;
  const frame = toon({ color: 0x6a4330 });
  frame.userData.owned = true;
  const card = (x, y, z, rot, w = 0.72, h = 0.86) => {
    const pane = ownGeo(new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass));
    pane.position.set(x, y, z);
    pane.rotation.y = rot;
    group.add(pane);
  };
  for (let floorI = 0; floorI < (spec.floors || 2); floorI++) {
    const y = floorI * UNIT + 1.45;
    for (let i = 0; i < spec.cols; i++) {
      const x = -halfW + (i + 0.5) * UNIT;
      const door = floorI === 0 && i === Math.floor(spec.cols / 2);
      if (!door) {
        card(x, y, halfD - 0.06, 0, 1.05, 1.15);
        card(x, y, -halfD + 0.06, Math.PI, 1.05, 1.15);
      }
    }
    for (let j = 0; j < spec.rows; j++) {
      const z = -halfD + (j + 0.5) * UNIT;
      card(halfW - 0.06, y, z, Math.PI / 2, 0.95, 1.08);
      card(-halfW + 0.06, y, z, -Math.PI / 2, 0.95, 1.08);
    }
  }
  const jambL = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.05, 0.16), frame));
  const jambR = jambL.clone();
  jambL.position.set(-0.72, 1.05, halfD - 0.08);
  jambR.position.set(0.72, 1.05, halfD - 0.08);
  const lintel = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 0.16), frame));
  lintel.position.set(0, 2.08, halfD - 0.08);
  group.add(jambL, jambR, lintel);
}

function dressFacade(group, spec) {
  const halfD = spec.d / 2;
  const tint = TINTS[spec.palette || 0];
  if (spec.style === "cottage" || spec.style === "timber") {
    add(group, place("assets/models/town/lantern.glb", -spec.w * 0.28, 0, halfD + 0.7, 0, 1.15));
    const box = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.22), toon({ color: 0x6a4330 })));
    box.material.userData.owned = true;
    box.position.set(spec.w * 0.22, 1.35, halfD + 0.12);
    group.add(box);
    const bloom = ownGeo(new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), toon({ color: 0xe26d86 })));
    bloom.material.userData.owned = true;
    bloom.position.set(spec.w * 0.22, 1.5, halfD + 0.16);
    group.add(bloom);
  }
  if (spec.style === "townhouse") {
    add(group, place("assets/models/town/balcony-wall-fence.glb", 0, UNIT + 0.1, halfD - 0.2, -Math.PI / 2, UNIT * 0.9, tint));
  }
  if (spec.shop) {
    add(group, place("assets/models/town/overhang.glb", 0, UNIT * 0.08, halfD - FACE * UNIT * 0.15, -Math.PI / 2, UNIT));
    const awning = ownGeo(new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(spec.w * 0.58, 3.6), 0.08, 0.95),
      toon({ color: 0xe7b15a }),
    ));
    awning.material.userData.owned = true;
    awning.position.set(0, 2.42, halfD + 0.78);
    awning.rotation.x = -0.32;
    group.add(awning);
  }
  if (spec.style === "stone") {
    const base = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.2, 0.42, spec.d + 0.2), toon({ color: 0xcfc4b6 })));
    base.material.userData.owned = true;
    base.position.y = 0.2;
    group.add(base);
  }
  if (spec.roof === "steep") {
    add(group, place("assets/models/town/roof-point.glb", 0, spec.h + 0.8, 0, 0, UNIT * 0.7, ROOF_TINTS[spec.palette || 0]));
  }
}

function houseWalls(spec, groundY) {
  const walls = [];
  const wallBox = (x, z, w, d, y0, y1) => {
    walls.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y0, maxY: y1 });
  };
  const halfD = spec.d / 2;
  const doorGap = 1.34;
  wallBox(spec.x, spec.z - halfD, spec.w, WALL, groundY, groundY + spec.h);
  wallBox(spec.x - spec.w / 2, spec.z, WALL, spec.d, groundY, groundY + spec.h);
  wallBox(spec.x + spec.w / 2, spec.z, WALL, spec.d, groundY, groundY + spec.h);
  const side = (spec.w - doorGap) / 2;
  wallBox(spec.x - spec.w / 2 + side / 2, spec.z + halfD, side, WALL, groundY, groundY + spec.h);
  wallBox(spec.x + spec.w / 2 - side / 2, spec.z + halfD, side, WALL, groundY, groundY + spec.h);
  return walls;
}

function buildHouse(island, spec, floorMap) {
  const group = new THREE.Group();
  const y = localHeight(island, spec.x, spec.z) ?? 0.12;
  group.position.set(spec.x, y, spec.z);
  group.rotation.y = spec.yaw || 0;
  group.name = spec.id;
  const tint = TINTS[spec.palette || 0];
  const cols = spec.cols;
  const rows = spec.rows;
  const floors = spec.floors || 2;
  const halfW = (cols * UNIT) / 2;
  const halfD = (rows * UNIT) / 2;
  const doorIndex = Math.floor(cols / 2);
  const inset = FACE * UNIT;

  addInterior(group, spec, floorMap);

  for (let floorI = 0; floorI < floors; floorI++) {
    const fy = floorI * UNIT;
    for (let i = 0; i < cols; i++) {
      const x = -halfW + (i + 0.5) * UNIT;
      const frontKind = floorI === 0 && i === doorIndex ? "door" : (i % 2 === 0 ? "window" : "glass");
      const backKind = i % 2 === 0 ? "window" : "plain";
      add(group, place(`assets/models/town/${wallName(spec, frontKind)}.glb`, x, fy, halfD - inset, -Math.PI / 2, UNIT, tint));
      add(group, place(`assets/models/town/${wallName(spec, backKind)}.glb`, x, fy, -halfD + inset, Math.PI / 2, UNIT, tint));
    }
    for (let j = 0; j < rows; j++) {
      const z = -halfD + (j + 0.5) * UNIT;
      const kind = j % 2 === 0 ? "window" : "small";
      add(group, place(`assets/models/town/${wallName(spec, kind)}.glb`, halfW - inset, fy, z, 0, UNIT, tint));
      add(group, place(`assets/models/town/${wallName(spec, kind)}.glb`, -halfW + inset, fy, z, Math.PI, UNIT, tint));
    }
    [[-halfW + inset, halfD - inset], [halfW - inset, halfD - inset], [-halfW + inset, -halfD + inset], [halfW - inset, -halfD + inset]].forEach(([cx, cz]) => {
      add(group, place(`assets/models/town/${cornerName(spec)}.glb`, cx, fy, cz, 0, UNIT * 0.42, tint));
    });
    if (floorI === 1 && spec.shop) {
      add(group, place("assets/models/town/balcony-wall-fence.glb", 0, fy + 0.15, halfD - inset * 0.2, -Math.PI / 2, UNIT, tint));
    }
  }

  if (spec.roof === "flat") addFlatRoof(group, spec);
  else addKitRoof(group, spec);
  dressFacade(group, spec);
  dressOpenings(group, spec);
  packInterior(group);
  mergeStatic(group.userData.interior);
  const yaw = group.rotation.y;
  group.rotation.y = 0;
  group.updateMatrixWorld(true);
  mergeStatic(group);
  group.rotation.y = yaw;
  group.userData.interior.visible = false;
  return { group, y, walls: houseWalls(spec, y) };
}

function makeSilhouette(island, spec) {
  const group = new THREE.Group();
  const y = localHeight(island, spec.x, spec.z) ?? 0.12;
  group.position.set(spec.x, y, spec.z);
  group.rotation.y = spec.yaw || 0;
  const wall = SIL_WALLS[spec.palette || 0] || 0xc4a888;
  const roofTint = SIL_ROOFS[spec.palette || 0] || 0xa34e3e;
  const body = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(spec.w * 0.96, spec.h, spec.d * 0.96),
    toon({ color: wall }),
  ));
  body.material.userData.owned = true;
  body.position.y = spec.h / 2;
  group.add(body);
  const plinth = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(spec.w * 1.02, 0.38, spec.d * 1.02),
    toon({ color: 0xcfc4b6 }),
  ));
  plinth.material.userData.owned = true;
  plinth.position.y = 0.18;
  group.add(plinth);
  if (spec.roof === "flat") {
    const slab = ownGeo(new THREE.Mesh(
      new THREE.BoxGeometry(spec.w * 1.12, 0.55, spec.d * 1.12),
      toon({ color: roofTint }),
    ));
    slab.material.userData.owned = true;
    slab.position.y = spec.h + 0.22;
    group.add(slab);
  } else {
    const rise = spec.roof === "steep" ? 3.8 : 3.1;
    const roof = ownGeo(new THREE.Mesh(
      new THREE.ConeGeometry(Math.SQRT1_2, rise, 4).rotateY(Math.PI / 4).scale(spec.w + 0.9, 1, spec.d + 0.9),
      toon({ color: roofTint }),
    ));
    roof.material.userData.owned = true;
    roof.position.y = spec.h + rise * 0.48;
    group.add(roof);
  }
  mergeStatic(group);
  group.visible = false;
  return group;
}

function instanceInto(group, placements) {
  const byFile = new Map();
  placements.forEach((item) => {
    if (!byFile.has(item.file)) byFile.set(item.file, []);
    byFile.get(item.file).push(item);
  });
  byFile.forEach((items) => {
    const source = items[0].source;
    if (!source || items.length < 2) {
      items.forEach((item) => {
        if (item.model) group.add(item.model);
      });
      return;
    }
    const parts = [];
    source.updateWorldMatrix(true, true);
    source.traverse((obj) => {
      if (obj.isMesh) parts.push(obj);
    });
    parts.forEach((part) => {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = true;
      inst.frustumCulled = true;
      const matrix = new THREE.Matrix4();
      items.forEach((item, index) => {
        const holder = new THREE.Object3D();
        holder.position.set(item.x, item.y, item.z);
        holder.rotation.y = item.rot || 0;
        holder.scale.setScalar(item.scale || 1);
        holder.updateMatrix();
        matrix.multiplyMatrices(holder.matrix, part.matrixWorld);
        inst.setMatrixAt(index, matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    });
  });
}

function clearPlanting(island, x, z, pad) {
  if (localHeight(island, x, z) == null) return false;
  const r = Math.hypot(x - island.x, z - island.z);
  const shore = shoreRadius(island, Math.atan2(z - island.z, x - island.x));
  if (r > shore - 3.2) return false;
  if (island.road) {
    const hit = distToSegment(x, z, island.road.ax, island.road.az, island.road.bx, island.road.bz);
    if (hit.d < island.road.half + pad) return false;
  }
  return !island.houses.some((b) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad);
}

function dressIsland(island, group, mobile) {
  const rand = mulberry32(island.seed ^ 0x85ebca6b);
  const placements = [];
  const sources = new Map();
  const sourceFor = (file) => {
    if (!sources.has(file)) sources.set(file, place(file, 0, 0, 0, 0, 1));
    return sources.get(file);
  };
  const treeCount = mobile ? 10 : 16 + Math.floor(island.radius / 8);
  const treeFiles = [
    "assets/models/town/tree.glb",
    "assets/models/town/tree-high.glb",
    "assets/models/town/tree-high-round.glb",
    "assets/models/town/tree-crooked.glb",
    "assets/models/castle/tree-large.glb",
  ];
  for (let i = 0; i < treeCount; i++) {
    const a = rand() * Math.PI * 2;
    const r = island.radius * (0.22 + rand() * 0.58);
    const tx = island.x + Math.cos(a) * r;
    const tz = island.z + Math.sin(a) * r;
    if (!clearPlanting(island, tx, tz, 2.4)) continue;
    const file = treeFiles[i % treeFiles.length];
    const scale = file.includes("tree-large") ? 2.8 + rand() * 0.5 : 2.3 + rand() * 0.5;
    placements.push({
      file,
      x: tx,
      y: plantHeight(island, tx, tz),
      z: tz,
      rot: a,
      scale,
      source: sourceFor(file),
      model: place(file, tx, plantHeight(island, tx, tz), tz, a, scale),
    });
  }
  const ring = mobile ? 8 : 12;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2 + 0.15;
    const r = island.radius * 0.78;
    const tx = island.x + Math.cos(a) * r;
    const tz = island.z + Math.sin(a) * r;
    if (!clearPlanting(island, tx, tz, 3.2)) continue;
    const file = i % 3 === 0 ? "assets/models/castle/tree-large.glb" : i % 2 ? "assets/models/town/tree-high.glb" : "assets/models/town/tree-high-round.glb";
    const scale = 3.1 + (i % 3) * 0.35;
    placements.push({
      file,
      x: tx,
      y: plantHeight(island, tx, tz),
      z: tz,
      rot: a,
      scale,
      source: sourceFor(file),
      model: place(file, tx, plantHeight(island, tx, tz), tz, a, scale),
    });
  }
  const props = [
    ["hedge-large", island.x - 6, island.z + 5, 2.2],
    ["hedge", island.x + 6, island.z + 5, 2.2],
    ["lantern", island.x - 3.2, island.z + 7.4, 1.8],
    ["lantern", island.x + 3.2, island.z + 7.4, 1.8],
    ["fence", island.x - 8, island.z - 2, 2.4],
  ];
  if (island.radius > 40) {
    props.push(["stall-red", island.x + 8, island.z + 3, 2.3]);
    props.push(["cart", island.x - 9, island.z + 2, 2.2]);
  }
  props.forEach(([name, x, z, scale]) => {
    if (!clearPlanting(island, x, z, 1.2)) return;
    const file = `assets/models/town/${name}.glb`;
    const y = plantHeight(island, x, z);
    placements.push({
      file, x, y, z, rot: 0, scale,
      source: sourceFor(file),
      model: place(file, x, y, z, 0, scale),
    });
  });
  if (island.radius > 46) {
    const fountain = place("assets/models/town/fountain-round-detail.glb", island.x, plantHeight(island, island.x, island.z), island.z - 4, 0, 1.65);
    if (fountain) group.add(fountain);
  }
  instanceInto(group, placements);
}

function buildSign(island) {
  const group = new THREE.Group();
  const x = island.x + 1.6;
  const z = island.z + Math.min(island.radius * 0.34, 16);
  const y = localHeight(island, x, z) ?? 0.12;
  group.position.set(x, y, z);
  const post = place("assets/models/town/pillar-wood.glb", -1.55, 0, 0, 0, 1.55)
    || place("assets/models/town/pillar-stone.glb", -1.55, 0, 0, 0, 1.35);
  const postR = place("assets/models/town/pillar-wood.glb", 1.55, 0, 0, 0, 1.55)
    || place("assets/models/town/pillar-stone.glb", 1.55, 0, 0, 0, 1.35);
  if (post) group.add(post);
  if (postR) group.add(postR);
  const plaque = plaqueTexture(island.name);
  const board = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 1.15, 0.14),
    toon({ color: 0xf3ead8 }),
  ));
  board.material.userData.owned = true;
  board.position.set(0, 2.35, 0);
  group.add(board);
  const face = ownGeo(new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 1.05),
    new THREE.MeshBasicMaterial({ map: plaque }),
  ));
  face.material.userData.owned = true;
  face.position.set(0, 2.35, 0.08);
  group.add(face);
  const back = face.clone();
  back.position.z = -0.08;
  back.rotation.y = Math.PI;
  group.add(back);
  const sky = makeLabel(island.name);
  sky.position.set(0, 5.1, 0);
  group.add(sky);
  return group;
}

function disposeObject(root) {
  const geos = new Set();
  const mats = new Set();
  root.traverse((obj) => {
    if (obj.isInstancedMesh) obj.dispose();
    if (obj.geometry?.userData?.owned) geos.add(obj.geometry);
    const list = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    list.forEach((mat) => {
      if (mat?.userData?.owned) mats.add(mat);
    });
  });
  geos.forEach((geo) => geo.dispose());
  mats.forEach((mat) => {
    if (mat.map?.userData?.owned) mat.map.dispose();
    mat.dispose();
  });
}

export function createProceduralIslands(host = {}) {
  const scene = host.scene;
  if (!scene) throw new Error("createProceduralIslands needs host.scene");
  const mobile = !!host.mobile;
  const seed = host.seed ?? WORLD_SEED;
  const root = new THREE.Group();
  root.name = "procedural-islands";
  scene.add(root);

  const grassMap = animeGrass();
  const floorMap = woodFloorTex();
  let cobbleMaterial = toon({ color: 0xcbb89a });
  cobbleMaterial.userData.owned = true;
  const active = new Map();
  const pending = [];
  let kitsReady = TOWN_FILES.concat(CASTLE_FILES).every((file) => kitReady(file));
  let lastMs = 0;
  let builds = 0;
  let disposals = 0;
  let playerX = 0;
  let playerZ = 0;

  const loader = host.gltfLoader || new GLTFLoader();
  const textureLoader = host.textureLoader || new THREE.TextureLoader();

  const readyPromise = (async () => {
    try {
      const files = [...TOWN_FILES, ...CASTLE_FILES].filter((file) => !kitReady(file));
      if (files.length) await loadKit(loader, files, mobile);
      kitsReady = true;
    } catch (err) {
      console.warn("procedural islands kit load", err);
    }
    try {
      const cobble = await textureLoader.loadAsync("assets/textures/cobble_diff_1k.jpg");
      cobble.wrapS = cobble.wrapT = THREE.RepeatWrapping;
      cobble.colorSpace = THREE.SRGBColorSpace;
      cobble.userData.owned = true;
      cobbleMaterial.map = cobble;
      cobbleMaterial.needsUpdate = true;
    } catch {
      /* keep the hill-road fallback colour */
    }
  })();

  function nearbyChunks(x, z, radius) {
    const min = chunkOf(x - radius, z - radius);
    const max = chunkOf(x + radius, z + radius);
    const list = [];
    for (let iz = min.iz; iz <= max.iz; iz++) {
      for (let ix = min.ix; ix <= max.ix; ix++) list.push({ ix, iz });
    }
    return list;
  }

  function unloadIsland(record) {
    record.houses.forEach((house) => {
      host.onHouseDisposed?.(house);
    });
    root.remove(record.group);
    disposeObject(record.group);
    active.delete(record.id);
    disposals += 1;
  }

  function buildIsland(plan) {
    const group = new THREE.Group();
    group.name = plan.id;
    group.position.set(0, 0, 0);
    const terrain = buildTerrain(plan, grassMap, mobile);
    const shore = buildShore(plan, mobile);
    shore.position.set(plan.x, 0, plan.z);
    group.add(terrain, shore);
    const roads = buildRoads(plan, cobbleMaterial);
    group.add(roads);
    const sign = buildSign(plan);
    sign.userData.sign = true;
    group.add(sign);
    const houses = [];
    const silhouettes = [];
    plan.houses.forEach((spec) => {
      const silhouette = makeSilhouette(plan, spec);
      group.add(silhouette);
      silhouettes.push(silhouette);
      if (!kitsReady) return;
      const built = buildHouse(plan, spec, floorMap);
      group.add(built.group);
      const doorLocal = new THREE.Vector3(0, 0, spec.d / 2 + 1.7);
      doorLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.yaw || 0);
      const record = {
        id: spec.id,
        islandId: plan.id,
        islandName: plan.name,
        name: spec.name,
        spec,
        group: built.group,
        interior: built.group.userData.interior,
        origin: { x: spec.x, y: built.y, z: spec.z },
        yaw: spec.yaw || 0,
        door: { x: spec.x + doorLocal.x, y: built.y, z: spec.z + doorLocal.z },
        walls: built.walls,
        furnishRoot: built.group.userData.interior,
      };
      houses.push(record);
      host.onHouseReady?.(record);
    });
    if (kitsReady) dressIsland(plan, group, mobile);
    root.add(group);
    const record = {
      ...plan,
      group,
      houses,
      silhouettes,
      detail: kitsReady,
      loaded: true,
    };
    active.set(plan.id, record);
    builds += 1;
    return record;
  }

  function upgradeIsland(record) {
    if (record.detail || !kitsReady) return;
    const specs = record.housesSpec || [];
    specs.forEach((spec) => {
      const built = buildHouse(record, spec, floorMap);
      record.group.add(built.group);
      const doorLocal = new THREE.Vector3(0, 0, spec.d / 2 + 1.7);
      doorLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), spec.yaw || 0);
      const house = {
        id: spec.id,
        islandId: record.id,
        islandName: record.name,
        name: spec.name,
        spec,
        group: built.group,
        interior: built.group.userData.interior,
        origin: { x: spec.x, y: built.y, z: spec.z },
        yaw: spec.yaw || 0,
        door: { x: spec.x + doorLocal.x, y: built.y, z: spec.z + doorLocal.z },
        walls: built.walls,
        furnishRoot: built.group.userData.interior,
      };
      record.houses.push(house);
      host.onHouseReady?.(house);
    });
    dressIsland(record, record.group, mobile);
    const sign = record.group.children.find((child) => child.userData?.sign);
    if (sign) {
      record.group.remove(sign);
      disposeObject(sign);
    }
    const nextSign = buildSign(record);
    nextSign.userData.sign = true;
    record.group.add(nextSign);
    record.detail = true;
  }

  function setDetail(record, dist) {
    const near = dist < DETAIL_RADIUS;
    record.silhouettes.forEach((sil, i) => {
      const house = record.houses[i];
      if (house?.group) house.group.visible = near && record.detail;
      sil.visible = !near || !record.detail;
    });
    record.houses.forEach((house) => {
      if (!house.interior) return;
      const hd = Math.hypot(playerX - house.origin.x, playerZ - house.origin.z);
      house.interior.visible = near && hd < HOUSE_INTERIOR_NEAR;
    });
  }

  function queueNeeded(x, z) {
    nearbyChunks(x, z, LOAD_RADIUS).forEach(({ ix, iz }) => {
      const desc = describeChunk(ix, iz, seed);
      if (!desc) return;
      if (active.has(desc.id)) return;
      if (pending.some((item) => item.id === desc.id)) return;
      const dist = Math.hypot(desc.x - x, desc.z - z);
      if (dist > LOAD_RADIUS) return;
      pending.push({ ...desc, dist });
    });
    pending.sort((a, b) => a.dist - b.dist);
  }

  function groundHeight(x, z) {
    let best = null;
    let bestDist = Infinity;
    active.forEach((island) => {
      const y = localHeight(island, x, z);
      if (y == null) return;
      const d = Math.hypot(x - island.x, z - island.z);
      if (d < bestDist) {
        bestDist = d;
        best = y;
      }
    });
    return best;
  }

  function getNearestIsland(x, z) {
    let best = null;
    let bestDist = Infinity;
    const consider = (island, loaded) => {
      const d = Math.hypot(island.x - x, island.z - z);
      if (d >= bestDist) return;
      bestDist = d;
      best = {
        id: island.id,
        name: island.name || islandName(island.ix, island.iz, island.seed),
        x: island.x,
        z: island.z,
        radius: island.radius,
        houses: Array.isArray(island.houses) ? island.houses.length : (island.houses || 0),
        loaded,
        distance: d,
      };
    };
    active.forEach((island) => consider(island, true));
    nearbyChunks(x, z, LOAD_RADIUS + CHUNK_SIZE * 3).forEach(({ ix, iz }) => {
      const desc = describeChunk(ix, iz, seed);
      if (!desc || active.has(desc.id)) return;
      consider({ ...desc, name: islandName(desc.ix, desc.iz, desc.seed) }, false);
    });
    return best;
  }

  return {
    ready() {
      return readyPromise;
    },
    update(x, z, dt = 0.016) {
      const t0 = (typeof performance !== "undefined" ? performance.now() : 0);
      playerX = x;
      playerZ = z;
      queueNeeded(x, z);
      active.forEach((island) => {
        const dist = Math.hypot(island.x - x, island.z - z);
        if (dist > UNLOAD_RADIUS) unloadIsland(island);
        else {
          if (kitsReady) upgradeIsland(island);
          setDetail(island, dist);
        }
      });
      if (pending.length && active.size < MAX_ACTIVE) {
        const next = pending.shift();
        if (next && !active.has(next.id) && Math.hypot(next.x - x, next.z - z) <= LOAD_RADIUS) {
          const plan = planIsland(next);
          const record = buildIsland(plan);
          record.housesSpec = plan.houses;
          setDetail(record, Math.hypot(plan.x - x, plan.z - z));
        }
      }
      lastMs = (typeof performance !== "undefined" ? performance.now() : 0) - t0;
      return lastMs;
    },
    groundHeight,
    getIslandCount() {
      return active.size;
    },
    getNearestIsland,
    getHouses() {
      const houses = [];
      active.forEach((island) => houses.push(...island.houses));
      return houses;
    },
    getDebugSummary() {
      const islands = [];
      active.forEach((island) => {
        islands.push({
          id: island.id,
          name: island.name,
          x: Number(island.x.toFixed(2)),
          z: Number(island.z.toFixed(2)),
          radius: Number(island.radius.toFixed(2)),
          houses: island.houses.length,
          detail: island.detail,
        });
      });
      return {
        loaded: active.size,
        pending: pending.length,
        kitsReady,
        lastUpdateMs: Number(lastMs.toFixed(3)),
        builds,
        disposals,
        player: { x: playerX, z: playerZ },
        islands,
        exclusionRadius: MAIN_ISLAND_RADIUS,
        oceanY: OCEAN_Y,
        skirtBottomY: SKIRT_BOTTOM_Y,
      };
    },
    dispose() {
      [...active.values()].forEach(unloadIsland);
      pending.length = 0;
      scene.remove(root);
      if (grassMap.userData.owned) grassMap.dispose();
      if (floorMap.userData.owned) floorMap.dispose();
      if (cobbleMaterial.map?.userData?.owned) cobbleMaterial.map.dispose();
      if (cobbleMaterial.userData.owned) cobbleMaterial.dispose();
    },
  };
}
