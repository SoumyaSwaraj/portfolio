import * as THREE from "three";
import { meadowGradient, toon } from "./toon.js";

import { ROADS as TOWN_ROADS, HILL_ROADS, GUILD_PLOT, BIRD_PLOT } from "./streets.js";
export { HILL_ROADS };

export const HILLS = [
  { id: "south", x: 0, z: 98, r: 24, h: 7.4 },
  { id: "west", x: -96, z: 62, r: 22, h: 6.6 },
  { id: "east", x: 98, z: 36, r: 21, h: 6.8 },
  { id: "northwest", x: -94, z: -58, r: 20, h: 6.2 },
  { id: "northeast", x: 96, z: -54, r: 20, h: 6.4 },
];

function smoothstep(t) {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function onTownRoad(x, z, pad = 0.4) {
  return TOWN_ROADS.some((road) => Math.abs(x - road.x) <= road.w / 2 + pad && Math.abs(z - road.z) <= road.d / 2 + pad);
}

function distToSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
  const px = ax + dx * t;
  const pz = az + dz * t;
  return { t, d: Math.hypot(x - px, z - pz) };
}

function hillHeight(x, z) {
  let h = 0;
  for (const hill of HILLS) {
    const d = Math.hypot(x - hill.x, z - hill.z);
    if (d >= hill.r) continue;
    h = Math.max(h, hill.h * smoothstep(1 - d / hill.r));
  }
  return h;
}

function flattenMask(x, z) {
  const r = Math.hypot(x, z);
  let flat = r < 70 ? 1 : r > 84 ? 0 : 1 - (r - 70) / 14;
  if (onTownRoad(x, z, 1.1)) flat = 1;
  if (Math.abs(x) < 22 && z < -54 && z > -102) flat = 1;
  if (Math.abs(x - 68) < 28 && z > 40 && z < 84) flat = 1;
  if (Math.abs(x) < 16 && Math.abs(z) < 16) flat = 1;
  for (const plot of [GUILD_PLOT, BIRD_PLOT]) {
    if (Math.abs(x - plot.x) < plot.w / 2 + 3 && Math.abs(z - plot.z) < plot.d / 2 + 3) flat = 1;
  }
  return flat;
}

export function sampleTerrain(x, z) {
  let h = hillHeight(x, z) * (1 - flattenMask(x, z));
  for (const road of HILL_ROADS) {
    const hit = distToSegment(x, z, road.ax, road.az, road.bx, road.bz);
    if (hit.d >= road.half + 5) continue;
    const climb = smoothstep(hit.t) * road.peak;
    // Keep the entire paved deck level across both axles. Blend only the
    // shoulders into the meadow, instead of suspending the road on a ridge.
    const blend = 1 - smoothstep((hit.d - road.half) / 5);
    h = h * (1 - blend) + climb * blend;
  }
  return h;
}

export function terrainGrade(x, z, yaw) {
  const step = 1.1;
  const fx = x + Math.sin(yaw) * step;
  const fz = z + Math.cos(yaw) * step;
  const bx = x - Math.sin(yaw) * step;
  const bz = z - Math.cos(yaw) * step;
  return (sampleTerrain(fx, fz) - sampleTerrain(bx, bz)) / (step * 2);
}

function grassTint(h, x = 0, z = 0) {
  const meadow = new THREE.Color(0x7d9a62);
  const slope = new THREE.Color(0x6f8d58);
  const dry = new THREE.Color(0x8f9468);
  const t = THREE.MathUtils.clamp((h - 0.2) / 6.2, 0, 1);
  const color = meadow.clone().lerp(slope, t * 0.55).lerp(dry, Math.max(0, t - 0.62) * 0.7);
  const patch = Math.sin(x * 0.17 + z * 0.11) * 0.07
    + Math.sin(x * 0.07 - z * 0.13) * 0.05
    + Math.sin(x * 0.31 + z * 0.23) * 0.028;
  color.offsetHSL(0.022 * patch, 0.04 * patch, patch);
  return color;
}

