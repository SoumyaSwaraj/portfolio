import * as THREE from "three";
import { toonGradient } from "./toon.js";

const cache = new Map();

function paint(root, mobile, tint) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const prev = obj.material;
    const list = Array.isArray(prev) ? prev : [prev];
    const painted = list.map((mat) => {
      const map = mat?.map || null;
      if (map) {
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = mobile ? 1 : 4;
      }
      const color = tint
        ? new THREE.Color(tint)
        : map
          ? new THREE.Color(0xffffff)
          : mat?.color
            ? mat.color.clone()
            : new THREE.Color(0xffffff);
      const next = new THREE.MeshToonMaterial({
        map,
        color,
        gradientMap: toonGradient(),
        transparent: !!mat?.transparent,
        opacity: mat?.opacity ?? 1,
        side: THREE.DoubleSide,
      });
      if (mat?.name === "Water") {
        next.transparent = true;
        next.opacity = 0.72;
        next.color = new THREE.Color(0x7ec8e8);
      }
      return next;
    });
    obj.material = Array.isArray(prev) ? painted : painted[0];
    obj.castShadow = !mobile;
    obj.receiveShadow = true;
  });
}

export async function loadKit(loader, files, mobile, onFile) {
  let done = 0;
  await Promise.all(files.map(async (file) => {
    if (!cache.has(file)) {
      const gltf = await loader.loadAsync(file);
      paint(gltf.scene, mobile);
      cache.set(file, gltf.scene);
    }
    done += 1;
    onFile?.(done, files.length, file);
  }));
}

export function kitReady(file) {
  return cache.has(file);
}

export function place(file, x, y, z, rotY = 0, scale = 1, tint) {
  const source = cache.get(file);
  if (!source) return null;
  const model = source.clone(true);
  if (tint) paint(model, false, tint);
  model.position.set(x, y, z);
  model.rotation.y = rotY;
  if (Array.isArray(scale)) model.scale.set(scale[0], scale[1], scale[2]);
  else model.scale.setScalar(scale);
  return model;
}

export function fitHeight(model, height) {
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = height / Math.max(size.y, 0.001);
  model.scale.multiplyScalar(scale);
  const fitted = new THREE.Box3().setFromObject(model);
  model.position.y -= fitted.min.y;
  return model;
}
