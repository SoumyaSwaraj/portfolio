import * as THREE from "three";
import { toon } from "../toon.js";
import { UNIT, BUILDINGS } from "../streets.js";

const INNER_INSET = 1.92;
const DOOR_VISUAL = UNIT * 0.72;
const DOOR_COLLIDE = 1.34;
const PLAYER_R = 0.4;
const WALL_PAD_X = 0.45;
const WALL_PAD_Z = 0.35;

const WOOD = 0x6a4330;
const WOOD_DARK = 0x4a2e22;
const WOOD_LIGHT = 0xc4a07a;
const CREAM = 0xf3e6d4;
const LINEN = 0xf7efe4;
const IRON = 0x3a3344;

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const SPH = new THREE.SphereGeometry(0.5, 8, 6);
const CONE = new THREE.ConeGeometry(0.5, 1, 8);

const texCache = new Map();

function hash32(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(key, draw, w = 256, h = 256, repeat) {
  if (texCache.has(key)) return texCache.get(key);
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  texCache.set(key, t);
  return t;
}

function plankTex(tint) {
  return canvasTex(`plank:${tint}`, (g, w, h) => {
    g.fillStyle = tint;
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = y % 32 === 0 ? "rgba(255,236,210,0.18)" : "rgba(90,52,28,0.12)";
      g.fillRect(0, y, w, 14);
      g.strokeStyle = "rgba(70,40,22,0.35)";
      g.beginPath();
      g.moveTo(0, y + 15);
      g.lineTo(w, y + 15);
      g.stroke();
      const seam = ((y / 16) % 3) * 40;
      g.beginPath();
      g.moveTo(seam, y);
      g.lineTo(seam, y + 15);
      g.stroke();
    }
  }, 256, 256, [3, 3]);
}

function rugTex(a, b) {
  return canvasTex(`rug:${a}:${b}`, (g, w, h) => {
    g.fillStyle = a;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = b;
    g.lineWidth = 10;
    g.strokeRect(12, 12, w - 24, h - 24);
    g.lineWidth = 3;
    g.strokeRect(28, 28, w - 56, h - 56);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? b : a;
      g.globalAlpha = 0.35;
      g.fillRect(40 + (i % 4) * 44, 48 + Math.floor(i / 4) * 70, 28, 48);
    }
    g.globalAlpha = 1;
  }, 256, 256);
}

function clothTex(color) {
  return canvasTex(`cloth:${color}`, (g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 7) {
      g.fillStyle = x % 14 === 0 ? "rgba(255,255,255,0.16)" : "rgba(40,24,18,0.12)";
      g.fillRect(x, 0, 3, h);
    }
    g.fillStyle = "rgba(255,255,255,0.10)";
    for (let y = 0; y < h; y += 10) g.fillRect(0, y, w, 2);
  }, 128, 128, [2, 2]);
}

const BOOK_PALETTE = ["#8a3d32", "#3d5a6a", "#4f7a52", "#c4a05a", "#6a4060", "#a05048", "#3d4a58", "#7a5844"];

function bookTex(seed) {
  return canvasTex(`book:${seed}`, (g, w, h) => {
    const base = BOOK_PALETTE[seed % BOOK_PALETTE.length];
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,236,210,0.95)";
    g.fillRect(4, 8, w - 8, 6);
    g.fillRect(6, h * 0.38, w - 12, 3);
    g.fillStyle = seed % 2 ? "#e2c27a" : "#f0d7a4";
    g.fillRect(5, h * 0.62, w - 10, 2);
    g.fillStyle = "rgba(30,18,12,0.4)";
    g.fillRect(0, 0, 4, h);
    g.fillStyle = "rgba(255,248,230,0.55)";
    g.fillRect(w - 5, 2, 3, h - 4);
    g.fillStyle = "rgba(255,255,255,0.14)";
    g.fillRect(w - 3, 0, 2, h);
  }, 48, 96);
}

function artTex(seed, tint) {
  return canvasTex(`art:${seed}:${tint}`, (g, w, h) => {
    g.fillStyle = "#efe4d2";
    g.fillRect(0, 0, w, h);
    g.fillStyle = tint;
    g.fillRect(0, h * 0.55, w, h * 0.45);
    g.fillStyle = "#f0c36a";
    g.beginPath();
    g.arc(w * 0.72, h * 0.28, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#4f7a52";
    g.beginPath();
    g.moveTo(0, h * 0.62);
    g.lineTo(w * 0.35, h * 0.38);
    g.lineTo(w * 0.7, h * 0.66);
    g.lineTo(w, h * 0.5);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.fill();
    g.fillStyle = "#6a4330";
    g.fillRect(w * 0.18, h * 0.58, 18, 28);
  }, 128, 96);
}

function quiltTex(a, b) {
  return canvasTex(`quilt:${a}:${b}`, (g, w, h) => {
    g.fillStyle = a;
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 24) {
      for (let x = 0; x < w; x += 24) {
        g.fillStyle = ((x + y) / 24) % 2 ? b : a;
        g.fillRect(x + 2, y + 2, 20, 20);
      }
    }
  }, 128, 128, [2, 2]);
}

function mat(color, map) {
  return toon({ color: map ? 0xffffff : color, map: map || null });
}

function glowMat(color, intensity = 0.85) {
  const m = toon({ color });
  m.emissive = new THREE.Color(color);
  m.emissiveIntensity = intensity;
  return m;
}

function mesh(geo, material, x, y, z, sx = 1, sy = 1, sz = 1) {
  const item = new THREE.Mesh(geo, material);
  item.position.set(x, y, z);
  item.scale.set(sx, sy, sz);
  item.castShadow = false;
  item.receiveShadow = true;
  item.userData.interior = true;
  return item;
}

function markTree(root) {
  root.userData.interior = true;
  root.traverse((obj) => {
    obj.userData.interior = true;
  });
  return root;
}

function specSize(spec) {
  const cols = spec.cols || 3;
  const rows = spec.rows || 3;
  const floors = spec.floors || 2;
  return {
    w: spec.w || cols * UNIT,
    d: spec.d || rows * UNIT,
    h: spec.h || floors * UNIT,
    cols,
    rows,
    floors,
  };
}

export function roomMetrics(spec) {
  const { w, d, h, cols, rows, floors } = specSize(spec);
  const halfW = w / 2;
  const halfD = d / 2;
  return {
    id: spec.id,
    name: spec.name,
    kind: spec.kind,
    w, d, h, cols, rows, floors,
    halfW, halfD,
    innerHalfW: Math.max(1.2, halfW - INNER_INSET),
    innerHalfD: Math.max(1.2, halfD - INNER_INSET),
    innerInset: INNER_INSET,
    doorVisual: DOOR_VISUAL,
    doorCollide: spec.castle ? 2.5 : DOOR_COLLIDE,
    ceilY: h - 0.28,
    beamY: Math.min(2.92, h - 0.55),
    walk: {
      minX: -halfW + WALL_PAD_X,
      maxX: halfW - WALL_PAD_X,
      minZ: -halfD + WALL_PAD_Z,
      maxZ: halfD - WALL_PAD_Z,
    },
    door: { x: 0, z: halfD, insideX: 0, insideZ: spec.castle ? halfD - 2.4 : -0.35 },
    board: spec.board ? { x: 0, z: -halfD + 0.69 } : null,
  };
}

function interactSpots(spec) {
  const spots = [];
  if (spec.games) {
    spots.push({ kind: "chess", x: -2.4, z: 0.35, r: 1.2, name: "Chess table" });
    spots.push({ kind: "cards", x: 2.4, z: 0.35, r: 1.2, name: "Card table" });
  }
  if (spec.id === "archive") spots.push({ kind: "night", x: 0, z: 0.4, r: 1.15, name: "Night table" });
  if (spec.id === "studio") spots.push({ kind: "poster", x: 0, z: 0.4, r: 1.15, name: "Poster table" });
  if (spec.id === "glyphs") spots.push({ kind: "passport", x: 0, z: 0.4, r: 1.15, name: "Passport table" });
  return spots;
}

export function clearZonesFor(spec) {
  const m = roomMetrics(spec);
  const zones = [];
  const addBox = (id, kind, minX, maxX, minZ, maxZ) => {
    zones.push({ id, kind, minX, maxX, minZ, maxZ });
  };
  const doorStart = Math.max(1.45, m.innerHalfD - 0.35);
  addBox("door", "door", -0.88, 0.88, doorStart, m.halfD + 0.2);
  addBox("spawn", "spawn", -0.7, 0.7, -0.95, 0.05);
  addBox("aisle", "aisle", -0.62, 0.62, 0.95, doorStart);
  addBox("npc-door", "npc", -1.05, 1.05, m.innerHalfD - 0.15, m.halfD);
  if (m.board) addBox("board", "board", -1.15, 1.15, -m.halfD + 0.12, -m.halfD + 1.28);
  interactSpots(spec).forEach((spot) => {
    const r = 0.58;
    addBox(spot.kind, "interact", spot.x - r, spot.x + r, spot.z - r, spot.z + r);
  });
  return zones;
}

function overlapsClear(box, zones, pad = 0.04) {
  return zones.some((z) => !(
    box.maxX + pad < z.minX || box.minX - pad > z.maxX
    || box.maxZ + pad < z.minZ || box.minZ - pad > z.maxZ
  ));
}

function footprint(obj) {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj);
  return {
    minX: box.min.x, maxX: box.max.x,
    minY: box.min.y, maxY: box.max.y,
    minZ: box.min.z, maxZ: box.max.z,
  };
}

