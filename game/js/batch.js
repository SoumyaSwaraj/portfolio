import * as THREE from "three";
import { mergeGeometries } from "../vendor/three/addons/utils/BufferGeometryUtils.js";

function underInterior(obj, root) {
  // The outer group stores a reference to its interior; only the interior
  // group itself carries the boolean marker. Never bake its room into the shell.
  if (root.userData?.interior === true || root.name === "interior") return false;
  let node = obj;
  while (node && node !== root) {
    if (node.userData?.interior || node.name === "interior") return true;
    node = node.parent;
  }
  return false;
}

export function packInterior(root) {
  const interior = new THREE.Group();
  interior.name = "interior";
  interior.userData.interior = true;
  [...root.children].forEach((child) => {
    if (child.userData?.interior) interior.add(child);
  });
  root.add(interior);
  root.userData.interior = interior;
  interior.visible = false;
  return interior;
}

export function mergeStatic(root) {
  root.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const doomed = [];
  root.traverse((obj) => {
    if (!obj.isMesh || obj.isInstancedMesh || Array.isArray(obj.material)) return;
    if (underInterior(obj, root)) return;
    const geo = obj.geometry.clone();
    const local = new THREE.Matrix4().multiplyMatrices(inverse, obj.matrixWorld);
    geo.applyMatrix4(local);
    const mat = obj.material;
    const key = [
      mat.type,
      mat.map?.uuid || "",
      mat.color?.getHexString?.() || "",
      mat.transparent ? 1 : 0,
      mat.opacity ?? 1,
      mat.side,
      mat.vertexColors ? 1 : 0,
      obj.castShadow ? 1 : 0,
      obj.receiveShadow ? 1 : 0,
      geo.index ? 1 : 0,
      Object.keys(geo.attributes).sort().join(","),
    ].join("|");
    if (!buckets.has(key)) {
      buckets.set(key, {
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        geos: [],
      });
    }
    buckets.get(key).geos.push(geo);
    doomed.push(obj);
  });
  doomed.forEach((obj) => obj.parent?.remove(obj));
  for (let pass = 0; pass < 6; pass++) {
    const empty = [];
    root.traverse((obj) => {
      if (obj !== root && !obj.isMesh && obj.children.length === 0) empty.push(obj);
    });
    if (!empty.length) break;
    empty.forEach((obj) => obj.parent?.remove(obj));
  }
  buckets.forEach((bucket) => {
    let merged = null;
    if (bucket.geos.length === 1) merged = bucket.geos[0];
    else merged = mergeGeometries(bucket.geos, false);
    if (!merged) {
      bucket.geos.forEach((geo) => {
        geo.userData.owned = true;
        const mesh = new THREE.Mesh(geo, bucket.material);
        mesh.castShadow = bucket.castShadow;
        mesh.receiveShadow = bucket.receiveShadow;
        root.add(mesh);
      });
      return;
    }
    merged.userData.owned = true;
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    root.add(mesh);
    if (bucket.geos.length > 1) bucket.geos.forEach((geo) => geo.dispose());
  });
  return root;
}

export function instancePlacements(scene, placements) {
  const byFile = new Map();
  placements.forEach((item) => {
    if (!byFile.has(item.file)) byFile.set(item.file, []);
    byFile.get(item.file).push(item);
  });
  byFile.forEach((items, file) => {
    const source = items[0].source;
    if (!source || items.length < 2) {
      items.forEach((item) => {
        if (item.model) scene.add(item.model);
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
      scene.add(inst);
    });
  });
}
