import * as THREE from "three";
import { STATIONS } from "./content.js";

const INK = 0x1a1714;
const PAPER = 0xf3ead8;
const GOLD = 0xc9a86b;
const CREAM = 0xe8dcc4;

function loadTex(loader, path, repeatX, repeatY) {
  const tex = loader.load(path);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function skyTexture() {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 512;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, "#4f7390");
  grd.addColorStop(0.28, "#8eafc2");
  grd.addColorStop(0.52, "#d5c7ad");
  grd.addColorStop(0.78, "#e4c99a");
  grd.addColorStop(1, "#c9ae82");
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function waterTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#1f5f72";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 28; i++) {
    g.strokeStyle = `rgba(186, 214, 214, ${0.08 + (i % 5) * 0.03})`;
    g.lineWidth = 2;
    g.beginPath();
    const y = 8 + i * 9;
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) {
      g.lineTo(x, y + Math.sin((x + i * 18) * 0.08) * 3.2);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeLabel(text) {
  const c = document.createElement("canvas");
  c.width = 768;
  c.height = 160;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 768, 160);
  g.fillStyle = "rgba(243, 234, 216, 0.96)";
  g.fillRect(18, 34, 732, 92);
  g.strokeStyle = "#1a1714";
  g.lineWidth = 2;
  g.strokeRect(18, 34, 732, 92);
  g.fillStyle = "#c9a86b";
  g.fillRect(18, 34, 8, 92);
  g.fillStyle = "#1a1714";
  g.font = "500 42px Palatino Linotype, Palatino, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 394, 82, 680);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex,
    depthTest: false,
    transparent: true,
  }));
  sprite.scale.set(4.6, 0.96, 1);
  sprite.name = "station-label";
  sprite.renderOrder = 3;
  sprite.visible = false;
  return sprite;
}

function glyphTexture(kind, ink = "#1a1714") {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#f6efe2";
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 10;
  g.lineJoin = "round";
  g.lineCap = "round";
  if (kind === 0) {
    g.beginPath();
    g.arc(128, 128, 58, 0, Math.PI * 2);
    g.stroke();
  } else if (kind === 1) {
    g.strokeRect(70, 70, 116, 116);
  } else if (kind === 2) {
    g.beginPath();
    g.moveTo(128, 58);
    g.lineTo(198, 188);
    g.lineTo(58, 188);
    g.closePath();
    g.stroke();
  } else if (kind === 3) {
    g.beginPath();
    g.moveTo(128, 54);
    g.lineTo(176, 128);
    g.lineTo(128, 202);
    g.lineTo(80, 128);
    g.closePath();
    g.stroke();
  } else {
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * ((Math.PI * 2) / 5);
      const x = 128 + Math.cos(a) * 64;
      const y = 128 + Math.sin(a) * 64;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
      const b = a + Math.PI / 5;
      g.lineTo(128 + Math.cos(b) * 28, 128 + Math.sin(b) * 28);
    }
    g.closePath();
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function setupAtmosphere(scene, renderer, mobilePerf) {
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0xd5c4a4, 92, 188);

  const hemi = new THREE.HemisphereLight(0xfff1d8, 0x5a6450, 0.98);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffd7a4, 2.45);
  sun.position.set(42, 38, 22);
  if (!mobilePerf) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 130;
    sun.shadow.camera.left = -52;
    sun.shadow.camera.right = 52;
    sun.shadow.camera.top = 52;
    sun.shadow.camera.bottom = -52;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.025;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xa9c4d8, 0.32);
  fill.position.set(-28, 14, -16);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffe8c8, 0.22);
  rim.position.set(-8, 10, 36);
  scene.add(rim);

  renderer.toneMappingExposure = 1.16;
}

