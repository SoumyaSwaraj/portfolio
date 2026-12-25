// Swaraj's town: buildings, streets, statue, hoardings and everything the
// player can bump into. Drawing is one shared material; collision is boxes.
import * as THREE from "three";
import { TENETS } from "./content.js";
import { ROADS, BUILDINGS, GUILD_PLOT, nearestStreet, streetGraph } from "./streets.js";
import { L, loadMaterials, pbr, surfaceMaterial } from "./engine/materials.js";
import { Shape, budget } from "./engine/shape.js";
import { townSigns } from "./engine/signs.js";
import { U, env } from "./engine/env.js";
import { heightAt } from "./engine/world-map.js";
import { buildHouse, sign, PORTICO, IRON, OAK, OAK_DARK } from "./engine/architecture.js";
import { buildPaving, buildFurniture, furnishStreets } from "./engine/streetscape.js";
import { bakeLampMap, createLampPool } from "./engine/lamps.js";
import { createShells, createStreamer } from "./stream.js";
import { buildKeep, buildKeepRooms, keepColliders, KEEP_LANDING, KEEP_STAIR, KEEP_UPPER } from "./keep.js";
import { furnishHouse, furnishKeep, houseWalls, prepareInteriors, toWorldBoxes, INNER_INSET } from "./modules/house-interiors.js";

export { BUILDINGS, ROADS, KEEP_UPPER, houseWalls };
const WALL = 0.42;
// Metres from the player inside which a building is drawn in full.
const NEAR = { low: 20, medium: 32, high: 50, ultra: 80 };
let evergrowLogo = null, justEditLogo = null;

export const NPC_ROUTES = [
  [[16.4, 0], [16.4, -12.5], [56, -12.5], [56, 0]],
  [[-56, 0], [-56, -12.5], [-16.4, -12.5], [-16.4, 0]],
  [[-56, 34], [56, 34], [56, 55.5], [-56, 55.5]],
];

function wallBox(walls, x, z, w, d, y0, y1, extra) {
  walls.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y0, maxY: y1, ...extra });
}

function registerEnterable(spec, walls, doors, spots) {
  const { x, z } = spec, halfD = spec.d / 2, front = z + halfD, y = spec.castle ? 0 : heightAt(x, z);
  if (spec.games) spots.push({ kind: "chess", x: x - 2.4, z: z + 0.35, name: "Chess table" }, { kind: "cards", x: x + 2.4, z: z + 0.35, name: "Card table" });
  const extra = {
    bakery: { kind: "draughts", z: front + 2.4, name: "Café draughts" }, "row-b": { kind: "four", z: front + 2.2, name: "Market four-in-a-row" },
    archive: { kind: "night", z: z + 0.4, name: "The Night the Server Fell" }, studio: { kind: "poster", z: z + 0.4, name: "Town poster" }, glyphs: { kind: "passport", z: z + 0.4, name: "Town passport" },
  }[spec.id];
  if (extra) spots.push({ x, ...extra });
  doors.push({
    id: spec.id, name: spec.name, x, z: front + 1.7, board: spec.board || null, boardZ: z - halfD + INNER_INSET + 0.45, mission: spec.mission || null,
    insideX: x, insideZ: spec.castle ? front - 2.4 : z - 0.35, hall: !!spec.hall,
  });
  if (!spec.castle) {
    toWorldBoxes(houseWalls(spec), spec, y).forEach(box => walls.push({ ...box, houseId: spec.id }));
    if (spec.hall) for (const c of PORTICO.columns) wallBox(walls, x + c, front + PORTICO.z, 1.0, 1.0, 0, 5.8);
    return;
  }
  const gap = 2.5, side = (spec.w - gap) / 2;
  wallBox(walls, x, front, gap, 0.54, 2.88, spec.h);
  for (const a of [-8.55, 8.55]) for (const b of [-8.55, 8.55]) wallBox(walls, x + a, z + b, 2.74, 2.74, 0, 11.8);
  wallBox(walls, x, z - halfD, spec.w, WALL, 0, spec.h);
  for (const c of [-1, 1]) { wallBox(walls, x + c * spec.w / 2, z, WALL, spec.d, 0, spec.h); wallBox(walls, x + c * (gap + side) / 2, front, side, WALL, 0, spec.h); }
}