const MAIN_THEMES = {
  townhall: { id: "civic-hall", title: "Civic hall", floor: "#c4b49a", rug: ["#7a3d4a", "#e7d3b0"], curtain: "#8d3d4a", wall: 0xe7eef4 },
  archive: { id: "archive-stacks", title: "Archive stacks", floor: "#b08968", rug: ["#3d4f6a", "#d9c4b0"], curtain: "#4a5d78", wall: 0xe7eef4 },
  studio: { id: "edit-loft", title: "Edit loft", floor: "#c99662", rug: ["#c45a48", "#f0c9b4"], curtain: "#d46a58", wall: 0xf3e6d4 },
  glyphs: { id: "icon-shop", title: "Icon shop", floor: "#c9a078", rug: ["#3d7ea0", "#f0d0c4"], curtain: "#4a8fb0", wall: 0xf3e6d4 },
  inn: { id: "lantern-tavern", title: "Lantern tavern", floor: "#b57a48", rug: ["#8a3d32", "#e8c9a0"], curtain: "#8a4038", wall: 0xf3e6d4 },
  atelier: { id: "freelance-bench", title: "Freelance bench", floor: "#c08a58", rug: ["#4f7a52", "#eef8ea"], curtain: "#5a7a58", wall: 0xf3e6d4 },
  bakery: { id: "hearth-bakery", title: "Hearth bakery", floor: "#d2a066", rug: ["#c4843a", "#f3d7b0"], curtain: "#d4924a", wall: 0xf6ead8 },
  house: { id: "west-study", title: "West study", floor: "#c49262", rug: ["#4a5878", "#efe4d2"], curtain: "#5a6888", wall: 0xf3e6d4 },
  hangar: { id: "air-workshop", title: "Air workshop", floor: "#a89880", rug: ["#5a5348", "#d5cfc4"], curtain: "#6a6458", wall: 0xe8e0d4 },
  "row-a": { id: "linden-tea", title: "Linden tea room", floor: "#c99662", rug: ["#5d7a58", "#eef8ea"], curtain: "#6a8a62", wall: 0xf3e6d4 },
  "row-b": { id: "market-stock", title: "Market stockroom", floor: "#c4a070", rug: ["#a05848", "#ffe8ee"], curtain: "#b06858", wall: 0xf6ead8 },
  "row-c": { id: "chapel-quiet", title: "Chapel quiet room", floor: "#b9a48c", rug: ["#6a5878", "#f3eefc"], curtain: "#6a5a80", wall: 0xf0eaf4 },
  "row-d": { id: "east-kitchen", title: "East kitchen", floor: "#c99662", rug: ["#c46a3a", "#ffe4d4"], curtain: "#c47848", wall: 0xf6ead8 },
  "row-e": { id: "north-hearth", title: "North hearth", floor: "#b08968", rug: ["#6a4a38", "#fff6e4"], curtain: "#7a5844", wall: 0xefe6d8 },
  "row-f": { id: "garden-potting", title: "Garden potting", floor: "#c4a070", rug: ["#4f7a48", "#eef8ea"], curtain: "#5d8a52", wall: 0xf3e6d4 },
  "row-g": { id: "south-breakfast", title: "South breakfast", floor: "#d0a06a", rug: ["#d4844a", "#ffe4d4"], curtain: "#d49258", wall: 0xf6ead8 },
  "row-h": { id: "well-laundry", title: "Well laundry", floor: "#c4b49a", rug: ["#4a6a88", "#e7eef4"], curtain: "#5a7a98", wall: 0xeef2f6 },
  "row-i": { id: "hill-quilt", title: "Hill quilt room", floor: "#c99662", rug: ["#a05068", "#ffe8ee"], curtain: "#b06078", wall: 0xf6e8ee },
  "row-j": { id: "lantern-bench", title: "Lantern bench", floor: "#b57a48", rug: ["#c4843a", "#fff6e4"], curtain: "#c49248", wall: 0xf6ead8 },
  birch: { id: "birch-nook", title: "Birch reading nook", floor: "#c9a078", rug: ["#6a7a48", "#eef8ea"], curtain: "#7a8a52", wall: 0xf3e6d4 },
  belfry: { id: "belfry-music", title: "Belfry music room", floor: "#b08968", rug: ["#6a4060", "#f3eefc"], curtain: "#7a5070", wall: 0xf0eaf4 },
  cedar: { id: "cedar-maps", title: "Cedar map room", floor: "#c4a070", rug: ["#3d5a6a", "#e7eef4"], curtain: "#4a6a78", wall: 0xeef2f6 },
  pine: { id: "pine-lodge", title: "Pine lodge", floor: "#a87848", rug: ["#3d5a40", "#eef8ea"], curtain: "#4a6a48", wall: 0xf3e6d4 },
  mill: { id: "mill-flour", title: "Mill flour room", floor: "#d2c0a0", rug: ["#8a7048", "#fff6e4"], curtain: "#9a8058", wall: 0xf6ead8 },
  orchard: { id: "orchard-preserve", title: "Orchard preserve", floor: "#c99662", rug: ["#a04838", "#ffe4d4"], curtain: "#b05848", wall: 0xf6ead8 },
  rose: { id: "rose-parlor", title: "Rose parlor", floor: "#d0a888", rug: ["#a04868", "#ffe8ee"], curtain: "#b05878", wall: 0xf6e8ee },
  spruce: { id: "spruce-study", title: "Spruce study", floor: "#b08968", rug: ["#3d4a58", "#e7eef4"], curtain: "#4a5868", wall: 0xeef2f6 },
};

const GENERATED_THEMES = [
  { id: "harbor-fisher", title: "Harbor fisher", floor: "#b8a888", rug: ["#3d5a6a", "#d5e0e4"], curtain: "#4a6a78", wall: 0xe8eef0 },
  { id: "orchard-keeper", title: "Orchard keeper", floor: "#c99662", rug: ["#8a4030", "#f0d8c0"], curtain: "#9a5040", wall: 0xf6ead8 },
  { id: "mill-wright", title: "Mill wright", floor: "#c4b49a", rug: ["#6a5840", "#efe4d2"], curtain: "#7a6848", wall: 0xf3e6d4 },
  { id: "chapel-guest", title: "Chapel guest", floor: "#c8b8a4", rug: ["#5a4a70", "#ece4f0"], curtain: "#6a5a80", wall: 0xf0eaf4 },
  { id: "weaver-loft", title: "Weaver loft", floor: "#c9a078", rug: ["#8a4060", "#f0d8e0"], curtain: "#9a5070", wall: 0xf6e8ee },
  { id: "scholar-nook", title: "Scholar nook", floor: "#b08968", rug: ["#3d4f6a", "#d9e0ea"], curtain: "#4a5d78", wall: 0xe7eef4 },
  { id: "baker-hearth", title: "Baker hearth", floor: "#d2a066", rug: ["#c4843a", "#f3d7b0"], curtain: "#d4924a", wall: 0xf6ead8 },
  { id: "tinker-shop", title: "Tinker shop", floor: "#a89880", rug: ["#5a5348", "#d5cfc4"], curtain: "#6a6458", wall: 0xe8e0d4 },
  { id: "gardener-sun", title: "Gardener sunroom", floor: "#c4a070", rug: ["#4f7a48", "#e4f0d8"], curtain: "#5d8a52", wall: 0xf3e6d4 },
  { id: "mapmaker", title: "Mapmaker", floor: "#c4a070", rug: ["#3d5a6a", "#d9e4ea"], curtain: "#4a6a78", wall: 0xeef2f6 },
  { id: "musician", title: "Musician", floor: "#b08968", rug: ["#6a4060", "#f0e0ea"], curtain: "#7a5070", wall: 0xf0eaf4 },
  { id: "herbalist", title: "Herbalist", floor: "#c4a070", rug: ["#4a6a40", "#e4f0d8"], curtain: "#5a7a48", wall: 0xf3e6d4 },
];

function themeForMain(spec) {
  return MAIN_THEMES[spec.id] || MAIN_THEMES.house;
}

function themeForGenerated(spec, options) {
  if (options.theme) {
    const named = GENERATED_THEMES.find((t) => t.id === options.theme || t.title === options.theme);
    if (named) return named;
  }
  const seed = hash32(`${options.seed ?? "isle"}:${spec.id}:${options.islandName || ""}`);
  return GENERATED_THEMES[seed % GENERATED_THEMES.length];
}

class Room {
  constructor(spec, theme, options) {
    this.spec = spec;
    this.theme = theme;
    this.options = options;
    this.m = roomMetrics(spec);
    this.clear = clearZonesFor(spec);
    this.group = new THREE.Group();
    this.group.name = `house-interiors:${spec.id}`;
    this.group.userData.interior = true;
    this.pieces = [];
    this.lights = [];
    this.skipped = [];
    this.rng = mulberry32(hash32(`${options.seed ?? spec.id}:${theme.id}`));
  }

  add(obj, meta) {
    markTree(obj);
    this.group.add(obj);
    const box = footprint(obj);
    const solid = !!meta.solid;
    const camera = meta.camera !== false && (solid || (box.maxY - box.minY) > 0.7);
    if (solid && overlapsClear(box, this.clear) && !meta.keep) {
      this.group.remove(obj);
      this.skipped.push({ name: meta.name, box });
      return null;
    }
    this.pieces.push({
      name: meta.name,
      solid,
      camera,
      ...box,
    });
    return obj;
  }

  box(name, x, y, z, w, h, d, color, extra = {}) {
    const item = mesh(BOX, extra.material || mat(color, extra.map), x, y, z, w, h, d);
    if (extra.rotY) item.rotation.y = extra.rotY;
    const wrap = new THREE.Group();
    wrap.add(item);
    wrap.position.set(0, 0, 0);
    return this.add(wrap, { name, solid: extra.solid !== false && h > 0.28 && y < 2.2, camera: extra.camera, keep: extra.keep });
  }

  localBox(parent, x, y, z, w, h, d, color, extra = {}) {
    const item = mesh(BOX, extra.material || mat(color, extra.map), x, y, z, w, h, d);
    parent.add(item);
    return item;
  }
}

function dressShell(room) {
  const { m, theme } = room;
  const floorMap = plankTex(theme.floor);
  const floor = mesh(
    new THREE.PlaneGeometry(m.w - 0.7, m.d - 0.7),
    mat(0xffffff, floorMap),
    0, 0.058, 0
  );
  floor.rotation.x = -Math.PI / 2;
  room.add(floor, { name: "floor", solid: false, camera: false, keep: true });

  const beamMat = mat(WOOD_DARK);
  const beamCount = Math.max(2, Math.round(m.d / 2.4));
  for (let i = 0; i < beamCount; i++) {
    const z = -m.innerHalfD + 0.35 + (i + 0.5) * ((m.innerHalfD * 2 - 0.7) / beamCount);
    const beam = mesh(BOX, beamMat, 0, m.beamY, z, m.innerHalfW * 2 - 0.15, 0.14, 0.16);
    room.add(beam, { name: `beam-${i}`, solid: false, camera: false, keep: true });
  }
  const ridge = mesh(BOX, beamMat, 0, m.beamY + 0.08, 0, 0.16, 0.12, m.innerHalfD * 2 - 0.2);
  room.add(ridge, { name: "ridge-beam", solid: false, camera: false, keep: true });

  dressWindows(room);
  dressDoorTrim(room);
  dressTrim(room);
  dressLights(room);
}

function dressTrim(room) {
  const { m } = room;
  const g = new THREE.Group();
  const wain = mat(0xc4a07a);
  const rail = mat(WOOD);
  room.localBox(g, 0, 0.42, -m.innerHalfD + 0.04, m.innerHalfW * 2 - 0.1, 0.72, 0.05, 0xc4a07a, { material: wain });
  room.localBox(g, -m.innerHalfW + 0.04, 0.42, 0, 0.05, 0.72, m.innerHalfD * 2 - 0.1, 0xc4a07a, { material: wain });
  room.localBox(g, m.innerHalfW - 0.04, 0.42, 0, 0.05, 0.72, m.innerHalfD * 2 - 0.1, 0xc4a07a, { material: wain });
  const side = (m.innerHalfW * 2 - DOOR_VISUAL) / 2;
  room.localBox(g, -(DOOR_VISUAL / 2 + side / 2), 0.42, m.innerHalfD - 0.04, side - 0.08, 0.72, 0.05, 0xc4a07a, { material: wain });
  room.localBox(g, DOOR_VISUAL / 2 + side / 2, 0.42, m.innerHalfD - 0.04, side - 0.08, 0.72, 0.05, 0xc4a07a, { material: wain });
  room.localBox(g, 0, 1.92, -m.innerHalfD + 0.05, m.innerHalfW * 2 - 0.12, 0.06, 0.06, WOOD, { material: rail });
  room.localBox(g, -m.innerHalfW + 0.05, 1.92, 0, 0.06, 0.06, m.innerHalfD * 2 - 0.12, WOOD, { material: rail });
  room.localBox(g, m.innerHalfW - 0.05, 1.92, 0, 0.06, 0.06, m.innerHalfD * 2 - 0.12, WOOD, { material: rail });
  room.localBox(g, -1.45, 1.55, m.innerHalfD - 0.08, 0.08, 0.08, 0.12, WOOD_DARK);
  room.localBox(g, 1.45, 1.55, m.innerHalfD - 0.08, 0.08, 0.08, 0.12, WOOD_DARK);
  room.localBox(g, -1.45, 1.28, m.innerHalfD - 0.12, 0.22, 0.42, 0.08, 0x6a4330);
  room.add(g, { name: "trim", solid: false, camera: false, keep: true });
}

function windowList(spec, m) {
  const list = [];
  const floors = Math.max(1, Math.min(2, m.floors));
  for (let floorI = 0; floorI < floors; floorI++) {
    const y = floorI * UNIT + 1.45;
    if (y > m.h - 0.6) continue;
    for (let i = 0; i < m.cols; i++) {
      const x = -m.halfW + (i + 0.5) * UNIT;
      const door = floorI === 0 && i === Math.floor(m.cols / 2);
      if (!door) {
        const cx = THREE.MathUtils.clamp(x, -m.innerHalfW + 0.7, m.innerHalfW - 0.7);
        list.push({ x: cx, y, z: m.innerHalfD - 0.02, rot: Math.PI, w: 1.05, h: 1.15, face: "front" });
        if (i % 2 === 0) list.push({ x: cx, y, z: -m.innerHalfD + 0.02, rot: 0, w: 1.05, h: 1.15, face: "back" });
      }
    }
    for (let j = 0; j < m.rows; j++) {
      const z = THREE.MathUtils.clamp(-m.halfD + (j + 0.5) * UNIT, -m.innerHalfD + 0.7, m.innerHalfD - 0.7);
      const small = j % 2 === 1;
      list.push({ x: m.innerHalfW - 0.02, y, z, rot: -Math.PI / 2, w: small ? 0.72 : 0.95, h: small ? 0.82 : 1.08, face: "east" });
      list.push({ x: -m.innerHalfW + 0.02, y, z, rot: Math.PI / 2, w: small ? 0.72 : 0.95, h: small ? 0.82 : 1.08, face: "west" });
    }
  }
  return list;
}

