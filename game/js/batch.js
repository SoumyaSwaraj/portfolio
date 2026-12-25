// Collapses a tree of small meshes into as few draws as possible. Plain
// surfaces from the library fold into vertex attributes, so a furnished room
// of three hundred parts becomes one mesh.
import * as THREE from "three";
import { mergeGeometries } from "../vendor/three/addons/utils/BufferGeometryUtils.js";
import { L, surfaceMaterial } from "./engine/materials.js";
import { Shape } from "./engine/shape.js";

function underInterior(obj, root) {
  // The outer group stores a reference to its interior; only the interior
  // group itself carries the boolean marker. Never bake its room into the shell.
  if (root.userData?.interior === true || root.name === "interior") return false;
  for (let node = obj; node && node !== root; node = node.parent) {
    if (node.userData?.interior || node.name === "interior") return true;
  }
  return false;
}

export function packInterior(root) {
  const interior = new THREE.Group();
  interior.name = "interior";
  interior.userData.interior = true;
  [...root.children].forEach(child => { if (child.userData?.interior) interior.add(child); });
  root.add(interior);
  root.userData.interior = interior;
  interior.visible = false;
  return interior;
}

const place = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

/** Write one library-surfaced mesh into the shared vertex layout. Unit boxes get real chamfers. */
function fold(shape, obj, local) {
  if (obj.geometry.attributes.aSurf) { shape.append(obj.geometry, local); return; }
  const { material } = obj, lit = material.emissive.getHex(), { rect = null, dirt = 0, glow = 0 } = material.userData.surface, layer = lit ? L.glow : material.userData.surface.layer;
  local.decompose(place, turn, size);
  shape.use(layer, lit || material.color.getHex(), { dirt, sway: glow, ground: 0, seed: Math.abs(Math.round(place.x * 37 + place.y * 61 + place.z * 91)) });
  if (!obj.geometry.userData.unitBox || rect) { shape.append(obj.geometry, local, rect); return; }
  const least = Math.min(size.x, size.y, size.z), most = Math.max(size.x, size.y, size.z);
  shape.m = local.compose(place, turn, one); shape.identity = false;
  // Cloth is stuffed and round, timber only loses its sharp arris.
  shape.box(0, 0, 0, size.x, size.y, size.z, { bevel: most < 0.2 || least < 0.025 ? 0 : layer === L.canvas ? Math.min(0.05, least * 0.36) : 0.007 });
  shape.m = new THREE.Matrix4(); shape.identity = true;
}

export function mergeStatic(root) {
  root.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert(), buckets = new Map(), surfaces = new Map(), doomed = [];
  root.traverse(obj => {
    if (!obj.isMesh || obj.isInstancedMesh || Array.isArray(obj.material) || underInterior(obj, root)) return;
    const local = new THREE.Matrix4().multiplyMatrices(inverse, obj.matrixWorld), mat = obj.material, surface = mat.userData.surface;
    doomed.push(obj);
    if (surface || mat.userData.family) {
      const kind = surface ? (mat.userData.indoor ? "indoor" : "outdoor") : mat.userData.family, key = `${kind}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}`;
      if (!surfaces.has(key)) surfaces.set(key, { kind, castShadow: obj.castShadow, receiveShadow: obj.receiveShadow, items: [] });
      surfaces.get(key).items.push([obj, local]);
      return;
    }
    const geo = obj.geometry.clone().applyMatrix4(local);
    let key = [mat.type, mat.map?.uuid || "", mat.color?.getHexString?.() || "", mat.emissive?.getHexString?.() || "", mat.emissiveIntensity ?? 0, mat.transparent ? 1 : 0, mat.opacity ?? 1, mat.side,
      mat.vertexColors ? 1 : 0, geo.index ? 1 : 0, Object.keys(geo.attributes).sort().join()].join("|");
    key += `|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}`;
    if (!buckets.has(key)) buckets.set(key, { material: mat, castShadow: obj.castShadow, receiveShadow: obj.receiveShadow, geos: [] });
    buckets.get(key).geos.push(geo);
  });
  doomed.forEach(obj => obj.parent?.remove(obj));
  for (let pass = 0; pass < 6; pass++) {
    const empty = [];
    root.traverse(obj => { if (obj !== root && !obj.isMesh && !obj.isLight && obj.children.length === 0) empty.push(obj); });
    if (!empty.length) break;
    empty.forEach(obj => obj.parent?.remove(obj));
  }
  surfaces.forEach(({ kind, castShadow, receiveShadow, items }) => {
    const shape = new Shape();
    for (const [obj, local] of items) fold(shape, obj, local);
    const mesh = new THREE.Mesh(shape.geometry(), surfaceMaterial(kind));
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    root.add(mesh);
  });
  buckets.forEach(({ geos, material, castShadow, receiveShadow }) => {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    for (const geo of merged ? [merged] : geos) {
      geo.userData.owned = true;
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      root.add(mesh);
    }
    if (merged && geos.length > 1) geos.forEach(geo => geo.dispose());
  });
  doomed.forEach(obj => { if (obj.geometry.userData.owned) obj.geometry.dispose(); });
  return root;
}
