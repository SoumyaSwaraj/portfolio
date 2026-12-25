// Draws a battle: swarms, shots, friends, field works, and the effects and
// sounds each simulation event deserves. Holds no game rules.
import * as THREE from "three";
import { SEA_Y, heightAt, normalAt } from "../engine/world-map.js";
import { createAircraft, createSwarmMesh } from "../engine/aircraft.js";
import { KINDS, SCOUT, BOMBER, WALKER, LANDER, CARRIER, EMITTER, SHOT, BY, CARRIER_SCALE } from "./battle-sim.js";
import { TEAMS } from "./allies.js";

const LOOK = { resident: "resident", soldier: "soldier", cloud: "cloudforce", claude: "claudeteam" };
const CAP = [44, 26, 10, 40, 8];
const NEAR = [26, 26, 46, 30, 60]; // metres inside which the swarm uses its better mesh
const Q = new THREE.Quaternion(), E3 = new THREE.Euler(0, 0, 0, "YXZ"), V = new THREE.Vector3(), W = new THREE.Vector3(), S = new THREE.Vector3(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), N = new THREE.Vector3(), Q2 = new THREE.Quaternion();
const angles = (yaw, pitch, roll) => Q.setFromEuler(E3.set(-pitch, yaw, roll));

// ---- small field geometry ---------------------------------------------------
function merge(parts) {
  const pos = [], nor = [], idx = []; let base = 0;
  for (const g of parts) { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); } const ix = g.index; for (let i = 0; i < (ix ? ix.count : p.count); i++) idx.push(base + (ix ? ix.getX(i) : i)); base += p.count; g.dispose(); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