/** Notice board, and in the hall the town's tenets, hung on the rear wall. */
function wallDressing(spec, signs) {
  if (!spec.board || !signs) return null;
  const S = new Shape(), z = -spec.d / 2 + INNER_INSET + 0.08;
  const framed = (rect, x, y, w, h) => { S.use(L.oak, OAK_DARK, { ground: 0 }).box(x, y, z, w + 0.14, h + 0.14, 0.06, { bevel: 0.012 }); sign(S, rect, x, y, z + 0.034, w, h, 0.3); };
  framed(signs.rect(spec.name, "notice"), 0, 1.72, 1.9, 1.32);
  if (spec.hall) TENETS.forEach((t, i) => framed(signs.rect(`${t.title}|${t.text}`, "plaque"), (i % 2 ? 1 : -1) * (2.35 + Math.floor(i / 2) * 2.16), 1.8, 1.96, 0.934));
  return new THREE.Mesh(S.geometry(), surfaceMaterial("indoor"));
}

const surfaced = (geometry, kind) => { const m = new THREE.Mesh(geometry, surfaceMaterial(kind)); m.receiveShadow = true; m.castShadow = kind !== "indoor" && kind !== "ground"; return m; };

function posterTexture(draw) {
  const c = Object.assign(document.createElement("canvas"), { width: 768, height: 420 });
  draw(c.getContext("2d"), 768, 420);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

function paintEvergrow(g, w, h, reverse = false) {
  const sky = g.createLinearGradient(0, 0, w, h);
  sky.addColorStop(0, reverse ? "#081e20" : "#171724");
  sky.addColorStop(1, reverse ? "#17383a" : "#050508");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(215,177,92,.3)";
  g.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.ellipse(reverse ? 740 : 675, reverse ? 435 : 15, 248 + i * 13, 62 + i * 12, -0.4, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = "#c6a05e";
  g.strokeRect(15, 15, w - 30, h - 30);
  const scale = Math.min(w * 0.84 / evergrowLogo.width, h * 0.4 / evergrowLogo.height);
  const width = evergrowLogo.width * scale, height = evergrowLogo.height * scale;
  g.drawImage(evergrowLogo, (w - width) / 2, 62, width, height);
  g.textAlign = "center";
  g.fillStyle = "#fcf4df";
  g.font = "bold 43px Georgia, serif";
  g.fillText(reverse ? "Write for AI search." : "The AI Content OS", w / 2, 288);
  g.fillStyle = "#e2bb71";
  g.font = "600 31px Segoe UI, sans-serif";
  g.fillText("withevergrow.com", w / 2, 358);
}

function paintJustEdit(g, w, h, reverse = false) {
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, reverse ? "#fff5e4" : "#141427");
  bg.addColorStop(1, reverse ? "#ffbda4" : "#571734");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const x = reverse ? 54 : 480;
  const label = reverse ? 324 : 55;
  g.fillStyle = reverse ? "#de5f4b" : "#ff936b";
  g.beginPath();
  g.arc(x + (reverse ? 67 : 173), 164, 197, 0, Math.PI * 2);
  g.fill();
  g.drawImage(justEditLogo, x, 85, 245, 245);
  g.fillStyle = reverse ? "#1f1025" : "#fff4ea";
  g.font = "800 93px Segoe UI, sans-serif";
  g.fillText("JustEdit", label, 160);
  g.font = "600 36px Segoe UI, sans-serif";
  g.fillText(reverse ? "No watermarks." : "Photo, design & PDF", label + 4, 227);
  g.fillStyle = reverse ? "#231733" : "#fff2dc";
  g.beginPath();
  g.roundRect(label + 4, 272, 224, 66, 33);
  g.fill();
  g.fillStyle = reverse ? "#ffeadb" : "#231733";
  g.font = "700 34px Segoe UI, sans-serif";
  g.fillText("justedit.io", label + 35, 316);
}

function paintWithicons(g, w, h, reverse = false) {
  g.fillStyle = reverse ? "#193535" : "#142433";
  g.fillRect(0, 0, w, h);
  const colors = ["#7ec8e8", "#f0c36a", "#ff8fb0", "#8ed0a0"];
  for (let i = 0; i < 8; i++) {
    g.fillStyle = colors[i % 4];
    const x = 72 + (i % 4) * 52, y = 155 + Math.floor(i / 4) * 54;
    g.beginPath();
    if (i % 3 === 0) g.arc(x, y, 20, 0, Math.PI * 2);
    else if (i % 3 === 1) g.roundRect(x - 19, y - 19, 38, 38, 8);
    else { g.moveTo(x, y - 23); g.lineTo(x + 23, y + 16); g.lineTo(x - 23, y + 16); }
    g.fill();
  }
  g.fillStyle = "#f4efe4";
  g.font = "700 88px Georgia, serif";
  g.fillText("withicons", 280, 188);
  g.fillStyle = "#c9e7f6";
  g.font = "600 34px Segoe UI, sans-serif";
  g.fillText(reverse ? "Live icons. Free to use." : "1,200 icons · 34 styles", 282, 248);
  g.fillText("withicons.com", 282, 311);
}

/** Painted boards on braced oak posts, lit from above by two shaded lamps. */
function placeBillboards(scene, walls, props, lamps) {
  const lit = [];
  const place = (x, z, yaw, w, h, y, draw) => {
    const group = new THREE.Group(), faces = [false, true].map(reverse => {
      const material = new THREE.MeshStandardMaterial({ map: posterTexture((g, a, b) => draw(g, a, b, reverse)), roughness: 0.62, emissive: 0xffe0b4, emissiveIntensity: 0 });
      material.emissiveMap = material.map;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
      m.position.set(0, y, reverse ? -0.075 : 0.075); m.rotation.y = reverse ? Math.PI : 0; m.receiveShadow = true;
      group.add(m); lit.push(m);
      return m;
    });
    group.position.set(x, 0, z); group.rotation.y = yaw;
    faces[0].userData.reverse = faces[1];
    scene.add(group);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    props.push({ x, z, yaw, far: true, draw(S) {
      S.use(L.oak, OAK, { ground: 0.6, dirt: 0.2 });
      for (const k of [-1, 1]) {
        S.box(k * w * 0.38, (y + h / 2 + 0.15) / 2, 0, 0.17, y + h / 2 + 0.15, 0.11, { skip: "y", bevel: 0.015 });
        for (const f of [-1, 1]) S.rod(k * w * 0.38, 0, f * 0.95, k * w * 0.38, y - h / 2 + 0.2, f * 0.05, 0.045, 5);
      }
      S.box(0, y, 0, w, h, 0.12);
      for (const k of [-1, 1]) { S.box(0, y + k * (h / 2 + 0.05), 0, w + 0.2, 0.12, 0.2, { bevel: 0.02 }); S.box(k * (w / 2 + 0.05), y, 0, 0.12, h, 0.2, { bevel: 0.02 }); }
      S.use(L.slate, 0xffffff, { ground: 0, dirt: 0.2 });
      for (const f of [1, -1]) { S.push(0, y + h / 2 + 0.12, 0, f > 0 ? 0 : Math.PI).quad([-w / 2 - 0.2, 0, 0.3], [w / 2 + 0.2, 0, 0.3], [w / 2 + 0.2, 0.22, 0], [-w / 2 - 0.2, 0.22, 0]).quad([-w / 2 - 0.2, 0.2, 0], [w / 2 + 0.2, 0.2, 0], [w / 2 + 0.2, -0.02, 0.3], [-w / 2 - 0.2, -0.02, 0.3]).pop(); }
      for (const f of [-1, 1]) for (const k of [-0.25, 0.25]) {
        S.use(L.metal, IRON, { ground: 0 }).rod(k * w, y + h / 2 + 0.1, f * 0.1, k * w, y + h / 2 + 0.42, f * 0.55, 0.018, 5).rod(k * w, y + h / 2 + 0.42, f * 0.55, k * w, y + h / 2 + 0.3, f * 0.72, 0.018, 5);
        S.drum(k * w, y + h / 2 + 0.16, f * 0.76, 0.15, 0.03, 0.15, 10, { top: false }).use(L.lamp, 0xffffff, { ground: 0 }).drum(k * w, y + h / 2 + 0.13, f * 0.76, 0.05, 0.05, 0.05, 8, { bottom: true });
      }
    } });
    lamps.push({ x: x + s * 1.4, y: y - h / 2, z: z + c * 1.4, power: 0.6 });
    for (const k of [-1, 1]) wallBox(walls, x + k * w * 0.38 * c, z - k * w * 0.38 * s, 0.26, 0.26, 0, y - h / 2);
    return faces[0];
  };
  const evergrow = place(-11.5, 8.5, 0.35, 7.4, 3.5, 4.6, paintEvergrow);
  const justedit = place(14.5, 9, -0.4, 6.6, 3.4, 4.2, paintJustEdit);
  evergrow.userData.officialLogo = justedit.userData.officialLogo = true;
  const withicons = place(-12.2, 20, 0.15, 5.8, 3, 3.8, paintWithicons);
  return { evergrow, justedit, withicons, lit };
}

const BUST_NATIVE_HEIGHT = 0.36243, BUST_HEIGHT = 1.92, PEDESTAL_TOP = 1.66;

/** Snap vertices to a grid and drop what collapses: a stand-in for a dense scan seen from afar. */
function clustered(geometry, cells) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox, step = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) / cells, pos = geometry.attributes.position, cell = new Map(), to = new Uint32Array(pos.count), out = [];
  for (let i = 0; i < pos.count; i++) {
    const key = (Math.floor((pos.getX(i) - min.x) / step) * 1024 + Math.floor((pos.getY(i) - min.y) / step)) * 1024 + Math.floor((pos.getZ(i) - min.z) / step);
    if (!cell.has(key)) cell.set(key, i);
    to[i] = cell.get(key);
  }
  const ix = geometry.index, n = ix ? ix.count : pos.count;
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => to[ix ? ix.getX(i + k) : i + k]);
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  for (const name in geometry.attributes) g.setAttribute(name, geometry.attributes[name]);
  g.setIndex(out);
  return g;
}

