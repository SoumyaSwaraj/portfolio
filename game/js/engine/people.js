import * as THREE from "three";
import { loadPack, loadQuad, loadColor, loadFabric, buildBody, buildHair } from "./people-assets.js";
import { bodyMaterial, hairMaterial, MAPS, SLOTS } from "./people-material.js";
import { Frame, Rig, B } from "./people-rig.js";
import { Motion } from "./people-motion.js";
import { heightAt as worldHeight } from "./world-map.js";
import { lookFor } from "./people-looks.js";
/** The same mesh without one clothing slot, sharing every vertex. */
function without(geometry, slot) {
  const g = new THREE.BufferGeometry(); for (const n in geometry.attributes) g.setAttribute(n, geometry.attributes[n]);
  const from = geometry.index.array, kept = [], aux = geometry.attributes.aux;
  for (let i = 0; i < from.length; i += 3) if (aux.getX(from[i]) !== slot) kept.push(from[i], from[i + 1], from[i + 2]);
  g.setIndex(new THREE.BufferAttribute(Uint16Array.from(kept), 1)); g.boundingSphere = geometry.boundingSphere; return g;
}
const WEAVES = { knit: [0, 42, 0.5], twill: [1, 50, 0.45], denim: [2, 34, 0.5], poplin: [3, 66, 0.3], wool: [4, 26, 0.9], leather: [5, 16, 0.5], nylon: [6, 34, 0.45], rubber: [7, 30, 0.3], straw: [13, 14, 1] };
const PRINTS = { camo: [9, 1.7], leaves: [10, 2.6], plaid: [11, 6], stripe: [12, 9] };
export async function loadPeople({ quality }) {
  const pack = await loadPack("core"); const [a, b, c, d] = await Promise.all([loadColor("skin-color", 1, 4), loadQuad("skin-maps", 1, 4), loadFabric(4), loadQuad("casual", 1, 4)]);
  MAPS.uSkinColor.value = a; MAPS.uSkinMaps.value = b; MAPS.uFabric.value = c; MAPS.uHairMap.value = await loadQuad('hair', 1, 4);
  const bodies = new Map(), hairs = new Map(); let born = 0;
  const bodyFor = (id, glasses) => {
    const key = id + !!glasses; if (bodies.has(key)) return bodies.get(key);
    let body = glasses || !bodies.has(id + "true") ? buildBody(pack, id) : bodies.get(id + "true");
    if (!glasses) { bodies.set(id + "true", body); body = { ...body, levels: body.levels.map(g => without(g, body.slots.indexOf("frame") + 2)) }; }
    bodies.set(key, body); return body;
  };
  const hairFor = id => { if (!hairs.has(id)) hairs.set(id, buildHair(pack, id)); return hairs.get(id); };
  return { looks: ["resident", "beachgoer"], createPerson({ look, seed = ++born, height, heightAt = worldHeight }) {
    const L = lookFor(look, seed), body = bodyFor(L.ids[0], L.glasses !== false), table = Array.from({ length: SLOTS * 4 }, () => new THREE.Vector4());
    body.slots.forEach((n, i) => { const [cols, rough, metal, weave, depth, print] = L.wear[n], c = cols.map(h => new THREE.Color(h)), W = WEAVES[weave], P = PRINTS[print], o = (i + 2) * 4;
      const A = c[0], Bc = c[1] || A, C = c[2] || Bc; table[o].set(A.r, A.g, A.b, rough); table[o + 1].set(Bc.r, Bc.g, Bc.b, metal); table[o + 2].set(C.r, C.g, C.b, W[2]); table[o + 3].set(W[0], W[1], P ? P[0] : -1, P ? P[1] : 1); });
    table[3].set(8, 0, -1, 1); table[7].set(7, 1, -1, 1);
    const u = { uSlot: { value: table }, uOutfit: { value: d }, uSide: { value: body.side }, uFade: { value: 1 }, uSkinTone: { value: new THREE.Vector4(...L.skin[0], 0) }, uHairTone: { value: new THREE.Vector4(...L.hair[0], 1) }, uIris: { value: new THREE.Vector4(...L.eyes, 1) }, uFace: { value: new THREE.Vector4(L.beard, 1, 0.95, L.stubble) } };
    const mesh = new THREE.SkinnedMesh(body.levels[0], bodyMaterial(u)), rig = new Rig(new Frame(body.joints, pack.head.parent)); mesh.bindMode = "detached"; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6); mesh.skeleton = rig.palette; mesh.castShadow = mesh.receiveShadow = true; rig.flush();
    const root = new THREE.Group(); root.add(mesh); const hl = hairFor(L.ids[0]); let hm = null; if (hl) { hm = new THREE.SkinnedMesh(hl[0], hairMaterial(u)); hm.bindMode = 'detached'; hm.boundingSphere = mesh.boundingSphere; hm.skeleton = rig.palette; hm.receiveShadow = true; mesh.add(hm); } mesh.position.y = body.lift; const motion = new Motion(rig, { heightAt, seed, lift: body.lift }); 
    const tall = (height || L.height || 1.76) / 1.76; root.scale.setScalar(tall);
    return { root, mesh, motion, rig, pose(s, dt) {
      if (s.distance !== undefined) { const l = s.distance < 9 ? 0 : s.distance < 26 ? 1 : 2; mesh.geometry = body.levels[l]; if (hm) hm.geometry = hl[Math.min(l, hl.length - 1)]; }
      root.position.set(s.x, s.y, s.z); root.rotation.y = s.yaw; motion.update(s, dt); rig.flush(); }, dispose() { mesh.material.dispose(); hm?.material.dispose(); rig.palette.dispose(); } };
  } };
}