export function buildIsland(scene, loader) {
  const grass = loadTex(loader, "assets/textures/grass_diff_1k.jpg", 18, 18);
  const stone = loadTex(loader, "assets/textures/stone_diff_1k.jpg", 12, 12);
  const marble = loadTex(loader, "assets/textures/marble_diff_1k.jpg", 5, 5);
  const waterMap = waterTexture();

  const water = new THREE.Mesh(
    new THREE.CircleGeometry(170, 80),
    new THREE.MeshStandardMaterial({
      map: waterMap,
      color: 0x2a7a8c,
      roughness: 0.16,
      metalness: 0.28,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -2.7;
  water.name = "water";
  scene.add(water);

  const cliff = new THREE.Mesh(
    new THREE.CylinderGeometry(56.5, 62.5, 2.4, 72, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xb59a72, roughness: 0.94, side: THREE.DoubleSide })
  );
  cliff.position.y = -1.85;
  scene.add(cliff);

  const shelf = new THREE.Mesh(
    new THREE.CylinderGeometry(58.4, 61.2, 1.1, 72),
    new THREE.MeshStandardMaterial({ color: 0xc4a97a, roughness: 0.92 })
  );
  shelf.position.y = -2.05;
  scene.add(shelf);

  const garden = new THREE.Mesh(
    new THREE.CylinderGeometry(52.8, 54.2, 1.7, 72),
    new THREE.MeshStandardMaterial({ map: grass, color: 0xa7b57e, roughness: 0.94 })
  );
  garden.position.y = -0.78;
  garden.receiveShadow = true;
  scene.add(garden);

  const terrace = new THREE.Mesh(
    new THREE.CylinderGeometry(28.4, 28.8, 0.34, 56),
    new THREE.MeshStandardMaterial({ map: stone, color: 0xd2c6b2, roughness: 0.78 })
  );
  terrace.position.y = 0.1;
  terrace.receiveShadow = true;
  scene.add(terrace);

  const plaza = new THREE.Mesh(
    new THREE.CylinderGeometry(9.6, 9.6, 0.18, 48),
    new THREE.MeshStandardMaterial({ map: marble, color: 0xf4ead8, roughness: 0.46 })
  );
  plaza.position.y = 0.26;
  plaza.receiveShadow = true;
  scene.add(plaza);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(9.7, 0.07, 8, 56),
    new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.32, metalness: 0.58 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.36;
  scene.add(ring);

  const pathMat = new THREE.MeshStandardMaterial({ map: stone, color: 0xe8dcc8, roughness: 0.74 });
  const goldMat = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.36, metalness: 0.5 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xb9a888, roughness: 0.82 });

  STATIONS.forEach((s) => {
    if (s.id === "pier") return;
    const len = Math.hypot(s.x, s.z);
    const path = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.09, len - 5.6), pathMat);
    path.position.set(s.x / 2, 0.13, s.z / 2);
    path.rotation.y = Math.atan2(s.x, s.z);
    path.receiveShadow = true;
    scene.add(path);

    const left = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, len - 5.6), curbMat);
    left.position.copy(path.position);
    left.position.x += Math.cos(path.rotation.y) * 1.48;
    left.position.z -= Math.sin(path.rotation.y) * 1.48;
    left.rotation.y = path.rotation.y;
    scene.add(left);
    const right = left.clone();
    right.position.copy(path.position);
    right.position.x -= Math.cos(path.rotation.y) * 1.48;
    right.position.z += Math.sin(path.rotation.y) * 1.48;
    scene.add(right);

    const rule = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, len - 5.6), goldMat);
    rule.position.copy(path.position);
    rule.position.y = 0.19;
    rule.rotation.y = path.rotation.y;
    scene.add(rule);
  });
}

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...extras });
}

function addBox(group, w, h, d, material, x, y, z, cast = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addColumn(group, material, x, z, h = 3.4, r = 0.18) {
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.04, h, 16), material);
  shaft.position.set(x, h / 2 + 0.22, z);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  group.add(shaft);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.1, r + 0.14, 0.18, 16), material);
  base.position.set(x, 0.28, z);
  base.castShadow = true;
  group.add(base);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.12, r + 0.06, 0.16, 16), material);
  cap.position.set(x, h + 0.24, z);
  cap.castShadow = true;
  group.add(cap);
  return shaft;
}

function addGable(group, width, depth, rise, wallMat, roofMat, y, z) {
  const slope = Math.atan2(rise, depth / 2);
  const slab = Math.hypot(depth / 2, rise) + 0.28;
  const left = new THREE.Mesh(new THREE.BoxGeometry(width + 0.42, 0.12, slab), roofMat);
  left.position.set(0, y + rise * 0.5, z - depth / 4);
  left.rotation.x = -slope;
  left.castShadow = true;
  left.receiveShadow = true;
  group.add(left);
  const right = left.clone();
  right.position.z = z + depth / 4;
  right.rotation.x = slope;
  group.add(right);

  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const gableMat = wallMat.clone();
  gableMat.side = THREE.DoubleSide;
  const front = new THREE.Mesh(new THREE.ShapeGeometry(shape), gableMat);
  front.position.set(0, y, z + depth / 2);
  front.castShadow = true;
  group.add(front);
  const back = front.clone();
  back.position.z = z - depth / 2;
  group.add(back);

  const ridge = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.1, 0.16), roofMat);
  ridge.position.set(0, y + rise + 0.02, z);
  ridge.castShadow = true;
  group.add(ridge);
  return y + rise;
}