/** Portrait bust on a stepped limestone pedestal at the centre of the square. */
async function buildStatue(scene, walls, gltfLoader, signs) {
  const group = new THREE.Group(), S = new Shape(), stone = (dirt, tint = 0xcfc4ae) => S.use(L.limestone, tint, { dirt, ground: 0.6 });
  stone(0.35).box(0, 0.12, 0, 2.5, 0.2, 2.2, { bevel: 0.03, skip: "y" }).box(0, 0.3, 0, 2.05, 0.18, 1.72, { bevel: 0.03, skip: "y" });
  stone(0.2).box(0, 0.47, 0, 1.7, 0.18, 1.38, { bevel: 0.05, skip: "y" }).box(0, 0.98, 0, 1.4, 0.88, 1.1, { bevel: 0.03, skip: "yY" });
  stone(0.4).box(0, 1.46, 0, 1.62, 0.12, 1.3, { bevel: 0.04 }).box(0, 1.58, 0, 1.86, 0.16, 1.44, { bevel: 0.04 });
  S.use(L.brass, 0x8a6a3c, { ground: 0, dirt: 0.3 }).box(0, 0.98, 0.565, 1.02, 0.34, 0.03, { bevel: 0.01 });
  sign(S, signs.rect("Soumya Swaraj", "carved"), 0, 0.98, 0.583, 0.94, 0.16, 0.4);
  const pedestal = surfaced(S.geometry());
  group.add(pedestal);
  const gltf = await gltfLoader.loadAsync("assets/models/statue/swaraj-bust.glb"), bust = gltf.scene;
  let draws = 0, faceVerts = 0, vertexColors = false;
  let head = null;
  bust.traverse(obj => {
    if (!obj.isMesh) return;
    head = obj; draws++; faceVerts += obj.geometry.attributes.position.count;
    obj.castShadow = obj.receiveShadow = true;
    vertexColors ||= !!obj.geometry.attributes.color;
    obj.material.vertexColors = !!obj.geometry.attributes.color;
    obj.material.roughness = 0.58; obj.material.metalness = 0;
  });
  bust.scale.setScalar(BUST_HEIGHT / BUST_NATIVE_HEIGHT);
  bust.position.y = PEDESTAL_TOP;
  group.add(bust);
  scene.add(group);
  const near = head.geometry, far = clustered(near, budget.bevels ? 56 : 36);
  wallBox(walls, 0, 0, 2.5, 2.2, 0, PEDESTAL_TOP + BUST_HEIGHT);
  return { x: 0, z: 0, sculpted: draws === 1, faceVerts, draws, vertexColors, height: BUST_HEIGHT, scale: BUST_HEIGHT / BUST_NATIVE_HEIGHT, bust, group,
    update(d, reach) { head.geometry = d < reach ? near : far; } };
}