function sandbag() {
  const g = new THREE.BoxGeometry(0.62, 0.2, 0.34, 6, 3, 4), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) / 0.31, y = p.getY(i) / 0.1, z = p.getZ(i) / 0.17;
    const k = 1 / Math.max(1, Math.pow(Math.abs(x) ** 3.2 + Math.abs(y) ** 2.6 + Math.abs(z) ** 2.8, 0.34)); // superellipsoid: full middle, soft corners
    x *= k; y *= k; z *= k; const sag = 1 - 0.18 * x * x + 0.05 * Math.sin(x * 9 + z * 5);
    p.setXYZ(i, x * 0.33, y * 0.112 * sag, z * 0.185 * (1 + 0.06 * Math.sin(x * 11)));
  }
  g.computeVertexNormals(); return g;
}
function hedgehog() {
  const beam = () => merge([new THREE.BoxGeometry(0.16, 0.02, 2.5).translate(0, 0.08, 0), new THREE.BoxGeometry(0.16, 0.02, 2.5).translate(0, -0.08, 0), new THREE.BoxGeometry(0.02, 0.16, 2.5)]);
  return merge([beam().rotateX(0.62), beam().rotateY(Math.PI * 2 / 3).rotateX(-0.45).rotateZ(0.5), beam().rotateY(-Math.PI * 2 / 3).rotateX(-0.45).rotateZ(-0.5)]).translate(0, 0.8, 0);
}
function ordnance() {
  const body = new THREE.LatheGeometry([[0, 0.5], [0.05, 0.46], [0.085, 0.36], [0.09, 0.2], [0.09, -0.4], [0.06, -0.5], [0, -0.5]].map(p => new THREE.Vector2(...p)), 10).rotateX(Math.PI / 2), fins = [];
  for (let i = 0; i < 4; i++) fins.push(new THREE.BoxGeometry(0.012, 0.17, 0.2).translate(0, 0.13, -0.38).rotateZ(i * Math.PI / 2));
  return merge([body, ...fins]);
}
function rifle() { return merge([new THREE.BoxGeometry(0.045, 0.075, 0.34), new THREE.CylinderGeometry(0.012, 0.014, 0.36, 8).rotateX(Math.PI / 2).translate(0, 0.012, 0.34), new THREE.BoxGeometry(0.036, 0.1, 0.2).translate(0, -0.02, -0.25), new THREE.BoxGeometry(0.028, 0.15, 0.055).rotateX(0.25).translate(0, -0.1, 0.07), new THREE.BoxGeometry(0.03, 0.09, 0.04).rotateX(-0.3).translate(0, -0.07, -0.1), new THREE.CylinderGeometry(0.018, 0.018, 0.13, 8).rotateX(Math.PI / 2).translate(0, 0.066, 0)]); }
function gunMount() {
  return merge([new THREE.CylinderGeometry(0.05, 0.08, 1, 10).translate(0, 0.5, 0), ...[0, 1, 2].map(i => new THREE.CylinderGeometry(0.03, 0.03, 1, 6).translate(0, 0.5, 0).rotateZ(1).rotateY(i * 2.09).translate(0, 0.08, 0)), new THREE.BoxGeometry(0.16, 0.2, 0.62).translate(0, 1.1, 0), new THREE.CylinderGeometry(0.035, 0.045, 1, 10).rotateX(Math.PI / 2).translate(0, 1.13, 0.75), new THREE.CylinderGeometry(0.06, 0.06, 0.4, 10).rotateX(Math.PI / 2).translate(0, 1.13, 0.5), new THREE.BoxGeometry(0.9, 0.55, 0.025).translate(0.4, 1.2, 0.32), new THREE.BoxGeometry(0.72, 0.55, 0.025).translate(-0.48, 1.2, 0.32)]);
}
/** Woven sackcloth, drawn once: colour variation plus a normal map from the weave. */
let sacking = null;
const burlap = () => (sacking ||= makeBurlap()); // one material for every sandbag of every mission
function makeBurlap() {
  const n = 128, make = () => { const c = document.createElement("canvas"); c.width = c.height = n; return [c, c.getContext("2d")]; }, [c, g] = make(), [b, h] = make(), a = g.createImageData(n, n), d = h.createImageData(n, n);
  const at = (x, y) => { const u = x / n * Math.PI * 2 * 20, v = y / n * Math.PI * 2 * 20, over = Math.sin(u / 2) * Math.sin(v / 2) > 0; return (over ? Math.abs(Math.cos(u)) : Math.abs(Math.cos(v))) * 0.7 + 0.3 * Math.abs(Math.sin(x * 12.9 + y * 7.3) % 1); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, v = at(x, y), soil = 0.86 + 0.14 * Math.sin(x * 0.05 + Math.sin(y * 0.1)) * Math.sin(y * 0.07), k = (0.72 + 0.28 * v) * soil;
    a.data[i] = 176 * k; a.data[i + 1] = 153 * k; a.data[i + 2] = 116 * k; a.data[i + 3] = 255;
    d.data[i] = 128 + (at((x + 1) % n, y) - v) * 90; d.data[i + 1] = 128 + (at(x, (y + 1) % n) - v) * 90; d.data[i + 2] = 235; d.data[i + 3] = 255;
  }
  g.putImageData(a, 0, 0); h.putImageData(d, 0, 0);
  const t = x => { const r = new THREE.CanvasTexture(x); r.wrapS = r.wrapT = THREE.RepeatWrapping; return r; }, map = t(c), normalMap = t(b); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.96 });
}
/** Field works: "bunker" (sandbags, timber roof, mast and flag) and "depot" (ammunition crates under netting). */
function buildWorks(group, works, height, quality) {
  const tex = new THREE.TextureLoader().load(new URL("../../assets/textures/woodfloor_diff_1k.jpg", import.meta.url).href); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = quality?.settings.anisotropy || 2;
  const wood = new THREE.MeshStandardMaterial({ map: tex, color: 0xa8967c, roughness: 0.92 }), olive = new THREE.MeshStandardMaterial({ map: tex, color: 0x6c7050, roughness: 0.85 }), iron = new THREE.MeshStandardMaterial({ color: 0x46484a, roughness: 0.5, metalness: 0.9 }), cloth = new THREE.MeshStandardMaterial({ color: 0xb8512e, roughness: 0.9, side: THREE.DoubleSide });
  // A board: world-sized texture coordinates so planks keep their scale.
  const board = (w, h, d, m, x, y, z, ry = 0, rz = 0, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal; for (let i = 0; i < uv.count; i++) { const a = Math.abs(n.getX(i)) > 0.5 ? [d, h] : Math.abs(n.getY(i)) > 0.5 ? [w, d] : [w, h]; uv.setXY(i, uv.getX(i) * a[0] * 0.45 + x * 0.37, uv.getY(i) * a[1] * 0.45 + z * 0.21); } const b = new THREE.Mesh(g, m); b.position.set(x, y, z); b.rotation.set(rx, ry, rz); b.castShadow = b.receiveShadow = true; return b; };
  const list = []; let sacks = null;
  for (const w of works) {
    const at = new THREE.Group(); at.position.set(w.x, height(w.x, w.z), w.z); at.rotation.y = w.yaw || 0; group.add(at);
    if (w.type === "bunker") {
      for (const [sx, sz, l, turn] of [[0, 1.9, 13, 0], [-2.5, 0, 11, 1], [2.5, 0, 11, 1], [-1.6, -1.9, 5, 0], [1.6, -1.9, 5, 0]]) for (let r = 0; r < 8; r++) for (let i = 0; i < l; i++) { if (r > 4 && r < 7 && sz > 0 && i > 2 && i < l - 3) continue; const t = (i - (l - 1) / 2 + (r % 2) * 0.5) * 0.39; list.push([at, turn ? sx : sx + t, 0.09 + r * 0.185, turn ? sz + t : sz, turn ? Math.PI / 2 : 0, i * 7 + r * 3]); }
      for (let i = 0; i < 9; i++) at.add(board(0.6, 0.09, 4.5, wood, -2.55 + i * 0.64, 1.63 + Math.sin(i * 5) * 0.012, 0.05, Math.sin(i * 3) * 0.02));
      for (const x of [-2.2, 2.2]) for (const z of [-1.6, 1.6]) at.add(board(0.17, 1.65, 0.17, wood, x, 0.82, z));
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 6.4, 8).translate(0, 3.2, 0), iron); mast.position.set(2.75, 0, -1.7); mast.castShadow = true; at.add(mast);
      const flag = new THREE.PlaneGeometry(1.7, 1, 14, 6).translate(0.85, 0, 0), p = flag.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, Math.sin(x * 4.2 + p.getY(i)) * 0.11 * x); p.setY(i, p.getY(i) - x * x * 0.05); } flag.computeVertexNormals(); const f = new THREE.Mesh(flag, cloth); f.position.set(2.79, 5.8, -1.7); f.castShadow = true; at.add(f);
    } else for (const [x, y, z, ry, s] of [[0, 0.24, 0, 0.1, 1], [1.05, 0.24, 0.1, -0.15, 1], [0.45, 0.72, 0.05, 0.3, 1], [-0.9, 0.2, 0.75, 0.8, 0.85], [1.5, 0.2, -0.75, 1.3, 0.85]]) { const c = new THREE.Group(); c.position.set(x, y, z); c.rotation.y = ry; c.scale.setScalar(s); c.add(board(0.96, 0.44, 0.56, olive, 0, 0, 0)); for (const k of [-0.36, 0.36]) c.add(board(0.07, 0.48, 0.6, wood, k, 0, 0)); at.add(c); }
  }
  if (list.length) {
    sacks = new THREE.InstancedMesh(sandbag(), burlap(), list.length); const o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach(([at, x, y, z, ry, k], i) => { o.position.set(x + Math.sin(k) * 0.02, y, z + Math.cos(k * 1.3) * 0.03); o.rotation.set(Math.sin(k * 1.7) * 0.05, ry + Math.sin(k * 2.1) * 0.09, Math.sin(k * 0.9) * 0.06); o.scale.setScalar(1.18); o.updateMatrix(); at.updateMatrix(); sacks.setMatrixAt(i, o.matrix.premultiply(at.matrix)); const v = 0.84 + 0.22 * Math.abs(Math.sin(k * 4.3)); sacks.setColorAt(i, c.setRGB(v, v * 0.98, v * 0.93)); });
    sacks.castShadow = sacks.receiveShadow = true; sacks.computeBoundingSphere(); group.add(sacks);
  }
}
// Used only until the character system answers.
function mannequin(tint) {
  const root = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.8 }), limb = (r, l, x, y) => { const p = new THREE.Group(), b = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 4, 8).translate(0, -l / 2, 0), m); p.position.set(x, y, 0); p.add(b); root.add(p); return p; };
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 6, 12).translate(0, 1.15, 0), m), head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10).translate(0, 1.66, 0), new THREE.MeshStandardMaterial({ color: 0x9a6a4a, roughness: 0.6 })); root.add(body, head);
  const legs = [limb(0.075, 0.72, -0.1, 0.86), limb(0.075, 0.72, 0.1, 0.86)], arms = [limb(0.055, 0.5, -0.26, 1.42), limb(0.055, 0.5, 0.26, 1.42)]; let t = 0;
  root.traverse(o => { o.castShadow = o.isMesh; });
  return { root, pose(s, dt) { const v = Math.hypot(s.vx || 0, s.vz || 0); t += dt * v * 2.2; root.position.set(s.x, s.y, s.z); root.rotation.set(s.action === "fall" ? -1.45 : 0, s.yaw, 0); const w = Math.sin(t) * Math.min(0.8, v * 0.2); legs[0].rotation.x = w; legs[1].rotation.x = -w; const aim = s.action === "aim" || s.action === "fire", up = s.action === "wave" || s.action === "cheer"; arms.forEach((a, i) => { a.rotation.x = aim ? -1.45 : up ? -2.8 : (i ? w : -w) * 0.8; }); }, dispose() { root.removeFromParent(); } };
}