function dressWindows(room) {
  const curtain = clothTex(room.theme.curtain);
  windowList(room.spec, room.m).forEach((win, i) => {
    const g = new THREE.Group();
    g.position.set(win.x, win.y, win.z);
    g.rotation.y = win.rot;
    const frame = mat(WOOD);
    room.localBox(g, 0, 0, 0.02, win.w + 0.16, win.h + 0.16, 0.06, WOOD, { material: frame });
    const glass = mesh(BOX, glowMat(0xffe0a8, 0.35), 0, 0, 0.05, win.w, win.h, 0.03);
    g.add(glass);
    room.localBox(g, 0, 0, 0.07, 0.05, win.h, 0.03, WOOD_DARK);
    room.localBox(g, 0, 0, 0.07, win.w, 0.05, 0.03, WOOD_DARK);
    const curtainDark = mat(0xd8c4b0, curtain);
    const curtainLite = mat(0xffffff, curtain);
    for (const side of [-1, 1]) {
      for (let f = 0; f < 6; f++) {
        const fold = mesh(
          BOX,
          f % 2 ? curtainDark : curtainLite,
          side * (win.w * 0.28 + f * 0.042),
          0.02 - (f % 2) * 0.04,
          0.1 + (f % 2) * 0.055,
          0.07,
          win.h + 0.2 - (f % 3) * 0.05,
          0.07
        );
        fold.rotation.z = side * (0.06 + f * 0.02);
        fold.rotation.y = side * 0.08;
        g.add(fold);
      }
      const gather = mesh(BOX, curtainLite, side * win.w * 0.42, -win.h * 0.06, 0.14, 0.18, 0.26, 0.1);
      g.add(gather);
    }
    room.localBox(g, 0, win.h * 0.58, 0.11, win.w + 0.34, 0.12, 0.08, WOOD);
    const valance = mesh(BOX, mat(0xffffff, curtain), 0, win.h * 0.5, 0.13, win.w + 0.22, 0.16, 0.05);
    g.add(valance);
    room.localBox(g, 0, win.h * 0.52, 0.12, win.w + 0.28, 0.07, 0.07, WOOD);
    room.localBox(g, -win.w * 0.42, win.h * 0.52, 0.14, 0.08, 0.1, 0.08, 0xc4a05a);
    room.localBox(g, win.w * 0.42, win.h * 0.52, 0.14, 0.08, 0.1, 0.08, 0xc4a05a);
    room.add(g, { name: `window-${i}`, solid: false, camera: false, keep: true });
  });
}

function dressDoorTrim(room) {
  const { m } = room;
  const g = new THREE.Group();
  const z = m.innerHalfD - 0.04;
  room.localBox(g, -DOOR_VISUAL / 2 - 0.06, 1.05, z, 0.1, 2.1, 0.1, WOOD);
  room.localBox(g, DOOR_VISUAL / 2 + 0.06, 1.05, z, 0.1, 2.1, 0.1, WOOD);
  room.localBox(g, 0, 2.12, z, DOOR_VISUAL + 0.22, 0.1, 0.1, WOOD);
  room.add(g, { name: "door-trim", solid: false, camera: false, keep: true });
}

function dressLights(room) {
  const { m, spec } = room;
  const wantTwo = spec.kind === "inn" || spec.hall || spec.kind === "bakery" || spec.kind === "hangar" || m.w > 14;
  const spots = wantTwo
    ? [[-m.innerHalfW * 0.35, m.beamY - 0.35, -0.2], [m.innerHalfW * 0.35, m.beamY - 0.35, 0.3]]
    : [[m.innerHalfW * 0.22, m.beamY - 0.35, -m.innerHalfD * 0.25]];
  spots.forEach((p, i) => {
    const lamp = makeCeilingLamp();
    lamp.position.set(p[0], p[1], p[2]);
    room.add(lamp, { name: `ceiling-lamp-${i}`, solid: false, camera: false, keep: true });
    if (room.options.lights !== false && room.lights.length < 2) {
      const light = new THREE.PointLight(0xffd2a0, 0.72, Math.max(7.5, m.w * 0.7), 1.6);
      light.position.set(p[0], p[1] - 0.15, p[2]);
      light.userData.interior = true;
      room.group.add(light);
      room.lights.push(light);
    }
  });
}

function makeCeilingLamp() {
  const g = new THREE.Group();
  g.add(mesh(CYL, mat(WOOD_DARK), 0, 0.16, 0, 0.04, 0.28, 0.04));
  g.add(mesh(CYL, glowMat(0xffe2b0, 0.95), 0, 0, 0, 0.42, 0.16, 0.42));
  g.add(mesh(CYL, mat(0x3f8f62), 0, 0.08, 0, 0.46, 0.05, 0.46));
  return g;
}

function makeRug(room, x, z, w, d, round = false) {
  const colors = room.theme.rug;
  const geo = round ? new THREE.CircleGeometry(Math.max(w, d) / 2, 18) : new THREE.PlaneGeometry(w, d);
  const rug = mesh(geo, mat(0xffffff, rugTex(colors[0], colors[1])), x, 0.072, z);
  rug.rotation.x = -Math.PI / 2;
  return room.add(rug, { name: "rug", solid: false, camera: false, keep: true });
}

function makeBookshelf(room, x, z, rot, tall = true) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  const h = tall ? 2.28 : 1.18;
  const w = tall ? 1.15 : 1.35;
  room.localBox(g, 0, h / 2, -0.14, w, h, 0.05, WOOD);
  room.localBox(g, -w / 2 + 0.03, h / 2, 0, 0.06, h, 0.32, WOOD);
  room.localBox(g, w / 2 - 0.03, h / 2, 0, 0.06, h, 0.32, WOOD);
  room.localBox(g, 0, 0.04, 0, w, 0.08, 0.32, WOOD_DARK);
  room.localBox(g, 0, h - 0.04, 0, w, 0.08, 0.32, WOOD);
  const shelves = tall ? 4 : 2;
  for (let s = 0; s < shelves; s++) {
    const y = 0.28 + s * ((h - 0.4) / shelves);
    room.localBox(g, 0, y, 0.02, w - 0.08, 0.04, 0.3, WOOD_LIGHT);
    let cursor = -w * 0.44;
    let b = 0;
    while (cursor < w * 0.4 && b < 12) {
      const thick = 0.055 + ((b + s + Math.floor(room.rng() * 4)) % 5) * 0.022;
      const bh = 0.17 + ((b * 3 + s) % 5) * 0.032;
      const lean = b === 4 || b === 9 ? 0.22 : 0;
      const book = mesh(BOX, mat(0xffffff, bookTex(b + s * 7 + Math.floor(room.rng() * 8))), cursor + thick / 2, y + bh / 2 + 0.02, 0.05, thick, bh, 0.16 + (b % 3) * 0.02);
      book.rotation.z = lean;
      g.add(book);
      const pages = mesh(BOX, mat(0xf3e6d4), cursor + thick / 2, y + bh + 0.015, 0.05, thick * 0.82, 0.012, 0.14);
      pages.rotation.z = lean;
      g.add(pages);
      cursor += thick + 0.01;
      b += 1;
    }
    if (s === shelves - 1) {
      const flatA = mesh(BOX, mat(0xffffff, bookTex(3)), w * 0.18, y + 0.07, 0.05, 0.2, 0.045, 0.15);
      const flatB = mesh(BOX, mat(0xffffff, bookTex(11)), w * 0.2, y + 0.12, 0.05, 0.18, 0.04, 0.14);
      flatB.rotation.y = 0.12;
      g.add(flatA, flatB);
    }
  }
  return room.add(g, { name: tall ? "bookcase" : "low-bookcase", solid: true });
}

function makeBed(room, x, z, rot, wide = false) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  const w = wide ? 1.7 : 1.15;
  const d = 2.05;
  room.localBox(g, 0, 0.18, 0, w + 0.06, 0.22, d + 0.06, WOOD);
  room.localBox(g, -w / 2 + 0.05, 0.55, -d / 2 + 0.05, 0.08, 0.9, 0.08, WOOD_DARK);
  room.localBox(g, w / 2 - 0.05, 0.55, -d / 2 + 0.05, 0.08, 0.9, 0.08, WOOD_DARK);
  room.localBox(g, 0, 0.38, 0, w - 0.06, 0.14, d - 0.06, 0xf0e2cc);
  const quilt = mesh(BOX, mat(0xffffff, quiltTex(room.theme.rug[0], room.theme.rug[1])), 0, 0.5, 0.18, w - 0.1, 0.08, d * 0.62);
  g.add(quilt);
  const rumple = mesh(BOX, mat(0xffffff, quiltTex(room.theme.rug[1], room.theme.rug[0])), 0.08, 0.56, 0.42, w * 0.55, 0.05, 0.38);
  rumple.rotation.z = 0.08;
  g.add(rumple);
  const pillowL = mesh(BOX, mat(LINEN), -w * 0.22, 0.56, -d * 0.32, 0.4, 0.12, 0.28);
  const pillowR = mesh(BOX, mat(0xf3e6d4), w * 0.22, 0.57, -d * 0.3, 0.38, 0.11, 0.26);
  pillowL.rotation.y = 0.12;
  pillowR.rotation.y = -0.1;
  g.add(pillowL, pillowR);
  if (wide) {
    const bolster = mesh(BOX, mat(0xffffff, clothTex(room.theme.curtain)), 0, 0.58, -d * 0.28, w * 0.42, 0.1, 0.16);
    g.add(bolster);
  }
  room.localBox(g, 0, 0.78, -d / 2 + 0.06, w, 0.78, 0.1, WOOD_DARK);
  room.localBox(g, 0, 1.12, -d / 2 + 0.06, w * 0.7, 0.08, 0.08, WOOD);
  const bed = room.add(g, { name: wide ? "double-bed" : "single-bed", solid: true });
  const slipL = mesh(BOX, mat(0x6a4330), x - 0.18, 0.05, z + d * 0.42, 0.16, 0.05, 0.28);
  const slipR = mesh(BOX, mat(0x4a2e22), x + 0.12, 0.05, z + d * 0.46, 0.16, 0.05, 0.28);
  slipL.rotation.y = rot + 0.2;
  slipR.rotation.y = rot - 0.15;
  room.add(slipL, { name: "slipper", solid: false, camera: false, keep: true });
  room.add(slipR, { name: "slipper", solid: false, camera: false, keep: true });
  return bed;
}

function makeNightstand(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  room.localBox(g, 0, 0.28, 0, 0.42, 0.56, 0.38, WOOD);
  room.localBox(g, 0, 0.58, 0, 0.46, 0.04, 0.42, WOOD_LIGHT);
  const lamp = makeTableLamp();
  lamp.position.set(0, 0.6, 0);
  g.add(lamp);
  return room.add(g, { name: "nightstand", solid: true });
}

function makeTableLamp() {
  const g = new THREE.Group();
  g.add(mesh(CYL, mat(WOOD), 0, 0.1, 0, 0.08, 0.2, 0.08));
  g.add(mesh(CYL, glowMat(0xffe0a0, 0.9), 0, 0.26, 0, 0.28, 0.16, 0.28));
  return g;
}

function makeDesk(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.72, 0, 1.35, 0.08, 0.62, WOOD_LIGHT);
  room.localBox(g, -0.55, 0.36, 0, 0.1, 0.72, 0.55, WOOD);
  room.localBox(g, 0.55, 0.36, 0, 0.1, 0.72, 0.55, WOOD);
  room.localBox(g, 0.28, 0.78, 0.05, 0.32, 0.03, 0.24, 0xf4ead8);
  room.localBox(g, 0.3, 0.81, 0.05, 0.28, 0.02, 0.2, 0xf7efe4);
  const deskBook = mesh(BOX, mat(0xffffff, bookTex(4)), -0.28, 0.8, -0.05, 0.16, 0.05, 0.2);
  g.add(deskBook);
  g.add(mesh(CYL, mat(0xf7efe4), 0.48, 0.8, -0.12, 0.1, 0.08, 0.1));
  const lamp = makeTableLamp();
  lamp.position.set(-0.42, 0.76, 0.1);
  g.add(lamp);
  return room.add(g, { name: "desk", solid: true });
}

