// Trackside dressing for the circuit: kerbs, guard rails, tyre walls, cones,
// barriers, banners, flags and the start gantry. Loose props scatter when hit.
import * as THREE from "three";
import { bindEnv } from "../engine/env.js";
import { Kit, clamp } from "../engine/car-kit.js";
import { createSkin } from "../engine/car-paint.js";
import { RAIL, roadCrown } from "./race-core.js";

const box = (k, x, y, z, w, h, d, r = 0.012, rx = 0, ry = 0) => k.at(x, y, z, k => k.box(w, h, d, r), rx, ry);
const RUBBER = { c: 0x131313, r: 0.88 }, ZINC = { c: 0x9b9fa2, r: 0.46, m: 0.85 };
const MODEL = {
  tyres(k) {
    for (let i = 0; i < 4; i++) k.at(0.03 * Math.sin(i * 2.4), 0.13 + i * 0.235, 0.03 * Math.cos(i * 1.7), k => {
      k.use(i === 3 ? { c: 0xe4e0d6, r: 0.7 } : RUBBER).lathe([[0.19, -0.085], [0.3, -0.115], [0.345, -0.07], [0.35, 0], [0.345, 0.07], [0.3, 0.115], [0.19, 0.085], [0.17, 0], [0.19, -0.085]], 18);
    });
  },
  cone(k) {
    k.use({ c: 0x17181a, r: 0.8 }); box(k, 0, 0.018, 0, 0.36, 0.036, 0.36, 0.012);
    k.use({ c: 0xe8480e, r: 0.5 }).lathe([[0.135, 0.036], [0.108, 0.2], [0.1, 0.25]], 16); k.use({ c: 0xeeeeea, r: 0.4 }).lathe([[0.1, 0.25], [0.068, 0.45]], 16);
    k.use({ c: 0xe8480e, r: 0.5 }).lathe([[0.068, 0.45], [0.03, 0.69], [0.022, 0.71], [0, 0.712]], 16);
  },
  barrier(k) {
    // Water-filled road barrier, 1.5 m long.
    const shape = [[0.3, 0], [0.3, 0.12], [0.17, 0.32], [0.12, 0.72], [0.1, 0.8], [0, 0.81]];
    k.mirror(k => k.surface((u, v, o) => { const f = v * (shape.length - 1), i = Math.min(shape.length - 2, Math.floor(f)), t = f - i, a = shape[i], b = shape[i + 1]; return o.set(a[0] + (b[0] - a[0]) * t - 0.02 * Math.max(0, Math.cos(u * Math.PI * 6)) * (v > 0.3 && v < 0.8 ? 1 : 0), a[1] + (b[1] - a[1]) * t, (u - 0.5) * 1.48); }, 18, [0, 0.2, 0.4, 0.6, 0.8, 0.9, 1], { face: [1, 0.2, 0] }));
    for (const s of [-1, 1]) k.surface((u, v, o) => { const f = v * 5, i = Math.min(4, Math.floor(f)), t = f - i; return o.set((shape[i][0] + (shape[i + 1][0] - shape[i][0]) * t) * (u * 2 - 1), shape[i][1] + (shape[i + 1][1] - shape[i][1]) * t, s * 0.74); }, 2, [0, 0.2, 0.4, 0.6, 0.8, 1], { face: [0, 0, s] });
    k.use({ c: 0x1b1c1e, r: 0.6 }); k.at(0, 0.815, 0.4, k => k.cyl(0.04, 0.025, 10));
  },
  rail(k) {
    // W-beam: 3 m long along z, stretched per instance; posts sit behind it.
    const W = [[0.0, 0.42], [0.012, 0.44], [0.07, 0.48], [0.075, 0.54], [0.012, 0.58], [0.012, 0.6], [0.075, 0.64], [0.07, 0.7], [0.012, 0.74], [0.0, 0.76]];
    k.use(ZINC).surface((u, v, o) => { const f = v * (W.length - 1), i = Math.min(W.length - 2, Math.floor(f)), t = f - i; return o.set(W[i][0] + (W[i + 1][0] - W[i][0]) * t, W[i][1] + (W[i + 1][1] - W[i][1]) * t, (u - 0.5) * 3.02); }, 1, W.map((_, i) => i / (W.length - 1)), { face: [1, 0, 0] });
    k.use({ ...ZINC, c: 0x7d8184, r: 0.6 }).surface((u, v, o) => o.set(-0.012, 0.42 + v * 0.34, (u - 0.5) * 3.02), 1, 1, { face: [-1, 0, 0] });
    k.use({ c: 0x6d655a, r: 0.75, m: 0.3 }); box(k, -0.09, 0.2, 0, 0.09, 1.1, 0.11, 0.008); k.use({ c: 0xd8641c, r: 0.25 }); box(k, 0.045, 0.59, 0, 0.012, 0.07, 0.1, 0.004);
  },
};
const LOW = { tyres: 0.4, cone: 0.45, barrier: 0.5, rail: 1 };
export const LOOSE = {
  tyres: { r: 0.36, h: 0.95, mass: 0.13, bounce: 0.3, sound: "thud" }, cone: { r: 0.17, h: 0.7, mass: 0.012, bounce: 0.4, sound: "" }, barrier: { r: 0.62, h: 0.8, mass: 0.2, bounce: 0.12, sound: "crunch" },
};
const FONT = "Geist, 'Segoe UI', system-ui, sans-serif";

