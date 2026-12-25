import { loadKeepKit } from "./keep.js";
import * as THREE from "three";
import { TENETS } from "./content.js";
import { toon, toonGradient } from "./toon.js";
import { loadKit, place, fitHeight } from "./kit.js";
import { sampleTerrain, buildTerrainMesh } from "./terrain.js";
import { createStreamer } from "./stream.js";
import { packInterior, mergeStatic, instancePlacements } from "./batch.js";
import { furnishHouse, toWorldBoxes } from "./modules/house-interiors.js";

const TOWER_H = {
  "tower-square-base": 1.01,
  "tower-square-mid": 1.01,
  "tower-square-mid-windows": 1.01,
  "tower-square-roof": 2.01,
  "tower-square-top-roof": 1,
};

import { UNIT, BUILDINGS, ROADS, HILL_ROADS, GUILD_PLOT, BIRD_PLOT, nearestStreet, streetGraph } from "./streets.js";
export { BUILDINGS, ROADS };
const WALL = 0.42;
const FACE = 0.5;
export const KEEP_UPPER = 3.25;
const KEEP_STAIR = { minX: -7.15, maxX: -5.15, minZ: -79.05, maxZ: -73.15, zBottom: -73.15, zTop: -79.05 };
const KEEP_LANDING = { minX: -7.76, maxX: -5.05, minZ: -81.35, maxZ: -78.85 };

const TOWN_FILES = [
  "wall", "wall-wood", "wall-window-shutters", "wall-wood-window-shutters", "wall-window-glass",
  "wall-wood-window-glass", "wall-doorway-square", "wall-wood-door", "wall-door", "wall-corner",
  "wall-wood-corner", "wall-window-small", "wall-wood-window-small",
  "roof", "roof-left", "roof-right", "roof-gable", "roof-gable-end", "roof-high-gable",
  "roof-window", "roof-corner", "roof-point",
  "chimney", "lantern", "stall-red", "stall-green", "stall", "fountain-round-detail", "fountain-center",
  "hedge", "hedge-large", "tree", "tree-high", "tree-high-round", "tree-crooked",
  "banner-red", "banner-green", "cart", "fence", "pillar-stone", "stairs-wide-stone", "stairs-stone",
  "overhang", "balcony-wall-fence", "wall-arch",
].map((name) => `assets/models/town/${name}.glb`);

const CASTLE_FILES = [
  "tower-square-base", "tower-square-mid-windows", "tower-square-roof", "flag", "tree-large",
].map((name) => `assets/models/castle/${name}.glb`);

const FURNITURE = [
  "table", "tableRound", "tableCoffee", "chair", "chairCushion", "chairRounded", "bookcaseOpen",
  "bookcaseOpenLow", "books", "desk", "loungeSofa", "bedSingle", "bedDouble", "kitchenCabinet",
  "kitchenStove", "kitchenSink", "kitchenBar", "lampRoundFloor", "lampRoundTable", "lampSquareCeiling",
  "rugRectangle", "rugRound", "pottedPlant", "plantSmall1", "benchCushion", "stoolBar", "sideTable",
  "cabinetBedDrawer", "loungeChair",
].map((name) => `assets/models/furniture/${name}.glb`);

const TINTS = [0xfff1e4, 0xffe4d4, 0xf3eefc, 0xffe8ee, 0xeef8ea, 0xfff6e4];
const ROOF_TINTS = [0xffd2c4, 0xffc8b0, 0xd8e8ff, 0xffd0dc, 0xd8f0d4, 0xffe2c0];
const SIL_WALLS = [0xd4a888, 0xc99274, 0xb7a8c8, 0xc8989e, 0xa8bc96, 0xc8b08a];
const SIL_ROOFS = [0xb85a48, 0xa34e3e, 0x6d7ea8, 0xa85a68, 0x5f8a62, 0x8a6248];

function canvasTex(draw, w = 512, h = 512, repeat) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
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

function makeLabel(text) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(255,246,234,0.94)";
  g.strokeStyle = "#1a1424";
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(16, 24, 480, 80, 18);
  g.fill();
  g.stroke();
  g.fillStyle = "#1a1424";
  g.font = "700 42px Palatino Linotype, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 256, 66);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
  sprite.scale.set(4.6, 1.15, 1);
  return sprite;
}

function plaqueTexture(title, body) {
  return canvasTex((g, w, h) => {
    g.fillStyle = "#f7efe2";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#6a4330";
    g.lineWidth = 10;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = "#1a1424";
    g.font = "700 36px Palatino Linotype, Georgia, serif";
    g.fillText(title, 28, 58);
    g.font = "24px Palatino Linotype, Georgia, serif";
    const words = body.split(" ");
    let line = "";
    let y = 104;
    words.forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width > w - 56) {
        g.fillText(line, 28, y);
        line = word;
        y += 32;
      } else line = next;
    });
    if (line) g.fillText(line, 28, y);
  }, 512, 256);
}

function wallBox(walls, x, z, w, d, y0, y1) {
  walls.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y0, maxY: y1 });
}

export const NPC_ROUTES = [
  [[16.4, 0], [16.4, -12.5], [56, -12.5], [56, 0]],
  [[-56, 0], [-56, -12.5], [-16.4, -12.5], [-16.4, 0]],
  [[-56, 34], [56, 34], [56, 55.5], [-56, 55.5]],
];

function add(group, model) {
  if (model) group.add(model);
  return model;
}

function asInterior(obj) {
  if (obj) obj.userData.interior = true;
  return obj;
}

function stackCastleTower(parent, x, z, scale, pieces, y0 = 0) {
  let y = y0;
  const overlap = 0.045;
  pieces.forEach((piece) => {
    const name = typeof piece === "string" ? piece : piece.name;
    const pieceScale = typeof piece === "string" ? scale : scale * (piece.scale || 1);
    add(parent, place(`assets/models/castle/${name}.glb`, x, y, z, 0, pieceScale));
    y += TOWER_H[name] * pieceScale - overlap;
  });
  return y;
}

function ownGeo(mesh) {
  if (mesh?.geometry) mesh.geometry.userData.owned = true;
  return mesh;
}

function makeSilhouette(spec) {
  const group = new THREE.Group();
  const y = sampleTerrain(spec.x, spec.z);
  group.position.set(spec.x, y, spec.z);
  const wall = SIL_WALLS[spec.palette || 0] || 0xc4a888;
  const roofTint = SIL_ROOFS[spec.palette || 0] || 0xa34e3e;
  const body = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(spec.w * 0.96, spec.h, spec.d * 0.96),
    toon({ color: spec.castle ? 0x8d8680 : wall })
  ));
  body.position.y = spec.h / 2;
  group.add(body);
  const plinth = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(spec.w * 1.02, 0.38, spec.d * 1.02),
    toon({ color: 0xcfc4b6 })
  ));
  plinth.position.y = 0.18;
  group.add(plinth);
  if (spec.roof === "flat" || spec.hall) {
    const slab = ownGeo(new THREE.Mesh(
      new THREE.BoxGeometry(spec.w * 1.12, 0.55, spec.d * 1.12),
      toon({ color: spec.castle ? 0x6d6560 : roofTint })
    ));
    slab.position.y = spec.h + 0.22;
    group.add(slab);
    const lip = ownGeo(new THREE.Mesh(
      new THREE.BoxGeometry(spec.w * 1.16, 0.22, spec.d * 1.16),
      toon({ color: spec.castle ? 0x8a8078 : 0xc98472 })
    ));
    lip.position.y = spec.h + 0.56;
    group.add(lip);
  } else {
    const rise = spec.roof === "steep" || spec.castle ? 3.8 : 3.1;
    const roof = ownGeo(new THREE.Mesh(
      new THREE.ConeGeometry(Math.SQRT1_2, rise, 4).rotateY(Math.PI / 4).scale(spec.w + 0.9, 1, spec.d + 0.9),
      toon({ color: spec.castle ? 0x6d6560 : roofTint })
    ));
    roof.position.y = spec.h + rise * 0.48;
    group.add(roof);
  }
  const chimney = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 1.35, 0.55),
    toon({ color: 0x8d6a58 })
  ));
  chimney.position.set(spec.w * 0.28, spec.h + 1.15, -spec.d * 0.18);
  group.add(chimney);
  const door = ownGeo(new THREE.Mesh(
    new THREE.BoxGeometry(Math.min(1.4, spec.w * 0.18), 1.8, 0.08),
    toon({ color: 0x6a4330 })
  ));
  door.position.set(0, 0.95, spec.d * 0.48);
  group.add(door);
  // Keep readable windows, eaves and timber courses on the far side of
  // each junction, even before the full house and furniture are streamed.
  const trim = (parent, mat, x, y, z, w, h, d) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    part.position.set(x, y, z);
    parent.add(part);
  };
  const pane = new THREE.Group();
  trim(pane, door.material, 0, 0, 0, 1.47, 1.64, 0.15);
  trim(pane, toon({ color: 0xffdfa0 }), 0, 0, 0.095, 1.12, 1.26, 0.08);
  trim(pane, door.material, 0, 0, 0.16, 0.09, 1.35, 0.08);
  trim(pane, door.material, 0, 0.22, 0.16, 1.22, 0.09, 0.08);
  trim(pane, plinth.material, 0, -0.82, 0.12, 1.72, 0.15, 0.32);
  const floors = Math.max(1, spec.floors || 2);
  for (const sign of [-1, 1]) {
    for (const end of [-1, 1]) trim(group, door.material, sign * spec.w * 0.476, spec.h / 2,
      end * spec.d * 0.476, 0.27, spec.h, 0.27);
  }
  trim(group, door.material, 0, spec.h - 0.15, 0, spec.w * 1.03, 0.3, spec.d * 1.03);
  trim(group, door.material, 0, 2.21, spec.d * 0.48, 1.95, 0.22, 0.75);
  for (let floor = 0; floor < floors; floor++) {
    if (floor) trim(group, door.material, 0, floor * UNIT, 0, spec.w * 0.98, 0.15, spec.d * 0.98);
    [-1, 1].forEach((sign) => {
      const front = pane.clone();
      front.position.set(sign * spec.w * 0.28, 1.55 + floor * UNIT, spec.d * 0.48);
      group.add(front);
      const back = front.clone();
      back.position.z *= -1;
      back.rotation.y = Math.PI;
      group.add(back);
      const side = pane.clone();
      side.position.set(spec.w * 0.48, 1.55 + floor * UNIT, sign * spec.d * 0.22);
      side.rotation.y = Math.PI / 2;
      group.add(side);
      const opposite = side.clone();
      opposite.position.x *= -1;
      opposite.rotation.y *= -1;
      group.add(opposite);
    });
  }
  mergeStatic(group);
  group.visible = false;
  return group;
}