function tileGeometry(x0, z0, size, segs) {
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + x0;
    const z = pos.getZ(i) + z0;
    const y = sampleTerrain(x, z);
    pos.setX(i, x);
    pos.setY(i, y);
    pos.setZ(i, z);
    const tint = grassTint(y, x, z);
    colors.push(tint.r, tint.g, tint.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.userData.owned = true;
  return geo;
}

function lodFor(dist, mobile, current) {
  const near = mobile ? 42 : 54;
  const mid = mobile ? 78 : 96;
  if (current === "near") {
    if (dist < near + 8) return "near";
  } else if (current === "mid") {
    if (dist < near - 4) return "near";
    if (dist < mid + 10) return "mid";
  } else if (dist < near - 4) return "near";
  else if (dist < mid - 6) return "mid";
  if (dist < mid + 10 && current !== "far") return current === "near" ? "near" : "mid";
  return "far";
}

function tileHitsHill(x0, z0, tileSize) {
  const half = tileSize / 2 + 2;
  if (HILLS.some((hill) => Math.abs(hill.x - x0) < half + hill.r && Math.abs(hill.z - z0) < half + hill.r)) return true;
  return HILL_ROADS.some((road) => {
    const minX = Math.min(road.ax, road.bx) - road.half;
    const maxX = Math.max(road.ax, road.bx) + road.half;
    const minZ = Math.min(road.az, road.bz) - road.half;
    const maxZ = Math.max(road.az, road.bz) + road.half;
    return x0 + half > minX && x0 - half < maxX && z0 + half > minZ && z0 - half < maxZ;
  });
}

function segsFor(lod, mobile, hill = false) {
  if (hill) return mobile ? 40 : 32;
  if (lod === "near") return mobile ? 6 : 8;
  if (lod === "mid") return mobile ? 3 : 4;
  return 2;
}

export function buildTerrainMesh(scene, mobile, grassMap) {
  const size = 240;
  const tiles = mobile ? 3 : 4;
  const tileSize = size / tiles;
  const mat = toon({ map: grassMap, gradientMap: meadowGradient() });
  mat.vertexColors = true;
  const group = new THREE.Group();
  group.name = "terrain";
  const records = [];
  for (let iz = 0; iz < tiles; iz++) {
    for (let ix = 0; ix < tiles; ix++) {
      const x0 = -size / 2 + (ix + 0.5) * tileSize;
      const z0 = -size / 2 + (iz + 0.5) * tileSize;
      const hill = tileHitsHill(x0, z0, tileSize);
      const mesh = new THREE.Mesh(tileGeometry(x0, z0, tileSize, segsFor("far", mobile, hill)), mat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.name = "terrain-tile";
      group.add(mesh);
      records.push({ mesh, x0, z0, lod: "far", hill });
    }
  }
  scene.add(group);

  const roadMat = toon({ color: 0xcbb89a });
  const roadPositions = [];
  const roadIndices = [];
  let roadBase = 0;
  HILL_ROADS.forEach((road) => {
    const dx = road.bx - road.ax;
    const dz = road.bz - road.az;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(8, Math.ceil(len));
    const yaw = Math.atan2(dx, dz);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = road.ax + dx * t;
      const z = road.az + dz * t;
      const y = sampleTerrain(x, z) + 0.07;
      roadPositions.push(x - rx * road.half * 0.86, y, z - rz * road.half * 0.86);
      roadPositions.push(x + rx * road.half * 0.86, y, z + rz * road.half * 0.86);
      if (i < steps) {
        const b = roadBase + i * 2;
        roadIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    roadBase += (steps + 1) * 2;
  });
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(roadPositions, 3));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();
  const strip = new THREE.Mesh(roadGeo, roadMat);
  strip.receiveShadow = true;
  strip.name = "hill-roads";
  scene.add(strip);

  return {
    group,
    update(camera) {
      records.forEach((tile) => {
        if (tile.hill) return;
        const dist = Math.hypot(tile.x0 - camera.position.x, tile.z0 - camera.position.z);
        const lod = lodFor(dist, mobile, tile.lod);
        if (lod === tile.lod) return;
        tile.mesh.geometry.dispose();
        tile.mesh.geometry = tileGeometry(tile.x0, tile.z0, tileSize, segsFor(lod, mobile, tile.hill));
        tile.lod = lod;
      });
    },
  };
}