export function keepGroundHeight(x, z, y = 0) {
  if (Math.abs(x) >= 7.76 || Math.abs(z + 78) >= 7.76) return heightAt(x, z);
  if (x < -5.05 && z <= KEEP_STAIR.zBottom && z >= KEEP_STAIR.zTop) {
    const stairY = THREE.MathUtils.clamp((KEEP_STAIR.zBottom - z) / (KEEP_STAIR.zBottom - KEEP_STAIR.zTop), 0, 1) * KEEP_UPPER;
    return y >= stairY - 0.7 || (stairY < 0.9 && y < 0.9) ? stairY : 0;
  }
  return y >= KEEP_UPPER - 0.85 ? KEEP_UPPER : 0;
}

function makeCameraBlockers() {
  return BUILDINGS.map(b => {
    const y = heightAt(b.x, b.z), roof = b.castle ? 6.2 : b.roof === "flat" ? 1.8 : 3.1, pad = b.castle ? 2.2 : b.roof === "steep" ? 3.15 : b.roof === "flat" ? 1.35 : 1.85;
    return { minX: b.x - b.w / 2 - pad, maxX: b.x + b.w / 2 + pad, minZ: b.z - b.d / 2 - pad, maxZ: b.z + b.d / 2 + pad, minY: y - 0.4, maxY: y + b.h + roof + 0.35 };
  });
}