function furn(group, name, x, z, height, rot = 0) {
  const model = place(`assets/models/furniture/${name}.glb`, x, 0, z, rot, 1);
  if (!model) return null;
  fitHeight(model, height);
  const fitted = new THREE.Box3().setFromObject(model);
  const fittedSize = new THREE.Vector3();
  fitted.getSize(fittedSize);
  if (fittedSize.y > height * 1.35) {
    model.scale.multiplyScalar(height / Math.max(fittedSize.y, 0.001));
  }
  model.position.x = x;
  model.position.z = z;
  model.rotation.y = rot;
  model.userData.interior = true;
  group.add(model);
  return model;
}

function furnish(group, spec) {
  const hd = Math.max(1.6, spec.d / 2 - 1.15);
  if (!spec.castle) furn(group, "rugRectangle", 0, 0.15, 0.05);
  const lampX = spec.w * 0.28;
  const lampZ = -spec.d * 0.22;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 8), toon({ color: 0x6a4330 }));
  stem.position.set(lampX, spec.h - 0.4, lampZ);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.14, 10), toon({ color: 0x3f8f62 }));
  shade.position.set(lampX, spec.h - 0.58, lampZ);
  group.add(asInterior(stem), asInterior(shade));
  if (spec.kind === "bakery") {
    furn(group, "kitchenBar", 0, -hd + 1.7, 1.08);
    furn(group, "kitchenCabinet", -spec.w * 0.28, -hd + 1.55, 1.55);
    furn(group, "kitchenStove", spec.w * 0.26, -hd + 1.55, 1.48);
    furn(group, "kitchenSink", spec.w * 0.02, -hd + 1.5, 1.2);
    furn(group, "tableRound", -1.8, 1.15, 0.78);
    furn(group, "chairCushion", -1.8, 2.25, 0.95);
    furn(group, "chairRounded", -0.7, 1.15, 0.95, Math.PI / 2);
    furn(group, "stoolBar", 1.6, 0.35, 0.92);
    furn(group, "stoolBar", 2.5, 0.35, 0.92);
    furn(group, "pottedPlant", spec.w * 0.32, 1.7, 1.25);
    furn(group, "lampRoundTable", -1.8, 1.15, 0.28);
  } else if (spec.kind === "inn" || spec.games) {
    furn(group, "kitchenBar", 0, -hd + 1.55, 1.1);
    furn(group, "table", -2.4, 0.35, 0.78);
    furn(group, "table", 2.4, 0.35, 0.78);
    furn(group, "chair", -2.4, 1.45, 0.95);
    furn(group, "chair", -3.3, 0.35, 0.95, Math.PI / 2);
    furn(group, "chair", 2.4, 1.45, 0.95);
    furn(group, "chair", 3.3, 0.35, 0.95, -Math.PI / 2);
    furn(group, "loungeSofa", 0, 2.15, 0.92, Math.PI);
    furn(group, "lampRoundFloor", spec.w * 0.32, -1.1, 1.7);
    furn(group, "pottedPlant", -spec.w * 0.32, 1.8, 1.2);
    furn(group, "rugRound", 0, 0.2, 0.04);
    furn(group, "bookcaseOpenLow", spec.w * 0.3, -hd + 1.55, 1.15);
    furn(group, "benchCushion", 0, -0.8, 0.7);
  } else if (spec.kind === "archive") {
    furn(group, "bookcaseOpen", -spec.w * 0.32, -0.15, 2.35, Math.PI / 2);
    furn(group, "bookcaseOpen", spec.w * 0.32, -0.15, 2.35, -Math.PI / 2);
    furn(group, "bookcaseOpenLow", -spec.w * 0.32, 1.7, 1.15, Math.PI / 2);
    furn(group, "desk", 0, 0.45, 0.84);
    furn(group, "chairCushion", 0, 1.7, 0.95);
    furn(group, "books", 0.35, 0.35, 0.16);
    furn(group, "lampRoundTable", -0.55, 0.4, 0.32);
    furn(group, "pottedPlant", spec.w * 0.3, 1.85, 1.2);
    furn(group, "sideTable", 1.7, 1.5, 0.62);
  } else if (spec.kind === "keep") {
    furn(group, "table", 0.6, -0.6, 0.84);
    furn(group, "chairCushion", -0.8, -0.6, 0.95, Math.PI / 2);
    furn(group, "chairCushion", 2.0, -0.6, 0.95, -Math.PI / 2);
    furn(group, "chair", 0.6, -1.8, 0.95);
    furn(group, "bookcaseOpen", 5.4, -hd + 1.7, 2.45);
    furn(group, "lampRoundFloor", 2.8, 2.1, 1.85);
    furn(group, "benchCushion", 1.4, 3.1, 0.72);
    furn(group, "tableRound", 5.2, -2.4, 0.78);
    furn(group, "chairRounded", 5.2, -1.3, 0.95, Math.PI);
  } else if (spec.hall) {
    furn(group, "desk", -3.5, 1.1, 0.84);
    furn(group, "desk", 3.5, 1.1, 0.84);
    furn(group, "chair", -3.5, 2.25, 0.95);
    furn(group, "chair", 3.5, 2.25, 0.95);
    furn(group, "bookcaseOpen", -spec.w * 0.34, -hd + 1.85, 2.45);
    furn(group, "bookcaseOpen", spec.w * 0.34, -hd + 1.85, 2.45);
    furn(group, "loungeSofa", 0, 2.45, 0.92, Math.PI);
    furn(group, "tableCoffee", 0, 1.15, 0.52);
    furn(group, "pottedPlant", -spec.w * 0.28, 2.3, 1.25);
    furn(group, "pottedPlant", spec.w * 0.28, 2.3, 1.25);
    furn(group, "lampRoundFloor", -1.6, -1.4, 1.75);
    furn(group, "lampRoundFloor", 1.6, -1.4, 1.75);
    furn(group, "benchCushion", -4.6, -0.4, 0.72, Math.PI / 2);
    furn(group, "benchCushion", 4.6, -0.4, 0.72, -Math.PI / 2);
  } else if (spec.kind === "studio" || spec.kind === "shop") {
    furn(group, "desk", 0, -hd + 1.6, 0.84);
    furn(group, "bookcaseOpen", -spec.w * 0.3, 0.05, 2.25, Math.PI / 2);
    furn(group, "tableCoffee", 1.6, 0.7, 0.52);
    furn(group, "loungeChair", 1.6, 1.95, 0.88);
    furn(group, "pottedPlant", -spec.w * 0.28, 1.85, 1.2);
    furn(group, "lampRoundFloor", spec.w * 0.28, -1.2, 1.65);
    furn(group, "sideTable", -1.5, 1.4, 0.6);
  } else if (spec.kind === "hangar") {
    furn(group, "table", 0, -0.4, 0.8);
    furn(group, "cabinetBedDrawer", -spec.w * 0.26, -hd + 1.6, 0.85);
    furn(group, "bookcaseOpenLow", spec.w * 0.26, -hd + 1.6, 1.15);
    furn(group, "benchCushion", 0, 1.8, 0.7);
    furn(group, "lampRoundFloor", spec.w * 0.3, 1.2, 1.7);
    furn(group, "cabinetBedDrawer", spec.w * 0.28, 1.5, 0.85);
    furn(group, "stoolBar", -1.4, 0.6, 0.9);
  } else {
    furn(group, "bedSingle", spec.w * 0.22, -hd + 2.05, 0.72);
    furn(group, "cabinetBedDrawer", -spec.w * 0.28, -hd + 1.55, 0.72);
    furn(group, "tableRound", -0.3, 1.05, 0.76);
    furn(group, "chair", -0.3, 2.15, 0.95);
    furn(group, "bookcaseOpenLow", spec.w * 0.28, 1.45, 1.12);
    furn(group, "pottedPlant", -spec.w * 0.3, 1.75, 1.15);
    furn(group, "lampRoundFloor", spec.w * 0.3, -0.4, 1.6);
  }
  dressInterior(group, spec);
}

function posterMesh(draw, w, h) {
  const map = canvasTex(draw, 768, 420);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map })
  );
  return mesh;
}