/** One 1024 atlas for every printed surface. */
function printAtlas() {
  const c = document.createElement("canvas"); c.width = c.height = 1024; const g = c.getContext("2d");
  const row = (i, bg, ink, text, font = 700, draw = null) => { const y = i * 128; g.fillStyle = bg; g.fillRect(0, y, 1024, 128); draw?.(y); g.fillStyle = ink; g.font = `${font} 78px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 512, y + 67, 940); };
  row(0, "#10243a", "#f6f1e4", "Coastal Grand Prix", 750, y => { g.fillStyle = "#e2572b"; g.fillRect(0, y + 112, 1024, 16); });
  row(1, "#f2ede0", "#14395a", "Swaraj Airways", 650); row(2, "#0f5d57", "#f3efe2", "Reef Runner Boats", 700); row(3, "#e2572b", "#fff7ea", "Harbour Tyres", 750); row(4, "#f3c23c", "#22201b", "Lighthouse Coffee", 700);
  // Row 5: chequers. Row 6: braking boards. Row 7: flag colours.
  for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? "#0d0e10" : "#f1efe9"; g.fillRect(i * 32, 640 + j * 32, 32, 32); }
  ["150", "100", "50"].forEach((t, i) => { g.fillStyle = "#f4f2ec"; g.fillRect(i * 256, 768, 256, 128); g.fillStyle = "#c62a1c"; g.fillRect(i * 256, 768, 256, 16); g.fillStyle = "#15171a"; g.font = `750 96px ${FONT}`; g.fillText(t, i * 256 + 128, 840); });
  g.fillStyle = "#c62a1c"; g.fillRect(768, 768, 256, 128); g.fillStyle = "#fff"; for (let i = 0; i < 3; i++) { g.beginPath(); const x = 790 + i * 78; g.moveTo(x, 780); g.lineTo(x + 34, 780); g.lineTo(x + 72, 832); g.lineTo(x + 34, 884); g.lineTo(x, 884); g.lineTo(x + 38, 832); g.fill(); }
  ["#e2572b", "#14395a", "#0f5d57", "#f3c23c"].forEach((v, i) => { g.fillStyle = v; g.fillRect(i * 256, 896, 256, 128); g.fillStyle = "rgba(255,255,255,.88)"; g.fillRect(i * 256, 950, 256, 20); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Printed cloth and boards. Cloth moves in the wind on the GPU. */
class Print {
  pos = []; nrm = []; uv = []; wave = []; idx = [];
  /** A quad grid. f(u, v) -> [x, y, z]; rect in atlas pixels; hold(u, v) is 0 where the cloth is fixed. */
  sheet(f, n, nu, nv, [x, y, w, h], hold = () => 0, back = true) {
    for (const s of back ? [1, -1] : [1]) {
      const o = this.pos.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv; this.pos.push(...f(u, v)); this.nrm.push(n[0] * s, n[1] * s, n[2] * s); this.uv.push((x + (s > 0 ? u : 1 - u) * w) / 1024, 1 - (y + (1 - v) * h) / 1024); this.wave.push(hold(u, v) * s, u * 3 + v * 1.3); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; if (s > 0) this.idx.push(a, b, d, a, d, c); else this.idx.push(a, d, b, a, c, d); }
    }
  }
  mesh() {
    const g = new THREE.BufferGeometry(), at = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    at("position", this.pos, 3); at("normal", this.nrm, 3); at("uv", this.uv, 2); at("aWave", this.wave, 2); g.setIndex(this.idx); g.computeBoundingSphere();
    const m = new THREE.MeshStandardMaterial({ map: printAtlas(), roughness: 0.72 });
    m.onBeforeCompile = s => {
      bindEnv(s);
      s.vertexShader = "attribute vec2 aWave;\nuniform float uTime;\nuniform vec2 uWind;\n" + s.vertexShader.replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        float gust = 0.6 + 0.5 * length(uWind), ph = aWave.y * 2.6 - uTime * (4.2 + 2.0 * gust) + position.x * 0.7 + position.z * 0.5;
        float push = (sin(ph) + 0.45 * sin(ph * 2.3 + 1.7)) * aWave.x * gust;
        objectNormal = normalize(objectNormal + vec3(objectNormal.z, 0.15, -objectNormal.x) * cos(ph) * abs(aWave.x) * 2.2);`)
        .replace("#include <begin_vertex>", "vec3 transformed = position + normalize(normal) * push;");
    };
    m.customProgramCacheKey = () => "race-print";
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = "race-print"; return mesh;
  }
}

