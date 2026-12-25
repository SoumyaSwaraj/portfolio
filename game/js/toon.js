// Adapters for older call sites. They used to ask for cartoon shading; they
// now receive physically based surfaces with real grain and relief.
import * as THREE from "three";
import { makeSurface } from "./engine/materials.js";

const hsl = { h: 0, s: 0, l: 0 };

/** Fresh material with a live `color`. A mapped one keeps its texture. */
export function toon({ color = 0xffffff, map = null, transparent = false, opacity = 1, emissive, emissiveIntensity = 1 } = {}) {
  const c = new THREE.Color(color);
  const material = map || transparent
    ? new THREE.MeshStandardMaterial({ color: c, map, transparent, opacity, roughness: transparent ? 0.12 : 0.82, metalness: 0 })
    : makeSurface(guess(c), { tint: c.getHex() });
  if (emissive !== undefined) { material.emissive.set(emissive); material.emissiveIntensity = emissiveIntensity; }
  return material;
}
// Warm mid browns are timber, near blacks are iron, the rest is painted.
function guess(c) {
  c.getHSL(hsl, THREE.SRGBColorSpace);
  if (hsl.h > 0.02 && hsl.h < 0.13 && hsl.s > 0.18 && hsl.s < 0.75 && hsl.l < 0.55) return "oak";
  return hsl.l < 0.18 ? "paint" : "limestone";
}

export function paintToon(root, tint) {
  root.traverse(obj => {
    if (!obj.isMesh) return;
    const prev = obj.material, map = prev?.map || null;
    obj.material = toon({ map, color: tint ?? (map ? 0xffffff : prev?.color?.getHex() ?? 0xffffff) });
    if (prev && !map) prev.dispose?.();
  });
}

let ramp = null;
/** Smooth ramp for anything still handing one to a toon material of its own. */
export function toonGradient() {
  if (ramp) return ramp;
  ramp = new THREE.DataTexture(new Uint8Array(Array.from({ length: 64 }, (_, i) => [i * 4, i * 4, i * 4, 255]).flat()), 64, 1);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}
export const meadowGradient = toonGradient;

// Ink outlines are gone. Callers still get an object they can position or hide.
const invisible = new THREE.MeshBasicMaterial({ visible: false });
export function outlineMaterial() { return invisible; }
export function addOutline() { return new THREE.Object3D(); }