function dressInterior(group, spec) {
  const hd = Math.max(1.6, spec.d / 2 - 1.15);
  const hw = Math.max(1.4, spec.w / 2 - 1.15);
  if (spec.id === "studio") {
    const screen = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.08), toon({ color: 0x2a2438 }));
    screen.position.set(0, 1.28, -hd + 1.15);
    group.add(screen);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.7), new THREE.MeshBasicMaterial({ color: 0xff8f7a }));
    glow.position.set(0, 1.28, -hd + 1.2);
    group.add(glow);
    const poster = posterMesh((g, w, h) => paintJustEdit(g, w, h), 2.2, 1.2);
    poster.position.set(hw - 0.42, 1.8, -0.4);
    poster.rotation.y = -Math.PI / 2;
    group.add(asInterior(poster));
    group.add(asInterior(screen));
    group.add(asInterior(glow));
  } else if (spec.id === "glyphs") {
    for (let i = 0; i < 8; i++) {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.42, 0.06),
        toon({ color: [0xff8fb0, 0x7ec8e8, 0xf0c36a, 0x8ed0a0][i % 4] })
      );
      tile.position.set(-1.6 + (i % 4) * 0.7, 1.7 + Math.floor(i / 4) * 0.7, -hd + 1.05);
      group.add(asInterior(tile));
    }
    const poster = posterMesh((g, w, h) => paintWithicons(g, w, h), 2.2, 1.2);
    poster.position.set(hw - 0.42, 1.8, 0.2);
    poster.rotation.y = -Math.PI / 2;
    group.add(asInterior(poster));
  } else if (spec.kind === "inn") {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.28), toon({ color: 0x6a4330 }));
    shelf.position.set(0, 1.72, -hd + 1.08);
    group.add(asInterior(shelf));
    [-0.8, -0.3, 0.25, 0.75].forEach((x, i) => {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.28, 8), toon({ color: i % 2 ? 0x6a8f62 : 0xc46a4a }));
      bottle.position.set(x, 1.9, -hd + 1.08);
      group.add(asInterior(bottle));
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.92), toon({ color: 0x6a4330 }));
    board.position.set(-2.4, 0.82, 0.35);
    group.add(asInterior(board));
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const sq = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.012, 0.1),
          toon({ color: (i + j) % 2 ? 0xf3d2b0 : 0xc9846a })
        );
        sq.position.set(-2.75 + i * 0.1, 0.85, 0.0 + j * 0.1);
        group.add(asInterior(sq));
      }
    }
  } else if (spec.hall) {
    const banner = posterMesh((g, w, h) => paintEvergrow(g, w, h), 3.4, 1.7);
    banner.position.set(0, 2.5, -hd + 1.05);
    group.add(asInterior(banner));
  } else if (spec.kind === "bakery") {
    [-0.8, 0, 0.8].forEach((x, i) => {
      const loaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), toon({ color: i === 1 ? 0xe2b15a : 0xd9a066 }));
      loaf.scale.set(1.4, 0.7, 0.9);
      loaf.position.set(x, 1.18, -hd + 1.7);
      group.add(asInterior(loaf));
    });
  } else if (spec.kind === "hangar") {
    [-spec.w * 0.3, spec.w * 0.3].forEach((x) => {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), toon({ color: 0xb08958 }));
      crate.position.set(x, 0.32, 1.6);
      group.add(asInterior(crate));
    });
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.55), toon({ color: 0x6a4330 }));
    bench.position.set(0, 0.86, -hd + 1.15);
    group.add(asInterior(bench));
  } else if (spec.kind === "archive") {
    furn(group, "bookcaseOpenLow", spec.w * 0.32, 1.7, 1.15, -Math.PI / 2);
    furn(group, "lampRoundFloor", -spec.w * 0.28, -1.4, 1.7);
  } else if (spec.kind === "home") {
    if (spec.palette % 2 === 0) furn(group, "bedDouble", spec.w * 0.18, -hd + 2.1, 0.7);
    furn(group, "loungeChair", -spec.w * 0.18, 1.5, 0.86, Math.PI);
  }
}

function usesWood(spec) {
  if (spec.style === "timber" || spec.style === "cottage") return true;
  if (spec.style === "stone" || spec.style === "civic" || spec.style === "townhouse" || spec.style === "shop") return false;
  if (spec.wood === false || spec.hall || spec.castle) return false;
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

function addInterior(group, spec, floorMap, openDoor = true, options = {}) {
  const halfW = spec.w / 2;
  const halfD = spec.d / 2;
  if (!options.skipFloor) {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.w - 0.55, spec.d - 0.55),
      toon({ map: spec.castle || spec.hall ? stoneFloorTex() : floorMap })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.05;
    floor.receiveShadow = true;
    group.add(asInterior(floor));
  }

  const paper = wallpaperTex(spec.castle ? "#d9cfc2" : spec.kind === "archive" || spec.hall ? "#e7eef4" : "#f3e6d4");
  const inner = toon({ map: paper });
  inner.side = THREE.DoubleSide;
  const insetWall = 1.92;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(spec.w - 3.4, spec.h + 0.05), inner);
  back.position.set(0, spec.h / 2, -halfD + insetWall);
  group.add(asInterior(back));
  const left = new THREE.Mesh(new THREE.PlaneGeometry(spec.d - 3.4, spec.h + 0.05), inner);
  left.rotation.y = Math.PI / 2;
  left.position.set(-halfW + insetWall, spec.h / 2, 0);
  group.add(asInterior(left));
  const right = left.clone();
  right.rotation.y = -Math.PI / 2;
  right.position.set(halfW - insetWall, spec.h / 2, 0);
  group.add(asInterior(right));

  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.w - 3.35, spec.d - 3.35),
    toon({ color: spec.castle ? 0xe7dccb : 0xf7efe4 })
  );
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = spec.h - 0.28;
  ceil.material.side = THREE.DoubleSide;
  group.add(asInterior(ceil));
  const lid = new THREE.Mesh(
    new THREE.BoxGeometry(spec.w - 3.15, 0.16, spec.d - 3.15),
    toon({ color: spec.castle ? 0xe7dccb : 0xf4eadc })
  );
  lid.position.y = spec.h - 0.2;
  group.add(asInterior(lid));

  if (openDoor) {
    const gap = UNIT * 0.72;
    const side = (spec.w - gap) / 2;
    [-1, 1].forEach((sign) => {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(side - 0.1, spec.h + 0.05), inner);
      panel.position.set(sign * (gap / 2 + side / 2), spec.h / 2, halfD - 1.92);
      panel.rotation.y = Math.PI;
      group.add(asInterior(panel));
    });
    const lintel = new THREE.Mesh(new THREE.PlaneGeometry(gap + 0.08, Math.max(0.4, spec.h - 2.05)), inner);
    lintel.position.set(0, 2.05 + (spec.h - 2.05) / 2, halfD - 1.92);
    lintel.rotation.y = Math.PI;
    group.add(asInterior(lintel));
  } else {
    const front = new THREE.Mesh(new THREE.PlaneGeometry(spec.w - 3.4, spec.h + 0.05), inner);
    front.position.set(0, spec.h / 2, halfD - 1.92);
    front.rotation.y = Math.PI;
    group.add(asInterior(front));
  }
  const trim = toon({ color: 0xc4a07a });
  const base = new THREE.Mesh(new THREE.BoxGeometry(spec.w - 0.7, 0.12, spec.d - 0.7), trim);
  base.position.y = 0.08;
  group.add(asInterior(base));
  addShellBacks(group, spec, openDoor);
}

function addShellBacks(group, spec, openDoor) {
  const mat = toon({ color: spec.castle ? 0xd5c8b8 : 0xeadcc8 });
  const h = Math.max(2.4, spec.h - 0.12);
  const t = 0.07;
  const inset = 1.68;
  const addBack = (w, d, x, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, h / 2, z);
    group.add(mesh);
  };
  addBack(spec.w - 0.72, t, 0, -spec.d / 2 + inset);
  addBack(t, spec.d - 0.72, -spec.w / 2 + inset, 0);
  addBack(t, spec.d - 0.72, spec.w / 2 - inset, 0);
  if (openDoor) {
    const gap = UNIT * 0.72;
    const side = (spec.w - gap) / 2;
    addBack(side - 0.08, t, -(gap / 2 + side / 2), spec.d / 2 - inset);
    addBack(side - 0.08, t, gap / 2 + side / 2, spec.d / 2 - inset);
  } else {
    addBack(spec.w - 0.72, t, 0, spec.d / 2 - inset);
  }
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