function streetNetwork() {
  const stops = [["square", 3.7, 3.7], ["north", 0, -16], ["south", 0, 20], ["east", 20, 0], ["west", -20, 0], ["hall", 0, -22], ["gate", 0, -54], ["inn", 28, 34], ["shop", -28, 34],
    ["studio", 36, 8], ["archive", -36, 8], ["air", 54, 36], ["atelier", -28, -16], ["bakery", 28, -16]].map(([id, x, z]) => ({ id, x, z }));
  const { nodes, edges } = streetGraph(stops);
  for (const dest of stops) {
    const stop = nearestStreet(dest), kerb = nodes.find(n => n.x === stop.x && n.z === stop.z);
    edges.push([kerb.id, dest.id]); nodes.push(dest);
  }
  return { nodes, edges };
}

/** Hands for the five civic clocks, driven by the time of day. */
function buildClocks(hall) {
  const at = [], y = hall.h + 3.2 + 3.6, front = hall.d / 2;
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; at.push([Math.sin(a) * 2.23, y, Math.cos(a) * 2.23 - 0.6, a, 0.95]); }
  at.push([0, 7.78, front + PORTICO.z + 0.7, 0, 0.83]);
  const hands = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.42, 0), pbr("iron", { tint: 0x15130f }), at.length * 2), m = new THREE.Object3D();
  hands.position.set(hall.x, 0, hall.z); hands.frustumCulled = true;
  let shown = -1;
  return { mesh: hands, update() {
    const minute = Math.floor(env.hour * 60);
    if (minute === shown) return;
    shown = minute;
    at.forEach(([x, h, z, yaw, r], i) => [[minute / 720, 0.52, 0.09], [minute / 60, 0.78, 0.055]].forEach(([turn, len, w], j) => {
      m.position.set(x + Math.sin(yaw) * (0.02 + j * 0.015), h, z + Math.cos(yaw) * (0.02 + j * 0.015)); m.rotation.set(0, yaw, -(turn % 1) * Math.PI * 2, "YXZ"); m.scale.set(w * r, len * r, 0.012);
      m.updateMatrix(); hands.setMatrixAt(i * 2 + j, m.matrix);
    }));
    hands.instanceMatrix.needsUpdate = true; hands.computeBoundingSphere();
  } };
}

