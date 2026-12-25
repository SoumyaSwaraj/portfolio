// Speedboat and jet ski: models, a planing-hull model on ocean.heightAt, and a foam wake.
//
// createBoat(kind, {quality, color}) -> { kind, root, size, skin, set({dt, steer -1..1, throttle, lights}), eye, jet: Object3D, dispose() }
// createBoatPhysics(ocean, kind, {groundAt}) -> state with place(x, z, yaw, speed), step(dt, {throttle, brake, steer (+ left), nitro}), pose, wash
// createSpray({count}) -> { mesh, burst(x, y, z, vx, vy, vz, size, life), dispose() }   thrown water, one draw for every boat
// createWake({length}) -> { mesh, push(x, z, yaw, speed, dt, heightAt), reset(), dispose() }
// kinds: speedboat jetski
import * as THREE from "three";
import { U, bindEnv } from "./env.js";
import { Kit, curve, clamp, lerp, smooth } from "./car-kit.js";
import { driverFigure, steeringWheel, M } from "./car-body.js";
import { createSkin, drawLines, drawLivery, LAMP } from "./car-paint.js";

const TEAK = { c: 0x7a4520, r: 0.24 }, HIDE = { c: 0xdccfb4, r: 0.55 };
const box = (k, x, y, z, w, h, d, r, rx = 0, ry = 0, rz = 0) => k.at(x, y, z, k => k.box(w, h, d, r), rx, ry, rz);

/** Half hull: keel, chine, topside, then the deck edge. v 0 keel .. 1 gunwale. */
function hull(s) {
  const c = Object.fromEntries(["keel", "chineX", "chineY", "beam", "sheer"].map(n => [n, curve(s[n], s.blur ?? 0.5)]));
  return (z, v, o) => {
    const kx = c.chineX(z), ky = c.keel(z), cy = c.chineY(z), b = c.beam(z), t = c.sheer(z);
    if (v < 0.42) { const q = v / 0.42; o.set(kx * q, lerp(ky, cy, q ** 1.12) - 0.025 * Math.sin(q * Math.PI * 3) * smooth(0, 0.3, q), z); }
    else { const q = (v - 0.42) / 0.58; o.set(lerp(kx, b, q ** (0.62 + s.flare(z) * 0.9)), lerp(cy, t, q), z); }
    return o;
  };
}