function registerEnterable(scene, spec, walls, doors, spots, labels) {
  const halfD = spec.d / 2;
  if (spec.board) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 0.12), toon({ color: 0x6a4330 }));
    board.position.set(spec.x, 1.9, spec.z - halfD + 0.62);
    scene.add(board);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 1.35),
      new THREE.MeshBasicMaterial({ map: plaqueTexture(spec.name, "Town chronicle") })
    );
    face.position.set(spec.x, 1.9, spec.z - halfD + 0.69);
    scene.add(face);
    const reverse = face.clone();
    reverse.position.z -= 0.14;
    reverse.rotation.y = Math.PI;
    scene.add(reverse);
  }
  if (spec.games) {
    spots.push({ kind: "chess", x: spec.x - 2.4, z: spec.z + 0.35, name: "Chess table" });
    spots.push({ kind: "cards", x: spec.x + 2.4, z: spec.z + 0.35, name: "Card table" });
  }
  if (spec.id === "bakery") spots.push({ kind: "draughts", x: spec.x, z: spec.z + spec.d / 2 + 2.4, name: "Café draughts" });
  if (spec.id === "row-b") spots.push({ kind: "four", x: spec.x, z: spec.z + spec.d / 2 + 2.2, name: "Market four-in-a-row" });
  if (spec.id === "archive") spots.push({ kind: "night", x: spec.x, z: spec.z + 0.4, name: "The Night the Server Fell" });
  if (spec.id === "studio") spots.push({ kind: "poster", x: spec.x, z: spec.z + 0.4, name: "Town poster" });
  if (spec.id === "glyphs") spots.push({ kind: "passport", x: spec.x, z: spec.z + 0.4, name: "Town passport" });
  const label = makeLabel(spec.name);
  const labelY = spec.castle ? spec.h + 8.2 : spec.hall ? spec.h + 12.2 : spec.h + 3.1;
  label.position.set(spec.x, labelY, spec.z + halfD + 0.6);
  scene.add(label);
  labels.push(label);
  doors.push({
    id: spec.id,
    name: spec.name,
    x: spec.x,
    z: spec.z + halfD + 1.7,
    board: spec.board || null,
    boardZ: spec.z - halfD + 0.69,
    mission: spec.mission || null,
    insideX: spec.x,
    insideZ: spec.castle ? spec.z + halfD - 2.4 : spec.z - 0.35,
    hall: !!spec.hall,
  });
  const doorGap = spec.castle ? 2.5 : 1.34;
  if (spec.castle) {
    wallBox(walls, spec.x, spec.z + halfD, doorGap, 0.54, 2.88, spec.h);
    for (const x of [-8.55, 8.55]) for (const z of [-8.55, 8.55]) {
      wallBox(walls, spec.x + x, spec.z + z, 2.74, 2.74, 0, 11.8);
    }
  }
  wallBox(walls, spec.x, spec.z - halfD, spec.w, WALL, 0, spec.h);
  wallBox(walls, spec.x - spec.w / 2, spec.z, WALL, spec.d, 0, spec.h);
  wallBox(walls, spec.x + spec.w / 2, spec.z, WALL, spec.d, 0, spec.h);
  const side = (spec.w - doorGap) / 2;
  wallBox(walls, spec.x - spec.w / 2 + side / 2, spec.z + halfD, side, WALL, 0, spec.h);
  wallBox(walls, spec.x + spec.w / 2 - side / 2, spec.z + halfD, side, WALL, 0, spec.h);
}

function buildHouse(scene, spec, floorMap) {
  const enterable = true;
  const group = new THREE.Group();
  group.position.set(spec.x, sampleTerrain(spec.x, spec.z), spec.z);
  const tint = TINTS[spec.palette || 0];
  const cols = spec.cols;
  const rows = spec.rows;
  const floors = spec.floors || 2;
  const halfW = (cols * UNIT) / 2;
  const halfD = (rows * UNIT) / 2;
  const doorIndex = Math.floor(cols / 2);
  const inset = FACE * UNIT;

  addInterior(group, spec, floorMap, enterable, { skipFloor: true });

  for (let floorI = 0; floorI < floors; floorI++) {
    const y = floorI * UNIT;
    for (let i = 0; i < cols; i++) {
      const x = -halfW + (i + 0.5) * UNIT;
      const frontKind = floorI === 0 && i === doorIndex && enterable ? "door" : (i % 2 === 0 ? "window" : "glass");
      const backKind = i % 2 === 0 ? "window" : "plain";
      add(group, place(`assets/models/town/${wallName(spec, frontKind)}.glb`, x, y, halfD - inset, -Math.PI / 2, UNIT, tint));
      add(group, place(`assets/models/town/${wallName(spec, backKind)}.glb`, x, y, -halfD + inset, Math.PI / 2, UNIT, tint));
    }
    for (let j = 0; j < rows; j++) {
      const z = -halfD + (j + 0.5) * UNIT;
      const kind = j % 2 === 0 ? "window" : "small";
      add(group, place(`assets/models/town/${wallName(spec, kind)}.glb`, halfW - inset, y, z, 0, UNIT, tint));
      add(group, place(`assets/models/town/${wallName(spec, kind)}.glb`, -halfW + inset, y, z, Math.PI, UNIT, tint));
    }
    [[-halfW + inset, halfD - inset], [halfW - inset, halfD - inset], [-halfW + inset, -halfD + inset], [halfW - inset, -halfD + inset]].forEach(([cx, cz]) => {
      add(group, place(`assets/models/town/${cornerName(spec)}.glb`, cx, y, cz, 0, UNIT * 0.42, tint));
    });
    if (floorI === 1 && spec.shop) {
      add(group, place("assets/models/town/balcony-wall-fence.glb", 0, y + 0.15, halfD - inset * 0.2, -Math.PI / 2, UNIT, tint));
    }
  }

  if (!spec.hall && !spec.castle) {
    if (spec.roof === "flat") addFlatRoof(group, spec);
    else addKitRoof(group, spec);
  }
  if (spec.shop) add(group, place("assets/models/town/overhang.glb", 0, UNIT * 0.08, halfD - inset * 0.15, -Math.PI / 2, UNIT));
  dressFacade(group, spec);
  dressOpenings(group, spec, enterable);

  const interior = furnishHouse(group, spec);
  group.userData.cameraBoxes = interior.cameraBoxes || [];
  packInterior(group);
  mergeStatic(group.userData.interior);
  mergeStatic(group);
  scene.add(group);
  return group;
}

function disposeDetached(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry?.userData?.owned) obj.geometry.dispose();
    const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    mats.forEach((mat) => {
      if (mat?.userData?.owned) {
        mat.map?.dispose?.();
        mat.dispose();
      }
    });
  });
}

function addRoofDeck(group, spec) {
  const tint = ROOF_TINTS[spec.palette || 0] || 0xc98472;
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(spec.w + 0.2, 0.2, spec.d + 0.2),
    toon({ color: tint })
  );
  deck.position.y = spec.h + 0.02;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
}

function addFlatRoof(group, spec) {
  const tint = ROOF_TINTS[spec.palette || 0];
  addRoofDeck(group, spec);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.35, 0.28, spec.d + 0.35), toon({ color: tint }));
  slab.position.y = spec.h + 0.16;
  slab.castShadow = true;
  group.add(slab);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.55, 0.16, spec.d + 0.55), toon({ color: tint }));
  lip.position.y = spec.h + 0.34;
  group.add(lip);
  const parapet = toon({ color: 0xe7d3c0 });
  [[0, spec.d / 2 + 0.12, spec.w + 0.5, 0.16], [0, -spec.d / 2 - 0.12, spec.w + 0.5, 0.16], [spec.w / 2 + 0.12, 0, 0.16, spec.d + 0.5], [-spec.w / 2 - 0.12, 0, 0.16, spec.d + 0.5]].forEach(([x, z, w, d]) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.42, d), parapet);
    rail.position.set(x, spec.h + 0.52, z);
    group.add(rail);
  });
  if (spec.style === "townhouse" || spec.kind === "hangar") {
    add(group, place("assets/models/town/chimney.glb", spec.w * 0.22, spec.h + 0.2, -spec.d * 0.1, 0, UNIT * 0.85));
  }
}

function dressOpenings(group, spec, enterable) {
  const halfW = spec.w / 2;
  const halfD = spec.d / 2;
  const glass = toon({ color: 0xf6d7a2, emissive: 0xc9844a, emissiveIntensity: 0.22 });
  glass.side = THREE.DoubleSide;
  const frame = toon({ color: 0x6a4330 });
  const card = (x, y, z, rot, w = 0.72, h = 0.86) => {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass);
    pane.position.set(x, y, z);
    pane.rotation.y = rot;
    group.add(pane);
  };
  for (let floorI = 0; floorI < (spec.floors || 2); floorI++) {
    const y = floorI * UNIT + 1.45;
    for (let i = 0; i < spec.cols; i++) {
      const x = -halfW + (i + 0.5) * UNIT;
      const door = enterable && floorI === 0 && i === Math.floor(spec.cols / 2);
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
  if (enterable) {
    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.05, 0.16), frame);
    const jambR = jambL.clone();
    jambL.position.set(-0.72, 1.05, halfD - 0.08);
    jambR.position.set(0.72, 1.05, halfD - 0.08);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 0.16), frame);
    lintel.position.set(0, 2.08, halfD - 0.08);
    group.add(jambL, jambR, lintel);
  }
}

function dressFacade(group, spec) {
  const halfD = spec.d / 2;
  const tint = TINTS[spec.palette || 0];
  if (spec.style === "cottage" || spec.style === "timber") {
    add(group, place("assets/models/town/lantern.glb", -spec.w * 0.28, 0, halfD + 0.7, 0, 1.15));
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.22), toon({ color: 0x6a4330 }));
    box.position.set(spec.w * 0.22, 1.35, halfD + 0.12);
    group.add(box);
    const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), toon({ color: 0xe26d86 }));
    bloom.position.set(spec.w * 0.22, 1.5, halfD + 0.16);
    group.add(bloom);
  }
  if (spec.style === "townhouse") {
    add(group, place("assets/models/town/balcony-wall-fence.glb", 0, UNIT + 0.1, halfD - 0.2, -Math.PI / 2, UNIT * 0.9, tint));
  }
  if (spec.style === "shop" || spec.shop) {
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(spec.w * 0.58, 3.6), 0.08, 0.95),
      toon({ color: spec.id === "studio" ? 0xff7a68 : spec.id === "glyphs" ? 0x6eb7e0 : 0xe7b15a })
    );
    awning.position.set(0, 2.42, halfD + 0.78);
    awning.rotation.x = -0.32;
    group.add(awning);
    const valance = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(spec.w * 0.58, 3.6), 0.22, 0.06),
      toon({ color: spec.id === "studio" ? 0xff7a68 : spec.id === "glyphs" ? 0x6eb7e0 : 0xe7b15a })
    );
    valance.position.set(0, 2.18, halfD + 1.18);
    group.add(valance);
    [-1.3, 1.3].forEach((x) => {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.7), toon({ color: 0x6a4330 }));
      brace.position.set(x, 2.18, halfD + 0.38);
      group.add(brace);
    });
  }
  if (spec.style === "stone") {
    const base = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.2, 0.42, spec.d + 0.2), toon({ color: 0xcfc4b6 }));
    base.position.y = 0.2;
    group.add(base);
  }
  if (spec.roof === "steep") {
    add(group, place("assets/models/town/roof-point.glb", 0, spec.h + 0.8, 0, 0, UNIT * 0.7, ROOF_TINTS[spec.palette || 0]));
  }
}