/**
 * Build the whole town. options: {quality, renderer}. Everything is made up
 * front in small slices, so walking through town never builds geometry.
 */
export async function buildTown(scene, textureLoader, gltfLoader, mobile = false, onProgress, { quality = null, renderer = null } = {}) {
  const images = new THREE.ImageLoader(), tier = () => quality?.tier || (mobile ? "low" : "medium");
  let slice = performance.now();
  const breathe = async () => { if (performance.now() - slice > 14) { await new Promise(r => setTimeout(r)); slice = performance.now(); } };
  [evergrowLogo, justEditLogo] = await Promise.all([
    images.loadAsync("assets/brand/evergrow-wordmark.png"), images.loadAsync("portfolio/justedit.png"),
    loadMaterials({ renderer, quality, onProgress: p => onProgress?.(p * 0.5, "Loading streets") }),
  ]);
  Object.assign(budget, { low: { leaves: 0.3, bevels: false, round: 0.6 }, medium: { leaves: 0.55, bevels: true, round: 0.85 } }[tier()] || { leaves: 1, bevels: true, round: 1 });
  const signs = townSigns({ scale: tier() === "low" ? 0.5 : 1 });
  prepareInteriors();
  const walls = [], doors = [], spots = [], indoorCameraBoxes = [], interiorPieces = {}, lamps = [], smoke = [];
  const shells = createShells(surfaceMaterial()), streamer = createStreamer(shells, { near: NEAR[tier()] });
  const pool = { current: createLampPool(scene, quality) };

  let done = 0;
  for (const spec of BUILDINGS) {
    const y = spec.castle ? 0 : heightAt(spec.x, spec.z), group = new THREE.Group(), rooms = [], world = l => ({ ...l, x: l.x + spec.x, y: l.y + y, z: l.z + spec.z });
    group.position.set(spec.x, y, spec.z); group.name = spec.id;
    registerEnterable(spec, walls, doors, spots);
    let built, shell, room;
    if (spec.castle) {
      keepColliders(spec, walls);
      built = buildKeep(spec, { signs: signs.rect }); shell = buildKeep(spec, { lod: 1 });
      const inside = buildKeepRooms(spec, walls);
      room = new THREE.Group(); room.add(surfaced(inside.geometry, "indoor"), furnishKeep(spec, KEEP_UPPER));
      rooms.push(...inside.lamps);
    } else {
      built = buildHouse(spec, { signs: signs.rect });
      await breathe();
      shell = buildHouse(spec, { lod: 1, signs: signs.rect });
      const inside = furnishHouse(null, spec, { extra: wallDressing(spec, signs) });
      interiorPieces[spec.id] = inside.boxes.map(b => b.name);
      toWorldBoxes(inside.collisions, spec, y).forEach(box => walls.push({ ...box, houseId: spec.id }));
      toWorldBoxes(inside.cameraBoxes, spec, y).forEach(box => indoorCameraBoxes.push({ ...box, houseId: spec.id }));
      room = inside.group; rooms.push(...inside.lights);
    }
    const mesh = surfaced(built.geometry);
    group.add(mesh); scene.add(group);
    // Rooms hang beside the building, so they can outlive its detail.
    room.position.set(spec.x, y, spec.z); scene.add(room);
    const inLamps = rooms.map(world), key = `room-${spec.id}`;
    streamer.add({
      x: spec.x, z: spec.z, w: spec.w, d: spec.d, near: spec.castle ? 1.5 : spec.hall ? 1.25 : 1, detail: mesh, room, shell: shells.add(shell.geometry, spec.x, y, spec.z),
      onRoom(on) { on ? pool.current.add(key, inLamps) : pool.current.remove(key); },
    });
    for (const l of built.lamps) lamps.push({ power: 0.5, ...world(l) });
    for (const s of built.smoke || []) smoke.push(world(s));
    onProgress?.(0.5 + ++done / BUILDINGS.length * 0.4, "Raising houses");
    await breathe();
  }
  shells.build(); scene.add(shells.mesh);

  const paving = surfaced(buildPaving().geometry(), "ground");
  paving.name = "paving"; scene.add(paving);
  await breathe();
  const street = furnishStreets(signs.rect);
  walls.push(...street.walls); lamps.push(...street.lamps);
  const billboards = placeBillboards(scene, walls, street.list, lamps);
  const props = buildFurniture(street.list);
  for (const p of props) scene.add(p.mesh);
  await breathe();
  const clocks = buildClocks(BUILDINGS.find(b => b.hall));
  scene.add(clocks.mesh);
  const statue = await buildStatue(scene, walls, gltfLoader, signs);
  signs.flush();

  bakeLampMap(lamps, [...BUILDINGS, GUILD_PLOT]);
  pool.current.add("town", lamps);
  quality?.onChange(() => {
    streamer.near = NEAR[tier()];
    if (pool.current.lights.length !== quality.settings.lights) { const groups = pool.current.groups; pool.current.dispose(); pool.current = createLampPool(scene, quality); for (const [id, list] of groups) pool.current.add(id, list); }
  });
  onProgress?.(1, "Loading streets");

  const propReach = { low: 22, medium: 36, high: 58, ultra: 100 }, eye = new THREE.Vector3();
  const { nodes, edges } = streetNetwork();
  return {
    walls, cameraBlockers: makeCameraBlockers(), indoorCameraBoxes, interiorPieces, doors, spots, labels: [], nodes, edges, roads: ROADS, npcRoutes: NPC_ROUTES,
    statue, billboards, lamps, smoke,
    get lampPool() { return pool.current; },
    /** Per frame: lamps, clocks, clutter range and hoarding light. focus is what the player controls. */
    update(dt, camera, focus) {
      pool.current.update(dt, focus);
      clocks.update();
      camera.getWorldPosition(eye);
      streamer.look(eye);
      const reach = propReach[tier()];
      statue.update(Math.hypot(eye.x, eye.y - 2.6, eye.z), reach * 0.3);
      for (const p of props) p.mesh.visible = Math.hypot(p.x - eye.x, p.z - eye.z, Math.max(0, eye.y - 8)) - p.r < (p.far ? reach * (budget.bevels ? 3.2 : 2.4) : reach);
      const glow = U.uNight.value * 0.55;
      for (const m of billboards.lit) {
        m.material.emissiveIntensity = glow;
        if (m.material.emissiveMap !== m.material.map) m.material.emissiveMap = m.material.map;
      }
    },
    // Ground, sky and rooms are looked after elsewhere; callers may still ask.
    hills: { update() {} }, showInteriors() {}, followSun() {},
    carSpawn: { x: 5.4, z: 14.2, yaw: Math.PI },
    planeSpawn: { x: 77, z: 68, yaw: -Math.PI / 2 },
    bounds: 112, stream: streamer, sampleTerrain: heightAt,
    indoorAt(x, z) { return BUILDINGS.find(b => Math.abs(x - b.x) < b.w / 2 - 0.45 && Math.abs(z - b.z) < b.d / 2 - 0.35) || null; },
    groundHeight: keepGroundHeight,
    keep: { upper: KEEP_UPPER, stair: KEEP_STAIR, landing: KEEP_LANDING },
  };
}