/** Strips painted on the road: kerbs, start line, grid boxes. */
function paintRoad(track, corners, heightAt) {
  const pos = [], nrm = [], col = [], idx = [], put = (x, z, lift, c) => { pos.push(x, heightAt(x, z) + lift, z); nrm.push(0, 1, 0); col.push(...c); return pos.length / 3 - 1; };
  const RED = [0.5, 0.035, 0.02], WHITE = [0.72, 0.7, 0.65], { count, at, half } = track;
  const spot = (i, t, o) => { const a = at(i), b = at(i + 1); return [a.x + (b.x - a.x) * t + (a.lx + (b.lx - a.lx) * t) * o, a.z + (b.z - a.z) * t + (a.lz + (b.lz - a.lz) * t) * o]; };
  const wear = (x, z) => 0.82 + 0.18 * Math.sin(x * 3.1 + z * 1.7) * Math.sin(x * 0.9 - z * 2.3);
  const kerb = (from, n, s) => {
    for (let j = 0; j < n; j++) for (const t of [0, 0.5]) {
      const c = (j * 2 + t * 2) % 2 ? WHITE : RED, i = from + j, end = Math.min(1, j / 3, (n - j) / 3), v = [];
      for (const [e, o, lift] of [[t, half - 0.42, 0.006], [t, half + 0.1, 0.055], [t, half + 0.42, 0.02], [t + 0.5, half - 0.42, 0.006], [t + 0.5, half + 0.1, 0.055], [t + 0.5, half + 0.42, 0.02]]) { const [x, z] = spot(i, e, s * o), w = wear(x, z); v.push(put(x, z, lift * end + 0.016 + roadCrown(o, half), [c[0] * w, c[1] * w, c[2] * w])); }
      for (const [a, b, d, e] of [[0, 1, 3, 4], [1, 2, 4, 5]]) if (s > 0) idx.push(v[a], v[d], v[e], v[a], v[e], v[b]); else idx.push(v[a], v[e], v[d], v[a], v[b], v[e]);
    }
  };
  for (const c of corners) { const n = ((c.b - c.a + count) % count) + 1; kerb(c.a - 1, n + 2, c.dir); kerb(c.b, 9, -c.dir); }
  const quad = (i, t0, t1, o0, o1, c) => { const v = [[t0, o0], [t0, o1], [t1, o0], [t1, o1]].map(([t, o]) => { const q = spot(i + Math.floor(t), t - Math.floor(t), o); return put(q[0], q[1], 0.018 + roadCrown(o, half), c); }); if (o1 > o0) idx.push(v[0], v[2], v[3], v[0], v[3], v[1]); else idx.push(v[0], v[3], v[2], v[0], v[1], v[3]); };
  const cell = half * 2 / 16; for (let r = 0; r < 3; r++) for (let q = 0; q < 16; q++) quad(0, r * 0.2, r * 0.2 + 0.2, -half + q * cell, -half + q * cell + cell, (r + q) % 2 ? [0.02, 0.02, 0.02] : [0.66, 0.65, 0.61]);
  for (let i = 0; i < 8; i++) { const o = i % 2 ? -2.1 : 2.1, d = -(6 + i * 7) / track.step + 0.95; quad(0, d, d + 0.05, o - 1.25, o + 1.25, WHITE); quad(0, d - 0.5, d, o - 1.25, o - 1.15, WHITE); quad(0, d - 0.5, d, o + 1.15, o + 1.25, WHITE); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 })); m.receiveShadow = true; m.name = "race-paint"; return m;
}