let evergrowLogo, justEditLogo;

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

function addBillboard(scene, walls, x, z, rot, w, h, draw, poleH) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rot;
  const board = posterMesh(draw, w, h);
  board.position.set(0, poleH, 0.08);
  group.add(board);
  const reverse = posterMesh((ctx, width, height) => draw(ctx, width, height, true), w, h);
  reverse.position.set(0, poleH, -0.08);
  reverse.rotation.y = Math.PI;
  board.userData.reverse = reverse;
  group.add(reverse);
  const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, h + 0.18, 0.12), toon({ color: 0x2a2230 }));
  back.position.set(0, poleH, 0);
  group.add(back);
  [-w * 0.38, w * 0.38].forEach((px) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, poleH, 8), toon({ color: 0x6a5a4a }));
    const height = poleH - h / 2;
    pole.scale.y = height / poleH;
    pole.position.set(px, height / 2, 0);
    group.add(pole);
    wallBox(walls, x + px * Math.cos(rot), z - px * Math.sin(rot), 0.2, 0.2, 0, height);
  });
  scene.add(group);
  return board;
}

function placeBillboards(scene, walls) {
  const evergrow = addBillboard(scene, walls, -11.5, 8.5, 0.35, 7.4, 3.5, paintEvergrow, 4.6);
  const justedit = addBillboard(scene, walls, 14.5, 9, -0.4, 6.6, 3.4, paintJustEdit, 4.2);
  evergrow.userData.officialLogo = justedit.userData.officialLogo = true;
  const withicons = addBillboard(scene, walls, -12.2, 20, 0.15, 5.8, 3, paintWithicons, 3.8);
  return { evergrow, justedit, withicons };
}

function pedimentMesh(width, height, depth, color) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  const mesh = new THREE.Mesh(geo, toon({ color }));
  mesh.castShadow = true;
  return mesh;
}

function buildTownHallFront(scene) {
  const group = new THREE.Group();
  const hall = BUILDINGS.find((b) => b.hall);
  group.position.set(hall.x, 0, hall.z);
  const hd = hall.d / 2;
  const stone = toon({ color: 0xe7dccb });
  const trim = toon({ color: 0xf4ecdf });

  const podium = new THREE.Mesh(new THREE.BoxGeometry(hall.w + 1.4, 0.38, 5.4), stone);
  podium.position.set(0, 0.19, hd + 2.3);
  podium.receiveShadow = true;
  group.add(podium);

  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(9.6 - i * 0.35, 0.18, 0.72), trim);
    step.position.set(0, 0.12 + i * 0.16, hd + 4.15 - i * 0.62);
    step.receiveShadow = true;
    group.add(step);
  }

  [-7.1, -3.5, 3.5, 7.1].forEach((sx) => {
    add(group, place("assets/models/town/pillar-stone.glb", sx, 0.36, hd + 2.55, 0, [5.6, 5.5, 5.6]));
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.28, 1.15), stone);
    base.position.set(sx, 0.5, hd + 2.55);
    group.add(base);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.26, 1.2), trim);
    cap.position.set(sx, 5.85, hd + 2.55);
    group.add(cap);
  });

  const entablature = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.55, 2.5), trim);
  entablature.position.set(0, 6.2, hd + 2.55);
  group.add(entablature);
  const pediment = pedimentMesh(16.2, 3.15, 1.5, 0xf6efe4);
  pediment.position.set(0, 6.48, hd + 2.55);
  group.add(pediment);
  const pedimentTrim = pedimentMesh(16.8, 3.4, 0.28, 0xd7c4a4);
  pedimentTrim.position.set(0, 6.42, hd + 3.28);
  group.add(pedimentTrim);

  const clockMap = canvasTex((g, w, h) => {
    g.fillStyle = "#fff8ee";
    g.beginPath();
    g.arc(w / 2, h / 2, 118, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#c4963e";
    g.lineWidth = 14;
    g.stroke();
    g.fillStyle = "#2a2238";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      g.beginPath();
      g.arc(w / 2 + Math.cos(a) * 92, h / 2 + Math.sin(a) * 92, 5, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = "#2a2238";
    g.lineWidth = 8;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(w / 2, h / 2);
    g.lineTo(w / 2 + 28, h / 2 - 46);
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(w / 2, h / 2);
    g.lineTo(w / 2 - 18, h / 2 - 70);
    g.stroke();
  }, 256, 256);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.98, 32), new THREE.MeshBasicMaterial({ map: clockMap }));
  clock.position.set(0, 7.62, hd + 3.48);
  group.add(clock);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(hall.w + 0.8, 0.42, hall.d + 0.8), toon({ color: 0x3d6278 }));
  roof.position.set(0, hall.h + 0.18, 0);
  group.add(roof);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(hall.w * 0.42, 1.15, hall.d * 0.42), toon({ color: 0x4d7388 }));
  ridge.position.set(0, hall.h + 0.85, -0.4);
  group.add(ridge);

  const hallTowerTop = stackCastleTower(group, 0, -1.4, 2.8, [
    "tower-square-base",
    "tower-square-mid-windows",
    { name: "tower-square-roof", scale: 1.07 },
  ], hall.h + 0.28);
  add(group, place("assets/models/castle/flag.glb", 0, hallTowerTop + 0.2, -1.4, 0, 2.2));

  add(group, place("assets/models/town/banner-red.glb", -hall.w / 2 + 0.2, 3.4, hd + 0.15, -Math.PI / 2, UNIT * 1.15));
  add(group, place("assets/models/town/banner-green.glb", hall.w / 2 - 0.2, 3.4, hd + 0.15, Math.PI / 2, UNIT * 1.15));
  add(group, place("assets/models/town/lantern.glb", -5.4, 0, hd + 4.6, 0, 1.35));
  add(group, place("assets/models/town/lantern.glb", 5.4, 0, hd + 4.6, 0, 1.35));
  add(group, place("assets/models/town/hedge-large.glb", -8.6, 0, hd + 3.4, Math.PI / 2, 2.2));
  add(group, place("assets/models/town/hedge-large.glb", 8.6, 0, hd + 3.4, Math.PI / 2, 2.2));

  TENETS.forEach((tenet, i) => {
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 1.35),
      new THREE.MeshBasicMaterial({ map: plaqueTexture(tenet.title, tenet.text) })
    );
    plaque.position.set(-6.2 + (i % 3) * 6.2, 4.5 - Math.floor(i / 3) * 1.7, -hd + 0.4);
    group.add(plaque);
  });
  scene.add(group);
}

function buildKeep(scene, spec, walls, doors, spots, labels, kit) {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);
  kit.buildExterior(group, spec);
  kit.buildYard(scene, spec, walls);
  furnish(group, spec);
  buildKeepFloors(group, spec, walls, kit);
  packInterior(group);
  mergeStatic(group.userData.interior);
  mergeStatic(group);
  scene.add(group);
  registerEnterable(scene, spec, walls, doors, spots, labels);
  return group;
}

