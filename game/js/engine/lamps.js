// Lamplight in two parts. Every street lamp is baked into one top-down map
// that the surface materials read, so hundreds light the walls for a single
// fetch. The few nearest also get a real light for highlights and people.
import * as THREE from "three";
import { U } from "./env.js";
import { SURFACE_UNIFORMS } from "./materials.js";

/** lamps: [{x, y, z}]. blocks: building footprints that darken the ground at their feet. */
export function bakeLampMap(lamps, blocks, { size = 512, min = -132, max = 132 } = {}) {
  const span = max - min, k = size / span, reach = 12, acc = new Float32Array(size * size * 3), occ = new Float32Array(size * size).fill(1);
  for (const l of lamps) {
    const cx = (l.x - min) * k, cz = (l.z - min) * k, r = reach * k;
    for (let j = Math.max(0, Math.floor(cz - r)); j < Math.min(size, cz + r); j++) for (let i = Math.max(0, Math.floor(cx - r)); i < Math.min(size, cx + r); i++) {
      const dx = (cx - i - 0.5) / k, dz = (cz - j - 0.5) / k, d2 = dx * dx + dz * dz;
      if (d2 > reach * reach) continue;
      const edge = 1 - d2 / (reach * reach), w = edge * edge / (1 + d2 * 0.16) * (l.power ?? 1), o = (j * size + i) * 3;
      acc[o] += dx * w; acc[o + 1] += dz * w; acc[o + 2] += w;
    }
  }
  for (const b of blocks) {
    const pad = 2.6, x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
    for (let j = Math.max(0, Math.floor((z0 - pad - min) * k)); j < Math.min(size, (z1 + pad - min) * k); j++) for (let i = Math.max(0, Math.floor((x0 - pad - min) * k)); i < Math.min(size, (x1 + pad - min) * k); i++) {
      const x = min + (i + 0.5) / k, z = min + (j + 0.5) / k, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
      occ[j * size + i] *= 1 - 0.55 * Math.exp(-d * 1.15);
    }
  }
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const w = acc[i * 3 + 2], dx = w ? acc[i * 3] / w : 0, dz = w ? acc[i * 3 + 1] / w : 0;
    px[i * 4] = Math.max(0, Math.min(255, (dx / 5.5 * 0.5 + 0.5) * 255)); px[i * 4 + 1] = Math.max(0, Math.min(255, (dz / 5.5 * 0.5 + 0.5) * 255));
    px[i * 4 + 2] = Math.min(255, Math.sqrt(Math.min(1, w * 0.72)) * 255); px[i * 4 + 3] = occ[i] * 255;
  }
  const map = new THREE.DataTexture(px, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  SURFACE_UNIFORMS.uLampMap.value = map;
  SURFACE_UNIFORMS.uLampRect.value.set(min, min, 1 / span, 3.3);
  return map;
}

/**
 * Fixed set of point lights that glide between the nearest lamps. The count
 * never changes with what is on screen, so no shader is ever recompiled.
 */
export function createLampPool(scene, quality) {
  const count = quality?.settings.lights ?? 4, lights = [], groups = new Map(), near = [];
  for (let i = 0; i < count; i++) {
    const light = new THREE.PointLight(0xffa04d, 0, 11, 2);
    light.userData.lamp = null;
    scene.add(light); lights.push(light);
  }
  let timer = 0;
  const strength = l => (l.indoor ? 9 : 26 * THREE.MathUtils.smoothstep(U.uNight.value, 0.12, 0.7)) * (l.power ?? 1);
  return {
    lights, groups,
    /** list: [{x, y, z, indoor?, power?}] under an id, so a house can take its lamps along when it unloads. */
    add(id, list) { groups.set(id, list); },
    remove(id) { groups.get(id)?.forEach(l => lights.forEach(p => { if (p.userData.lamp === l) p.userData.lamp = null; })); groups.delete(id); },
    get list() { return [...groups.values()].flat(); },
    update(dt, focus) {
      if ((timer -= dt) <= 0) {
        timer = 0.3; near.length = 0;
        for (const list of groups.values()) for (const l of list) {
          const d = (l.x - focus.x) ** 2 + (l.z - focus.z) ** 2 + (l.y - (focus.y || 0) - 1.5) ** 2 * 2;
          if (d > 1600 || (!l.indoor && U.uNight.value < 0.12)) continue;
          l.d = l.indoor ? d * 0.6 : d;
          let i = near.length; while (i && near[i - 1].d > l.d) i--;
          if (i < count) { near.splice(i, 0, l); if (near.length > count) near.pop(); }
        }
      }
      for (const p of lights) {
        const lamp = p.userData.lamp, keep = lamp && near.includes(lamp), want = keep ? strength(lamp) : 0;
        p.intensity += (want - p.intensity) * Math.min(1, dt * 5);
        if (keep || p.intensity > 0.4) continue;
        const next = near.find(l => !lights.some(q => q.userData.lamp === l));
        p.userData.lamp = next || null; p.intensity = 0;
        if (next) { p.position.set(next.x, next.y, next.z); p.distance = next.indoor ? 8.5 : 12; }
      }
    },
    dispose() { lights.forEach(l => { scene.remove(l); l.dispose(); }); },
  };
}