const KIND = {
  speedboat: {
    size: { length: 6.6, width: 2.36, height: 1.7 }, paint: 0xe9e4d6, draft: 0.34, mass: 1250, top: 27, power: 10.5, turn: 1.4, eye: [-0.42, 1.22, -0.25], jet: [0, -0.25, -3.35],
    frame: { z0: -3.4, length: 6.9, y0: -0.5, height: 1.8, half: 1.25 },
    lines(d) { d.side("M-3.3 0.42L3.3 0.62", 0.95); d.side("M-1.7 0.52L-1.7 0.1", 0.85); },
    livery(d) { for (const side of [d.left, d.right]) side(g => { const s = side === d.right ? 1 : -1; g.fillStyle = "#8a1e14"; g.beginPath(); g.moveTo(s * 3.4, -0.4); g.lineTo(s * -3.4, -0.17); g.lineTo(s * -3.4, -0.24); g.lineTo(s * 3.4, -0.48); g.fill(); g.fillStyle = "#1c2c3c"; g.font = "italic 700 0.26px Georgia, serif"; g.textAlign = "center"; g.fillText("Reef Runner", s * -1.5, -0.36); }); },
    build(k, g) {
      const spec = { keel: [[-3.3, -0.36], [0.5, -0.38], [2.2, -0.2], [3.1, 0.3], [3.42, 0.68]], chineX: [[-3.3, 0.92], [0, 0.98], [1.8, 0.66], [2.9, 0.18], [3.42, 0.004]], chineY: [[-3.3, -0.08], [0, -0.06], [1.8, 0.1], [2.9, 0.46], [3.42, 0.7]], beam: [[-3.3, 1.08], [-1, 1.18], [1, 1.1], [2.4, 0.7], [3.1, 0.3], [3.42, 0.01]], sheer: [[-3.3, 0.6], [0, 0.66], [2, 0.78], [3.42, 0.94]], flare: z => smooth(0.5, 2.8, z) };
      const S = hull(spec), us = [...Array.from({ length: 27 }, (_, i) => -3.3 + i * 0.23), 2.85, 3.0, 3.12, 3.22, 3.3, 3.36, 3.4, 3.42], vs = [0, 0.1, 0.2, 0.3, 0.38, 0.415, 0.425, 0.5, 0.62, 0.75, 0.88, 1], beam = curve(spec.beam, 0.5), sheer = curve(spec.sheer, 0.5);
      const pit = (z, x) => Math.min(0.62 - z, z + 2.15, 0.86 - Math.abs(x)), deckY = (z, x) => sheer(z) + 0.075 * (1 - (x / Math.max(0.2, beam(z))) ** 2);
      k.mirror(k => {
        k.use({ ...M.panel }).surface(S, us, vs, { keep: p => p.y - 0.02 - p.z * 0.02 });
        k.use({ c: 0x18222c, r: 0.4 }).surface(S, us, vs, { keep: p => 0.02 + p.z * 0.02 - p.y });
        // Laid teak foredeck and side decks with pale caulking.
        const D = (z, v, o) => { const x = beam(z) * v; o.set(x, deckY(z, x), z); return o; };
        const e = k.use(TEAK).surface(D, us, 8, { face: [0, 1, 0], keep: p => -pit(p.z, p.x) });
        if (k.q > 0.5) { k.use({ c: 0xcfc3a4, r: 0.6 }); for (let i = 0; i < 12; i++) { const x = 0.045 + i * 0.0909, pts = []; for (const z of us) if (x < beam(z) - 0.03 && pit(z, x) < -0.01) pts.push([x, deckY(z, x) + 0.0015, z]); else if (pts.length > 2) { k.tube(pts, 0.004, 3, { flat: 0.35, cap: false, steps: 1 }); pts.length = 0; } if (pts.length > 2) k.tube(pts, 0.004, 3, { flat: 0.35, cap: false, steps: 1 }); } }
        k.use(HIDE).bead(e, 0.07, 0.03); k.use({ c: 0xcabfa6, r: 0.7 }).rim(e, 0.72);
        k.use(M.chrome).tube(us.filter((_, i) => i % 2 === 0).map(z => [beam(z) + 0.012, sheer(z) - 0.02, z]), 0.018, 6, { steps: 2 });
      });
      k.use(TEAK); box(k, 0, 0.02, -0.76, 1.8, 0.03, 2.8, 0.004);
      k.use(M.panel).at(0, 0.18, -3.3, k => k.surface((u, v, o) => { const x = lerp(-1, 1, u), w = lerp(0.92, 1.08, v); o.set(x * w, lerp(-0.54 + 0.24 * Math.abs(x), 0.46, v), -0.02 * v); }, 14, 4, { face: [0, 0, -1] }));
      // Seats, helm, windscreen.
      for (const [x, z, w] of [[-0.42, -0.42, 0.56], [0.42, -0.42, 0.56], [0, -1.75, 1.62]]) k.at(x, 0.32, z, k => { k.use(HIDE); box(k, 0, 0, 0, w, 0.16, 0.52, 0.06); box(k, 0, 0.3, -0.26, w, 0.52, 0.13, 0.06, -0.16); k.use({ c: 0x8a1e14, r: 0.5 }); box(k, 0, 0.5, -0.29, w * 0.96, 0.05, 0.135, 0.024, -0.16); });
      k.use(TEAK); box(k, 0, 0.58, 0.5, 1.66, 0.34, 0.2, 0.05, -0.2); k.at(-0.42, 0.62, 0.28, k => steeringWheel(k, true), -0.5); k.use({ c: 0x4c6272, r: 0.1, l: LAMP.dash }); for (const x of [-0.6, -0.42, -0.24]) k.at(x, 0.67, 0.385, k => k.cyl(0.05, 0.015, 16, "z"), -0.2);
      const W = (u, v, o) => { const a = lerp(-1.12, 1.12, u); o.set(Math.sin(a) * (0.98 - 0.07 * v), 0.7 + v * 0.38, 0.34 + Math.cos(a) * (0.62 - 0.1 * v) - v * 0.2); return o; };
      g?.use({ c: 0xffffff, r: 0.03 }).surface(W, 22, 4); const top = [], at = new THREE.Vector3(); for (let i = 0; i <= 14; i++) top.push(W(i / 14, 1, at).toArray()); k.use(M.chrome).tube(top, 0.014, 7, { steps: 2 }); for (const u of [0.02, 0.3, 0.7, 0.98]) k.tube([W(u, 0, at).toArray(), W(u, 1, at).toArray()], 0.012, 6);
      // Outboard, cleats, bow light, flagstaff.
      k.at(0, 0.5, -3.52, k => { k.use(M.panel).fuse([[-0.34, 0.28, 0.12, 0.2, 0.3, 2.6], [-0.2, 0.3, 0.2, 0.26, 0.4, 3], [0.12, 0.28, 0.19, 0.24, 0.38, 3], [0.24, 0.24, 0.1, 0.16, 0.3, 2.4]], 14, 18, { blur: 0.3 }); k.use(M.plastic); box(k, 0, -0.4, -0.05, 0.12, 0.7, 0.24, 0.04); box(k, 0, -0.82, -0.14, 0.24, 0.02, 0.5, 0.005); k.at(0, -0.96, -0.1, k => k.fuse([[-0.26, 0, 0.05, 0.05, 0.05, 2], [0.1, 0, 0.07, 0.07, 0.07, 2], [0.26, 0, 0.01, 0.01, 0.01, 2]], 8, 10)); box(k, 0, -0.1, 0.2, 0.3, 0.3, 0.12, 0.03); });
      k.mirror(k => { k.use(M.chrome); for (const z of [2.3, -2.6]) { const x = beam(z) * 0.72, y = deckY(z, x); k.at(x, y + 0.03, z, k => { k.tube([[0, 0, -0.1], [0, 0.012, 0], [0, 0, 0.1]], 0.013, 6); k.cyl(0.02, 0.05, 8); }); } });
      k.use({ c: 0xff2010, r: 0.15, l: LAMP.navRed }); box(k, 0.045, 0.99, 3.05, 0.07, 0.05, 0.1, 0.02); k.use({ c: 0x18ff50, r: 0.15, l: LAMP.navGreen }); box(k, -0.045, 0.99, 3.05, 0.07, 0.05, 0.1, 0.02); k.use({ c: 0xffffff, r: 0.2, l: LAMP.head }).at(0.7, 1.62, -2.7, k => k.ball(0.035, 8)); k.use(M.chrome).tube([[0.7, 0.62, -2.7], [0.7, 1.6, -2.7]], 0.012, 6);
      k.at(-0.42, 0.68, -0.44, k => driverFigure(k, { suit: 0x22384c, helmet: 0xe9e4d6, stripe: 0x8a1e14, reachY: 0.0, reachZ: 0.64 }), 0.02);
    },
  },
  jetski: {
    size: { length: 3.25, width: 1.18, height: 1.5 }, paint: 0x0f5d73, draft: 0.2, mass: 390, top: 29, power: 13, turn: 1.75, eye: [0, 1.5, -0.35], jet: [0, -0.1, -1.6],
    frame: { z0: -1.7, length: 3.45, y0: -0.35, height: 1.5, half: 0.66 },
    livery(d) { for (const side of [d.left, d.right]) side(g => { const s = side === d.right ? 1 : -1; g.fillStyle = "#f0ece0"; g.beginPath(); g.moveTo(s * 1.7, -0.5); g.lineTo(s * 0.2, -0.24); g.lineTo(s * -1.7, -0.28); g.lineTo(s * -1.7, -0.38); g.lineTo(s * 0.1, -0.36); g.lineTo(s * 1.7, -0.66); g.fill(); g.fillStyle = "#ef7a1c"; g.beginPath(); g.moveTo(s * 1.7, -0.68); g.lineTo(s * 0.1, -0.38); g.lineTo(s * 0.1, -0.42); g.lineTo(s * 1.7, -0.76); g.fill(); g.fillStyle = "#0b1c22"; g.font = "800 0.2px 'Arial Narrow', Arial"; g.textAlign = "center"; g.fillText("88", s * -1.2, -0.2); }); },
    lines(d) { d.side("M-1.6 0.18L1.4 0.3"); },
    build(k) {
      const spec = { blur: 0.3, keel: [[-1.6, -0.2], [0.3, -0.22], [1.0, -0.08], [1.5, 0.2], [1.66, 0.36]], chineX: [[-1.6, 0.46], [0, 0.5], [0.9, 0.34], [1.45, 0.12], [1.66, 0.004]], chineY: [[-1.6, 0], [0, 0.0], [0.9, 0.1], [1.45, 0.28], [1.66, 0.38]], beam: [[-1.6, 0.5], [0, 0.58], [0.9, 0.44], [1.4, 0.2], [1.66, 0.01]], sheer: [[-1.6, 0.26], [0, 0.28], [1, 0.36], [1.66, 0.46]], flare: () => 0.2 };
      const S = hull(spec), beam = curve(spec.beam, 0.3), sheer = curve(spec.sheer, 0.3), us = [...Array.from({ length: 21 }, (_, i) => -1.6 + i * 0.14), 1.32, 1.42, 1.5, 1.56, 1.61, 1.64, 1.66];
      k.mirror(k => { k.use(M.panel).surface(S, us, [0, 0.12, 0.25, 0.38, 0.415, 0.425, 0.55, 0.7, 0.85, 1]); k.use({ c: 0x17191b, r: 0.85 }).surface((z, v, o) => { o.set(beam(z) * v, sheer(z) - 0.03 * (1 - v), z); }, us, 4, { face: [0, 1, 0] }); k.use(M.rubber).tube(us.filter((_, i) => i % 2 === 0).map(z => [beam(z) + 0.006, sheer(z) + 0.005, z]), 0.022, 7, { steps: 2 }); });
      k.use(M.panel).at(0, 0.3, 0, k => k.fuse([[-0.5, 0.05, 0.16, 0.2, 0.2, 2.6], [0.1, 0.12, 0.25, 0.32, 0.3, 2.6], [0.55, 0.14, 0.31, 0.36, 0.3, 2.4], [1.0, 0.08, 0.27, 0.24, 0.24, 2.2], [1.45, 0.05, 0.05, 0.06, 0.1, 2]], 20, 22, { blur: 0.4 }));
      k.use({ c: 0x1b1d20, r: 0.7 }).at(0, 0.4, 0, k => k.fuse([[-1.5, 0.02, 0.01, 0.01, 0.05, 2.4], [-1.45, 0.06, 0.12, 0.1, 0.3, 2.6], [-1.1, 0.16, 0.19, 0.12, 0.3, 3], [-0.62, 0.1, 0.17, 0.12, 0.3, 3], [-0.15, 0.12, 0.13, 0.12, 0.3, 2.6], [0.1, 0.16, 0.05, 0.06, 0.2, 2.2]], 18, 18, { blur: 0.4 }));
      k.use({ c: 0xef7a1c, r: 0.6 }); box(k, 0, 0.545, -0.86, 0.3, 0.02, 0.05, 0.008);
      k.use(M.plastic).tube([[0, 0.72, 0.42], [0, 0.94, 0.28]], 0.05, 10); k.tube([[-0.36, 0.95, 0.16], [-0.16, 0.97, 0.27], [0.16, 0.97, 0.27], [0.36, 0.95, 0.16]], 0.017, 8); k.use(M.rubber); for (const s of [-1, 1]) k.tube([[s * 0.22, 0.965, 0.235], [s * 0.38, 0.95, 0.15]], 0.024, 8);
      k.use({ c: 0x4c6272, r: 0.1, l: LAMP.dash }); box(k, 0, 0.88, 0.4, 0.2, 0.09, 0.02, 0.01, -0.7); k.use(M.gloss).at(0, 0.8, 0.66, k => k.surface((u, v, o) => { const a = lerp(-0.9, 0.9, u); o.set(Math.sin(a) * 0.22, v * 0.2, Math.cos(a) * 0.12 - v * 0.14); }, 10, 3)); k.mirror(k => { k.use(M.chrome).at(0.3, 0.62, 0.52, k => k.ball(0.05, 12, 1, 0.7, 0.6)); k.use({ c: 0xdfe6ea, r: 0.1, l: LAMP.head }); box(k, 0.13, 0.42, 1.3, 0.1, 0.04, 0.05, 0.015, 0, 0.5); });
      k.use(M.panel).at(0, 0, -1.6, k => k.surface((u, v, o) => { const x = lerp(-1, 1, u); o.set(x * lerp(0.46, 0.5, v), lerp(-0.2 + 0.2 * Math.abs(x), 0.235 + 0.02 * Math.abs(x), v), -0.05 * Math.sin(v * Math.PI) * (1 - x * x)); }, 12, 6, { face: [0, 0, -1] }));
      k.use({ c: 0xf0ece0, r: 0.5 }); box(k, 0, 0.27, -1.42, 0.92, 0.012, 0.3, 0.005);
      k.use(M.plastic).at(0, -0.02, -1.62, k => k.lathe([[0.1, 0.06], [0.1, -0.08], [0.075, -0.14], [0.06, -0.12], [0.08, 0]], 16, "z"));
      // Rider, standing on the pegs and leaning into it.
      k.at(0, 0.86, -0.52, k => driverFigure(k, { suit: 0x14181c, helmet: 0xef7a1c, stripe: 0xf0ece0, reachY: 0.27, reachZ: 0.66, grip: 0.31, legs: false }), 0.24);
      k.mirror(k => { k.use({ c: 0x14181c, r: 0.7 }).tube([[0.1, 0.6, -0.58], [0.25, 0.62, -0.12], [0.31, 0.34, -0.32]], t => 0.092 - t * 0.035, 9); k.use(M.plastic); box(k, 0.32, 0.31, -0.24, 0.1, 0.08, 0.26, 0.03); });
      k.use({ c: 0xd8481c, r: 0.7 }).at(0, 0.9, -0.58, k => k.surface((u, v, o) => { const a = v * Math.PI * 2; const w = 0.205 + 0.03 * Math.sin(u * 2.6); o.set(Math.cos(a) * w, -0.17 + u * 0.33, Math.sin(a) * w * 0.66 - 0.05); }, 6, 18), 0.24);
    },
  },
};
export const BOATS = Object.fromEntries(Object.entries(KIND).map(([id, d]) => [id, d.size]));