function gantryGeometry(k, width, ground) {
  const H = 6.1, truss = (a, b, up, w = 0.34) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), n = Math.round(d.length() / 0.62), U1 = new THREE.Vector3(...up), S1 = d.clone().normalize().cross(U1);
    const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => t => A.clone().addScaledVector(d, t).addScaledVector(U1, i * w / 2).addScaledVector(S1, j * w / 2).toArray());
    for (const f of c) k.tube([f(0), f(1)], 0.028, 6); for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) k.tube([c[q](i / n), c[(q + 1) % 4]((i + 1) / n)], 0.013, 4, { cap: false });
  };
  k.use({ c: 0xb9bcbe, r: 0.34, m: 0.9 });
  for (const s of [-1, 1]) { const y = ground(s); truss([s * width, y, 0], [s * width, H, 0], [1, 0, 0]); k.use({ c: 0x8d9094, r: 0.8 }); box(k, s * width, y + 0.2, 0, 1.1, 0.5, 1.1, 0.03); k.use({ c: 0xb9bcbe, r: 0.34, m: 0.9 }); }
  truss([-width - 0.17, H - 0.17, 0], [width + 0.17, H - 0.17, 0], [0, 1, 0]);
  // Five start lamps facing the grid (which waits at -z), with hoods.
  for (let i = 0; i < 5; i++) k.at((2 - i) * 0.62, H - 1.32, -0.34, k => { k.use({ c: 0x0c0d0e, r: 0.5 }); box(k, 0, -0.16, 0.05, 0.5, 0.98, 0.14, 0.04); for (const [y, l, c] of [[0.1, 1 + i, 0xff1408], [-0.38, 6, 0x18ff48]]) { k.use({ c: 0x0a0a0b, r: 0.6 }).at(0, y, -0.06, k => k.lathe([[0.19, -0.02], [0.2, 0.1], [0.185, 0.1], [0.18, -0.02]], 18, "z", Math.PI * 2)); k.use({ c, r: 0.2, l }).at(0, y, -0.04, k => k.cyl(0.165, 0.03, 18, "z")); } });
  k.use({ c: 0x101113, r: 0.5 }); box(k, 0, H - 0.75, -0.24, 3.4, 0.06, 0.06);
}

const E = new THREE.Euler(0, 0, 0, "YXZ"), P = new THREE.Vector3(), S = new THREE.Vector3(), M4 = new THREE.Matrix4(), AX = new THREE.Vector3(), DQ = new THREE.Quaternion();