function stoneBlock(w, h, d, color = 0xcbbba6) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon({ color }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function localKeep(spec, x, z) {
  return { x: x - spec.x, z: z - spec.z };
}

function buildKeepFloors(group, spec, walls, kit) {
  const upper = KEEP_UPPER;
  const { block, oak, trim, scarlet, gilt, light } = kit;
  const inside = new THREE.Group();
  group.add(asInterior(inside));
  const section = (x, z, w, d, y0, y1) => {
    wallBox(walls, x, z, w, d, y0, y1);
    block(inside, kit.plaster, x, (y0 + y1) / 2, z - spec.z, w, y1 - y0, d);
    block(inside, oak, x, y0 + 0.14, z - spec.z, w + 0.08, 0.28, d + 0.08);
  };
  block(inside, oak, 0, 0, 0, 15.65, 0.08, 15.65);
  block(inside, scarlet, 0.6, 0.045, -0.6, 5.05, 0.018, 4.2);
  for (const x of [-1.8, 3]) block(inside, gilt, x, 0.057, -0.6, 0.05, 0.01, 4.2);
  block(inside, oak, 0, 6.64, 0, 15.65, 0.2, 15.65);
  for (const y of [0, upper]) {
    for (const z of [-6.4, -3.6, 0, 3.6, 6.4]) {
      const crossesStair = !y && z >= -1.1 && z <= 4.85;
      block(inside, oak, crossesStair ? 1.4 : 0, y + 2.99, z, crossesStair ? 12.85 : 15.65, 0.17, 0.2);
    }
    for (const x of [-6, 6]) {
      for (const z of [-5.8, 5.8]) {
        if (!y && x < 0 && z > 0) continue;
        block(inside, oak, x, y + 2.67, z, 0.09, 0.9, 0.09);
        block(inside, light, x, y + 2.22, z, 0.26, 0.42, 0.26);
        for (const h of [1.99, 2.47]) block(inside, gilt, x, y + h, z, 0.38, 0.08, 0.38);
      }
    }
  }
  // The hearth sits against the rear wall; the reading room occupies the
  // enclosed space beyond the upper doorway, not the stair landing.
  block(inside, kit.stone, 0, 1.4, -7.13, 3, 2.8, 0.94);
  wallBox(walls, 0, spec.z - 7.13, 3, 0.94, 0, 2.8);
  block(inside, oak, 0, 0.79, -6.62, 1.9, 1.46, 0.21);
  block(inside, trim, 0, 1.65, -6.47, 3.32, 0.19, 0.63);
  for (const x of [-0.45, 0, 0.45]) block(inside, light, x, 0.46, -6.46, 0.35, x ? 0.47 : 0.78, 0.2);
  for (const x of [-2.45, 2.45]) {
    block(inside, oak, x, 2.57, -7.33, 1.05, 0.075, 0.08);
    block(inside, scarlet, x, 1.78, -7.33, 0.86, 1.56, 0.05);
    block(inside, gilt, x, 1.87, -7.29, 0.34, 0.34, 0.045).rotation.z = Math.PI / 4;
  }
  for (const x of [-5.85, -2.5, 2.25, 5.85]) {
    const z = -7.08;
    block(inside, oak, x, upper + 1.2, z, 2.45, 2.4, 0.18);
    for (let shelf = 0; shelf < 6; shelf++) {
      const y = upper + 0.16 + shelf * 0.43;
      block(inside, oak, x, y, z + 0.15, 2.5, 0.07, 0.52);
      if (shelf === 5) break;
      for (let i = 0; i < 13; i++) {
        const h = 0.24 + ((i * 7 + shelf * 3) % 5) * 0.025;
        const mat = [scarlet, trim, oak, gilt][(i * 3 + shelf) % 4];
        block(inside, mat, x + (i - 6) * 0.17, y + 0.04 + h / 2, z + 0.24, 0.155, h, 0.28);
      }
    }
    for (const dx of [-1.19, 1.19]) block(inside, oak, x + dx, upper + 1.2, z + 0.14, 0.095, 2.4, 0.54);
  }
  for (const [name,x,z,h,rot] of [["loungeSofa",4,3.2,1.15,Math.PI],["tableCoffee",4,1.8,0.56,0],["chairCushion",5.7,1.8,0.94,-Math.PI/2],["pottedPlant",-3.7,5.8,1.65,0],["desk",-2.6,-2.8,0.88,0],["chair",-2.6,-1.8,0.92,0]]) {
    const item = furn(group,name,x,z,h,rot);
    if (item) item.position.y += upper;
  }
  block(inside, scarlet, 0.2, upper + 0.012, 1.15, 2.2, 0.025, 9.7);
  for (const x of [-0.8,1.2]) block(inside, gilt, x, upper + 0.029, 1.15, 0.06, 0.01, 9.62);
  const steps = 12;
  const run = KEEP_STAIR.zBottom - KEEP_STAIR.zTop;
  const rise = upper / steps;
  const tread = run / steps;
  const stairW = KEEP_STAIR.maxX - KEEP_STAIR.minX;
  const stairX = (KEEP_STAIR.minX + KEEP_STAIR.maxX) / 2;
  for (let i = 0; i < steps; i++) {
    const y = rise * (i + 0.5);
    const z = KEEP_STAIR.zBottom - tread * (i + 0.5);
    const local = localKeep(spec, stairX, z);
    block(inside, kit.stone, local.x, (i + 1) * rise / 2, local.z, stairW, (i + 1) * rise, tread + 0.02);
    block(inside, oak, local.x, y + rise / 2, local.z + tread / 2 - 0.035, stairW, 0.035, 0.075);
    if (i % 2 === 0) block(inside, oak, -5.13, y + 0.48, local.z, 0.09, 1.05, 0.09);
  }

  const landing = stoneBlock(KEEP_LANDING.maxX - KEEP_LANDING.minX, 0.16, KEEP_LANDING.maxZ - KEEP_LANDING.minZ, 0xd8cbb8);
  const landingAt = localKeep(spec, (KEEP_LANDING.minX + KEEP_LANDING.maxX) / 2, (KEEP_LANDING.minZ + KEEP_LANDING.maxZ) / 2);
  landing.position.set(landingAt.x, upper - 0.08, landingAt.z);
  group.add(asInterior(landing));

  const slabs = [
    { minX: -5.05, maxX: 7.76, minZ: -85.76, maxZ: -70.24 },
    { minX: -7.76, maxX: -5.05, minZ: -85.76, maxZ: -81.35 },
    { minX: -7.76, maxX: -5.05, minZ: -73.15, maxZ: -70.24 },
  ];
  slabs.forEach((slab) => {
    const mesh = stoneBlock(slab.maxX - slab.minX, 0.18, slab.maxZ - slab.minZ, 0xd5c7b4);
    const at = localKeep(spec, (slab.minX + slab.maxX) / 2, (slab.minZ + slab.maxZ) / 2);
    mesh.position.set(at.x, upper - 0.09, at.z);
    group.add(asInterior(mesh));
  });

  const banister = block(inside, oak, -5.13, upper / 2 + 1, -76.1 - spec.z, 0.13, 0.13, Math.hypot(run, upper));
  banister.rotation.x = Math.atan2(upper, run);
  wallBox(walls, -5.13, -76.1, 0.13, 5.76, 0, upper + 1.05);
  wallBox(walls, stairX, KEEP_STAIR.zTop, stairW, 0.14, 0, upper - 0.24);
  block(inside, oak, -6.15, upper + 0.88, 4.88, 2.28, 0.16, 0.16);
  for (const x of [-7.2, -6.65, -6.15, -5.6, -5.1]) block(inside, oak, x, upper + 0.45, 4.88, 0.12, 0.9, 0.12);
  wallBox(walls, -6.15, -73.12, 2.2, 0.16, upper, upper + 1.12);
  section(3.55, -82.96, 0.22, 5.52, 0, 3.07);
  section(3.55, -78.35, 0.22, 0.4, 0, 3.07);
  section(5.6, -78.15, 4.25, 0.22, 0, 3.07);
  [[3.55, -80.02], [3.55, -78.48]].forEach(([x, z]) => {
    const jamb = stoneBlock(0.16, 2.7, 0.16, 0x8a7460);
    const at = localKeep(spec, x, z);
    jamb.position.set(at.x, 1.35, at.z);
    group.add(asInterior(jamb));
  });
  const lowerLintel = stoneBlock(0.16, 0.18, 1.7, 0x8a7460);
  const lowerAt = localKeep(spec, 3.55, -79.25);
  lowerLintel.position.set(lowerAt.x, 2.62, lowerAt.z);
  group.add(asInterior(lowerLintel));

  section(-3.15, -82.55, 9.1, 0.22, upper, 6.6);
  section(5.39, -82.55, 4.65, 0.22, upper, 6.6);
  [[1.48, -82.55], [3.02, -82.55]].forEach(([x, z]) => {
    const jamb = stoneBlock(0.16, 2.5, 0.16, 0x8a7460);
    const at = localKeep(spec, x, z);
    jamb.position.set(at.x, upper + 1.25, at.z);
    group.add(asInterior(jamb));
  });
  const upperLintel = stoneBlock(1.7, 0.16, 0.16, 0x8a7460);
  const upperAt = localKeep(spec, 2.25, -82.55);
  upperLintel.position.set(upperAt.x, upper + 2.42, upperAt.z);
  group.add(asInterior(upperLintel));
  const chamber = stoneBlock(4.6, 0.08, 2.4, 0xb08968);
  const chamberAt = localKeep(spec, 2.2, -83.85);
  chamber.position.set(chamberAt.x, upper + 0.04, chamberAt.z);
  group.add(asInterior(chamber));
  const table = furn(group, "table", -1.68, -5.98, 0.74);
  if (table) table.position.y += upper;
}

function insideKeep(x, z) {
  return Math.abs(x) < 7.76 && Math.abs(z + 78) < 7.76;
}

export function keepGroundHeight(x, z, y = 0) {
  if (!insideKeep(x, z)) return sampleTerrain(x, z);
  if (x < -5.05 && z <= KEEP_STAIR.zBottom && z >= KEEP_STAIR.zTop) {
    const t = THREE.MathUtils.clamp((KEEP_STAIR.zBottom - z) / (KEEP_STAIR.zBottom - KEEP_STAIR.zTop), 0, 1);
    const stairY = t * KEEP_UPPER;
    const climbing = y >= stairY - 0.7 || (stairY < 0.9 && y < 0.9);
    return climbing ? stairY : 0;
  }
  return y >= KEEP_UPPER - 0.85 ? KEEP_UPPER : 0;
}

const BUST_NATIVE_HEIGHT = 0.36243;
const BUST_HEIGHT = 1.92;
const PEDESTAL_TOP = 1.66;

async function buildStatue(scene, walls, mobile, gltfLoader) {
  const statue = new THREE.Group();
  const plinth = toon({ color: 0xe8e0d4 });
  const shade = toon({ color: 0xb7aea3 });
  const addMesh = (geo, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    statue.add(mesh);
    return mesh;
  };

  addMesh(new THREE.BoxGeometry(2.15, 0.28, 1.75), plinth, 0, 0.14, 0);
  addMesh(new THREE.BoxGeometry(1.42, 1.22, 1.12), shade, 0, 0.89, 0);
  addMesh(new THREE.BoxGeometry(1.95, 0.16, 1.42), plinth, 0, 1.58, 0);

  const gltf = await gltfLoader.loadAsync("assets/models/statue/swaraj-bust.glb");
  const bust = gltf.scene;
  let draws = 0;
  let faceVerts = 0;
  let vertexColors = false;
  bust.traverse((obj) => {
    if (!obj.isMesh) return;
    draws += 1;
    faceVerts += obj.geometry?.getAttribute("position")?.count || 0;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((mat) => {
      if (!mat) return;
      if (obj.geometry?.getAttribute("color")) {
        mat.vertexColors = true;
        vertexColors = true;
      }
      mat.needsUpdate = true;
    });
    obj.castShadow = !mobile;
    obj.receiveShadow = true;
    obj.frustumCulled = true;
  });
  bust.scale.setScalar(BUST_HEIGHT / BUST_NATIVE_HEIGHT);
  bust.position.set(0, PEDESTAL_TOP, 0);
  bust.rotation.set(0, 0, 0);
  statue.add(bust);

  const rake = new THREE.DirectionalLight(0xfff4e6, 2.15);
  rake.position.set(-3.4, 4.6, 2.8);
  rake.target.position.set(0, 2.55, 0.15);
  rake.castShadow = !mobile;
  scene.add(rake);
  scene.add(rake.target);
  const graze = new THREE.DirectionalLight(0xd7e4f2, 0.38);
  graze.position.set(4.2, 3.6, 1.6);
  graze.target.position.set(0, 2.5, 0);
  scene.add(graze);
  scene.add(graze.target);

  const plaqueMap = canvasTex((g, w, h) => {
    g.fillStyle = "#efe4d2";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#6a5340";
    g.lineWidth = 10;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = "#1a1424";
    g.font = "700 54px Palatino Linotype, Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("Soumya Swaraj", w / 2, h / 2 + 2);
  }, 512, 128);
  const plaque = ownGeo(new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.34, 0.07), toon({ color: 0xd8cbb8 })));
  plaque.position.set(0, 0.78, 0.94);
  plaque.castShadow = true;
  const plaqueFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 0.28),
    new THREE.MeshBasicMaterial({ map: plaqueMap })
  );
  plaqueFace.position.set(0, 0.78, 0.98);
  statue.add(plaque, plaqueFace);
  statue.userData.plaque = plaqueFace;
  scene.add(statue);
  wallBox(walls, 0, 0, 2.5, 2.2, 0, PEDESTAL_TOP + BUST_HEIGHT);
  statue.userData.sculpted = draws === 1;
  statue.userData.faceVerts = faceVerts;
  statue.userData.bust = bust;
  statue.userData.draws = draws;
  statue.userData.vertexColors = vertexColors;
  statue.userData.height = BUST_HEIGHT;
  statue.userData.scale = BUST_HEIGHT / BUST_NATIVE_HEIGHT;
  return statue;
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
    positions.push(x, -2.4, z);
    positions.push(x * 0.985, height * peak, z * 0.985);
    positions.push(Math.cos(a) * (r + thickness), -1.2, Math.sin(a) * (r + thickness));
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
  const mat = toon({ color });
  mat.fog = true;
  mat.side = THREE.DoubleSide;
  if (haze) mat.color.lerp(new THREE.Color(0xf0d2c4), haze);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