function makeChair(room, x, z, rot, cushion = false) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.42, 0, 0.42, 0.08, 0.42, WOOD);
  room.localBox(g, 0, 0.72, -0.18, 0.42, 0.52, 0.08, WOOD);
  [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]].forEach(([cx, cz]) => {
    room.localBox(g, cx, 0.2, cz, 0.06, 0.4, 0.06, WOOD_DARK);
  });
  if (cushion) room.localBox(g, 0, 0.48, 0.02, 0.38, 0.06, 0.36, room.rng() > 0.5 ? 0xc46a4a : 0x6a8f62);
  return room.add(g, { name: "chair", solid: true });
}

function makeTable(room, x, z, w = 1.2, d = 0.8, round = false) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  if (round) {
    g.add(mesh(CYL, mat(WOOD_LIGHT), 0, 0.74, 0, w, 0.08, w));
    g.add(mesh(CYL, mat(WOOD), 0, 0.36, 0, 0.12, 0.72, 0.12));
  } else {
    room.localBox(g, 0, 0.74, 0, w, 0.08, d, WOOD_LIGHT);
    room.localBox(g, -w * 0.4, 0.36, -d * 0.35, 0.08, 0.72, 0.08, WOOD);
    room.localBox(g, w * 0.4, 0.36, -d * 0.35, 0.08, 0.72, 0.08, WOOD);
    room.localBox(g, -w * 0.4, 0.36, d * 0.35, 0.08, 0.72, 0.08, WOOD);
    room.localBox(g, w * 0.4, 0.36, d * 0.35, 0.08, 0.72, 0.08, WOOD);
  }
  addTableware(g, round ? 0.78 : 0.78);
  return room.add(g, { name: round ? "round-table" : "table", solid: true });
}

function addTableware(g, y) {
  g.add(mesh(CYL, mat(0xf7efe4), -0.16, y + 0.02, 0.08, 0.2, 0.025, 0.2));
  g.add(mesh(CYL, mat(0xf3e6d4), 0.18, y + 0.02, -0.06, 0.18, 0.025, 0.18));
  g.add(mesh(CYL, mat(0xc46a4a), 0.02, y + 0.06, 0.02, 0.09, 0.08, 0.09));
  g.add(mesh(CYL, mat(0xe2b15a), -0.02, y + 0.05, -0.16, 0.12, 0.05, 0.12));
  g.add(mesh(BOX, mat(0xd8c4a4), 0.22, y + 0.03, 0.12, 0.12, 0.01, 0.02));
}

function makeSofa(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.32, 0, 1.7, 0.36, 0.7, 0x8a5a48);
  room.localBox(g, 0, 0.62, -0.26, 1.7, 0.4, 0.16, 0x7a4a3c);
  room.localBox(g, -0.78, 0.5, 0, 0.14, 0.4, 0.7, 0x7a4a3c);
  room.localBox(g, 0.78, 0.5, 0, 0.14, 0.4, 0.7, 0x7a4a3c);
  room.localBox(g, -0.35, 0.54, 0.04, 0.5, 0.1, 0.42, 0xc4a07a);
  room.localBox(g, 0.35, 0.54, 0.04, 0.5, 0.1, 0.42, 0xc4a07a);
  const throwPillow = mesh(BOX, mat(0xffffff, clothTex(room.theme.curtain)), 0.05, 0.62, 0.08, 0.32, 0.18, 0.12);
  throwPillow.rotation.z = 0.15;
  g.add(throwPillow);
  return room.add(g, { name: "sofa", solid: true });
}

function makeKitchen(room, x, z, rot, len = 2.4) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.46, 0, len, 0.92, 0.62, WOOD);
  room.localBox(g, -len * 0.25, 0.5, 0.3, len * 0.42, 0.7, 0.04, WOOD_DARK);
  room.localBox(g, len * 0.25, 0.5, 0.3, len * 0.42, 0.7, 0.04, WOOD_DARK);
  room.localBox(g, -len * 0.25, 0.5, 0.33, 0.05, 0.05, 0.03, 0xc4a05a);
  room.localBox(g, len * 0.25, 0.5, 0.33, 0.05, 0.05, 0.03, 0xc4a05a);
  room.localBox(g, 0, 0.94, 0, len + 0.06, 0.08, 0.68, 0xd8c4a4);
  room.localBox(g, -len * 0.28, 0.98, 0.05, 0.42, 0.06, 0.36, 0x8aa0b0);
  room.localBox(g, -len * 0.28, 1.04, 0.05, 0.08, 0.1, 0.08, IRON);
  room.localBox(g, len * 0.28, 1.02, 0, 0.5, 0.12, 0.48, IRON);
  room.localBox(g, len * 0.22, 1.12, 0.08, 0.16, 0.08, 0.16, 0x2a2430);
  room.localBox(g, len * 0.34, 1.12, -0.08, 0.16, 0.08, 0.16, 0x2a2430);
  g.add(mesh(CYL, mat(0x8a8680), len * 0.28, 1.2, 0.02, 0.22, 0.12, 0.22));
  g.add(mesh(CYL, mat(0xc46a4a), -0.05, 1.08, 0.12, 0.16, 0.1, 0.16));
  room.localBox(g, -len * 0.22, 1.72, -0.12, len * 0.38, 0.62, 0.28, WOOD_LIGHT);
  room.localBox(g, len * 0.22, 1.72, -0.12, len * 0.38, 0.62, 0.28, WOOD_LIGHT);
  room.localBox(g, -len * 0.22, 1.72, 0.03, 0.03, 0.5, 0.02, WOOD_DARK);
  room.localBox(g, len * 0.22, 1.72, 0.03, 0.03, 0.5, 0.02, WOOD_DARK);
  room.localBox(g, -0.42, 1.08, 0.14, 0.28, 0.03, 0.18, 0xc4a07a);
  g.add(mesh(SPH, mat(0xe2b15a), 0.12, 1.08, 0.16, 0.22, 0.12, 0.16));
  g.add(mesh(SPH, mat(0xd9a066), 0.32, 1.07, 0.14, 0.18, 0.1, 0.14));
  room.localBox(g, 0.05, 2.18, 0.08, len * 0.55, 0.04, 0.04, IRON);
  g.add(mesh(CYL, mat(0x8a8680), -0.28, 2.02, 0.08, 0.14, 0.2, 0.14));
  g.add(mesh(CYL, mat(0xb08958), 0.08, 2.04, 0.08, 0.12, 0.16, 0.12));
  g.add(mesh(CYL, mat(0x6a8f62), 0.32, 2.03, 0.08, 0.1, 0.18, 0.1));
  g.add(mesh(CYL, mat(0xf7efe4), -len * 0.08, 1.08, -0.12, 0.1, 0.08, 0.1));
  g.add(mesh(CYL, mat(0xc46a4a), len * 0.08, 1.08, -0.1, 0.09, 0.08, 0.09));
  room.localBox(g, len * 0.02, 1.07, 0.18, 0.22, 0.03, 0.16, 0xd8c4a4);
  g.add(mesh(SPH, mat(0xc46a4a), -len * 0.38, 1.08, 0.12, 0.1, 0.08, 0.1));
  g.add(mesh(SPH, mat(0xe2b15a), -len * 0.32, 1.08, 0.16, 0.09, 0.07, 0.09));
  room.localBox(g, len * 0.12, 1.08, 0.16, 0.32, 0.025, 0.04, WOOD_LIGHT);
  g.add(mesh(CYL, mat(0xf7efe4), len * 0.4, 1.08, 0.14, 0.12, 0.06, 0.12));
  g.add(mesh(SPH, mat(0xd9a066), len * 0.18, 1.1, -0.08, 0.16, 0.1, 0.14));
  return room.add(g, { name: "kitchen", solid: true });
}

function makeCabinet(room, x, z, rot, h = 1.7) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, h / 2, 0, 0.85, h, 0.42, WOOD);
  room.localBox(g, 0, h * 0.55, 0.22, 0.04, h * 0.7, 0.02, WOOD_LIGHT);
  room.localBox(g, 0.18, h * 0.5, 0.23, 0.05, 0.05, 0.04, 0xc4a05a);
  return room.add(g, { name: "cabinet", solid: true });
}

function makeHearth(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.7, 0, 1.35, 1.4, 0.42, 0x8d8680);
  room.localBox(g, 0, 0.55, 0.12, 0.85, 0.7, 0.2, 0x2a2430);
  room.localBox(g, 0, 0.28, 0.16, 0.55, 0.18, 0.18, 0xff8a3a);
  const fire = mesh(BOX, glowMat(0xff9a40, 0.8), 0, 0.38, 0.18, 0.4, 0.28, 0.12);
  g.add(fire);
  room.localBox(g, 0, 1.42, 0.05, 1.5, 0.1, 0.5, WOOD_DARK);
  return room.add(g, { name: "hearth", solid: true });
}

function makePlant(room, x, z, tall = true) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(CYL, mat(0xb56a48), 0, 0.16, 0, 0.28, 0.32, 0.28));
  g.add(mesh(CYL, mat(0x8d5a3c), 0, 0.32, 0, 0.22, 0.06, 0.22));
  const leaf = tall ? 0.55 : 0.38;
  g.add(mesh(SPH, mat(0x4f8a52), 0, tall ? 0.72 : 0.5, 0, leaf, tall ? 0.62 : 0.4, leaf));
  g.add(mesh(SPH, mat(0x3f7a48), 0.16, tall ? 0.62 : 0.44, 0.08, leaf * 0.7, leaf * 0.7, leaf * 0.7));
  g.add(mesh(SPH, mat(0x5d9a58), -0.14, tall ? 0.66 : 0.46, -0.06, leaf * 0.65, leaf * 0.7, leaf * 0.65));
  g.add(mesh(CONE, mat(0x4a8a4a), 0.04, tall ? 0.95 : 0.68, 0.02, 0.22, 0.28, 0.22));
  return room.add(g, { name: "plant", solid: true });
}

function makeCrate(room, x, z, s = 0.55) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  room.localBox(g, 0, s / 2, 0, s, s, s, 0xb08958);
  room.localBox(g, 0, s / 2, 0, s + 0.02, 0.04, s + 0.02, WOOD_DARK);
  return room.add(g, { name: "crate", solid: true });
}

function makeBench(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.38, 0, 1.2, 0.1, 0.4, WOOD_LIGHT);
  room.localBox(g, -0.48, 0.18, 0, 0.08, 0.36, 0.36, WOOD);
  room.localBox(g, 0.48, 0.18, 0, 0.08, 0.36, 0.36, WOOD);
  room.localBox(g, 0, 0.46, 0, 1.1, 0.06, 0.34, 0xc46a4a);
  return room.add(g, { name: "bench", solid: true });
}

function makeShelf(room, x, y, z, rot, w = 1.1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0, 0, w, 0.06, 0.22, WOOD);
  g.add(mesh(CYL, mat(0x6a8f62), -w * 0.28, 0.16, 0, 0.1, 0.22, 0.1));
  g.add(mesh(CYL, mat(0xc46a4a), -0.05, 0.15, 0, 0.09, 0.2, 0.09));
  g.add(mesh(CYL, mat(0xe2b15a), 0.16, 0.13, 0, 0.11, 0.16, 0.11));
  const shelfBook = mesh(BOX, mat(0xffffff, bookTex(6)), w * 0.32, 0.12, 0, 0.08, 0.18, 0.14);
  g.add(shelfBook);
  return room.add(g, { name: "wall-shelf", solid: false, camera: false, keep: true });
}