export function createDressing({ quality, track, corners, rails, heightAt, free = () => true }) {
  const group = new THREE.Group(), low = quality?.tier === "low", { points, count, at, half } = track, sets = {}, sleepers = [];
  group.name = "race-dressing";
  const skin = createSkin({ quality, swarm: true, frame: { z0: -1, length: 2, y0: 0, height: 1, half: 1 } }); skin.dirt = 0.34;
  const place = (i, side) => { const p = at(i); return [p.x + p.lx * side, p.z + p.lz * side, Math.atan2(p.tx, p.tz)]; };

  const records = { tyres: [], cone: [], barrier: [], rail: [] };
  const loose = (kind, x, z, yaw, tint = null) => { if (!free(x, z)) return; const y = heightAt(x, z); records[kind].push({ x, y, z, yaw, home: [x, y, z, yaw], q: new THREE.Quaternion().setFromAxisAngle(AX.set(0, 1, 0), yaw), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, live: false, moved: false, still: 0, tint }); };
  corners.forEach((c, n) => {
    const len = ((c.b - c.a + count) % count) + 1, out = -c.dir;
    // Tyre wall on the outside, where a car that misses the turn arrives.
    for (let j = 0; j < Math.min(14, len + 7) * 4; j++) { const [x, z, yaw] = place(c.a + 2 + Math.floor(j / 4), out * (half + RAIL - 0.45)), p = at(c.a + 2 + Math.floor(j / 4)), t = (j % 4) * 0.74; if (!low || j % 2 === 0) loose("tyres", x + p.tx * t, z + p.tz * t, yaw + j * 1.3); }
    // Cones mark the turn-in and the apex.
    for (let j = 0; j < 4; j++) { const [x, z, yaw] = place(c.a - 5 + j, c.dir * (half + 0.62)); loose("cone", x, z, yaw + j); }
    if (n % 3 === 1) for (let j = 0; j < 6; j++) { const [x, z, yaw] = place(c.b + 9, out * (half + 0.75)), p = at(c.b + 9); loose("barrier", x + p.tx * j * 1.56, z + p.tz * j * 1.56, yaw, j % 2); }
  });
  for (let j = 0; j < 14; j++) for (const s of [-1, 1]) { const [x, z, yaw] = place(-24 + Math.floor(j / 2), s * (half + 0.95)), p = at(-24); loose("barrier", x + p.tx * (j % 2) * 1.56, z + p.tz * (j % 2) * 1.56, yaw, j % 2); }
  rails.forEach((r, side) => { const s = side ? -1 : 1, o = s * (half + RAIL); for (let i = 0; i < count; i++) if (r[i] && r[(i + 1) % count]) { const [x0, z0] = place(i, o), [x1, z1] = place(i + 1, o), y0 = heightAt(x0, z0), y1 = heightAt(x1, z1), l = Math.hypot(x1 - x0, y1 - y0, z1 - z0); E.set(-Math.asin((y1 - y0) / l), Math.atan2(x1 - x0, z1 - z0) + (s > 0 ? Math.PI : 0), 0); if (s > 0) E.x *= -1; records.rail.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, q: new THREE.Quaternion().setFromEuler(E), long: l / 3 }); } });

  for (const kind of ["tyres", "cone", "barrier", "rail"]) {
    const k = new Kit(low ? LOW[kind] : 1); if (kind === "barrier") k.use({ c: 0xffffff, r: 0.42 }); MODEL[kind](k);
    const list = records[kind], g = k.geometry({ ao: kind !== "rail", ground: 0 }), state = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
    if (!g.attributes.aAnim) g.setAttribute("aAnim", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4)); g.setAttribute("aState", state);
    const mesh = new THREE.InstancedMesh(g, skin.solid, Math.max(1, list.length)); mesh.frustumCulled = false; mesh.castShadow = kind !== "cone"; mesh.receiveShadow = true; mesh.name = `race-${kind}`; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (kind === "barrier") mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count * 3).fill(1), 3);
    group.add(mesh); sets[kind] = { mesh, list, reach: { tyres: 120, cone: 75, barrier: 130, rail: 230 }[kind] * (low ? 0.7 : 1), triangles: g.index.count / 3 };
  }

  // ---- printed boards, flags and the gantry
  const print = new Print(), poles = new Kit(low ? 0.4 : 0.8); poles.use({ c: 0xc9ccce, r: 0.3, m: 0.85 });
  const board = (i, side, w, h, y0, rect) => { const [x, z] = place(i, side), p = at(i), s = Math.sign(side), y = heightAt(x, z) + y0; print.sheet((u, v) => [x + p.tx * (u - 0.5) * w * s, y + v * h, z + p.tz * (u - 0.5) * w * s], [-p.lx * s, 0, -p.lz * s], 2, 1, rect); for (const e of [-0.46, 0.46]) poles.at(x + p.tx * e * w + p.lx * s * 0.04, y - y0 / 2 + h / 2, z + p.tz * e * w + p.lz * s * 0.04, k => k.cyl(0.03, h + y0 + 0.5, 6)); };
  const face = (i, side, w, h, y0, rect) => { const [x, z] = place(i, side), p = at(i), y = heightAt(x, z) + y0; print.sheet((u, v) => [x + p.lx * (0.5 - u) * w, y + v * h, z + p.lz * (0.5 - u) * w], [-p.tx, 0, -p.tz], 1, 1, rect, () => 0, false); poles.at(x + p.tx * 0.05, y - y0 / 2, z + p.tz * 0.05, k => k.cyl(0.035, y0 + h, 6)); };
  corners.forEach((c, n) => {
    const out = -c.dir * (half + 2.1), len = ((c.b - c.a + count) % count) + 1;
    for (let j = 0; j < Math.min(4, Math.ceil(len / 2) + 1); j++) if (free(...place(c.a + 1 + j * 2, out))) board(c.a + 1 + j * 2, out, 5.6, 0.86, 0.72, [0, 128 * (1 + (n + (j >> 1)) % 4), 1024, 128]);
    if (c.radius < 30) [50, 33, 17].forEach((d, j) => { const i = c.a - Math.round(d / track.step); if (free(...place(i, out))) face(i, out, 1.1, 0.62, 1.05, [j * 256, 768, 256, 128]); });
    for (let j = 0; j < 2; j++) if (free(...place(c.apex - 1 + j * 2, out))) face(c.apex - 1 + j * 2, out + Math.sign(out) * 0.5, 1.5, 0.75, 1.75, [768, 768, 256, 128]);
  });
  const flag = (i, side, k) => { const [x, z] = place(i, side), p = at(i); if (!free(x, z)) return; const y = heightAt(x, z); poles.at(x, y + 2.3, z, q => q.cyl(0.026, 4.7, 6)); print.sheet((u, v) => { const w = 0.78 * Math.sqrt(Math.max(0, 1 - ((v - 0.42) / 0.62) ** 2)) + 0.05; return [x + p.lx * u * w * 0.3 - p.tx * u * w, y + 1.15 + v * 3.4, z + p.lz * u * w * 0.3 - p.tz * u * w]; }, [p.lx, 0, p.lz], 5, 7, [k * 256, 896, 256, 128], u => u * 0.11); };
  for (let j = 0; j < 9; j++) for (const s of [-1, 1]) flag(-26 + j * 4, s * (half + 1.9), (j + (s > 0 ? 1 : 3)) % 4);
  for (const q of [0.25, 0.5, 0.75]) for (const s of [-1, 1]) for (const d of [0, 2]) flag(Math.round(count * q) + d, s * (half + 1.9), q === 0.5 ? 3 : 0);

  const start = at(0), width = half + 1.7, yaw = Math.atan2(start.tx, start.tz), mid = heightAt(start.x, start.z), gk = new Kit(low ? 0.5 : 1);
  gantryGeometry(gk, width, s => heightAt(start.x + start.lx * s * width, start.z + start.lz * s * width) - mid);
  const lampSkin = createSkin({ quality }); lampSkin.dirt = 0.12;
  const gantry = new THREE.Mesh(gk.geometry({ ao: false }), lampSkin.solid); gantry.position.set(start.x, mid, start.z); gantry.rotation.y = yaw; gantry.castShadow = true; gantry.name = "race-gantry"; group.add(gantry);
  for (const s of [-1, 1]) print.sheet((u, v) => [start.x + start.lx * (0.5 - u) * s * 2 * width - start.tx * 0.26 * s, mid + 5.67 + v * 1.15, start.z + start.lz * (0.5 - u) * s * 2 * width - start.tz * 0.26 * s], [-start.tx * s, 0, -start.tz * s], 16, 2, [0, 0, 1024, 128], (u, v) => 0.012 * (1 - v), false);
  for (const s of [-1, 1]) print.sheet((u, v) => [start.x + start.lx * s * (width + 0.02) - start.tx * 0.27 + start.lx * (u - 0.5) * 0.42, mid + 0.55 + v * 4.9, start.z + start.lz * s * (width + 0.02) - start.tz * 0.27 + start.lz * (u - 0.5) * 0.42], [-start.tx, 0, -start.tz], 1, 1, [0, 640, 96, 128], () => 0, false);
  const cloth = print.mesh(), rods = new THREE.Mesh(poles.geometry({ ao: false }), lampSkin.solid), paint = paintRoad(track, corners, heightAt); rods.name = "race-poles"; rods.castShadow = !low; group.add(cloth, rods, paint);

  // ---- loose props
  let clock = 9, dirty = true; const eye = new THREE.Vector3(1e9, 0, 0);
  const write = () => {
    for (const kind in sets) {
      const { mesh, list, reach } = sets[kind]; let n = 0;
      for (const o of list) {
        if (Math.abs(o.x - eye.x) > reach || Math.abs(o.z - eye.z) > reach) continue;
        mesh.setMatrixAt(n, M4.compose(P.set(o.x, o.y, o.z), o.q, S.set(1, 1, o.long || 1)));
        if (mesh.instanceColor && o.tint !== null) { const c = mesh.instanceColor.array; c[n * 3] = o.tint ? 0.72 : 0.8; c[n * 3 + 1] = o.tint ? 0.71 : 0.09; c[n * 3 + 2] = o.tint ? 0.67 : 0.04; }
        n++;
      }
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  // Loose props bucketed by track position keep the contact test tiny.
  const near = Array.from({ length: Math.ceil(count / 8) }, () => []);
  for (const kind of ["tyres", "cone", "barrier"]) for (const o of records[kind]) { let best = Infinity, b = 0; points.forEach((p, i) => { const d = (p.x - o.x) ** 2 + (p.z - o.z) ** 2; if (d < best) { best = d; b = i; } }); o.kind = kind; near[b >> 3].push(o); }

  return {
    group, skins: [skin, lampSkin], lamps: lampSkin.lamps,
    /** n red lamps lit; go lights the green row. */
    lights(n, go = false) { const L = lampSkin.lamps, v = 5; for (let i = 0; i < 5; i++) L[1 + i] = n > i ? v : 0.06; L[6] = go ? v : 0.05; },
    /** Push props a car runs into. onHit(kind, speed, x, y, z). */
    kick(car, index, onHit) {
      const [hw, hl] = car.tuning.half, f = Math.sin(car.yaw), g = Math.cos(car.yaw);
      for (let b = -1; b <= 1; b++) for (const o of near[((index >> 3) + b + near.length) % near.length]) {
        const dx = o.x - car.x, dz = o.z - car.z; if (dx * dx + dz * dz > 12) continue;
        const T = LOOSE[o.kind], a = clamp(dx * f + dz * g, -hl, hl), s = clamp(dx * g - dz * f, -hw, hw), px = car.x + f * a + g * s, pz = car.z + g * a - f * s, ex = o.x - px, ez = o.z - pz, d = Math.hypot(ex, ez);
        if (d >= T.r || o.y > car.y + 1.3) continue;
        const nx = d > 1e-3 ? ex / d : f, nz = d > 1e-3 ? ez / d : g, vn = car.vx * nx + car.vz * nz - (o.vx * nx + o.vz * nz);
        o.x += nx * (T.r - d); o.z += nz * (T.r - d);
        if (vn < 0.3) continue;
        const kick = vn * (1.35 - T.mass), spin = Math.min(9, vn * 0.6);
        o.vx += nx * kick + car.vx * 0.1; o.vz += nz * kick + car.vz * 0.1; o.vy = Math.max(o.vy, Math.min(5.5, vn * (o.kind === "barrier" ? 0.1 : 0.24))); o.wx = nz * spin; o.wz = nx * -spin; o.wy += (s > 0 ? 1 : -1) * spin * 0.4;
        o.live = o.moved = true; o.still = 0; if (!sleepers.includes(o)) sleepers.push(o);
        car.vx -= nx * vn * T.mass; car.vz -= nz * vn * T.mass;
        if (vn > 2.5) onHit?.(o.kind, vn, o.x, o.y + 0.3, o.z);
      }
    },
    update(dt, camera) {
      for (let n = sleepers.length; n--;) {
        const o = sleepers[n], T = LOOSE[o.kind]; dirty = true;
        o.vy -= 9.81 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        const w = Math.hypot(o.wx, o.wy, o.wz); if (w > 1e-3) o.q.premultiply(DQ.setFromAxisAngle(AX.set(o.wx / w, o.wy / w, o.wz / w), w * dt)).normalize();
        // Rest height depends on how far the prop has tipped over.
        AX.set(0, 1, 0).applyQuaternion(o.q); const lean = Math.sqrt(Math.max(0, 1 - AX.y * AX.y)), wide = T.r * (o.kind === "barrier" ? 0.45 : 0.95), floor = heightAt(o.x, o.z) + lean * wide + Math.max(0, -AX.y) * T.h;
        if (o.y < floor) {
          o.y = floor; if (o.vy < 0) o.vy = -o.vy * T.bounce; if (o.vy < 0.5) o.vy = 0;
          const e = Math.exp(-(lean > 0.7 ? 1.4 : 3.6) * dt); o.vx *= e; o.vz *= e;
          // Fall to the nearest stable pose: upright, or flat on the side.
          const up = AX.y > 0.8, aim = up ? 1 : 0, k = (aim - AX.y) * (up ? 26 : 18), hx = AX.x / (lean || 1), hz = AX.z / (lean || 1), drag = Math.exp(-5 * dt);
          o.wx = o.wx * drag - hz * k * dt; o.wz = o.wz * drag + hx * k * dt; o.wy *= drag;
          if (Math.hypot(o.vx, o.vz) < 0.25 && w < 0.35 && Math.abs(aim - AX.y) < 0.12) { o.still += dt; if (o.still > 0.4) { o.live = false; o.vx = o.vy = o.vz = o.wx = o.wy = o.wz = 0; sleepers.splice(n, 1); } } else o.still = 0;
        }
      }
      clock += dt; const far = Math.hypot(camera.position.x - eye.x, camera.position.z - eye.z) > 12;
      if (dirty || far || clock > 2) { eye.copy(camera.position); clock = 0; dirty = false; write(); }
    },
    reset() { sleepers.length = 0; for (const kind in LOOSE) for (const o of records[kind]) if (o.moved) { [o.x, o.y, o.z, o.yaw] = o.home; o.q.setFromAxisAngle(AX.set(0, 1, 0), o.yaw); o.vx = o.vy = o.vz = o.wx = o.wy = o.wz = 0; o.live = o.moved = false; } dirty = true; },
    state: () => ({ awake: sleepers.length, draws: group.children.filter(m => m.visible).length, triangles: Math.round(Object.values(sets).reduce((n, s) => n + s.mesh.count * s.triangles, 0) + [gantry, rods, cloth, paint].reduce((n, m) => n + m.geometry.index.count / 3, 0)) }),
    dispose() { group.removeFromParent(); for (const m of group.children) { m.geometry.dispose(); m.dispose?.(); } cloth.material.map.dispose(); cloth.material.dispose(); paint.material.dispose(); skin.dispose(); lampSkin.dispose(); },
  };
}

/** Rubber laid on the road: a ring buffer of quads, one draw. lanes = independent tracks (wheels). */
export function createSkids({ size = 700, lanes = 16 } = {}) {
  const pos = new Float32Array(size * 12), alpha = new Float32Array(size * 4), idx = new Uint16Array(size * 6), last = Array.from({ length: lanes }, () => ({ on: false, x: 0, y: 0, z: 0, ax: 0, az: 0, bx: 0, bz: 0, a: 0, by: 0 }));
  for (let i = 0; i < size; i++) idx.set([0, 1, 2, 2, 1, 3].map(v => v + i * 4), i * 6);
  const g = new THREE.BufferGeometry(), Pa = new THREE.BufferAttribute(pos, 3), Aa = new THREE.BufferAttribute(alpha, 1); Pa.setUsage(THREE.DynamicDrawUsage); Aa.setUsage(THREE.DynamicDrawUsage); g.setAttribute("position", Pa); g.setAttribute("aAlpha", Aa); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 });
  m.onBeforeCompile = s => { bindEnv(s); s.vertexShader = "attribute float aAlpha; varying float vA;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvA = aAlpha;"); s.fragmentShader = "varying float vA;\n" + s.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vA;"); };
  m.customProgramCacheKey = () => "skid";
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.name = "race-skids"; let head = 0, touched = false;
  return {
    mesh,
    lay(lane, x, y, z, strength, width = 0.22) {
      const l = last[lane]; if (strength < 0.06) { l.on = false; return; }
      const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz);
      if (l.on && d < 0.45) return;
      const nx = -dz / (d || 1) * width / 2, nz = dx / (d || 1) * width / 2;
      if (l.on && d < 4) {
        const o = head * 12, a = strength * 0.62;
        if (l.a === 0) { l.ax = l.x + nx; l.az = l.z + nz; l.bx = l.x - nx; l.bz = l.z - nz; }
        pos.set([l.ax, l.y, l.az, l.bx, l.y, l.bz, x + nx, y, z + nz, x - nx, y, z - nz], o); alpha.set([l.a, l.a, a, a], head * 4); head = (head + 1) % size; touched = true; l.a = a;
      } else l.a = 0;
      l.ax = x + nx; l.az = z + nz; l.bx = x - nx; l.bz = z - nz; l.x = x; l.y = y; l.z = z; l.on = true;
    },
    update() { if (touched) { Pa.needsUpdate = Aa.needsUpdate = true; touched = false; } },
    clear() { alpha.fill(0); for (const l of last) l.on = false; touched = true; },
    dispose() { mesh.removeFromParent(); g.dispose(); m.dispose(); },
  };
}