const cache = new Map();
function parts(kind, level) {
  const key = `${kind}:${level}`;
  if (!cache.has(key)) {
    const q = [1, 0.3][level], k = new Kit(q), g = level ? null : new Kit(q);
    KIND[kind].build(k, g);
    const look = level ? null : { lines: drawLines(KIND[kind].frame, KIND[kind].lines), livery: drawLivery(KIND[kind].frame, KIND[kind].livery) };
    cache.set(key, { solid: k.geometry(), glass: g?.idx.length ? g.geometry({ ao: false }) : null, look });
  }
  return cache.get(key);
}
export function createBoat(kind, { quality = null, color = null } = {}) {
  const d = KIND[kind], near = parts(kind, 0), far = parts(kind, 1), skin = createSkin({ quality, color: color ?? d.paint, frame: d.frame, ...near.look, glassTint: 0x0e1a1e, glassAlpha: 0.25 });
  const root = new THREE.Group(), lod = new THREE.LOD(), body = p => { const g = new THREE.Group(), m = new THREE.Mesh(p.solid, skin.solid); m.castShadow = m.receiveShadow = true; g.add(m); if (p.glass) { const w = new THREE.Mesh(p.glass, skin.glass); w.renderOrder = 2; g.add(w); } return g; };
  root.name = `boat-${kind}`; root.rotation.order = "YXZ"; skin.dirt = 0.04;
  if (quality?.tier !== "low") lod.addLevel(body(near), 0);
  lod.addLevel(body(far), quality?.tier === "low" ? 0 : 26, 0.1);
  root.add(lod);
  const node = p => { const o = new THREE.Object3D(); o.position.set(...p); root.add(o); return o; };
  return {
    kind, root, skin, size: { ...d.size }, ground: 0.0001, eye: node(d.eye), jet: node(d.jet),
    set(t) { const n = U.uNight.value, L = skin.lamps; L[LAMP.navRed] = L[LAMP.navGreen] = 1 + n * 3; L[LAMP.head] = 0.3 + (t.lights ?? n) * 5; L[LAMP.dash] = 0.5 + n; },
    dispose() { root.removeFromParent(); skin.dispose(); },
  };
}