function makePainting(room, x, y, z, rot, color = 0xc46a4a) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0, 0, 0.74, 0.56, 0.05, WOOD_DARK);
  room.localBox(g, 0, 0, 0.02, 0.66, 0.48, 0.02, 0xc4a07a);
  const art = mesh(BOX, mat(0xffffff, artTex(Math.floor(color), `#${color.toString(16).padStart(6, "0")}`)), 0, 0, 0.035, 0.58, 0.4, 0.015);
  g.add(art);
  return room.add(g, { name: "painting", solid: false, camera: false, keep: true });
}

function makeFloorLamp(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(CYL, mat(WOOD_DARK), 0, 0.7, 0, 0.06, 1.4, 0.06));
  g.add(mesh(CYL, glowMat(0xffe2b0, 0.9), 0, 1.48, 0, 0.36, 0.2, 0.36));
  g.add(mesh(CYL, mat(WOOD), 0, 0.04, 0, 0.28, 0.06, 0.28));
  return room.add(g, { name: "floor-lamp", solid: true });
}

function makeGameTable(room, x, z, kind) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  room.localBox(g, 0, 0.74, 0, 1.15, 0.08, 1.15, WOOD_LIGHT);
  room.localBox(g, 0, 0.36, 0, 0.12, 0.72, 0.12, WOOD);
  if (kind === "chess") {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        room.localBox(g, -0.35 + i * 0.1, 0.81, -0.35 + j * 0.1, 0.095, 0.02, 0.095, (i + j) % 2 ? 0xf3d2b0 : 0x8a4038);
      }
    }
    [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3], [0, -0.2], [0.1, 0.2]].forEach(([px, pz], i) => {
      g.add(mesh(CYL, mat(i < 3 ? 0xf3e6d4 : 0x2a2430), px, 0.88, pz, 0.05, 0.1, 0.05));
    });
  } else if (kind === "cards") {
    room.localBox(g, -0.15, 0.8, 0.05, 0.18, 0.02, 0.26, 0xf7efe4);
    room.localBox(g, 0.12, 0.8, -0.08, 0.18, 0.02, 0.26, 0xf7efe4);
  } else {
    room.localBox(g, 0, 0.8, 0, 0.7, 0.03, 0.5, 0x3d4f6a);
  }
  return room.add(g, { name: `${kind}-table`, solid: true, keep: true });
}

function makeStool(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(CYL, mat(WOOD), 0, 0.42, 0, 0.32, 0.08, 0.32));
  g.add(mesh(CYL, mat(WOOD_DARK), 0, 0.2, 0, 0.08, 0.4, 0.08));
  return room.add(g, { name: "stool", solid: true });
}

function makeCounterBar(room, x, z, rot, len = 2.6) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.52, 0, len, 1.04, 0.55, WOOD);
  room.localBox(g, 0, 0.58, 0.26, len - 0.12, 0.72, 0.04, WOOD_DARK);
  room.localBox(g, 0, 1.06, 0, len + 0.08, 0.08, 0.62, WOOD_LIGHT);
  room.localBox(g, 0, 0.18, 0.3, len - 0.2, 0.05, 0.05, IRON);
  for (let i = 0; i < 7; i++) {
    g.add(mesh(CYL, mat(i % 2 ? 0x6a8f62 : 0xc46a4a), -len * 0.4 + i * 0.18, 1.22, 0.02, 0.07, 0.22, 0.07));
    g.add(mesh(CYL, mat(0xf7efe4), -len * 0.4 + i * 0.18, 1.35, 0.02, 0.04, 0.05, 0.04));
  }
  g.add(mesh(CYL, mat(0xf7efe4), 0.35, 1.12, 0.12, 0.12, 0.08, 0.12));
  g.add(mesh(CYL, mat(0xc46a4a), -0.4, 1.12, 0.1, 0.1, 0.08, 0.1));
  g.add(mesh(CYL, mat(0xf3e6d4), 0.7, 1.11, 0.08, 0.16, 0.03, 0.16));
  g.add(mesh(CYL, mat(0xf7efe4), -0.75, 1.11, 0.1, 0.15, 0.03, 0.15));
  g.add(mesh(CYL, mat(0xe2b15a), 0.55, 1.14, -0.08, 0.08, 0.1, 0.08));
  g.add(mesh(CYL, mat(0x6a8f62), -0.15, 1.16, -0.06, 0.07, 0.16, 0.07));
  room.localBox(g, 0.05, 1.12, 0.14, 0.28, 0.03, 0.18, 0xd8c4a4);
  room.localBox(g, 0, 1.1, 0.18, len * 0.7, 0.015, 0.12, 0xc46a4a);
  return room.add(g, { name: "bar", solid: true });
}

function wallX(room, side) {
  return side * (room.m.innerHalfW - 0.38);
}

function wallZ(room, side) {
  return side * (room.m.innerHalfD - 0.38);
}

function furnishHome(room, layout) {
  const m = room.m;
  const left = wallX(room, -1);
  const right = wallX(room, 1);
  const back = wallZ(room, -1);
  const front = wallZ(room, 1);
  makeRug(room, layout.rugX || 0.15, layout.rugZ || 0.1, Math.min(2.4, m.innerHalfW * 1.3), Math.min(1.8, m.innerHalfD * 1.1), layout.roundRug);

  if (layout.bed !== false) {
    const bedX = layout.bedSide === "right" ? right - 0.55 : left + 0.55;
    makeBed(room, bedX, back + 1.15, 0, layout.wideBed);
    makeNightstand(room, bedX + (layout.bedSide === "right" ? -0.85 : 0.85), back + 0.45);
  }
  if (layout.kitchen) makeKitchen(room, layout.kitchenSide === "right" ? right - 0.1 : left + 0.1, layout.kitchenZ ?? 0.15, layout.kitchenSide === "right" ? -Math.PI / 2 : Math.PI / 2, Math.min(2.2, m.innerHalfD * 1.2));
  if (layout.hearth) makeHearth(room, layout.hearthSide === "right" ? right : left, back + 0.7, layout.hearthSide === "right" ? -Math.PI / 2 : Math.PI / 2);
  if (layout.desk) {
    const dx = layout.deskSide === "left" ? left + 0.45 : right - 0.45;
    makeDesk(room, dx, layout.deskZ ?? 0.85, layout.deskSide === "left" ? Math.PI / 2 : -Math.PI / 2);
    makeChair(room, dx + (layout.deskSide === "left" ? 0.7 : -0.7), layout.deskZ ?? 0.85, layout.deskSide === "left" ? -Math.PI / 2 : Math.PI / 2, true);
  }
  if (layout.shelf) makeBookshelf(room, layout.shelfSide === "right" ? right : left, layout.shelfZ ?? -0.2, layout.shelfSide === "right" ? -Math.PI / 2 : Math.PI / 2, m.h > 4);
  if (layout.table) {
    const tx = layout.tableX ?? (layout.bedSide === "right" ? -1.35 : 1.35);
    makeTable(room, tx, 0.95, 0.95, 0.7, true);
    makeChair(room, tx, 1.62, Math.PI, true);
  }
  if (layout.sofa) {
    const sofaSide = (layout.sofaX || 0) < 0 || layout.bedSide === "right" ? -1 : 1;
    makeSofa(room, sofaSide * (m.innerHalfW - 0.52), 1.05, sofaSide < 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  if (layout.plant) makePlant(room, layout.plantX ?? right - 0.15, front - 0.55, true);
  if (layout.lamp) makeFloorLamp(room, layout.lampX ?? left + 0.2, 0.9);
  if (layout.cabinet) makeCabinet(room, layout.cabinetSide === "right" ? right : left, back + 0.35, layout.cabinetSide === "right" ? -Math.PI / 2 : Math.PI / 2);
  if (!layout.shelf) makeBookshelf(room, layout.bedSide === "right" ? left : right, 0.15, layout.bedSide === "right" ? Math.PI / 2 : -Math.PI / 2, m.innerHalfW > 2.4);
  if (!layout.plant) makePlant(room, left + 0.15, front - 0.5, true);
  if (!layout.lamp) makeFloorLamp(room, right - 0.2, 0.85);
  makeShelf(room, 0, 1.85, back + 0.08, 0, Math.min(1.4, m.innerHalfW));
  makePainting(room, left + 0.04, 1.85, 0.4, Math.PI / 2, layout.paint || 0xc46a4a);
  makePainting(room, right - 0.04, 1.9, -0.35, -Math.PI / 2, layout.paint || 0x4a5878);
  makeBasket(room, left + 0.2, back + 0.35);
  if (layout.crates) {
    makeCrate(room, right - 0.2, front - 0.7, 0.48);
    makeCrate(room, right - 0.2, front - 1.25, 0.4);
  }
  dressHomeDensity(room, layout);
}

function makeBasket(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(CYL, mat(0xb08958), 0, 0.16, 0, 0.32, 0.28, 0.32));
  g.add(mesh(CYL, mat(0xc4a07a), 0, 0.3, 0, 0.34, 0.04, 0.34));
  g.add(mesh(SPH, mat(0xc46a4a), 0.04, 0.34, 0.02, 0.12, 0.1, 0.12));
  g.add(mesh(SPH, mat(0xe2b15a), -0.06, 0.33, -0.04, 0.1, 0.08, 0.1));
  return room.add(g, { name: "basket", solid: true });
}

function makeWardrobe(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 1.05, 0, 0.95, 2.1, 0.48, WOOD);
  room.localBox(g, -0.22, 1.05, 0.25, 0.42, 1.9, 0.03, WOOD_DARK);
  room.localBox(g, 0.22, 1.05, 0.25, 0.42, 1.9, 0.03, WOOD_DARK);
  room.localBox(g, -0.06, 1.05, 0.28, 0.04, 0.08, 0.04, 0xc4a05a);
  room.localBox(g, 0.06, 1.05, 0.28, 0.04, 0.08, 0.04, 0xc4a05a);
  room.localBox(g, 0, 2.14, 0, 1.02, 0.08, 0.52, WOOD_LIGHT);
  return room.add(g, { name: "wardrobe", solid: true });
}

function makeDresser(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.48, 0, 1.05, 0.96, 0.46, WOOD);
  room.localBox(g, 0, 0.98, 0, 1.1, 0.06, 0.5, WOOD_LIGHT);
  room.localBox(g, 0, 0.32, 0.24, 0.9, 0.18, 0.03, WOOD_DARK);
  room.localBox(g, 0, 0.58, 0.24, 0.9, 0.18, 0.03, WOOD_DARK);
  room.localBox(g, 0, 0.4, 0.27, 0.08, 0.03, 0.03, 0xc4a05a);
  room.localBox(g, 0, 0.66, 0.27, 0.08, 0.03, 0.03, 0xc4a05a);
  g.add(mesh(CYL, mat(0xf7efe4), -0.28, 1.08, 0.04, 0.1, 0.1, 0.1));
  const dresserBook = mesh(BOX, mat(0xffffff, bookTex(5)), 0.22, 1.05, 0.02, 0.16, 0.05, 0.2);
  g.add(dresserBook);
  g.add(mesh(SPH, mat(0x4f8a52), 0.38, 1.1, -0.08, 0.12, 0.14, 0.12));
  return room.add(g, { name: "dresser", solid: true });
}

function makeArmchair(room, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.28, 0, 0.72, 0.28, 0.68, 0x8a5a48);
  room.localBox(g, 0, 0.62, -0.26, 0.72, 0.52, 0.14, 0x7a4a3c);
  room.localBox(g, -0.32, 0.48, 0, 0.1, 0.28, 0.62, 0x7a4a3c);
  room.localBox(g, 0.32, 0.48, 0, 0.1, 0.28, 0.62, 0x7a4a3c);
  const cushion = mesh(BOX, mat(0xffffff, clothTex(room.theme.curtain)), 0, 0.46, 0.04, 0.48, 0.1, 0.42);
  g.add(cushion);
  return room.add(g, { name: "armchair", solid: true });
}

function makeChest(room, x, z, rot = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  room.localBox(g, 0, 0.22, 0, 0.85, 0.44, 0.42, WOOD);
  room.localBox(g, 0, 0.46, 0, 0.88, 0.08, 0.44, WOOD_DARK);
  room.localBox(g, 0, 0.28, 0.22, 0.1, 0.08, 0.04, 0xc4a05a);
  return room.add(g, { name: "chest", solid: true });
}

