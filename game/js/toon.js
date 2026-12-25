import * as THREE from "three";

let gradient = null;
let outlineMat = null;

export function toonGradient() {
  if (gradient) return gradient;
  const data = new Uint8Array([
    72, 68, 92, 255,
    148, 138, 150, 255,
    214, 204, 196, 255,
    255, 250, 242, 255,
  ]);
  gradient = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  gradient.colorSpace = THREE.SRGBColorSpace;
  return gradient;
}

export function outlineMaterial() {
  if (outlineMat) return outlineMat;
  outlineMat = new THREE.MeshBasicMaterial({ color: 0x1a1424, side: THREE.BackSide });
  return outlineMat;
}

let meadow = null;

export function meadowGradient() {
  if (meadow) return meadow;
  const data = new Uint8Array([
    118, 132, 96, 255,
    142, 154, 112, 255,
    164, 172, 126, 255,
    184, 188, 140, 255,
    202, 202, 154, 255,
    218, 214, 168, 255,
    232, 226, 184, 255,
    244, 238, 204, 255,
  ]);
  meadow = new THREE.DataTexture(data, 8, 1, THREE.RGBAFormat);
  meadow.minFilter = THREE.LinearFilter;
  meadow.magFilter = THREE.LinearFilter;
  meadow.needsUpdate = true;
  meadow.colorSpace = THREE.SRGBColorSpace;
  return meadow;
}

export function toon(opts = {}) {
  return new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    map: opts.map || null,
    gradientMap: opts.gradientMap || toonGradient(),
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
  });
}

export function addOutline(mesh, scale = 1.045) {
  const line = new THREE.Mesh(mesh.geometry, outlineMaterial());
  line.scale.setScalar(scale);
  line.position.copy(mesh.position);
  line.rotation.copy(mesh.rotation);
  line.castShadow = false;
  line.receiveShadow = false;
  mesh.parent?.add(line);
  return line;
}

export function paintToon(root, tint) {
  root.traverse((obj) => {
    if (!obj.isMesh || obj.userData.outline) return;
    const prev = obj.material;
    const map = prev && prev.map ? prev.map : null;
    const color = tint ?? (prev && prev.color ? prev.color.getHex() : 0xffffff);
    obj.material = toon({ map, color: map ? 0xffffff : color });
    if (prev && prev !== obj.material && prev.dispose && !map) prev.dispose?.();
  });
}