export function resolveCircle(x, z, r, walls, y = 0.9) {
  let px = x;
  let pz = z;
  for (let n = 0; n < 8; n++) {
    for (const w of walls) {
      if (y < w.minY || y > w.maxY) continue;
      const nx = THREE.MathUtils.clamp(px, w.minX, w.maxX);
      const nz = THREE.MathUtils.clamp(pz, w.minZ, w.maxZ);
      const dx = px - nx;
      const dz = pz - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 < 1e-8) {
        const left = px - w.minX;
        const right = w.maxX - px;
        const down = pz - w.minZ;
        const up = w.maxZ - pz;
        const m = Math.min(left, right, down, up);
        if (m === left) px = w.minX - r;
        else if (m === right) px = w.maxX + r;
        else if (m === down) pz = w.minZ - r;
        else pz = w.maxZ + r;
      } else {
        const d = Math.sqrt(d2);
        px = nx + (dx / d) * r;
        pz = nz + (dz / d) * r;
      }
    }
  }
  return { x: px, z: pz };
}

function pointInAabb(point, wall) {
  return point.x > wall.minX && point.x < wall.maxX
    && point.y > wall.minY && point.y < wall.maxY
    && point.z > wall.minZ && point.z < wall.maxZ;
}

function pushOutAabb(point, wall, pad = 0.46) {
  if (!pointInAabb(point, wall)) return point;
  const left = point.x - wall.minX;
  const right = wall.maxX - point.x;
  const down = point.z - wall.minZ;
  const up = wall.maxZ - point.z;
  const nearest = Math.min(left, right, down, up);
  if (nearest === left) point.x = wall.minX - pad;
  else if (nearest === right) point.x = wall.maxX + pad;
  else if (nearest === down) point.z = wall.minZ - pad;
  else point.z = wall.maxZ + pad;
  return point;
}