export function createBattleView({ scene, camera, quality, fx, audio, people = null, battle, allies = null, posts = [], obstacles = [], guns = [], works = [], height = heightAt, onEvent = null }) {
  const { E, P } = battle, group = new THREE.Group(); group.name = "battle"; scene.add(group);
  const swarms = [], low = quality?.tier === "low";
  let time = 0, lodT = 0, burnT = 0, shake = 0;
  const shotTrails = new Array(P.max).fill(null), shotSerial = new Uint32Array(P.max), wreckTrails = new Array(E.max).fill(null), wreckGen = new Uint16Array(E.max);

  for (let k = SCOUT; k <= LANDER; k++) { const m = createSwarmMesh(k <= LANDER ? KINDS[k] : "scout", CAP[k], { quality }); m.count = 0; m.setLod?.(2); m._lod = 2; group.add(m); swarms.push(m); }
  let carrier = null;
  const emitters = new THREE.InstancedMesh(new THREE.TorusKnotGeometry(1.7, 0.34, 72, 8, 2, 3), new THREE.MeshStandardMaterial({ color: 0x20262c, metalness: 1, roughness: 0.32, emissive: 0x5fb4ff, emissiveIntensity: 1.1 }), 4);
  emitters.count = 0; emitters.frustumCulled = false; group.add(emitters);

  const arms = new THREE.InstancedMesh(ordnance(), new THREE.MeshStandardMaterial({ color: 0x9a9d98, roughness: 0.45, metalness: 0.4 }), 48); arms.count = 0; arms.frustumCulled = false; group.add(arms);
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.7, metalness: 0.75 });
  const guns3 = new THREE.InstancedMesh(rifle(), steel, 28); guns3.count = 0; guns3.frustumCulled = false; guns3.castShadow = true; group.add(guns3);
  const shape = new THREE.Object3D();
  if (posts.length) {
    const per = low ? 16 : 27, bags = new THREE.InstancedMesh(sandbag(), burlap(), posts.length * per), tint = new THREE.Color(); let n = 0;
    for (const p of posts) for (let i = 0; i < per; i++) {
      const row = i < 10 ? 0 : i < 19 ? 1 : 2, at = row === 0 ? i : row === 1 ? i - 10 : i - 19, of = [10, 9, 8][row], a = (at - (of - 1) / 2) * 0.27, yaw = p.yaw || 0, r = 2.2;
      const x = Math.sin(a) * r, z = Math.cos(a) * r - 1.1, wx = p.x + x * Math.cos(yaw) + z * Math.sin(yaw), wz = p.z - x * Math.sin(yaw) + z * Math.cos(yaw);
      shape.position.set(wx, height(wx, wz) + 0.09 + row * 0.185, wz); shape.rotation.set((Math.sin(i * 7.1) * 0.07), yaw + a + Math.sin(i * 3.7) * 0.12, Math.sin(i * 5.3) * 0.08); shape.scale.setScalar(0.95 + 0.1 * Math.sin(i * 2.3)); shape.updateMatrix();
      const c = 0.86 + 0.2 * Math.abs(Math.sin(i * 12.7 + p.x)); bags.setColorAt(n, tint.setRGB(c, c * 0.98, c * 0.94)); bags.setMatrixAt(n++, shape.matrix);
    }
    bags.count = n; bags.castShadow = bags.receiveShadow = true; bags.computeBoundingSphere(); group.add(bags);
  }
  if (obstacles.length) {
    const h = new THREE.InstancedMesh(hedgehog(), new THREE.MeshStandardMaterial({ color: 0x5a3b28, roughness: 0.88, metalness: 0.35 }), obstacles.length);
    obstacles.forEach((o, i) => { shape.position.set(o.x, height(o.x, o.z) - 0.18, o.z); shape.rotation.set(0.1 * Math.sin(i * 5), i * 1.7, 0.12 * Math.cos(i * 3)); shape.scale.setScalar(1); shape.updateMatrix(); h.setMatrixAt(i, shape.matrix); }); h.castShadow = h.receiveShadow = true; h.computeBoundingSphere(); group.add(h);
  }
  if (works.length) buildWorks(group, works, height, quality);
  const mounts = guns.map(g => { const m = new THREE.Mesh(gunMount(), new THREE.MeshStandardMaterial({ color: 0x3c4238, roughness: 0.55, metalness: 0.6 })); m.position.set(g.x, height(g.x, g.z), g.z); m.rotation.y = g.yaw || 0; m.castShadow = true; group.add(m); return m; });

  // ---- friends -------------------------------------------------------------
  const bodies = new Map(), crafts = new Map(), pose = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, grounded: true, action: "idle", aimYaw: 0, aimPitch: 0, lookAt: null };
  const spare = [];
  const TINT = { resident: 0x7a5a3a, soldier: 0x4c5240, cloud: 0x3a4550, claude: 0xc9ae94 };
  function body(u) {
    let b = bodies.get(u);
    if (b && b.team !== u.team + u.id) { spare.push(b); b.person.root.visible = false; bodies.delete(u); b = null; }
    if (!b) {
      const key = u.team + u.id, i = spare.findIndex(s => s.team === key);
      if (i >= 0) { b = spare.splice(i, 1)[0]; b.person.root.visible = true; }
      else { let person = null; try { person = people?.createPerson({ look: LOOK[u.team], role: u.id || u.role, name: u.name, armed: u.team !== "claude", seed: Math.floor(u.seed * 1e6), height: 1.68 + u.seed * 0.18 }); } catch { /* fall through to the stand-in */ } person ||= mannequin(TINT[u.team]); group.add(person.root); b = { person, team: key, exo: null }; }
      bodies.set(u, b);
    }
    return b;
  }
  function craftOf(u) {
    let c = crafts.get(u);
    if (!c || c.kind !== u.craft) { c?.dispose(); c = createAircraft(u.craft, { quality }); group.add(c.root); c.trails = u.craft === "interceptor" ? [fx.trail("contrail"), fx.trail("contrail")] : null; c.sound = audio?.loop(u.craft === "gunship" ? "rotor" : "jet"); crafts.set(u, c); }
    return c;
  }
  function dropCraft(u) { const c = crafts.get(u); if (!c) return; c.trails?.forEach(t => t.end()); c.sound?.stop(0.8); c.dispose(); crafts.delete(u); }

  // ---- events ----------------------------------------------------------------
  const boom = (x, y, z, size, gain = 1) => { audio?.play("boom", { x, y, z, gain: gain * Math.min(1.5, 0.45 + size * 0.055), rate: Math.max(0.6, 1.25 - size * 0.022) }); const d = Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z); shake = Math.max(shake, Math.min(0.9, size * 2.4 / (d + 8))); };
  function event(e) {
    const { type, x, y, z, a, b } = e;
    switch (type) {
      case "shot": {
        const i = b, mine = P.side[i] === BY.player, v = Math.hypot(P.vx[i], P.vy[i], P.vz[i]) || 1, dx = P.vx[i] / v, dy = P.vy[i] / v, dz = P.vz[i] / v;
        if (a === SHOT.rifle) { fx.muzzle(x, y, z, dx, dy, dz, 0.2); audio?.play("rifle", { x, y, z, gain: mine ? 0.42 : 0.5, rate: mine ? 1 : 0.92 }); }
        else if (a === SHOT.cannon) { fx.muzzle(x, y, z, dx, dy, dz, 0.55); audio?.play("cannon", { x, y, z, gain: mine ? 0.4 : 0.42, rate: 0.9 }); }
        else if (a === SHOT.bolt) { audio?.play("bolt", { x, y, z, gain: 0.5, reach: 18 }); fx.glow(x, y, z, 1.1, 6, 1.3, 0.35); }
        else if (a === SHOT.missile || a === SHOT.rocket || a === SHOT.seeker) { audio?.play("missile", { x, y, z, gain: 0.85 }); fx.smoke(x, y, z, { size: 0.9, count: 2, tint: [0.8, 0.78, 0.75], alpha: 0.4, vx: -dx * 6, vy: -dy * 6, vz: -dz * 6, life: 1.6 }); }
        else if (a === SHOT.bomb) audio?.play("whistle", { x, y, z, gain: 0.5 });
        else if (a === SHOT.flare) audio?.play("dash", { x, y, z, gain: 0.4 });
        break;
      }
      case "spark": fx.sparks(x, y, z, { count: a === SHOT.bolt ? 4 : 6, speed: 7, color: a === SHOT.bolt ? [9, 2.2, 0.6] : [12, 7, 2.4] }); if (b > 0) audio?.play("clang", { x, y, z, gain: 0.32, rate: 0.8 + Math.random() * 0.5 }); break;
      case "dirt": fx.dust(x, y + 0.1, z, { size: 0.35, vy: 2.2, alpha: 0.4, life: 0.9 }); if (a === SHOT.bolt) fx.sparks(x, y, z, { count: 3, speed: 5, color: [8, 2, 0.6] }); break;
      case "plop": fx.splash(x, y, z, 0.8); break;
      case "shield": fx.ripple("carrier", x, y, z); audio?.play("zap", { x, y, z, gain: 0.4 }); break;
      case "dome": fx.ripple("s3", x, y, z); audio?.play("zap", { x, y, z, gain: 0.35, rate: 0.7 }); break;
      case "domeup": audio?.play("power", { x, y, z, gain: 1 }); break;
      case "explode": {
        const size = Math.min(26, a * (b === -2 && a < 5 ? 0.9 : 0.82)); fx.explosion(x, y, z, { size, debris: b >= -1 }); boom(x, y, z, size); break;
      }
      case "wreck": fx.explosion(x, y, z, { size: a === CARRIER ? 22 : a === BOMBER ? 7 : 3.4, surface: "air" }); boom(x, y, z, a === CARRIER ? 24 : 5); break;
      case "crash": fx.explosion(x, y + 0.6, z, { size: a, surface: "ground" }); fx.smoke(x, y + 1, z, { size: a * 0.35, count: 3, life: 7, tint: [0.09, 0.085, 0.08], alpha: 0.6, rise: 1.8 }); audio?.play("crunch", { x, y, z, gain: 0.8 }); boom(x, y, z, a); break;
      case "plunge": fx.splash(x, y, z, Math.max(5, a * 1.3)); fx.bubbles(x, y - 0.6, z, { count: 7, size: Math.max(1, a * 0.3) }); audio?.play("splash", { x, y, z, gain: 1.2, rate: a > 15 ? 0.6 : 0.95, reach: 60 }); if (a > 15) { fx.explosion(x, y + 8, z, { size: 24, surface: "air" }); boom(x, y, z, 26); } break;
      case "ramp": audio?.play("thud", { x, y, z, gain: 1.1, reach: 50 }); fx.splash(x, SEA_Y, z, 2.4); break;
      case "launch": audio?.play("power", { x, y, z, gain: 0.6, rate: 0.7, reach: 120 }); break;
      case "dive": audio?.play("whistle", { x, y, z, gain: 0.7, rate: 1.3, reach: 60 }); break;
      case "charge": audio?.play("zap", { x, y, z, gain: 0.22, rate: 0.6 }); break;
      case "repair": fx.sparks(x, y, z, { count: 4, speed: 3, color: [10, 8, 4] }); audio?.play("clang", { x, y, z, gain: 0.2, rate: 0.6 }); break;
      case "bell": audio?.play("bell", { x, y, z, gain: 1.2, reach: 140 }); break;
      case "popup": case "popout": fx.sparks(x, y, z, { count: 12, speed: 6, color: [3, 6, 11], size: 0.03 }); fx.glow(x, y, z, 5, 3, 6, 11); fx.smoke(x, y - 0.4, z, { size: 1.1, count: 3, life: 0.9, tint: [0.75, 0.8, 0.88], alpha: 0.3 }); audio?.play("dash", { x, y, z, gain: 0.7, rate: type === "popup" ? 1.2 : 0.8 }); break;
      case "heroland": for (let i = 0; i < (b ? 1 : 0) * 9 + 4; i++) { const t = i * 0.7; fx.dust(x + Math.cos(t), y + 0.2, z + Math.sin(t), { size: 1, vx: Math.cos(t) * 7, vz: Math.sin(t) * 7, alpha: 0.4 }); } audio?.play("thud", { x, y, z, gain: 1.3, reach: 60 }); if (a) { shake = Math.max(shake, 0.4); fx.scorch(x, z, 2.2); } break;
      case "chain": audio?.play("power", { x, y, z, gain: 0.7, rate: 1.5 }); break;
      case "link": link(x, y, z, a, [3.4, 5.4, 9]); audio?.play("zap", { x: E.x[a], y: E.y[a], z: E.z[a], gain: 0.5, rate: 0.8 }); break;
      case "lance": link(x, y, z, a, [12, 8.5, 5]); fx.muzzle(x, y, z, 0, 0, 0, 1.4); audio?.play("lance", { x, y, z, gain: 0.8 }); fx.sparks(E.x[a], E.y[a], E.z[a], { count: 14, speed: 14 }); break;
      case "slash": fx.sparks(x, y, z, { count: 9, speed: 11, color: [9, 7.5, 5] }); audio?.play("dash", { x, y, z, gain: 0.55, rate: 1.4 }); break;
      case "resupply": audio?.play("confirm"); break;
      case "burst": break;
    }
    onEvent?.(e);
  }
  // Short-lived beams between two points, redrawn until they fade.
  const beams = Array.from({ length: 14 }, () => ({ t: 0 })); let beamCursor = 0;
  function link(x, y, z, i, c) { const b = beams[beamCursor]; beamCursor = (beamCursor + 1) % beams.length; Object.assign(b, { t: 0.32, x, y, z, i, ex: E.x[i], ey: E.y[i], ez: E.z[i], c }); }
  function drawBeam(b, dt) {
    if ((b.t -= dt) <= 0) return; if (E.life[b.i] === 1) { b.ex = E.x[b.i]; b.ey = E.y[b.i]; b.ez = E.z[b.i]; }
    const k = (b.t / 0.32) ** 2, dx = b.ex - b.x, dy = b.ey - b.y, dz = b.ez - b.z, l = Math.hypot(dx, dy, dz) || 1;
    // Drawn from both ends: a streak tapers to its tail.
    fx.streak(b.ex, b.ey, b.ez, dx / l, dy / l, dz / l, l, 0.05 + k * 0.09, b.c[0] * k, b.c[1] * k, b.c[2] * k); fx.streak(b.x, b.y, b.z, -dx / l, -dy / l, -dz / l, l, 0.04 + k * 0.08, b.c[0] * k, b.c[1] * k, b.c[2] * k); fx.glow(b.ex, b.ey, b.ez, 2.6 * k, b.c[0] * 0.5, b.c[1] * 0.5, b.c[2] * 0.5);
  }

  const used = new Int16Array(5), closest = new Float32Array(5), STATE = { scale: 1, damage: 0, phase: 0, flash: 0, speed: 1 };
  function drawEnemies(dt) {
    used.fill(0); closest.fill(1e9); let gens = 0;
    for (let i = 0; i < E.max; i++) {
      if (!E.life[i]) { if (wreckTrails[i]) { wreckTrails[i].end(); wreckTrails[i] = null; } continue; }
      const kind = E.kind[i];
      if (kind === EMITTER) { const p = 1 + Math.sin(time * 5 + i) * 0.08; emitters.setMatrixAt(gens++, M.compose(V.set(E.x[i], E.y[i], E.z[i]), Q.setFromAxisAngle(UP, time * 1.4 + i), S.setScalar(p * 1.5))); if (E.life[i] === 1) fx.glow(E.x[i], E.y[i], E.z[i], 7 * p, 0.6 + E.flash[i] * 4, 1.3 + E.flash[i] * 4, 2.6 + E.flash[i] * 3); continue; }
      if (E.life[i] === 3) {
        const big = kind === CARRIER, wide = big ? 30 : kind === LANDER || kind === BOMBER ? 4 : 1.4; if (wreckTrails[i]) { wreckTrails[i].end(); wreckTrails[i] = null; }
        if (Math.random() < dt * (big ? 22 : 9)) fx.bubbles(E.x[i] + (Math.random() - 0.5) * wide, Math.min(E.y[i], SEA_Y - 0.1), E.z[i] + (Math.random() - 0.5) * wide, { count: big ? 5 : 2, size: big ? 2.6 : 0.4 + wide * 0.18 });
        if (Math.random() < dt * 0.9) audio?.play("bubbles", { x: E.x[i], y: SEA_Y, z: E.z[i], gain: 0.5, rate: big ? 0.6 : 0.9 });
      } else if (E.life[i] === 2) {
        if (!wreckTrails[i] || wreckGen[i] !== E.gen[i]) { wreckTrails[i]?.end(); wreckTrails[i] = fx.trail("damage"); wreckGen[i] = E.gen[i]; }
        wreckTrails[i].push(E.x[i], E.y[i], E.z[i]);
        if (Math.random() < dt * (kind === CARRIER ? 26 : 11)) fx.fire(E.x[i] + (kind === CARRIER ? (Math.random() - 0.5) * 60 : 0), E.y[i], E.z[i] + (kind === CARRIER ? (Math.random() - 0.5) * 70 : 0), kind === CARRIER ? 7 : kind === BOMBER ? 3 : 1.5, E.vx[i] * 0.7, E.vy[i] * 0.7, E.vz[i] * 0.7);
      }
      if (kind === CARRIER) {
        carrier ||= (() => { const c = createAircraft("carrier", { quality }); c.root.scale.setScalar(CARRIER_SCALE); group.add(c.root); return c; })();
        carrier.root.visible = true; carrier.root.position.set(E.x[i], E.y[i], E.z[i]); carrier.root.quaternion.copy(angles(E.yaw[i], E.pitch[i], E.roll[i]));
        carrier.set({ throttle: 0.5, speed: 8, damage: E.life[i] > 1 ? 1 : 1 - E.hp[i] / E.full[i], dt });
        const on = E.life[i] === 1 && battle.shielded(i); radii.yaw = E.yaw[i]; fx.dome("carrier", E.x[i], E.y[i], E.z[i], radii, on);
        if (E.life[i] === 1 && E.hp[i] < E.full[i] * 0.55 && Math.random() < dt * 5) fx.smoke(E.x[i] + (Math.random() - 0.5) * 40, E.y[i] + 8, E.z[i] + (Math.random() - 0.5) * 60, { size: 5, life: 5, tint: [0.1, 0.095, 0.09], alpha: 0.6, rise: 3 });
        continue;
      }
      const mesh = swarms[kind], n = used[kind]; if (n >= CAP[kind]) continue; used[kind]++;
      if (kind === WALKER) {
        const h = height(E.x[i], E.z[i]) , nn = normalAt(E.x[i], E.z[i]); N.set(nn.x, nn.y, nn.z);
        Q.setFromUnitVectors(UP, N.lerp(UP, 0.45).normalize()).multiply(Q2.setFromAxisAngle(UP, E.yaw[i])); V.set(E.x[i], Math.max(h, SEA_Y - 1.2) + WALK, E.z[i]);
        STATE.speed = Math.min(1, Math.hypot(E.vx[i], E.vz[i]) / 3.6);
      } else { angles(E.yaw[i], E.pitch[i], E.roll[i]); V.set(E.x[i], E.y[i], E.z[i]); STATE.speed = E.life[i] === 3 ? 0 : 1; }
      STATE.damage = E.life[i] > 1 ? 1 : Math.max(0, 1 - E.hp[i] / E.full[i]) * 0.9; STATE.phase = (i * 0.618) % 1; STATE.flash = E.flash[i] * 0.6; STATE.scale = kind === SCOUT ? 1.55 : kind === LANDER || kind === BOMBER ? 1.15 : 1.2;
      mesh.set(n, V, Q, STATE);
      const d = Math.hypot(E.x[i] - camera.position.x, E.y[i] - camera.position.y, E.z[i] - camera.position.z); if (d < closest[kind]) closest[kind] = d;
      if (kind === LANDER && E.life[i] === 1 && E.state[i] === 0 && Math.random() < dt * 9) fx.dust(E.x[i] + Math.sin(E.yaw[i]) * 7 + (Math.random() - 0.5) * 6, SEA_Y + 0.5, E.z[i] + Math.cos(E.yaw[i]) * 7, { size: 0.9, tint: [0.95, 1, 1.03], vy: 2, alpha: 0.35 });
      if (E.life[i] === 1 && kind !== WALKER && E.hp[i] < E.full[i] * 0.45 && Math.random() < dt * 6) fx.smoke(E.x[i], E.y[i], E.z[i], { size: 1, life: 1.8, tint: [0.12, 0.115, 0.11], alpha: 0.45 });
      if (E.mark[i] > 0) fx.glow(E.x[i], E.y[i] + 2.4, E.z[i], 1.1, 3.4, 2.1, 0.5);
    }
    emitters.count = gens; if (gens) emitters.instanceMatrix.needsUpdate = true;
    if (carrier && battle.carrier < 0) { carrier.root.visible = false; fx.dome("carrier", 0, 0, 0, radii, false); }
    lodT -= dt;
    for (let k = 0; k < 5; k++) {
      const m = swarms[k]; m.count = used[k]; m.visible = used[k] > 0; if (used[k]) m.commit();
      if (lodT <= 0 && used[k]) { const l = closest[k] < NEAR[k] * (low ? 0.4 : quality?.tier === "ultra" ? 2 : 1) ? 1 : 2; if (l !== m._lod) { m._lod = l; m.setLod?.(l); } }
    }
    if (lodT <= 0) lodT = 0.4;
  }
  const radii = [56, 25, 66], WALK = 1.32;

  function drawShots(dt) {
    let n = 0;
    for (let i = 0; i < P.max; i++) {
      const trail = shotTrails[i];
      if (!P.on[i] || (trail && shotSerial[i] !== P.serial[i])) { if (trail) { trail.end(); shotTrails[i] = null; } if (!P.on[i]) continue; }
      const kind = P.kind[i], x = P.x[i], y = P.y[i], z = P.z[i], v = Math.hypot(P.vx[i], P.vy[i], P.vz[i]) || 1, dx = P.vx[i] / v, dy = P.vy[i] / v, dz = P.vz[i] / v;
      if (kind === SHOT.rifle) { if (P.serial[i] % 2) fx.streak(x, y, z, dx, dy, dz, Math.min(9, P.age[i] * v), 0.03, 11, 6.5, 2.2); }
      else if (kind === SHOT.cannon) fx.streak(x, y, z, dx, dy, dz, Math.min(17, P.age[i] * v), 0.075, 15, 8, 2.4);
      else if (kind === SHOT.bolt) { fx.streak(x, y, z, dx, dy, dz, 3.4, 0.13, 13, 2.4, 0.7); fx.glow(x, y, z, 0.85, 7, 1.3, 0.3); }
      else if (kind === SHOT.flare) { fx.glow(x, y, z, 3.6, 13, 9.5, 5); if (Math.random() < dt * 30) fx.smoke(x, y, z, { size: 0.4, life: 1.2, tint: [0.9, 0.88, 0.85], alpha: 0.35 }); }
      else {
        const big = kind === SHOT.bomb || kind === SHOT.shell ? 2 : kind === SHOT.grenade ? 0.42 : kind === SHOT.rocket ? 0.95 : 1.9;
        if (n < 48) arms.setMatrixAt(n++, M.compose(V.set(x, y, z), kind === SHOT.grenade ? Q.setFromAxisAngle(W.set(1, 0, 0), P.age[i] * 14) : Q.setFromUnitVectors(Z, W.set(dx, dy, dz)), S.setScalar(big)));
        if (kind === SHOT.missile || kind === SHOT.rocket || kind === SHOT.seeker) {
          if (!shotTrails[i]) { shotTrails[i] = fx.trail("missile"); shotSerial[i] = P.serial[i]; }
          shotTrails[i].push(x - dx * big * 0.5, y - dy * big * 0.5, z - dz * big * 0.5); fx.glow(x - dx * big * 0.6, y - dy * big * 0.6, z - dz * big * 0.6, Math.min(1.7, 0.15 + 0.09 * Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z)), 15, 7, 2.2);
        }
      }
    }
    arms.count = n; if (n) arms.instanceMatrix.needsUpdate = true;
  }
  const muzzleAt = { x: 0, y: 0, z: 0 };
  let nGuns = 0;
  /** A rifle in the hands of anyone aiming; skipped when the character carries its own. */
  function hold(x, y, z, yaw, pitch, scale = 1) { if (nGuns >= 28) return; Q.setFromEuler(E3.set(-pitch, yaw, 0)); V.set(-0.13, 1.36, 0.42).applyQuaternion(Q2.setFromAxisAngle(UP, yaw)); guns3.setMatrixAt(nGuns++, M.compose(V.add(W.set(x, y, z)), Q, S.setScalar(scale))); }
  function drawFriends(dt) {
    if (!allies) return;
    for (const u of allies.units) {
      if (!u.active) { const b = bodies.get(u); if (b) { b.person.root.visible = false; spare.push(b); bodies.delete(u); } dropCraft(u); continue; }
      if (u.craft) {
        const c = craftOf(u); c.root.position.set(u.x, u.y, u.z); c.root.quaternion.copy(angles(u.yaw, u.pitch, u.roll));
        const v = Math.hypot(u.vx, u.vz); c.set({ throttle: u.craft === "gunship" ? 0.8 : 1, speed: v, roll: u.roll, pitch: u.pitch, yaw: 0, gear: 0, damage: 0, ramp: u.craft === "gunship" && allies.heroes.phase !== "out" ? 1 : 0, dt });
        c.sound?.set({ x: u.x, y: u.y, z: u.z, gain: 1.1, rpm: 0.9, boost: 0.6, speed: v, dt }); c.root.updateMatrixWorld();
        c.trails?.forEach((t, i) => { V.set(i ? 4.4 : -4.4, 0, -2).applyMatrix4(c.root.matrixWorld); t.push(V.x, V.y, V.z); });
        if (u.craft === "gunship" && u.y - height(u.x, u.z) < 34 && Math.random() < dt * 22) { const a = Math.random() * 6.28, h = height(u.x, u.z); fx.dust(u.x + Math.cos(a) * 8, Math.max(h, SEA_Y) + 0.4, u.z + Math.sin(a) * 8, { size: 1.6, vx: Math.cos(a) * 13, vz: Math.sin(a) * 13, vy: 0.8, alpha: 0.24 }); }
        continue;
      }
      const b = body(u); if (u.y < -500) { b.person.root.visible = false; continue; } b.person.root.visible = true;
      pose.x = u.x; pose.y = u.y; pose.z = u.z; pose.yaw = u.yaw; pose.vx = u.vx; pose.vz = u.vz; pose.vy = u.vy; pose.grounded = u.grounded; pose.action = u.action; pose.aimYaw = u.aimYaw - u.yaw; pose.aimPitch = u.aimPitch; pose.speed = u.speed;
      b.person.pose(pose, dt);
      if (!b.person.armed && u.team !== "claude" && (u.action === "aim" || u.action === "fire")) hold(u.x, u.y, u.z, u.aimYaw || u.yaw, u.aimPitch, u.id === "ec2" ? 1.7 : 1);
      if (u.id === "haiku" && u.speed > 12) { u.trail ||= fx.trail("vapour"); u.trail.push(u.x, u.y + 1, u.z); fx.glow(u.x, u.y + 1.1, u.z, 1.6, 4, 2.6, 1.2); }
      else if (u.trail) { u.trail.end(); u.trail = null; }
      if (u.state === "drop" && u.team === "claude") { fx.glow(u.x, u.y + 0.2, u.z, 2.2, 9, 6, 3); if (Math.random() < dt * 40) fx.smoke(u.x, u.y + 1.5, u.z, { size: 0.6, life: 1.4, tint: [0.9, 0.88, 0.85], alpha: 0.35 }); }
    }
    const d = battle.domes[0]; if (d) fx.dome("s3", d.x, d.y, d.z, d.r, d.on);
  }
  function burning(dt) {
    burnT -= dt; if (burnT > 0) return; burnT = 0.16;
    for (const a of battle.assets) if (!a.hidden) { const w = 1 - a.hp / a.max; if (w > 0.45 && Math.random() < w * 0.75) { const x = a.x + (Math.random() - 0.5) * a.r, z = a.z + (Math.random() - 0.5) * a.r, y = a.y + a.h * (a.kind === "building" ? 0.95 : 0.4); fx.smoke(x, y, z, { size: 1.6 + a.r * 0.1, life: 5, tint: [0.1, 0.095, 0.09], alpha: 0.5, rise: 2.2 }); if (w > 0.7) fx.fire(x, y, z, 1.8); } }
  }

  return {
    group, bodies, mannequin, hold, mounts, camera,
    /** 0..1 camera trauma requested by nearby blasts since the last call. */
    takeShake() { const v = shake; shake = 0; return v; },
    update(dt) {
      time += dt;
      battle.drain(event);
      drawEnemies(dt); drawShots(dt); drawFriends(dt); burning(dt);
      for (const b of beams) if (b.t > 0) drawBeam(b, dt);
      return muzzleAt;
    },
    finish() { guns3.count = nGuns; if (nGuns) guns3.instanceMatrix.needsUpdate = true; nGuns = 0; },
    dispose() {
      for (const t of shotTrails) t?.end(); for (const t of wreckTrails) t?.end();
      if (allies) for (const u of allies.units) { dropCraft(u); u.trail?.end(); u.trail = null; }
      for (const b of [...bodies.values(), ...spare]) b.person.dispose?.();
      fx.dome("carrier", 0, 0, 0, radii, false); fx.dome("s3", 0, 0, 0, 1, false);
      carrier?.dispose(); for (const s of swarms) s.dispose ? s.dispose() : s.removeFromParent();
      group.removeFromParent(); group.traverse(o => { if ((o.isInstancedMesh || o.isMesh) && !o.isSkinnedMesh) o.geometry?.dispose();  });
      steel.dispose();
    },
    state: () => ({ drawn: Array.from(used), shots: arms.count, people: bodies.size, teams: Object.keys(TEAMS) }),
  };
}