function addArch(group, material, x, y, z, w, h) {
  const shape = new THREE.Shape();
  const r = w / 2;
  shape.moveTo(-r, 0);
  shape.lineTo(-r, h - r);
  shape.absarc(0, h - r, r, Math.PI, 0, true);
  shape.lineTo(r, 0);
  shape.closePath();
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function addWindow(group, glass, trim, x, y, z, w = 1.15, h = 1.35) {
  addBox(group, w + 0.12, h + 0.12, 0.08, trim, x, y, z - 0.01, false);
  addBox(group, w, h, 0.05, glass, x, y, z + 0.02, false);
  addBox(group, 0.05, h, 0.06, trim, x, y, z + 0.04, false);
  addBox(group, w, 0.05, 0.06, trim, x, y, z + 0.04, false);
}

export function stationBuilding(scene, station, materials, addCollider) {
  const group = new THREE.Group();
  group.position.set(station.x, 0, station.z);
  group.rotation.y = Math.atan2(station.x, station.z);

  const wall = materials.wall.clone();
  const roof = materials.roof.clone();
  const trim = materials.trim;
  const glass = materials.glass;
  const ink = materials.ink;

  const palettes = {
    harbor: [0xf6efe2, 0x2a3d4e],
    dhanbad: [0xead7b4, 0x6a4630],
    clan: [0xcbb9a6, 0x4a2c28],
    campus: [0xe6ecdc, 0x2c4638],
    vault: [0xd8dee6, 0x1b2430],
    agents: [0xe8e2f0, 0x2a2440],
    foundry: [0xf2e4c6, 0x6e4518],
    studio: [0xfff8ea, 0x1a1714],
    glyphs: [0xf4ecf8, 0x3a2850],
    tea: [0xead9bc, 0x5c3824],
    pier: [0xf4ecdc, 0x243444],
  };
  const [wallColor, roofColor] = palettes[station.id] || [PAPER, INK];
  wall.color.set(wallColor);
  roof.color.set(roofColor);
  roof.roughness = 0.48;

  addBox(group, 8.2, 0.22, 7.4, materials.stone, 0, 0.12, 0.2);
  addBox(group, 7.4, 0.14, 1.3, materials.stone, 0, 0.28, 3.7);

  const form = station.form || "atelier";
  let labelY = 5.4;

  if (form === "gate" || form === "pier") {
    addBox(group, 7.6, 0.18, 6.4, materials.marble, 0, 0.28, 0.1);
    addColumn(group, materials.marble, -2.7, 2.55, 3.55, 0.2);
    addColumn(group, materials.marble, 2.7, 2.55, 3.55, 0.2);
    addColumn(group, materials.marble, -2.7, -1.95, 3.55, 0.2);
    addColumn(group, materials.marble, 2.7, -1.95, 3.55, 0.2);
    addBox(group, 6.6, 0.2, 0.7, trim, 0, 3.96, 2.55);
    addBox(group, 6.6, 0.2, 0.7, trim, 0, 3.96, -1.95);
    addBox(group, 7.1, 0.14, 5.5, roof, 0, 4.18, 0.28);
    addGable(group, 7.1, 5.6, 0.95, wall, roof, 4.24, 0.28);
    addBox(group, 1.55, 0.72, 0.08, materials.paper, 0, 2.05, -2.85, false);
    addBox(group, 1.7, 0.08, 0.1, trim, 0, 2.45, -2.82, false);
    labelY = 5.55;
  } else if (form === "vault") {
    addBox(group, 6.9, 4.05, 5.6, wall, 0, 2.22, -0.15);
    addBox(group, 7.4, 0.22, 6.1, trim, 0, 4.32, -0.15);
    addGable(group, 7.3, 6.0, 1.35, wall, roof, 4.4, -0.15);
    addBox(group, 1.7, 2.55, 0.14, ink, 0, 1.48, 2.7);
    addArch(group, ink, 0, 2.72, 2.78, 1.7, 0.85);
    addBox(group, 0.18, 0.18, 0.08, trim, 0.52, 1.45, 2.8, false);
    addWindow(group, glass, trim, -2.15, 2.35, 2.68, 1.05, 1.15);
    addWindow(group, glass, trim, 2.15, 2.35, 2.68, 1.05, 1.15);
    addBox(group, 6.9, 0.18, 0.28, trim, 0, 3.95, 2.68, false);
    labelY = 5.85;
  } else if (form === "studio") {
    addBox(group, 7.05, 3.35, 0.22, wall, 0, 1.92, -2.55);
    addBox(group, 0.22, 3.35, 5.3, wall, -3.42, 1.92, 0);
    addBox(group, 0.22, 3.35, 5.3, wall, 3.42, 1.92, 0);
    addGable(group, 7.3, 5.7, 1.45, wall, roof, 3.58, -0.05);
    addWindow(group, glass, trim, -1.55, 2.15, -2.42, 1.7, 1.35);
    addWindow(group, glass, trim, 1.55, 2.15, -2.42, 1.7, 1.35);
    addBox(group, 6.7, 0.16, 0.22, ink, 0, 3.48, 2.45);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.075, 10, 28), ink);
    frame.position.set(0, 1.78, 2.55);
    frame.castShadow = true;
    group.add(frame);
    const easel = addBox(group, 0.08, 1.5, 0.08, materials.wood, -2.2, 0.95, 1.4);
    easel.rotation.z = 0.08;
    addBox(group, 0.9, 1.1, 0.06, materials.paper, -2.2, 1.45, 1.48, false);
    labelY = 5.2;
  } else if (form === "grove") {
    addBox(group, 6.8, 0.16, 6.4, materials.marble, 0, 0.28, 0.15);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      addColumn(group, materials.marble, Math.cos(a) * 2.55, Math.sin(a) * 2.55 - 0.15, 3.35, 0.15);
    }
    const beam = new THREE.Mesh(
      new THREE.TorusGeometry(2.55, 0.1, 8, 28),
      trim
    );
    beam.rotation.x = Math.PI / 2;
    beam.position.set(0, 3.62, -0.15);
    beam.castShadow = true;
    group.add(beam);
    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.78, 0.52, 20),
      materials.marble
    );
    well.position.set(0, 0.52, -0.15);
    well.castShadow = true;
    group.add(well);
    const wellCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.4, 0.07, 16),
      materials.ink
    );
    wellCap.position.set(0, 0.8, -0.15);
    group.add(wellCap);
    for (let i = 0; i < 5; i++) {
      const a = -0.72 + i * 0.36;
      const px = Math.sin(a) * 3.05;
      const pz = Math.cos(a) * 3.05;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.02, 0.07), trim);
      frame.position.set(px, 1.92, pz);
      frame.rotation.y = a;
      frame.castShadow = true;
      group.add(frame);
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(0.86, 0.86),
        new THREE.MeshStandardMaterial({ map: glyphTexture(i), roughness: 0.55 })
      );
      plaque.position.set(px + Math.sin(a) * 0.05, 1.92, pz + Math.cos(a) * 0.05);
      plaque.rotation.y = a;
      plaque.castShadow = true;
      group.add(plaque);
    }
    addGable(group, 6.2, 5.8, 0.95, wall, roof, 3.68, -0.15);
    labelY = 5.05;
  } else if (form === "ruin") {
    addBox(group, 5.4, 2.35, 4.4, wall, -0.7, 1.38, -0.2);
    addBox(group, 2.1, 1.15, 3.6, wall, 2.45, 0.78, 0.35);
    const fallen = addBox(group, 4.2, 0.16, 2.8, roof, -1.1, 2.55, -0.5);
    fallen.rotation.z = 0.18;
    fallen.rotation.x = -0.08;
    addColumn(group, materials.stone, -2.4, 2.15, 2.6, 0.16);
    addColumn(group, materials.stone, 2.55, 2.05, 1.35, 0.16);
    addBox(group, 1.5, 0.16, 1.5, ink, 2.5, 0.2, 2.55, false);
    addBox(group, 0.9, 0.55, 0.7, wall, -2.8, 0.48, 2.2);
    labelY = 4.35;
  } else if (form === "terrace") {
    addBox(group, 7.3, 2.85, 4.5, wall, 0, 1.62, -0.55);
    addGable(group, 7.6, 5.0, 1.2, wall, roof, 3.05, -0.55);
    addBox(group, 7.4, 0.16, 1.8, materials.stone, 0, 0.38, 2.55);
    addBox(group, 7.4, 0.55, 0.12, materials.stone, 0, 0.72, 3.4);
    addWindow(group, glass, trim, -2.05, 1.95, 1.74);
    addWindow(group, glass, trim, 2.05, 1.95, 1.74);
    addBox(group, 1.25, 2.05, 0.1, ink, 0, 1.28, 1.74);
    labelY = 4.85;
  } else if (form === "court") {
    addBox(group, 5.4, 2.15, 3.8, wall, 0, 1.28, -0.85);
    addGable(group, 5.8, 4.3, 1.05, wall, roof, 2.36, -0.85);
    addColumn(group, materials.wood, -2.15, 2.15, 2.35, 0.1);
    addColumn(group, materials.wood, 2.15, 2.15, 2.35, 0.1);
    addBox(group, 4.8, 0.1, 0.18, materials.wood, 0, 2.52, 2.15);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.1, 18), materials.wood);
    table.position.set(0, 0.74, 2.05);
    table.castShadow = true;
    group.add(table);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.12, 10), materials.paper);
    cup.position.set(0.18, 0.86, 2.05);
    group.add(cup);
    labelY = 4.25;
  } else {
    addBox(group, 6.5, 3.15, 4.9, wall, 0, 1.78, -0.35);
    addGable(group, 6.9, 5.3, 1.35, wall, roof, 3.35, -0.35);
    addColumn(group, materials.marble, -2.45, 2.25, 3.15, 0.16);
    addColumn(group, materials.marble, 2.45, 2.25, 3.15, 0.16);
    addBox(group, 5.5, 0.14, 0.5, trim, 0, 3.48, 2.25);
    addBox(group, 1.25, 2.15, 0.1, ink, 0, 1.32, 2.14);
    addArch(group, ink, 0, 2.38, 2.2, 1.25, 0.62);
    addWindow(group, glass, trim, -1.9, 2.12, 2.14);
    addWindow(group, glass, trim, 1.9, 2.12, 2.14);
    labelY = 5.05;
  }

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.34, 0.86, 14),
    materials.trim
  );
  plinth.position.set(2.85, 0.55, 3.05);
  plinth.castShadow = true;
  group.add(plinth);

  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.2),
    new THREE.MeshStandardMaterial({
      color: station.comic ? 0xf3d24a : 0xf4efe4,
      emissive: station.comic ? 0x6a5410 : 0x3a3424,
      roughness: 0.28,
      metalness: 0.15,
    })
  );
  gem.position.set(2.85, 1.2, 3.05);
  gem.name = "gem";
  group.add(gem);

  const label = makeLabel(station.title);
  label.position.set(0, labelY, 2.9);
  group.add(label);

  addCollider(station.x, station.z, form === "court" ? 2.4 : 3.15);
  scene.add(group);
  return group;
}