function makeSideTable(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  room.localBox(g, 0, 0.42, 0, 0.48, 0.06, 0.48, WOOD_LIGHT);
  room.localBox(g, 0, 0.2, 0, 0.08, 0.4, 0.08, WOOD);
  g.add(mesh(CYL, mat(0xf7efe4), 0.08, 0.5, 0.04, 0.1, 0.08, 0.1));
  const sideBook = mesh(BOX, mat(0xffffff, bookTex(8)), -0.1, 0.48, -0.04, 0.14, 0.04, 0.18);
  g.add(sideBook);
  return room.add(g, { name: "side-table", solid: true });
}

function makeCoatStand(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(CYL, mat(WOOD_DARK), 0, 0.85, 0, 0.06, 1.7, 0.06));
  g.add(mesh(CYL, mat(WOOD), 0, 0.04, 0, 0.28, 0.06, 0.28));
  room.localBox(g, 0.16, 1.45, 0, 0.28, 0.04, 0.04, WOOD);
  room.localBox(g, -0.16, 1.45, 0, 0.28, 0.04, 0.04, WOOD);
  const coat = mesh(BOX, mat(0xffffff, clothTex(room.theme.curtain)), 0.18, 1.15, 0.04, 0.22, 0.55, 0.08);
  g.add(coat);
  return room.add(g, { name: "coat-stand", solid: true });
}

function makeBookStack(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(BOX, mat(0xffffff, bookTex(1)), 0, 0.04, 0, 0.22, 0.05, 0.16));
  g.add(mesh(BOX, mat(0xffffff, bookTex(6)), 0.02, 0.09, 0.01, 0.2, 0.045, 0.15));
  g.add(mesh(BOX, mat(0xffffff, bookTex(12)), -0.01, 0.14, 0, 0.18, 0.04, 0.14));
  return room.add(g, { name: "book-stack", solid: false, camera: false, keep: true });
}

function makeSack(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(SPH, mat(0xd8c4a4), 0, 0.22, 0, 0.38, 0.42, 0.34));
  g.add(mesh(CYL, mat(0xb08958), 0, 0.4, 0, 0.12, 0.08, 0.12));
  return room.add(g, { name: "sack", solid: true });
}

function makeBarrel(room, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(CYL, mat(0x8a5a38), 0, 0.32, 0, 0.42, 0.64, 0.42));
  g.add(mesh(CYL, mat(WOOD_DARK), 0, 0.18, 0, 0.44, 0.04, 0.44));
  g.add(mesh(CYL, mat(WOOD_DARK), 0, 0.46, 0, 0.44, 0.04, 0.44));
  return room.add(g, { name: "barrel", solid: true });
}

function dressHomeDensity(room, layout) {
  const left = wallX(room, -1);
  const right = wallX(room, 1);
  const back = wallZ(room, -1);
  const front = wallZ(room, 1);
  const bedRight = layout.bedSide === "right";
  const freeX = bedRight ? left : right;
  const bedX = bedRight ? right - 0.55 : left + 0.55;
  if (layout.bed !== false) {
    makeChest(room, bedX, back + 2.35, 0);
    makeBookStack(room, bedX + (bedRight ? -0.7 : 0.7), back + 2.15);
  }
  makeWardrobe(room, freeX, front - 0.95, bedRight ? Math.PI / 2 : -Math.PI / 2);
  makeDresser(room, bedRight ? right : left, 0.15, bedRight ? -Math.PI / 2 : Math.PI / 2);
  makeArmchair(room, freeX + (bedRight ? 0.55 : -0.55), 1.55, bedRight ? Math.PI / 2 : -Math.PI / 2);
  makeSideTable(room, freeX + (bedRight ? 0.7 : -0.7), 0.85);
  makeCoatStand(room, bedRight ? -1.35 : 1.35, front - 0.55);
  makePlant(room, bedRight ? right - 0.15 : left + 0.15, front - 0.5, false);
  makePainting(room, 0, 2.35, back + 0.05, 0, layout.paint || 0xc46a4a);
}

function dressLivedIn(room) {
  const m = room.m;
  makePainting(room, 0, 2.15, wallZ(room, -1) + 0.05, 0, 0x6a4330);
  makeShelf(room, wallX(room, 1) - 0.06, 1.55, 0.55, -Math.PI / 2, 0.9);
  if (m.innerHalfW > 2.2) makePlant(room, wallX(room, -1) + 0.18, wallZ(room, 1) - 0.42, false);
}

function dressThemeSignature(room) {
  const theme = room.theme.id;
  const left = wallX(room, -1);
  const right = wallX(room, 1);
  const back = wallZ(room, -1);
  const front = wallZ(room, 1);
  if (theme === "harbor-fisher") {
    makeCrate(room, right - 0.15, back + 0.4, 0.5);
    makeBarrel(room, left + 0.2, front - 0.7);
    makeSack(room, right - 0.2, 1.15);
    room.add(mesh(CYL, mat(0x8a7048), left + 0.2, 0.08, 1.2, 0.7, 0.08, 0.7), { name: "rope-coil", solid: false, camera: false, keep: true });
    const net = mesh(BOX, mat(0xffffff, clothTex("#6a8a78")), left + 0.08, 1.35, -0.2, 0.04, 0.9, 0.7);
    room.add(net, { name: "net", solid: false, camera: false, keep: true });
    makePainting(room, 0, 2.2, back + 0.05, 0, 0x3d5a6a);
  } else if (theme === "orchard-keeper") {
    makeBasket(room, right - 0.2, 1.15);
    makeBasket(room, right - 0.2, 0.7);
    makeBasket(room, left + 0.2, front - 0.7);
    makePlant(room, left + 0.15, 1.2, true);
    makeShelf(room, 0, 1.55, back + 0.08, 0, 1.2);
  } else if (theme === "mill-wright") {
    makeCrate(room, left + 0.2, front - 0.55, 0.55);
    makeCrate(room, left + 0.2, front - 1.15, 0.48);
    makeCrate(room, right - 0.2, back + 0.4, 0.5);
    makeSack(room, right - 0.2, 1.15);
    makeSack(room, right - 0.55, 1.15);
    makeBarrel(room, left + 0.2, 0.2);
  } else if (theme === "chapel-guest") {
    makeBench(room, right - 0.7, 1.15, -Math.PI / 2);
    makeBench(room, left + 0.7, 1.15, Math.PI / 2);
    const candle = mesh(CYL, glowMat(0xffe2b0, 0.9), left + 0.25, 0.85, back + 0.4, 0.06, 0.22, 0.06);
    const candleB = mesh(CYL, glowMat(0xffe2b0, 0.9), right - 0.25, 0.85, back + 0.4, 0.06, 0.22, 0.06);
    room.add(candle, { name: "candle", solid: false, camera: false, keep: true });
    room.add(candleB, { name: "candle", solid: false, camera: false, keep: true });
    const cloth = new THREE.Group();
    cloth.position.set(0, 1.55, back + 0.08);
    const clothMap = clothTex(room.theme.curtain);
    cloth.add(mesh(BOX, mat(0xffffff, clothMap), 0, 0, 0, 0.72, 0.95, 0.03));
    for (let f = 0; f < 4; f++) {
      cloth.add(mesh(BOX, mat(f % 2 ? 0xd8c4b0 : 0xffffff, clothMap), -0.24 + f * 0.16, 0.02, 0.025, 0.08, 0.9, 0.025));
    }
    room.add(cloth, { name: "chapel-cloth", solid: false, camera: false, keep: true });
  } else if (theme === "weaver-loft") {
    room.add(mesh(BOX, mat(0xffffff, clothTex(room.theme.curtain)), right - 0.15, 0.7, 0.2, 0.18, 1.1, 0.7), { name: "cloth-bolt", solid: true });
    room.add(mesh(BOX, mat(0xffffff, clothTex("#c46a4a")), right - 0.15, 0.55, -0.55, 0.18, 0.8, 0.55), { name: "cloth-bolt", solid: true });
    const loom = new THREE.Group();
    loom.position.set(left + 0.15, 0, 0.35);
    room.localBox(loom, 0, 0.7, 0, 0.12, 1.4, 0.9, WOOD);
    room.localBox(loom, 0.35, 0.7, 0, 0.12, 1.4, 0.9, WOOD);
    room.localBox(loom, 0.18, 1.35, 0, 0.55, 0.08, 0.95, WOOD_DARK);
    const warp = mesh(BOX, mat(0xffffff, clothTex(room.theme.curtain)), 0.18, 0.85, 0, 0.04, 0.9, 0.8);
    loom.add(warp);
    room.add(loom, { name: "loom", solid: true });
  } else if (theme === "scholar-nook") {
    makeBookshelf(room, right, 0.9, -Math.PI / 2, true);
    makeBookStack(room, left + 0.35, 1.15);
    makeBookStack(room, left + 0.35, 0.75);
    makeSideTable(room, right - 0.55, 1.45);
  } else if (theme === "baker-hearth") {
    makeBasket(room, left + 0.2, 1.2);
    makeSack(room, right - 0.2, front - 0.7);
    makeSack(room, right - 0.55, front - 0.7);
    room.add(mesh(SPH, mat(0xe2b15a), right - 0.3, 0.2, 1.1, 0.28, 0.14, 0.2), { name: "loaf", solid: false, camera: false, keep: true });
    room.add(mesh(SPH, mat(0xd9a066), right - 0.55, 0.18, 1.05, 0.22, 0.12, 0.16), { name: "loaf", solid: false, camera: false, keep: true });
  } else if (theme === "tinker-shop") {
    makeCrate(room, left + 0.2, 1.15, 0.5);
    makeBarrel(room, right - 0.2, front - 0.7);
    makeStool(room, right - 0.7, 1.15);
    makeShelf(room, 0, 1.55, back + 0.08, 0, 1.3);
    makeCrate(room, left + 0.2, -0.55, 0.42);
  } else if (theme === "gardener-sun") {
    makePlant(room, left + 0.15, 0.2, true);
    makePlant(room, left + 0.15, 1.15, false);
    makePlant(room, right - 0.15, -0.4, true);
    makePlant(room, right - 0.15, 0.55, false);
    makeBasket(room, right - 0.2, 1.2);
    makeBasket(room, left + 0.2, front - 0.7);
  } else if (theme === "mapmaker") {
    makePainting(room, 0, 2.05, back + 0.05, 0, 0x3d5a6a);
    makePainting(room, left + 0.04, 1.7, -0.8, Math.PI / 2, 0x4a6a78);
    makePainting(room, right - 0.04, 1.7, 0.8, -Math.PI / 2, 0x3d5a6a);
    makeDesk(room, right - 0.5, 0.2, -Math.PI / 2);
    makeBookStack(room, left + 0.35, 1.15);
  } else if (theme === "musician") {
    room.add(mesh(BOX, mat(0x4a2e22), right - 0.2, 0.35, 0.9, 0.28, 0.7, 0.9), { name: "instrument-case", solid: true });
    room.add(mesh(BOX, mat(0x6a4330), right - 0.2, 0.28, -0.35, 0.22, 0.55, 0.7), { name: "instrument-case", solid: true });
    makeBench(room, left + 0.7, 1.15, Math.PI / 2);
    makeShelf(room, 0, 1.55, back + 0.08, 0, 1.1);
  } else if (theme === "herbalist") {
    makeShelf(room, left + 0.06, 1.7, 0.2, Math.PI / 2, 1.0);
    makeShelf(room, left + 0.06, 1.35, 0.2, Math.PI / 2, 1.0);
    makeShelf(room, right - 0.06, 1.55, -0.4, -Math.PI / 2, 0.9);
    makePlant(room, right - 0.15, 1.15, true);
    makeBasket(room, right - 0.2, 0.55);
    const herbs = mesh(BOX, mat(0x4f8a52), 0, 2.05, back + 0.1, 0.9, 0.28, 0.08);
    room.add(herbs, { name: "drying-herbs", solid: false, camera: false, keep: true });
  }
}