export function cameraClear(from, to, walls, minDist = 1.15) {
  const dest = to.clone();
  for (let n = 0; n < 3; n++) walls.forEach((wall) => pushOutAabb(dest, wall));
  const dir = new THREE.Vector3().subVectors(dest, from);
  const len = dir.length();
  if (len < 0.001) return dest;
  dir.multiplyScalar(1 / len);
  let best = len;
  for (const wall of walls) {
    if (pointInAabb(from, wall)) {
      const inward = dir.x * ((wall.minX + wall.maxX) * 0.5 - from.x)
        + dir.z * ((wall.minZ + wall.maxZ) * 0.5 - from.z);
      if (inward <= 0) continue;
      best = Math.min(best, 0.001);
      continue;
    }
    const hit = rayAabb(from, dir, best, wall);
    if (hit !== null && hit < best) best = hit;
  }
  const blocked = best < len - 0.001;
  const pulled = blocked ? Math.max(0.28, best - 0.46) : len;
  const dist = blocked ? pulled : Math.max(Math.min(minDist, len), pulled);
  const clear = from.clone().addScaledVector(dir, dist);
  for (let n = 0; n < 3; n++) walls.forEach((wall) => pushOutAabb(clear, wall));
  return clear;
}

function rayAabb(origin, dir, maxDist, w) {
  let tmin = 0;
  let tmax = maxDist;
  const bounds = [
    [origin.x, dir.x, w.minX, w.maxX],
    [origin.y, dir.y, w.minY, w.maxY],
    [origin.z, dir.z, w.minZ, w.maxZ],
  ];
  for (const [o, d, min, max] of bounds) {
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
    } else {
      let t1 = (min - o) / d;
      let t2 = (max - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

export function onRoad(x, z, roads = ROADS, pad = 0.35) {
  return roads.some((road) => Math.abs(x - road.x) <= road.w / 2 + pad && Math.abs(z - road.z) <= road.d / 2 + pad);
}

export function pullToRoad(x, z, roads = ROADS) {
  let best = null;
  let bestD = Infinity;
  roads.forEach((road) => {
    const cx = THREE.MathUtils.clamp(x, road.x - road.w / 2 + 1.2, road.x + road.w / 2 - 1.2);
    const cz = THREE.MathUtils.clamp(z, road.z - road.d / 2 + 1.2, road.z + road.d / 2 - 1.2);
    const d = Math.hypot(cx - x, cz - z);
    if (d < bestD) {
      bestD = d;
      best = { x: cx, z: cz };
    }
  });
  return best || { x, z };
}

export function routeBetween(nodes, edges, fromId, toId) {
  if (fromId === toId) return [nodes.find((n) => n.id === fromId)];
  const adj = new Map(nodes.map((n) => [n.id, []]));
  edges.forEach(([a, b]) => {
    adj.get(a).push(b);
    adj.get(b).push(a);
  });
  const prev = new Map();
  const q = [fromId];
  prev.set(fromId, null);
  while (q.length) {
    const cur = q.shift();
    if (cur === toId) break;
    for (const next of adj.get(cur) || []) {
      if (prev.has(next)) continue;
      prev.set(next, cur);
      q.push(next);
    }
  }
  if (!prev.has(toId)) return [];
  const ids = [];
  for (let cur = toId; cur; cur = prev.get(cur)) ids.push(cur);
  ids.reverse();
  return ids.map((id) => nodes.find((n) => n.id === id));
}