function buildHills(scene, mobile) {
  const layers = [
    { radius: 108, height: 13, thickness: 14, color: 0x6f8f62, seed: 0.4, haze: 0.08, parallax: 0.008, segments: mobile ? 48 : 72 },
    { radius: 198, height: 22, thickness: 20, color: 0x5d7d6c, seed: 1.7, haze: 0.22, parallax: 0.018, segments: mobile ? 44 : 64 },
    { radius: 238, height: 32, thickness: 26, color: 0x7d8ea0, seed: 2.9, haze: 0.38, parallax: 0.028, segments: mobile ? 40 : 56 },
    { radius: 286, height: 40, thickness: 32, color: 0xa9b4c2, seed: 4.1, haze: 0.55, parallax: 0.04, segments: mobile ? 36 : 52 },
  ];
  const group = new THREE.Group();
  layers.forEach((layer) => {
    const ridge = makeRidge(layer.radius, layer.height, layer.thickness, layer.segments, layer.color, layer.seed, layer.haze);
    ridge.userData.parallax = layer.parallax;
    group.add(ridge);
    const forest = makeRidge(layer.radius - 5, layer.height * 0.42, layer.thickness * 0.55, layer.segments, 0x3f6844, layer.seed + 0.8, layer.haze * 0.6);
    forest.position.y = 0.4;
    forest.userData.parallax = layer.parallax;
    group.add(forest);
  });
  scene.add(group);
  return {
    update(camera) {
      const dist = Math.hypot(camera.position.x, camera.position.z);
      group.visible = dist < 178;
      const far = dist > 86;
      group.children.forEach((ridge) => {
        const p = far ? 0 : (ridge.userData.parallax || 0);
        ridge.position.x = camera.position.x * p;
        ridge.position.z = camera.position.z * p;
      });
    },
  };
}

function plantHeight(x, z) {
  const reach = 0.9;
  const center = sampleTerrain(x, z);
  const low = Math.min(
    center,
    sampleTerrain(x + reach, z),
    sampleTerrain(x - reach, z),
    sampleTerrain(x, z + reach),
    sampleTerrain(x, z - reach),
  );
  const slope = center - low;
  const hillSink = center > 0.25 ? 0.48 : 0;
  return low - 0.06 - slope * 0.45 - hillSink;
}

function cameraRoofPad(spec) {
  if (spec.castle) return 2.2;
  if (spec.roof === "steep") return 3.15;
  if (spec.roof === "flat") return 1.35;
  return 1.85;
}

function treeBlock(blockers, x, z, radius, height) {
  const y = sampleTerrain(x, z);
  blockers.push({
    minX: x - radius,
    maxX: x + radius,
    minZ: z - radius,
    maxZ: z + radius,
    minY: y - 0.2,
    maxY: y + height,
  });
}

function makeCameraBlockers() {
  const blockers = [];
  const add = (spec) => {
    if (!spec?.w || !spec?.d || !spec?.h) return;
    const y = sampleTerrain(spec.x, spec.z);
    const roof = spec.castle ? 6.2 : spec.roof === "flat" ? 1.8 : 3.1;
    const pad = cameraRoofPad(spec);
    blockers.push({
      minX: spec.x - spec.w / 2 - pad,
      maxX: spec.x + spec.w / 2 + pad,
      minZ: spec.z - spec.d / 2 - pad,
      maxZ: spec.z + spec.d / 2 + pad,
      minY: y - 0.4,
      maxY: y + spec.h + roof + 0.35,
    });
  };
  BUILDINGS.forEach(add);
  return blockers;
}

function clearPlanting(x, z, pad) {
  if (onRoad(x, z, ROADS, pad)) return false;
  if (Math.abs(x) < 21 + pad && Math.abs(z + 78) < 21 + pad) return false;
  if (BUILDINGS.some(b => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad)) return false;
  for (const plot of [GUILD_PLOT, BIRD_PLOT]) {
    if (Math.abs(x - plot.x) < plot.w / 2 + pad && Math.abs(z - plot.z) < plot.d / 2 + pad) return false;
  }
  return !HILL_ROADS.some(({ax, az, bx, bz, half}) => {
    const dx = bx - ax, dz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    return Math.hypot(x - ax - t * dx, z - az - t * dz) < half + pad;
  });
}

function dressGround(scene, mobile, cameraBlockers) {
  const spots = [
    ["stall-red", -10, 12, 2.4], ["stall-green", 13, 13, 2.4], ["cart", -15, 13, 2.3],
    ["lantern", -6.2, 15, 1.8], ["lantern", 9.6, 18.4, 1.8],
    ["lantern", -6.2, -18, 1.8], ["lantern", 6.2, -18, 1.8],
    ["tree", -10, -20, 2.5], ["tree-high-round", 10, -20, 2.4],
    ["tree-high", -17.1, 19, 2.4], ["tree-high-round", 16, 18, 2.3],
    ["tree-high", -32, 15, 2.4], ["tree-high-round", 32, 15, 2.4],
    ["tree", -9, 46, 2.5], ["tree-high", 9, 46, 2.6],
    ["tree-high", 9.4, 81, 2.7], ["tree-high-round", -9.2, 80.5, 2.8],
    ["tree-high", -78, -24, 2.9], ["tree-high", 78, -28, 2.9],
    ["tree-high", -33, -6, 2.5], ["tree-high-round", 33, -6, 2.5],
    ["tree-high", -33, -46, 2.4], ["tree-high-round", 33, -46, 2.6],
    ["tree", -26, 64, 2.6], ["tree-high", 26, 66, 2.7],
    ["tree-crooked", -32, -54, 2.4], ["tree-high", 32, -54, 2.5],
    ["hedge-large", -7, 20, 2.2], ["hedge", 7, 20, 2.2],
    ["stall", 23, 7, 2.3], ["fence", -22, 7, 2.5],
  ];
  const used = mobile ? spots.slice(0, 18) : spots;
  const placements = [];
  const sources = new Map();
  const sourceFor = (file) => {
    if (!sources.has(file)) sources.set(file, place(file, 0, 0, 0, 0, 1));
    return sources.get(file);
  };
  used.forEach(([name, x, z, scale]) => {
    if (!clearPlanting(x, z, name.startsWith("tree") ? 2 : 1)) return;
    if (name.startsWith("tree")) treeBlock(cameraBlockers, x, z, scale * 0.48, scale * 2.2);
    const file = `assets/models/town/${name}.glb`;
    placements.push({
      file,
      x,
      y: plantHeight(x, z),
      z,
      rot: 0,
      scale,
      source: sourceFor(file),
      model: place(file, x, plantHeight(x, z), z, 0, scale),
    });
  });
  const fountain = place("assets/models/town/fountain-round-detail.glb", -24, 0, -6.4, 0, 1.85);
  if (fountain) scene.add(fountain);

  const ring = mobile ? 16 : 28;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2 + 0.15;
    const r = 86 + (i % 4) * 5;
    const tx = Math.cos(a) * r;
    const tz = Math.sin(a) * r;
    if (!clearPlanting(tx, tz, 3.5)) continue;
    const file = i % 3 === 0 ? "assets/models/castle/tree-large.glb" : i % 2 ? "assets/models/town/tree-high.glb" : "assets/models/town/tree-high-round.glb";
    const scale = 3.1 + (i % 3) * 0.35;
    treeBlock(cameraBlockers, tx, tz, scale * 0.48, scale * 2.2);
    placements.push({
      file,
      x: tx,
      y: plantHeight(tx, tz),
      z: tz,
      rot: a,
      scale,
      source: sourceFor(file),
      model: place(file, tx, plantHeight(tx, tz), tz, a, scale),
    });
  }
  instancePlacements(scene, placements);

  const hills = buildHills(scene, mobile);

  return hills;
}