const HOME_LAYOUTS = {
  house: { bedSide: "right", wideBed: true, desk: true, deskSide: "left", shelf: true, shelfSide: "left", shelfZ: 1.1, lamp: true, plant: true, paint: 0x4a5878 },
  "row-a": { bedSide: "left", kitchen: true, kitchenSide: "right", table: true, tableX: -1.35, plant: true, plantX: 1.6, lamp: true, lampX: -1.7, paint: 0x5d7a58 },
  "row-b": { bed: false, kitchen: true, kitchenSide: "left", crates: true, cabinet: true, cabinetSide: "right", table: true, tableX: 1.35, lamp: true, paint: 0xa05848 },
  "row-c": { bedSide: "right", desk: true, deskSide: "left", shelf: true, shelfSide: "left", hearth: true, hearthSide: "right", plant: true, paint: 0x6a5878 },
  "row-d": { bedSide: "left", wideBed: true, kitchen: true, kitchenSide: "right", table: true, plant: true, lamp: true, paint: 0xc46a3a },
  "row-e": { bedSide: "right", hearth: true, hearthSide: "left", shelf: true, shelfSide: "right", sofa: true, sofaX: -1.25, lamp: true, paint: 0x6a4a38 },
  "row-f": { bedSide: "left", kitchen: false, plant: true, plantX: -1.6, desk: true, deskSide: "right", crates: true, lamp: true, paint: 0x4f7a48 },
  "row-g": { bedSide: "right", table: true, tableX: -1.35, kitchen: true, kitchenSide: "left", plant: true, lamp: true, paint: 0xd4844a },
  "row-h": { bedSide: "left", cabinet: true, cabinetSide: "right", crates: true, shelf: true, shelfSide: "right", lamp: true, paint: 0x4a6a88 },
  "row-i": { bedSide: "right", wideBed: true, sofa: true, sofaX: -1.25, plant: true, lamp: true, lampX: 1.6, paint: 0xa05068 },
  "row-j": { bedSide: "left", desk: true, deskSide: "right", shelf: true, shelfSide: "right", shelfZ: 1.0, lamp: true, plant: true, paint: 0xc4843a },
  birch: { bedSide: "right", shelf: true, shelfSide: "left", desk: true, deskSide: "left", deskZ: 1.15, plant: true, paint: 0x6a7a48 },
  belfry: { bedSide: "left", sofa: true, sofaX: 1.25, table: true, tableX: -1.35, lamp: true, paint: 0x6a4060 },
  cedar: { bedSide: "right", desk: true, deskSide: "left", shelf: true, shelfSide: "left", shelfZ: 1.05, lamp: true, paint: 0x3d5a6a },
  pine: { bedSide: "left", wideBed: true, hearth: true, hearthSide: "right", sofa: true, sofaX: 1.25, lamp: true, paint: 0x3d5a40 },
  mill: { bed: false, kitchen: true, kitchenSide: "right", crates: true, cabinet: true, cabinetSide: "left", table: true, paint: 0x8a7048 },
  orchard: { bedSide: "right", kitchen: true, kitchenSide: "left", crates: true, plant: true, table: true, paint: 0xa04838 },
  rose: { bedSide: "left", wideBed: true, sofa: true, sofaX: 1.25, plant: true, plantX: -1.55, lamp: true, paint: 0xa04868 },
  spruce: { bedSide: "right", desk: true, deskSide: "left", shelf: true, shelfSide: "right", hearth: true, hearthSide: "left", paint: 0x3d4a58 },
};

function furnishInn(room) {
  const m = room.m;
  makeRug(room, 0, 0.15, 3.2, 2.2, true);
  makeCounterBar(room, 0, wallZ(room, -1) + 0.15, 0, Math.min(3.4, m.innerHalfW * 1.4));
  makeGameTable(room, -2.4, 0.35, "chess");
  makeGameTable(room, 2.4, 0.35, "cards");
  makeChair(room, -2.4, 1.4, Math.PI, true);
  makeChair(room, -3.35, 0.35, Math.PI / 2, true);
  makeChair(room, 2.4, 1.4, Math.PI, true);
  makeChair(room, 3.35, 0.35, -Math.PI / 2, true);
  makeSofa(room, -4.15, 0.95, Math.PI / 2);
  makeBookshelf(room, wallX(room, 1) - 0.05, wallZ(room, -1) + 0.7, -Math.PI / 2, false);
  makeFloorLamp(room, wallX(room, 1) - 0.2, -0.9);
  makePlant(room, wallX(room, -1) + 0.2, 1.35, true);
  makeShelf(room, 0, 1.78, wallZ(room, -1) + 0.05, 0, 2.2);
  makeStool(room, -1.15, wallZ(room, -1) + 0.95);
  makeStool(room, 1.15, wallZ(room, -1) + 0.95);
  makeCabinet(room, wallX(room, -1), wallZ(room, -1) + 0.45, Math.PI / 2, 1.5);
  makeBench(room, 4.2, 1.15, -Math.PI / 2);
  makePainting(room, wallX(room, -1) + 0.04, 1.9, -0.4, Math.PI / 2, 0x8a4038);
  makePainting(room, wallX(room, 1) - 0.04, 1.9, 0.5, -Math.PI / 2, 0xc4843a);
  makeTable(room, -4.05, -0.85, 0.85, 0.7, true);
  makeChair(room, -4.05, -0.15, Math.PI, true);
  makeBarrel(room, wallX(room, 1) - 0.15, wallZ(room, 1) - 0.55);
  makeStool(room, 0.55, wallZ(room, -1) + 0.95);
  makeBasket(room, wallX(room, -1) + 0.2, wallZ(room, 1) - 0.5);
}

function furnishBakery(room) {
  makeRug(room, 0, 0.4, 2.6, 1.8);
  makeKitchen(room, 0, wallZ(room, -1) + 0.2, 0, Math.min(3.6, room.m.innerHalfW * 1.5));
  makeCabinet(room, wallX(room, -1), wallZ(room, -1) + 0.4, Math.PI / 2, 1.55);
  makeTable(room, -1.8, 1.15, 0.9, 0.9, true);
  makeChair(room, -1.8, 1.9, Math.PI, true);
  makeChair(room, -2.55, 1.15, Math.PI / 2, true);
  makeStool(room, 1.55, 0.45);
  makeStool(room, 2.25, 0.45);
  makePlant(room, wallX(room, 1) - 0.15, 1.4, true);
  makeShelf(room, wallX(room, 1) - 0.05, 1.7, -0.4, -Math.PI / 2, 1.2);
  makeCabinet(room, wallX(room, 1), wallZ(room, -1) + 0.45, -Math.PI / 2, 1.45);
  makeCrate(room, wallX(room, -1) + 0.2, 1.35, 0.42);
  const loafA = mesh(SPH, mat(0xe2b15a), -0.5, 1.12, wallZ(room, -1) + 0.35, 0.36, 0.18, 0.24);
  const loafB = mesh(SPH, mat(0xd9a066), 0.15, 1.12, wallZ(room, -1) + 0.35, 0.4, 0.18, 0.26);
  room.add(loafA, { name: "loaf", solid: false, camera: false, keep: true });
  room.add(loafB, { name: "loaf", solid: false, camera: false, keep: true });
  room.add(mesh(SPH, mat(0xe2b15a), 0.55, 1.12, wallZ(room, -1) + 0.35, 0.32, 0.16, 0.22), { name: "loaf", solid: false, camera: false, keep: true });
  makeBasket(room, 1.7, 1.25);
  makePainting(room, wallX(room, -1) + 0.04, 1.9, 0.3, Math.PI / 2, 0xc4843a);
  makeShelf(room, 0, 1.85, wallZ(room, -1) + 0.08, 0, 1.6);
  makeSack(room, wallX(room, 1) - 0.2, wallZ(room, 1) - 0.55);
  makeSack(room, wallX(room, 1) - 0.55, wallZ(room, 1) - 0.55);
  makeTable(room, 1.85, 1.2, 0.8, 0.7, true);
  makeChair(room, 1.85, 1.9, Math.PI, true);
  makeBarrel(room, wallX(room, -1) + 0.2, -0.35);
}

function furnishArchive(room) {
  makeRug(room, 0, 0.2, 2.4, 1.8);
  makeBookshelf(room, -2.7, wallZ(room, -1) + 0.22, 0, true);
  makeBookshelf(room, 2.7, wallZ(room, -1) + 0.22, 0, true);
  makeBookshelf(room, wallX(room, -1), 0.85, Math.PI / 2, false);
  makeBookshelf(room, wallX(room, 1), 0.85, -Math.PI / 2, false);
  makeGameTable(room, 0, 0.4, "night");
  makeChair(room, 1.15, 0.4, -Math.PI / 2, true);
  makeFloorLamp(room, wallX(room, -1) + 0.25, -1.2);
  makePlant(room, wallX(room, 1) - 0.2, 1.5, true);
  makeDesk(room, wallX(room, 1) - 0.55, wallZ(room, -1) + 0.55, Math.PI);
  makePainting(room, 0, 2.2, wallZ(room, -1) + 0.05, 0, 0x3d4f6a);
  makeBasket(room, wallX(room, -1) + 0.2, 1.45);
  makeBookStack(room, -1.35, 1.35);
  makeBookStack(room, 1.45, -1.15);
  makeArmchair(room, wallX(room, -1) + 0.55, -1.15, Math.PI / 2);
  makeSideTable(room, wallX(room, -1) + 0.7, -0.45);
  makeCabinet(room, wallX(room, 1), wallZ(room, 1) - 0.7, -Math.PI / 2, 1.35);
}

function furnishStudio(room, shop) {
  makeRug(room, 0.2, 0.3, 2.5, 1.7);
  makeDesk(room, -2.15, wallZ(room, -1) + 0.55, 0);
  makeChair(room, -2.15, wallZ(room, -1) + 1.25, Math.PI, true);
  makeBookshelf(room, wallX(room, -1), 0.05, Math.PI / 2, true);
  makeTable(room, 2.15, 0.95, 0.8, 0.55);
  makeChair(room, 2.15, 1.62, Math.PI);
  makePlant(room, wallX(room, -1) + 0.2, 1.5, true);
  makeFloorLamp(room, wallX(room, 1) - 0.2, -1.0);
  makeGameTable(room, 0, 0.4, shop ? "passport" : "poster");
  const screen = mesh(BOX, mat(0x2a2438), 2.2, 1.32, wallZ(room, -1) + 0.42, 1.4, 0.82, 0.06);
  const glow = mesh(BOX, glowMat(shop ? 0x7ec8e8 : 0xff8f7a, 0.7), 2.2, 1.32, wallZ(room, -1) + 0.46, 1.18, 0.64, 0.03);
  room.add(screen, { name: "screen", solid: false, camera: true, keep: true });
  room.add(glow, { name: "screen-glow", solid: false, camera: false, keep: true });
  if (shop) {
    for (let i = 0; i < 8; i++) {
      const tile = mesh(BOX, mat([0xff8fb0, 0x7ec8e8, 0xf0c36a, 0x8ed0a0][i % 4]), -1.4 + (i % 4) * 0.55, 1.85 + Math.floor(i / 4) * 0.55, wallZ(room, -1) + 0.08, 0.38, 0.38, 0.05);
      room.add(tile, { name: "icon-tile", solid: false, camera: false, keep: true });
    }
  } else {
    makePainting(room, wallX(room, 1) - 0.04, 1.9, -0.3, -Math.PI / 2, 0xd46a58);
    makeBookshelf(room, wallX(room, 1), -0.9, -Math.PI / 2, false);
  }
  makeCabinet(room, wallX(room, 1), wallZ(room, 1) - 0.75, -Math.PI / 2, 1.25);
  makePlant(room, wallX(room, 1) - 0.2, 1.35, true);
  makeBookStack(room, -1.55, 1.35);
  makeSideTable(room, 1.55, -1.15);
}