export function makeMaterials(loader) {
  const plaster = loadTex(loader, "assets/textures/plaster_diff_1k.jpg", 2.4, 2.4);
  const stone = loadTex(loader, "assets/textures/stone_diff_1k.jpg", 2.2, 2.2);
  const marble = loadTex(loader, "assets/textures/marble_diff_1k.jpg", 1.2, 1.2);
  const wood = loadTex(loader, "assets/textures/wood_diff_1k.jpg", 1.2, 1.2);

  return {
    wall: new THREE.MeshStandardMaterial({ map: plaster, color: 0xf4ecdc, roughness: 0.84 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x243444, roughness: 0.5, metalness: 0.08 }),
    stone: new THREE.MeshStandardMaterial({ map: stone, color: 0xd9d0c2, roughness: 0.78 }),
    marble: new THREE.MeshStandardMaterial({ map: marble, color: 0xf6efe2, roughness: 0.4 }),
    wood: new THREE.MeshStandardMaterial({ map: wood, color: 0x8a5a38, roughness: 0.68 }),
    trim: new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.34, metalness: 0.52 }),
    paper: new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.72 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x8eafc0,
      roughness: 0.1,
      metalness: 0.22,
      transparent: true,
      opacity: 0.62,
    }),
    ink: new THREE.MeshStandardMaterial({ color: INK, roughness: 0.52 }),
  };
}

export function makeBlobShadow() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 8, 64, 64, 60);
  grd.addColorStop(0, "rgba(20,16,12,0.42)");
  grd.addColorStop(1, "rgba(20,16,12,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.04;
  return mesh;
}