export async function buildTown(scene, textureLoader, gltfLoader, mobile = false, onProgress) {
  const files = [...TOWN_FILES, ...CASTLE_FILES];
  let streetDone = 0;
  let streetTotal = files.length;
  let furnDone = 0;
  let furnTotal = FURNITURE.length;
  const reportLoad = () => {
    const street = streetTotal ? streetDone / streetTotal : 1;
    const rooms = furnTotal ? furnDone / furnTotal : 1;
    onProgress?.(street * 0.82 + rooms * 0.18, rooms < 1 && street >= 1 ? "Furnishing rooms" : "Loading streets");
  };
  const imageLoader = new THREE.ImageLoader();
  const [cobble, wordmark, icon, keepKit] = await Promise.all([
    textureLoader.loadAsync("assets/textures/cobble_diff_1k.jpg"),
    imageLoader.loadAsync("assets/brand/evergrow-wordmark.png"),
    imageLoader.loadAsync("portfolio/justedit.png"),
    loadKeepKit(textureLoader),
    loadKit(gltfLoader, files, mobile, (done, total) => {
      streetDone = done;
      streetTotal = total;
      reportLoad();
    }),
    loadKit(gltfLoader, FURNITURE, mobile, (done, total) => {
      furnDone = done;
      furnTotal = total;
      reportLoad();
    }),
  ]);
  evergrowLogo = wordmark;
  justEditLogo = icon;
  const walls = [];
  const doors = [];
  const spots = [];
  const labels = [];
  const indoorCameraBoxes = [];
  const interiorPieces = {};
  const floorMap = woodFloorTex();

  scene.fog = new THREE.Fog(0xf0d2c4, mobile ? 86 : 120, mobile ? 210 : 280);

  const grassMap = animeGrass();
  const terrain = buildTerrainMesh(scene, mobile, grassMap);

  cobble.wrapS = cobble.wrapT = THREE.RepeatWrapping;
  cobble.colorSpace = THREE.SRGBColorSpace;
  const pavement = new THREE.Group();
  const cobbleMaterial = toon({ map: cobble });
  const paved = (w, d, x, z, y) => {
    const geo = new THREE.PlaneGeometry(w, d);
    const { uv, position } = geo.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + position.getX(i)) / 3.4, (position.getY(i) - z) / 3.4);
    const mesh = new THREE.Mesh(geo, cobbleMaterial);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    pavement.add(mesh);
  };
  ROADS.forEach(({ w, d, x, z }, i) => paved(w, d, x, z, 0.022 + i * 0.0004));
  paved(28, 28, 0, 0, 0.035);
  paved(3.3, 5, 5.3, 14.5, 0.021);
  BUILDINGS.forEach(spec => {
    const edge = spec.z + spec.d / 2;
    const kerb = nearestStreet({ x: spec.x, z: edge + 1.7 });
    const length = kerb.z - edge;
    if (length > 0) paved(spec.castle ? 3.8 : 2.4, length, spec.x, edge + length / 2, 0.02);
  });
  scene.add(mergeStatic(pavement));

  const streamer = createStreamer(scene, { mobile });
  const spawn = { x: 0, z: 9 };
  let keepGroup = null;
  BUILDINGS.forEach((spec) => {
    if (spec.castle) {
      keepGroup = buildKeep(scene, spec, walls, doors, spots, labels, keepKit);
      return;
    }
    registerEnterable(scene, spec, walls, doors, spots, labels);
    const preview = furnishHouse(null, spec);
    interiorPieces[spec.id] = (preview.boxes || []).map((box) => box.name);
    const groundY = sampleTerrain(spec.x, spec.z);
    toWorldBoxes(preview.collisions || [], spec, groundY).forEach((box) => {
      walls.push({ ...box, houseId: spec.id });
    });
    toWorldBoxes(preview.cameraBoxes || [], spec, groundY).forEach((box) => {
      indoorCameraBoxes.push({ ...box, houseId: spec.id });
    });
    disposeDetached(preview.group);
    streamer.addPending(spec.x, spec.z, {
      silhouette: makeSilhouette(spec),
      build: () => buildHouse(scene, spec, floorMap),
    });
  });
  buildTownHallFront(scene);
  const cameraBlockers = makeCameraBlockers();
  streamer.ensureAround(spawn.x, spawn.z);
  const statue = await buildStatue(scene, walls, mobile, gltfLoader);
  const billboards = placeBillboards(scene, walls);
  const ridges = dressGround(scene, mobile, cameraBlockers);
  const hills = {
    update(camera) {
      terrain.update(camera);
      ridges.update(camera);
    },
  };

  scene.add(new THREE.HemisphereLight(0xfff0f6, 0x6d8a62, 1.22));
  const sun = new THREE.DirectionalLight(0xffe6c4, 1.95);
  sun.position.set(38, 48, 22);
  sun.castShadow = !mobile;
  if (!mobile) {
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -42;
    sun.shadow.camera.right = 42;
    sun.shadow.camera.top = 42;
    sun.shadow.camera.bottom = -42;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 140;
    sun.shadow.camera.updateProjectionMatrix();
  }
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xc5dcff, 0.46);
  fill.position.set(-24, 20, -10);
  scene.add(fill);

  const destinations = [
    { id: "square", x: 3.7, z: 3.7 },
    { id: "north", x: 0, z: -16 },
    { id: "south", x: 0, z: 20 },
    { id: "east", x: 20, z: 0 },
    { id: "west", x: -20, z: 0 },
    { id: "hall", x: 0, z: -22 },
    { id: "gate", x: 0, z: -54 },
    { id: "inn", x: 28, z: 34 },
    { id: "shop", x: -28, z: 34 },
    { id: "studio", x: 36, z: 8 },
    { id: "archive", x: -36, z: 8 },
    { id: "air", x: 54, z: 36 },
    { id: "atelier", x: -28, z: -16 },
    { id: "bakery", x: 28, z: -16 },
  ];
  const { nodes, edges } = streetGraph(destinations);
  for (const dest of destinations) {
    const stop = nearestStreet(dest);
    const kerb = nodes.find(node => node.x === stop.x && node.z === stop.z);
    edges.push([kerb.id, dest.id]);
    nodes.push(dest);
  }

  return {
    walls,
    cameraBlockers,
    indoorCameraBoxes,
    interiorPieces,
    doors,
    spots,
    labels,
    nodes,
    edges,
    roads: ROADS,
    npcRoutes: NPC_ROUTES,
    statue: {
      x: 0,
      z: 0,
      sculpted: !!statue?.userData.sculpted,
      faceVerts: statue?.userData.faceVerts || 0,
      draws: statue?.userData.draws || 0,
      vertexColors: !!statue?.userData.vertexColors,
      height: statue?.userData.height || 0,
      scale: statue?.userData.scale || 0,
      bust: statue?.userData.bust || null,
      group: statue,
    },
    billboards,
    hills,
    showInteriors(focus) {
      const near = mobile ? 34 : 42;
      if (keepGroup?.userData.interior) {
        keepGroup.userData.interior.visible = Math.hypot(focus.x - keepGroup.position.x, focus.z - keepGroup.position.z) < near;
      }
    },
    followSun(focus) {
      if (!sun.castShadow) return;
      sun.position.set(focus.x + 38, 48, focus.z + 22);
      sun.target.position.set(focus.x, 0, focus.z);
      sun.target.updateMatrixWorld();
    },
    carSpawn: { x: 5.4, z: 14.2, yaw: Math.PI },
    // Launch over the long axis of the island, away from the east boundary.
    planeSpawn: { x: 77, z: 68, yaw: -Math.PI / 2 },
    bounds: 112,
    stream: streamer,
    sampleTerrain,
    indoorAt(x, z) {
      return BUILDINGS.find((b) => Math.abs(x - b.x) < b.w / 2 - 0.45 && Math.abs(z - b.z) < b.d / 2 - 0.35) || null;
    },
    groundHeight(x, z, y = 0) {
      const keep = keepGroundHeight(x, z, y);
      return keep;
    },
    keep: {
      upper: KEEP_UPPER,
      stair: KEEP_STAIR,
      landing: KEEP_LANDING,
    },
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