function furnishHall(room) {
  const m = room.m;
  makeRug(room, 0, 0.4, 4.2, 3.0);
  makeDesk(room, -3.4, 1.0, 0);
  makeDesk(room, 3.4, 1.0, 0);
  makeChair(room, -3.4, 1.85, Math.PI, true);
  makeChair(room, 3.4, 1.85, Math.PI, true);
  makeBookshelf(room, -m.innerHalfW + 0.4, wallZ(room, -1) + 0.4, 0, true);
  makeBookshelf(room, m.innerHalfW - 0.4, wallZ(room, -1) + 0.4, 0, true);
  makeSofa(room, -2.4, 2.35, Math.PI);
  makeTable(room, -2.4, 1.45, 1.1, 0.6);
  makePlant(room, -m.innerHalfW + 0.5, 2.1, true);
  makePlant(room, m.innerHalfW - 0.5, 2.1, true);
  makeFloorLamp(room, -1.7, -1.2);
  makeFloorLamp(room, 1.7, -1.2);
  makeBench(room, -4.4, -0.2, Math.PI / 2);
  makeBench(room, 4.4, -0.2, -Math.PI / 2);
  makePainting(room, 0, 2.4, wallZ(room, -1) + 0.06, 0, 0x3d6278);
  makePainting(room, -3.2, 2.3, wallZ(room, -1) + 0.06, 0, 0x8d3d4a);
  makePainting(room, 3.2, 2.3, wallZ(room, -1) + 0.06, 0, 0x3d6278);
  makeSofa(room, 2.6, 2.35, Math.PI);
  makeBookshelf(room, wallX(room, -1), 0.4, Math.PI / 2, true);
  makeBookshelf(room, wallX(room, 1), 0.4, -Math.PI / 2, true);
  makeTable(room, 2.6, 1.45, 1.1, 0.6);
  makeArmchair(room, -4.3, 1.55, Math.PI / 2);
  makeArmchair(room, 4.3, 1.55, -Math.PI / 2);
  makeCoatStand(room, -1.45, wallZ(room, 1) - 0.55);
  makeCoatStand(room, 1.45, wallZ(room, 1) - 0.55);
}

function furnishHangar(room) {
  makeRug(room, 0, 0.1, 2.2, 1.6);
  makeTable(room, -1.7, -0.55, 1.5, 0.8);
  makeStool(room, -1.7, 0.45);
  makeCabinet(room, wallX(room, -1), wallZ(room, -1) + 0.45, Math.PI / 2, 1.2);
  makeBookshelf(room, wallX(room, 1), wallZ(room, -1) + 0.5, -Math.PI / 2, false);
  makeBench(room, 1.7, 1.15, 0);
  makeFloorLamp(room, wallX(room, 1) - 0.2, 1.0);
  makeCabinet(room, wallX(room, 1) - 0.1, 1.35, -Math.PI / 2, 0.9);
  makeCrate(room, wallX(room, -1) + 0.15, 1.4, 0.62);
  makeCrate(room, wallX(room, 1) - 0.15, -1.3, 0.55);
  makeShelf(room, 0, 1.7, wallZ(room, -1) + 0.08, 0, 1.8);
  makeCrate(room, wallX(room, -1) + 0.15, -0.4, 0.5);
  makeStool(room, 1.7, -0.9);
  makePainting(room, wallX(room, 1) - 0.04, 1.85, 0.2, -Math.PI / 2, 0x5a5348);
  makePlant(room, wallX(room, -1) + 0.2, 0.6, false);
  makeBarrel(room, wallX(room, 1) - 0.2, wallZ(room, 1) - 0.55);
  makeSack(room, wallX(room, -1) + 0.2, wallZ(room, 1) - 0.55);
  makeCabinet(room, wallX(room, -1), 0.85, Math.PI / 2, 1.35);
  makeBookStack(room, -1.15, -1.15);
}

function furnishGenerated(room) {
  const theme = room.theme.id;
  const flip = room.rng() > 0.5;
  const side = flip ? "right" : "left";
  const other = flip ? "left" : "right";
  const layouts = {
    "harbor-fisher": { bedSide: side, kitchen: true, kitchenSide: other, crates: true, table: true, lamp: true, paint: 0x3d5a6a },
    "orchard-keeper": { bedSide: other, kitchen: true, kitchenSide: side, crates: true, plant: true, table: true, paint: 0x8a4030 },
    "mill-wright": { bed: false, kitchen: true, kitchenSide: side, crates: true, cabinet: true, cabinetSide: other, table: true, lamp: true },
    "chapel-guest": { bedSide: side, desk: true, deskSide: other, shelf: true, shelfSide: other, plant: true, paint: 0x5a4a70 },
    "weaver-loft": { bedSide: other, sofa: true, sofaX: flip ? -1.25 : 1.25, cabinet: true, cabinetSide: side, lamp: true, paint: 0x8a4060 },
    "scholar-nook": { bedSide: side, desk: true, deskSide: other, shelf: true, shelfSide: other, lamp: true, paint: 0x3d4f6a },
    "baker-hearth": { bedSide: other, kitchen: true, kitchenSide: side, hearth: true, hearthSide: other, table: true, paint: 0xc4843a },
    "tinker-shop": { bed: false, desk: true, deskSide: side, crates: true, cabinet: true, cabinetSide: other, lamp: true },
    "gardener-sun": { bedSide: side, plant: true, plantX: flip ? 1.5 : -1.5, desk: true, deskSide: other, crates: true, paint: 0x4f7a48 },
    mapmaker: { bedSide: other, desk: true, deskSide: side, shelf: true, shelfSide: side, shelfZ: 1.0, lamp: true, paint: 0x3d5a6a },
    musician: { bedSide: side, sofa: true, sofaX: flip ? 1.25 : -1.25, table: true, tableX: flip ? -1.35 : 1.35, lamp: true, paint: 0x6a4060 },
    herbalist: { bedSide: other, kitchen: true, kitchenSide: side, plant: true, shelf: true, shelfSide: other, paint: 0x4a6a40 },
  };
  furnishHome(room, layouts[theme] || layouts["scholar-nook"]);
  dressThemeSignature(room);
  if (room.options.islandName) {
    makePainting(room, 0, 2.05, wallZ(room, -1) + 0.05, 0, 0x6a4330);
  }
}

function dressGeneratedPublicShift(room) {
  const spec = room.spec;
  const side = room.rng() > 0.5 ? 1 : -1;
  makePlant(room, side * (room.m.innerHalfW - 0.35), wallZ(room, 1) - 0.45, room.rng() > 0.4);
  makeShelf(room, side * (room.m.innerHalfW - 0.08), 1.9, -0.6, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0.9);
  if (spec.kind === "inn" || spec.games) {
    makeBench(room, side * 1.6, wallZ(room, 1) - 0.7, Math.PI);
    makeCrate(room, -side * (room.m.innerHalfW - 0.4), wallZ(room, -1) + 0.55, 0.42);
  } else if (spec.kind === "bakery") {
    makeCrate(room, side * (room.m.innerHalfW - 0.4), 0.2, 0.46);
    makeStool(room, -side * 1.2, 1.35);
  } else if (spec.kind === "archive") {
    makeCabinet(room, -side * (room.m.innerHalfW - 0.2), wallZ(room, 1) - 0.7, side > 0 ? Math.PI / 2 : -Math.PI / 2, 1.2);
  } else if (spec.hall) {
    makeCrate(room, side * 5.2, wallZ(room, -1) + 1.3, 0.5);
  } else if (spec.kind === "hangar") {
    makeCrate(room, side * 1.8, 1.55, 0.5);
    makeStool(room, -side * 1.5, -0.9);
  } else {
    makeCabinet(room, side * (room.m.innerHalfW - 0.15), wallZ(room, 1) - 0.85, side > 0 ? -Math.PI / 2 : Math.PI / 2, 1.15);
  }
}

function furnishByKind(room, generated) {
  const spec = room.spec;
  if (generated) {
    if (spec.kind === "inn" || spec.games) furnishInn(room);
    else if (spec.kind === "bakery") furnishBakery(room);
    else if (spec.kind === "archive") furnishArchive(room);
    else if (spec.kind === "studio" || spec.kind === "shop") furnishStudio(room, spec.kind === "shop" || spec.id === "glyphs");
    else if (spec.hall || spec.kind === "hall") furnishHall(room);
    else if (spec.kind === "hangar") furnishHangar(room);
    else furnishGenerated(room);
    dressLivedIn(room);
    if (spec.kind !== "home" && spec.id) {
      dressGeneratedPublicShift(room);
    }
    return;
  }
  if (spec.kind === "inn" || spec.games) furnishInn(room);
  else if (spec.kind === "bakery") furnishBakery(room);
  else if (spec.kind === "archive") furnishArchive(room);
  else if (spec.id === "studio" || spec.id === "atelier") furnishStudio(room, false);
  else if (spec.id === "glyphs" || spec.kind === "shop") furnishStudio(room, true);
  else if (spec.hall || spec.kind === "hall") furnishHall(room);
  else if (spec.kind === "hangar") furnishHangar(room);
  else furnishHome(room, HOME_LAYOUTS[spec.id] || HOME_LAYOUTS.house);
  dressLivedIn(room);
}

function collectResult(room, parent) {
  const collisions = room.pieces.filter((p) => p.solid).map((p) => ({
    minX: p.minX, maxX: p.maxX, minZ: p.minZ, maxZ: p.maxZ, minY: p.minY, maxY: p.maxY,
    name: p.name, solid: true,
  }));
  const boxes = room.pieces.map((p) => ({ ...p }));
  const cameraBoxes = boxes.filter((p) => p.camera);
  if (parent && room.group.parent !== parent) parent.add(room.group);
  return {
    group: room.group,
    roomId: room.spec.id,
    name: room.spec.name,
    theme: room.theme,
    generated: !!room.options.generated,
    islandName: room.options.islandName || null,
    metrics: room.m,
    clearZones: room.clear,
    boxes,
    cameraBoxes,
    collisions,
    lights: room.lights,
    skipped: room.skipped,
    interact: interactSpots(room.spec),
  };
}

function normalizeSpec(spec) {
  const found = BUILDINGS.find((b) => b.id === spec.id);
  return { ...(found || {}), ...spec };
}

export function furnishHouse(parent, spec, options = {}) {
  const full = normalizeSpec(spec || {});
  if (full.castle || full.kind === "keep") {
    return {
      group: null, roomId: full.id, skippedKeep: true, boxes: [], cameraBoxes: [], collisions: [],
      clearZones: clearZonesFor(full), metrics: roomMetrics(full), lights: [],
    };
  }
  const room = new Room(full, themeForMain(full), { ...options, generated: false });
  dressShell(room);
  furnishByKind(room, false);
  return collectResult(room, parent);
}

export function furnishGeneratedHouse(parent, spec, options = {}) {
  const full = normalizeSpec(spec || {});
  if (full.castle || full.kind === "keep") {
    return furnishHouse(parent, full, options);
  }
  const theme = themeForGenerated(full, options);
  const room = new Room(full, theme, { ...options, generated: true });
  dressShell(room);
  furnishByKind(room, true);
  return collectResult(room, parent);
}

export function furnishInterior(parent, spec, options = {}) {
  if (options.generated || options.island === "generated") return furnishGeneratedHouse(parent, spec, options);
  return furnishHouse(parent, spec, options);
}

export function listMainRooms() {
  return BUILDINGS.filter((b) => !b.castle).map((spec) => ({
    id: spec.id,
    name: spec.name,
    kind: spec.kind,
    theme: themeForMain(spec).id,
    metrics: roomMetrics(spec),
    clearZones: clearZonesFor(spec),
    interact: interactSpots(spec),
  }));
}

export function toWorldBoxes(boxes, spec, groundY = 0) {
  const ox = spec.x || 0;
  const oz = spec.z || 0;
  const yaw = spec.yaw || 0;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return boxes.map((b) => {
    const corners = [
      [b.minX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.minZ], [b.maxX, b.maxZ],
    ].map(([lx, lz]) => ({
      x: ox + lx * c + lz * s,
      z: oz - lx * s + lz * c,
    }));
    return {
      ...b,
      minX: Math.min(...corners.map((p) => p.x)),
      maxX: Math.max(...corners.map((p) => p.x)),
      minZ: Math.min(...corners.map((p) => p.z)),
      maxZ: Math.max(...corners.map((p) => p.z)),
      minY: b.minY + groundY,
      maxY: b.maxY + groundY,
    };
  });
}

export const HOUSE_INTERIOR_THEMES = {
  main: MAIN_THEMES,
  generated: GENERATED_THEMES,
};

export { UNIT, BUILDINGS, PLAYER_R, INNER_INSET };
