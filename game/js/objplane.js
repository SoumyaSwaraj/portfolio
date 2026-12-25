import * as THREE from "three";
import { toon } from "./toon.js";

export async function loadPlane(textureLoader) {
  const [objText, map] = await Promise.all([
    fetch("assets/models/plane/biplane.obj").then((r) => r.text()),
    textureLoader.loadAsync("assets/models/plane/diffuse_512.png"),
  ]);
  map.colorSpace = THREE.SRGBColorSpace;
  const positions = [];
  const uvs = [];
  const normals = [];
  const outP = [];
  const outU = [];
  const outN = [];

  const take = (token, list, size) => {
    const i = parseInt(token, 10);
    const idx = i < 0 ? list.length / size + i : i - 1;
    return list.slice(idx * size, idx * size + size);
  };

  for (const line of objText.split(/\r?\n/)) {
    if (line.startsWith("v ")) {
      const p = line.trim().split(/\s+/);
      positions.push(+p[1], +p[2], +p[3]);
    } else if (line.startsWith("vt ")) {
      const p = line.trim().split(/\s+/);
      uvs.push(+p[1], +p[2]);
    } else if (line.startsWith("vn ")) {
      const p = line.trim().split(/\s+/);
      normals.push(+p[1], +p[2], +p[3]);
    } else if (line.startsWith("f ")) {
      const verts = line.trim().split(/\s+/).slice(1);
      for (let i = 1; i < verts.length - 1; i++) {
        for (const corner of [verts[0], verts[i], verts[i + 1]]) {
          const [vi, ti, ni] = corner.split("/");
          outP.push(...take(vi, positions, 3));
          if (ti) outU.push(...take(ti, uvs, 2));
          else outU.push(0, 0);
          if (ni) outN.push(...take(ni, normals, 3));
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(outP, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(outU, 2));
  if (outN.length === outP.length) geo.setAttribute("normal", new THREE.Float32BufferAttribute(outN, 3));
  else geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, toon({ map, color: 0xfff4ea }));
  mesh.castShadow = true;
  mesh.name = "plane-skin";
  const model = new THREE.Group();
  model.name = "plane-model";
  model.add(mesh);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = 9.4 / Math.max(size.x, size.z, 0.001);
  model.scale.setScalar(scale);
  const fitted = new THREE.Box3().setFromObject(model);
  mesh.position.y -= fitted.min.y;
  // Fuselage runs along local X and the nose points local -X. Yaw +PI/2 puts the nose on +Z.
  model.rotation.y = Math.PI / 2;
  const group = new THREE.Group();
  group.add(model);
  group.updateMatrixWorld(true);
  const local = new THREE.Vector3();
  const skin = mesh.geometry.attributes.position;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const samples = [];
  for (let i = 0; i < skin.count; i++) {
    local.fromBufferAttribute(skin, i);
    mesh.localToWorld(local);
    group.worldToLocal(local);
    minZ = Math.min(minZ, local.z);
    maxZ = Math.max(maxZ, local.z);
    samples.push(local.x, local.z);
  }
  let endX = 0;
  let endCount = 0;
  for (let i = 0; i < samples.length; i += 2) {
    const z = samples[i + 1];
    if (z > maxZ - 0.7 || z < minZ + 0.7) {
      endX += samples[i];
      endCount += 1;
    }
  }
  const fuselageX = endCount ? endX / endCount : 0;
  const fuselageZ = (minZ + maxZ) / 2;
  model.position.x -= fuselageX;
  model.position.z -= fuselageZ;
  group.updateMatrixWorld(true);
  const posed = new THREE.Box3().setFromObject(group);
  const posedSize = new THREE.Vector3();
  posed.getSize(posedSize);
  group.userData.bounds = {
    min: { x: posed.min.x, y: posed.min.y, z: posed.min.z },
    max: { x: posed.max.x, y: posed.max.y, z: posed.max.z },
    size: { x: posedSize.x, y: posedSize.y, z: posedSize.z },
  };
  group.userData.nose = { x: 0, z: posed.max.z };
  return group;
}