/** Suggested line painted ahead of the player: cool when the speed is right, warm when it is time to brake. */
export function createGuide(track, heightAt, length = 26) {
  const c = document.createElement("canvas"); c.width = 64; c.height = 64; const g2 = c.getContext("2d"); g2.fillStyle = "#fff"; g2.beginPath(); g2.moveTo(6, 40); g2.lineTo(32, 14); g2.lineTo(58, 40); g2.lineTo(58, 54); g2.lineTo(32, 28); g2.lineTo(6, 54); g2.fill();
  const map = new THREE.CanvasTexture(c); map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  const pos = new Float32Array(length * 6), uv = new Float32Array(length * 4), col = new Float32Array(length * 8), idx = []; for (let i = 0; i < length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  const g = new THREE.BufferGeometry(), A = [new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(uv, 2), new THREE.BufferAttribute(col, 4)]; A.forEach(a => a.setUsage(THREE.DynamicDrawUsage)); g.setAttribute("position", A[0]); g.setAttribute("uv", A[1]); g.setAttribute("color", A[2]); g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -20 })); mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.name = "race-guide"; let was = -1;
  return {
    mesh,
    update(index, speed, profile) {
      if (index === was && Math.abs(speed - (mesh.userData.speed || 0)) < 0.5) return; was = index; mesh.userData.speed = speed;
      for (let j = 0; j < length; j++) {
        const i = (index + 2 + j) % track.count, p = track.points[i], w = 0.5, need = Math.sqrt(profile[i] ** 2 + 2 * 11 * j * track.step), hot = clamp((speed - need * 0.96) / 5, 0, 1), fade = Math.min(1, j / 4) * Math.min(1, (length - 1 - j) / 9) * 0.85;
        for (let s = 0; s < 2; s++) { const o = p.o + (s ? -w : w), x = p.x + p.lx * o, z = p.z + p.lz * o, k = j * 2 + s; pos[k * 3] = x; pos[k * 3 + 1] = heightAt(x, z) + 0.03 + roadCrown(o, track.half); pos[k * 3 + 2] = z; uv[k * 2] = s; uv[k * 2 + 1] = i * track.step / 1.9; col[k * 4] = 0.25 + hot * 1.3; col[k * 4 + 1] = 0.95 - hot * 0.75; col[k * 4 + 2] = 1.15 - hot * 1.08; col[k * 4 + 3] = fade; }
      }
      A.forEach(a => { a.needsUpdate = true; });
    },
    dispose() { mesh.removeFromParent(); g.dispose(); map.dispose(); mesh.material.dispose(); },
  };
}