/** Planing hull: floats on four sampled points, leans into turns, jumps off crests, runs aground gently. */
export function createBoatPhysics(ocean, kind = "speedboat", { groundAt = null } = {}) {
  const d = KIND[kind], hl = d.size.length * 0.36, hw = d.size.width * 0.34, H = 1 / 120, G = 9.81;
  const s = { kind, size: d.size, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0, speed: 0, lateral: 0, throttle: 0, steer: 0, nitro: 0, wash: 0, air: 0, landing: 0, hit: 0, rpm: 0.15, aground: false, pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 } };
  const water = [0, 0, 0, 0], spots = [[hw, hl], [-hw, hl], [hw, -hl], [-hw, -hl]], keys = ["x", "y", "z", "yaw", "pitch", "roll"], old = {};
  let rest = 0, tick = 0;
  function advance(input) {
    const f = Math.sin(s.yaw), g = Math.cos(s.yaw);
    if (tick++ % 2 === 0) spots.forEach(([x, z], i) => { water[i] = ocean.heightAt(s.x + x * g + z * f, s.z - x * f + z * g); });
    const vf = s.vx * f + s.vz * g, vl = s.vx * g - s.vz * f, v = Math.hypot(vf, vl), plane = smooth(5, 14, vf);
    s.speed = vf; s.lateral = vl;
    s.throttle += (clamp(input.throttle || 0, 0, 1) - s.throttle) * 0.04; s.steer += (clamp(input.steer || 0, -1, 1) - s.steer) * 0.07; s.nitro += ((input.nitro ? 1 : 0) - s.nitro) * 0.05;
    let wet = 0, Fy = -G * 1.1, Mp = 0, Mr = 0;
    const ride = d.draft * (1 - 0.55 * plane);
    for (let i = 0; i < 4; i++) {
      const [x, z] = spots[i], y = s.y - s.pitch * z + s.roll * x - ride, dip = water[i] - y, vy = s.vy - s.pitchRate * z + s.rollRate * x;
      if (dip <= 0) continue;
      const lift = Math.max(0, Math.min(dip, d.draft * 3) * G * 1.1 / d.draft / 4 * (1 + plane * 0.6) - vy * (0.9 + plane * 0.7));
      wet += Math.min(1, dip / d.draft) / 4; Fy += lift; Mp -= lift * z; Mr += lift * x;
    }
    const push = (s.throttle * d.power * (1.1 - 0.4 * clamp(vf / d.top, 0, 1)) + s.nitro * 7 - (input.brake || 0) * (vf > 0.5 ? 9 : 4)) * Math.min(1, wet * 2.5);
    const dragF = (0.12 + 0.36 * (1 - plane)) * wet * vf + d.power * 0.7 * (vf * Math.abs(vf)) / (d.top * d.top) * 0.82, dragL = vl * wet * (2.1 + plane);
    const ax = push - dragF, al = -dragL;
    s.vx += (f * ax + g * al) * H; s.vz += (g * ax - f * al) * H; s.vy += Fy * H;
    const want = s.steer * d.turn * clamp(vf / 7, -0.5, 1) * (1 - 0.35 * clamp(vf / d.top, 0, 1)) * (0.35 + 0.65 * Math.min(1, s.throttle + 0.5));
    s.yawRate += (want - s.yawRate) * 3.2 * H * Math.min(1, wet * 3);
    // Bow lifts under power, the hull banks into the turn.
    s.pitchRate += (Mp / (hl * hl) * 0.9 - (s.throttle * 0.9 * (1 - 0.5 * plane) + s.nitro * 0.6) * Math.min(1, wet * 2) - s.pitchRate * (wet ? 3 : 0.4) - (wet ? 0 : s.pitch - 0.12) * 1.2) * H;
    s.rollRate += (Mr / (hw * hw) * 0.55 + s.yawRate * clamp(vf, 0, 20) * -0.62 * (wet ? 1 : 0) - s.roll * 3 - s.rollRate * 3.4) * H;
    if (wet < 0.02) s.air += H; else { if (s.air > 0.15) s.landing = Math.max(s.landing, clamp(-s.vy / 5 + s.air * 0.25, 0, 1)); s.air = 0; }
    s.x += s.vx * H; s.y += s.vy * H; s.z += s.vz * H; s.yaw += s.yawRate * H; s.pitch = clamp(s.pitch + s.pitchRate * H, -0.6, 0.5); s.roll = clamp(s.roll + s.rollRate * H, -0.7, 0.7);
    s.aground = false;
    if (groundAt && tick % 4 === 0) {
      const floor = groundAt(s.x, s.z);
      if (floor > s.y - ride - 0.12) {
        // Slide back down the shelf instead of climbing the beach.
        const e = 1.5, nx = groundAt(s.x - e, s.z) - groundAt(s.x + e, s.z), nz = groundAt(s.x, s.z - e) - groundAt(s.x, s.z + e), l = Math.hypot(nx, nz) || 1, vn = (s.vx * nx + s.vz * nz) / l;
        if (vn < 0) { s.vx -= nx / l * vn * 1.35; s.vz -= nz / l * vn * 1.35; s.hit = Math.max(s.hit, -vn); }
        s.x += nx / l * 0.06; s.z += nz / l * 0.06; s.vx *= 0.985; s.vz *= 0.985; s.aground = true;
      }
    }
    s.wash = wet * clamp(v / 12, 0, 1.6); s.rpm += (clamp(0.16 + s.throttle * 0.5 + vf / d.top * 0.34 + (wet < 0.02 ? 0.25 : 0), 0.15, 1) - s.rpm) * 0.08;
  }
  return Object.assign(s, {
    place(x, z, yaw, speed = 0) { Object.assign(s, { x, z, yaw, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, vy: 0, pitch: 0, roll: 0, yawRate: 0, pitchRate: 0, rollRate: 0, throttle: 0, steer: 0, nitro: 0, air: 0, hit: 0, landing: 0, speed }); s.y = ocean.heightAt(x, z); rest = tick = 0; for (const k of keys) old[k] = s.pose[k] = s[k]; return s; },
    step(dt, input) {
      rest += Math.min(dt, 0.1); s.hit = s.landing = 0;
      while (rest >= H - 1e-9) { for (const k of keys) old[k] = s[k]; advance(input); rest = Math.max(0, rest - H); }
      const a = rest / H; for (const k of keys) s.pose[k] = old[k] + (s[k] - old[k]) * a;
      return s;
    },
  });
}

/** Foam ribbon: two arms that open into a V, a churned middle, fading with age. One draw. */
export function createWake({ length = 56 } = {}) {
  const N = length, W = 5, pos = new Float32Array(N * W * 3), info = new Float32Array(N * W * 3), index = [], trail = Array.from({ length: N }, () => ({ x: 0, z: 0, rx: 1, rz: 0, age: 9, power: 0, s: 0 }));
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j; index.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
  const geometry = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(pos, 3), I = new THREE.BufferAttribute(info, 3);
  P.setUsage(THREE.DynamicDrawUsage); I.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", P); geometry.setAttribute("aFoam", I); geometry.setIndex(index);
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(N * W * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const material = new THREE.MeshStandardMaterial({ color: 0xf2f6f6, roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  material.onBeforeCompile = shader => {
    bindEnv(shader);
    shader.vertexShader = "attribute vec3 aFoam; varying vec3 vFoam;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFoam = aFoam;");
    shader.fragmentShader = `varying vec3 vFoam;
      float fh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + 1.0), f.x), f.y); }
      ` + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      vec2 fp = vec2(vFoam.x * 2.6, vFoam.y * 2.3);
      float lace = fn(fp * vec2(1.6, 1.3)) * 0.55 + fn(fp * vec2(4.1, 3.3)) * 0.3 + fn(fp * vec2(9.0, 7.7)) * 0.15, side = abs(vFoam.x);
      float body = smoothstep(1.0, 0.86, side) * (0.35 + 0.65 * smoothstep(0.35, 0.8, side)) + 0.5 * smoothstep(0.55, 0.0, side);
      diffuseColor.a = smoothstep(0.62, 0.86, lace + vFoam.z * body * 0.62) * min(1.0, vFoam.z * 2.0);`);
  };
  material.customProgramCacheKey = () => "wake";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.name = "wake";
  let head = 0, run = 0;
  return {
    mesh,
    push(x, z, yaw, speed, dt, heightAt) {
      const p = trail[head];
      if (Math.hypot(x - p.x, z - p.z) > 0.9 + Math.abs(speed) * 0.02) { run += Math.hypot(x - p.x, z - p.z); head = (head + 1) % N; Object.assign(trail[head], { x, z, rx: Math.cos(yaw), rz: -Math.sin(yaw), age: 0, power: clamp((Math.abs(speed) - 1.5) / 9, 0, 1), s: run }); }
      for (let i = 0; i < N; i++) {
        const t = trail[(head - i + N) % N]; t.age += dt;
        const half = 0.55 + Math.min(5.5, t.age * 1.15), fade = t.power * Math.max(0, 1 - t.age / 6);
        const y = fade > 0 ? heightAt(t.x, t.z) + 0.05 : -50;
        for (let j = 0; j < W; j++) { const u = j / (W - 1) * 2 - 1, k = (i * W + j) * 3; pos[k] = t.x + t.rx * half * u; pos[k + 1] = y; pos[k + 2] = t.z + t.rz * half * u; info[k] = u; info[k + 1] = t.s; info[k + 2] = i ? fade : 0; }
      }
      P.needsUpdate = I.needsUpdate = true;
    },
    reset() { for (const t of trail) t.age = 99; },
    dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); },
  };
}

/** Water thrown by hulls and jets: torn sheets that fall ballistically. The CPU writes a drop once, when it is born. */
export function createSpray({ count = 220 } = {}) {
  const g = new THREE.InstancedBufferGeometry(), a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4).fill(-99), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4), c = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); for (const [n, v] of [["iFrom", a], ["iMove", b], ["iKind", c]]) { v.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, v); }
  g.instanceCount = count;
  const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  material.onBeforeCompile = shader => {
    bindEnv(shader);
    shader.vertexShader = "attribute vec4 iFrom, iMove; attribute vec2 iKind; uniform float uTime; varying vec4 vDrop;\n" + shader.vertexShader.replace("#include <project_vertex>", `
      float t = uTime - iFrom.w, k = clamp(t / max(iMove.w, 0.01), 0.0, 1.0);
      vec3 centre = iFrom.xyz + iMove.xyz * (1.0 - exp(-1.6 * t)) / 1.6 - vec3(0.0, 4.4 * t * t, 0.0);
      vec4 mvPosition = viewMatrix * vec4(centre, 1.0);
      // Sheets stretch along their screen motion.
      vec2 go = (viewMatrix * vec4(iMove.xyz * exp(-1.6 * t) - vec3(0.0, 8.8 * t, 0.0), 0.0)).xy; float fast = length(go); go = fast > 0.1 ? go / fast : vec2(0.0, 1.0);
      float size = t < 0.0 || k >= 1.0 ? 0.0 : iKind.x * (0.45 + 1.1 * sqrt(k));
      mvPosition.xy += (vec2(go.y, -go.x) * position.x + go * position.y * (1.0 + min(fast * 0.09, 0.9))) * size;
      gl_Position = projectionMatrix * mvPosition; vDrop = vec4(position.xy, k, iKind.y);`);
    shader.fragmentShader = `varying vec4 vDrop; uniform vec3 uSunColor, uSkyColor;
      float dh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float dn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dh(i), dh(i + vec2(1.0, 0.0)), f.x), mix(dh(i + vec2(0.0, 1.0)), dh(i + 1.0), f.x), f.y); }
      ` + shader.fragmentShader.replace("#include <color_fragment>", `
      vec2 q = vDrop.xy * vec2(3.2, 2.0) + vDrop.w * 57.0;
      float n = dn(q) * 0.5 + dn(q * 2.7) * 0.3 + dn(q * 7.0) * 0.2, r = length(vDrop.xy);
      // Breaks into drops as it ages.
      float cut = 0.18 + 0.42 * vDrop.z + 0.5 * r * r;
      diffuseColor.a = smoothstep(cut, cut + 0.2, n) * smoothstep(1.0, 0.6, r) * (1.0 - vDrop.z * vDrop.z) * 0.85;
      diffuseColor.rgb = uSkyColor * 0.55 + uSunColor * (0.14 + 0.12 * n);`);
  };
  material.customProgramCacheKey = () => "boat-spray";
  const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.name = "boat-spray"; let next = 0;
  return {
    mesh,
    burst(x, y, z, vx, vy, vz, size = 0.5, life = 0.7) { a.setXYZW(next, x, y, z, U.uTime.value); b.setXYZW(next, vx, vy, vz, life); c.setXY(next, size, Math.random()); next = (next + 1) % count; a.needsUpdate = b.needsUpdate = c.needsUpdate = true; },
    dispose() { mesh.removeFromParent(); g.dispose(); material.dispose(); },
  };
}
