// Aircraft and machines for flight and defence modes. Forward is +z, the root
// origin is the centre of mass.
//
// createAircraft(kind, {quality}) -> {
//   kind, root, size: {span, length, height, radius}, ground (origin height above its wheels, feet or keel),
//   set({throttle 0..1, pitch, roll, yaw -1..1 (control input), gear 0..1 (1 = down), damage 0..1, speed m/s, dt}),
//   muzzles, hardpoints, exhausts: Object3D[] (use getWorldPosition; +z is the firing direction),
//   pilot: Object3D (cockpit eye point), setCockpitView(bool), skin, dispose() }
// The caller owns root.position and root.quaternion. set() moves control surfaces, propellers, gear, legs and glow.
//
// createSwarmMesh(kind, count, {quality}) -> THREE.InstancedMesh (add it to the scene) plus
//   set(i, position, quaternion, {scale, damage 0..1, phase 0..1, flash 0..1, speed 0..1}), hide(i),
//   commit() after a batch of set() calls, setLod(0|1|2), dispose().
//   Rotors and legs animate on the GPU: one draw call for the whole swarm.
import * as THREE from "three";
import { U } from "./env.js";
import { Kit, curve, clamp, lerp, polygon, smooth } from "./car-kit.js";
import { createSkin, drawLines, drawLivery, LAMP } from "./car-paint.js";

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const M = {
  paint: { c: 0xffffff, r: 0.32, p: 1 }, coat: { c: 0xffffff, r: 0.32, p: 0.5 },
  steel: { c: 0x9a9da0, r: 0.34, m: 1 }, dark: { c: 0x2b2d30, r: 0.55, m: 0.6 }, burnt: { c: 0x5a4a40, r: 0.42, m: 1 }, alloy: { c: 0xb9bcc0, r: 0.42, m: 1 },
  rubber: { c: 0x0d0d0e, r: 0.88 }, black: { c: 0x101113, r: 0.6 }, carbon: { c: 0x16181b, r: 0.38 }, wood: { c: 0x5a2f16, r: 0.3 }, leather: { c: 0x3b2114, r: 0.58 }, cloth: { c: 0x2f3330, r: 0.95 },
  gloss: { c: 0x07090b, r: 0.05 }, brass: { c: 0xb08d57, r: 0.3, m: 1 },
};
const lamp = (c, l) => ({ c, r: 0.12, l });

// ---- Shapes ---------------------------------------------------------------
function wheel(k, r, w) {
  k.use(M.rubber).lathe([[r * 0.62, -w * 0.42], [r * 0.82, -w * 0.5], [r * 0.96, -w * 0.36], [r, -w * 0.12], [r, w * 0.12], [r * 0.96, w * 0.36], [r * 0.82, w * 0.5], [r * 0.62, w * 0.42]], 22, "x");
  k.use(M.alloy).lathe([[0, -w * 0.36], [r * 0.2, -w * 0.36], [r * 0.26, -w * 0.2], [r * 0.55, -w * 0.26], [r * 0.63, -w * 0.44], [r * 0.63, w * 0.44], [r * 0.55, w * 0.26], [r * 0.26, w * 0.2], [r * 0.2, w * 0.36], [0, w * 0.36]], 18, "x");
}
function blades(k, n, r, chord, twist, mat, tip) {
  for (let i = 0; i < n; i++) k.at(0, 0, 0, k => {
    k.use(mat).wing([{ x: r * 0.06, c: chord * 0.55, t: 0.3, a: twist * 1.5 }, { x: r * 0.3, c: chord, t: 0.15, a: twist * 1.1 }, { x: r * 0.7, c: chord * 0.95, t: 0.1, a: twist * 0.65 }, { x: tip ? r * 0.9 : r, c: chord * 0.72, t: 0.08, a: twist * 0.45 }], { nv: 10, cap: tip ? 0 : 0.5 });
    if (tip) k.use(tip).wing([{ x: r * 0.9, c: chord * 0.72, t: 0.08, a: twist * 0.45 }, { x: r, c: chord * 0.5, t: 0.08, a: twist * 0.4 }], { nv: 10 });
  }, 0, i / n * Math.PI * 2, 0);
}
/** Horizontal rotor: thin blades plus a dithered blur disc. */
function rotor(k, n, r, chord, y = 0) {
  k.at(0, y, 0, k => { blades(k, n, r, chord, 0.22, M.carbon); k.use(M.dark).cyl(r * 0.11, r * 0.16, 10); });
  k.use({ c: 0x1c1f22, r: 0.7, l: LAMP.blur }).lathe([[r * 0.25, y + 0.004], [r * 0.99, y + 0.004]], 24, "y");
}
function missile(k, l, r) {
  k.use({ c: 0xd8d8d2, r: 0.42 }).lathe([[0, l / 2], [r * 0.45, l * 0.46], [r * 0.85, l * 0.41], [r, l * 0.36], [r, -l * 0.47], [r * 0.7, -l / 2], [0, -l * 0.47]], 12, "z");
  k.use({ c: 0x7c1d14, r: 0.5 }).lathe([[r * 1.02, l * 0.2], [r * 1.02, l * 0.16]], 12, "z");
  k.use(M.dark);
  for (let i = 0; i < 4; i++) k.at(0, 0, 0, k => { k.at(0, r * 1.7, -l * 0.42, k => k.plate([[-l * 0.06, -r], [l * 0.07, -r], [l * 0.0, r], [-l * 0.06, r]], 0.012), 0, -Math.PI / 2, 0); k.at(0, r * 1.4, l * 0.24, k => k.plate([[-l * 0.03, -r * 0.6], [l * 0.04, -r * 0.6], [-l * 0.02, r * 0.6]], 0.01), 0, -Math.PI / 2, 0); }, 0, 0, Math.PI / 4 + i * Math.PI / 2);
}
function gun(k, l, r) {
  k.use(M.dark).lathe([[0, 0], [r * 1.7, 0], [r * 1.7, l * 0.25], [r, l * 0.3], [r, l * 0.9], [r * 1.35, l * 0.9], [r * 1.35, l], [r * 0.7, l], [r * 0.6, l * 0.9]], 10, "z");
}
function duct(k, r, h, mat) {
  k.use(mat).lathe([[r * 1.02, -h / 2], [r * 1.09, -h * 0.3], [r * 1.12, h * 0.2], [r * 1.08, h * 0.46], [r * 1.04, h * 0.5], [r, h * 0.4], [r * 0.99, -h * 0.4], [r * 1.02, -h / 2]], 30, "y");
}

const KIND = {
  // Red and cream sport biplane: fabric wings, seven cylinder radial, open cockpit.
  biplane: {
    size: { span: 8.2, length: 6.5, height: 2.6 }, ground: 1.3, color: 0xffffff, lods: [16, 60, 260],
    frame: { z0: -3.7, length: 7, y0: -1.3, height: 2.9, half: 4.2 },
    lines(d) {
      for (let x = 0.55; x < 4.1; x += 0.31) d.top(`M-0.6 ${x}L1.62 ${x}`, 0.84);
      d.top("M-0.42 1.9L-0.42 3.95", 1); d.top("M0.95 0.5L0.95 4", 0.8);
      d.side("M1.35 -0.75L1.35 0.7M0.72 -0.6L0.72 0.1L-0.05 0.1M-0.9 -0.6L-0.9 0.5", 1);
      for (const y of [-0.34, -0.12, 0.1]) d.side(`M-3 ${y * 0.4 + 0.18}L-0.9 ${y}`, 0.85);
      d.side("M-3.12 -0.1L-3.12 1.25", 1);
    },
    livery(d) {
      const cream = "#eadfc6", ink = "#3a0c08";
      for (const side of [d.left, d.right]) side(g => {
        const s = side === d.right ? 1 : -1;
        g.fillStyle = cream; g.beginPath(); g.moveTo(s * 3.2, 0.12); g.quadraticCurveTo(s * 1.2, 0.02, s * -0.4, -0.02); g.lineTo(s * -3.4, -0.2); g.lineTo(s * -3.4, -0.32); g.quadraticCurveTo(s * -0.4, -0.2, s * 0.7, -0.2); g.lineTo(s * 3.2, -0.24); g.closePath(); g.fill();
        g.fillStyle = cream; g.font = "600 0.34px Georgia, serif"; g.textAlign = "center"; g.fillText("S·W 07", s * -1.75, 0.16);
        g.fillStyle = cream; g.fillRect(s * -2.75 - 0.6, -1.25, 1.2, 0.12); g.fillRect(s * -2.75 - 0.6, -1.05, 1.2, 0.05);
        g.fillStyle = ink; g.font = "0.05px sans-serif"; g.fillText("NO STEP", s * 0.35, 0.36);
      });
      d.top(g => {
        g.fillStyle = cream;
        for (const s of [-1, 1]) {
          // Sunburst that opens towards the tips.
          for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(s * 1.1, -0.25); const a = 1.35 + i * 0.62; g.lineTo(s * (a + 0.45), -1.9); g.lineTo(s * (a + 0.76), -1.9); g.closePath(); g.fill(); g.beginPath(); g.moveTo(s * 1.1, -0.25); g.lineTo(s * (a + 0.76) + s * 0.25, 1.2); g.lineTo(s * (a + 0.45) + s * 0.25, 1.2); g.closePath(); g.fill(); }
          g.fillRect(s * 3.72 - 0.05, -2, 0.1, 3);
          g.fillRect(s * 0.75 - 0.42, 2.3, 0.84, 0.12);
        }
      });
    },
    build(b) {
      const { k } = b, red = { c: 0x9c1410, r: 0.36, p: 1 }, redPlain = { ...red, p: 0.5 }, cream = { c: 0xe2d5b8, r: 0.4, p: 0.5 };
      const F = [[-3.35, 0.2, 0.03, 0.1, 0.05, 2], [-2.9, 0.17, 0.07, 0.17, 0.14, 2.1], [-1.9, 0.1, 0.23, 0.29, 0.32, 2.3], [-0.9, 0.05, 0.36, 0.45, 0.46, 2.6], [-0.2, 0.02, 0.41, 0.42, 0.52, 2.7], [0.6, 0, 0.43, 0.47, 0.54, 2.6], [1.3, 0, 0.46, 0.5, 0.53, 2.2], [1.52, 0, 0.47, 0.49, 0.5, 2]];
      const pit = polygon([[-0.62, -0.27], [0.12, -0.27], [0.12, 0.27], [-0.62, 0.27]], 0.17);
      const edge = k.use(red).fuse(F, 26, 26, { blur: 0.5, keep: (p) => (p.y > 0.05 ? -pit(p.z, p.x) : 1) });
      k.use(M.leather).bead(edge, 0.055, 0.022);
      k.use(M.cloth).rim(edge, 0.05);
      // Cockpit tub, seat, panel.
      k.use({ c: 0x8d8d7c, r: 0.7 }).box(0.62, 0.02, 1.3, 0); b.shell(k, 0.31, -0.3, 0.42, -0.72, 0.42, { c: 0x6f715f, r: 0.72 });
      k.use(M.leather).at(0, -0.12, -0.42, k => k.box(0.42, 0.1, 0.4, 0.04)); k.at(0, 0.14, -0.62, k => k.box(0.42, 0.5, 0.08, 0.035), -0.16);
      k.use({ c: 0x1a1a1b, r: 0.5 }).at(0, 0.3, 0.2, k => k.box(0.62, 0.26, 0.05, 0.02), -0.12);
      for (const [x, y, r] of [[-0.2, 0.33, 0.052], [-0.07, 0.35, 0.052], [0.07, 0.35, 0.052], [0.2, 0.33, 0.052], [-0.13, 0.235, 0.036], [0, 0.235, 0.036], [0.13, 0.235, 0.036]]) k.at(x, y, 0.17, k => { k.use(M.brass).lathe([[r, 0], [r, -0.012], [r * 0.86, -0.014]], 14, "z"); k.use(lamp(0x0d0d0c, 0)).cyl(r * 0.88, 0.006, 14, "z"); k.use({ c: 0xe8e2cf, r: 0.6 }).at(0.2 * r, 0.2 * r, -0.006, k => k.box(0.004, r * 0.9, 0.003, 0), 0, 0, -0.7); }, -0.12);
      k.use(M.dark).tube([[0, -0.4, -0.1], [0, -0.05, -0.08], [0, 0.06, -0.12]], 0.014, 6); k.use(M.leather).at(0, 0.07, -0.12, k => k.ball(0.028, 8, 1, 1.5, 1));
      // Headrest fairing and windscreen.
      k.use(red).surface((u, v, o) => { const a = (v - 0.5) * Math.PI, w = 0.2 * Math.sqrt(Math.min(1, (1 - u) * 1.25)) + 0.01; o.set(Math.sin(a) * w, 0.36 + Math.cos(a) * 0.32 * Math.pow(1 - u, 0.75) - 0.1 * u, -0.66 - u * 1.7); }, k.seg(12), k.seg(10));
      k.use(M.leather).at(0, 0.57, -0.655, k => k.box(0.2, 0.17, 0.07, 0.034));
      b.glass(g => g.use({ c: 0xffffff, r: 0.03 }).surface((u, v, o) => { const a = lerp(-1.15, 1.15, u); o.set(Math.sin(a) * (0.3 - v * 0.05), 0.4 + v * 0.27, 0.16 + Math.cos(a) * (0.2 - v * 0.07) - v * 0.14); }, 14, 4));
      k.use(M.alloy).tube(Array.from({ length: 9 }, (_, i) => { const a = lerp(-1.15, 1.15, i / 8); return [Math.sin(a) * 0.25, 0.67, 0.02 + Math.cos(a) * 0.13]; }), 0.009, 5);
      for (const x of [-0.115, 0.115]) k.tube([[x, 0.42, 0.34], [x * 0.86, 0.67, 0.135]], 0.007, 5);
      // Cowl, radial engine, exhaust collector.
      k.use(cream).lathe([[0.485, 1.5], [0.53, 1.62], [0.555, 1.85], [0.55, 2.1], [0.51, 2.24], [0.465, 2.27], [0.44, 2.22], [0.47, 1.9], [0.46, 1.5]], 40, "z");
      k.use(M.black).lathe([[0, 1.62], [0.46, 1.62]], 24, "z");
      for (let i = 0; i < 7; i++) k.at(0, 0, 1.92, k => {
        k.use(M.dark); for (let j = 0; j < (k.q > 0.5 ? 7 : 2); j++) k.at(0, 0.21 + j * 0.026, 0, k => k.cyl(0.082 - (j > 4 ? 0.006 : 0), k.q > 0.5 ? 0.012 : 0.05, 12, "y", 0.002));
        k.use(M.alloy).at(0, 0.27, 0, k => k.cyl(0.062, 0.2, 10)); k.at(0, 0.4, 0, k => k.box(0.1, 0.06, 0.12, 0.02));
        k.use(M.steel); for (const x of [-0.03, 0.03]) k.tube([[x, 0.13, 0.1], [x, 0.4, 0.085]], 0.008, 5);
      }, 0, 0, i / 7 * Math.PI * 2);
      k.use(M.alloy).lathe([[0, 2.17], [0.07, 2.16], [0.13, 2.08], [0.16, 1.98], [0.16, 1.8]], 20, "z");
      k.use(M.burnt).lathe([[0.4, 1.72], [0.43, 1.75], [0.4, 1.78], [0.37, 1.75], [0.4, 1.72]], 26, "z");
      k.mirror(k => k.use(M.burnt).tube([[0.3, -0.36, 1.66], [0.4, -0.47, 1.5], [0.43, -0.53, 1.1], [0.42, -0.55, 0.85]], 0.045, 10));
      // Wings: top in one piece, bottom at the fuselage. Trailing edge has the scallop of stretched fabric.
      const wing = (y, z, x0, span, dihedral, c) => {
        const st = []; for (let i = 0, n = 4; i <= n; i++) { const t = i / n; st.push({ x: lerp(x0, span, t), y: y + (lerp(x0, span, t) - x0) * dihedral, z: z - 0.05 * t, c: c * (i === n ? 0.93 : 1), t: 0.115, k: 0.035 }); }
        k.use(red).mirror(k => k.wing(st, { nv: 26, cap: 0.9, nu: 3 }));
      };
      wing(1.05, 1.15, 0, 3.92, 0.012, 1.18);
      wing(-0.38, 0.62, 0.36, 3.7, 0.035, 1.12);
      // Struts and rigging.
      k.mirror(k => {
        const strut = (a, c, w = 0.034) => k.tube([a, c], w, 8, { flat: 0.42, up: new THREE.Vector3(1, 0, 0) });
        k.use(cream); strut([2.85, -0.26, 0.36], [2.95, 1.05, 0.86]); strut([2.85, -0.26, -0.2], [2.95, 1.07, 0.3]); strut([2.85, -0.26, 0.36], [2.95, 1.07, 0.3], 0.024);
        strut([0.4, 0.33, 0.72], [0.62, 1.03, 0.9], 0.026); strut([0.4, 0.33, 0.2], [0.62, 1.05, 0.32], 0.026); strut([0.4, 0.33, 0.72], [0.62, 1.05, 0.32], 0.02);
        if (k.q > 0.2) {
          k.use(M.steel); const wire = (a, c) => k.tube([a, c], 0.0045, 4, { cap: false });
          for (const dz of [0, 0.035]) { wire([0.42, -0.4, 0.55 + dz], [2.93, 1.03, 0.84 + dz]); wire([0.42, -0.4, 0.05 + dz], [2.93, 1.05, 0.28 + dz]); }
          wire([0.62, 1.03, 0.86], [2.84, -0.25, 0.35]); wire([0.62, 1.05, 0.34], [2.84, -0.25, -0.18]);
          wire([0.05, 1.2, -3.05], [0.95, 0.27, -2.95]); wire([0.05, -0.02, -3.05], [0.95, 0.22, -2.95]);
        }
        // Undercarriage with spats.
        k.use(cream).tube([[0.3, -0.45, 0.95], [0.86, -0.98, 1.05]], 0.05, 10, { flat: 0.4, up: new THREE.Vector3(0, 0, 1) }); k.tube([[0.3, -0.45, 0.35], [0.84, -0.98, 0.98]], 0.036, 8, { flat: 0.5, up: new THREE.Vector3(0, 0, 1) });
        k.use(redPlain).at(0.9, -0.98, 1.0, k => k.fuse([[-0.55, 0.06, 0.012, 0.03, 0.02, 2], [-0.25, 0.03, 0.09, 0.14, 0.12, 2.2], [0.08, 0, 0.125, 0.2, 0.13, 2.5], [0.3, -0.02, 0.1, 0.16, 0.13, 2.3], [0.4, -0.05, 0.02, 0.04, 0.04, 2]], 14, 14, { blur: 0.4 }));
      });
      k.mirror(k => k.at(0.9, -1.06, 1.05, k => wheel(k, 0.24, 0.13)));
      // Tail.
      k.use(red).mirror(k => k.wing([{ x: 0, y: 0.25, z: -2.45, c: 0.55, t: 0.08, k: 0 }, { x: 0.75, y: 0.25, z: -2.55, c: 0.45, t: 0.08, k: 0 }, { x: 1.2, y: 0.25, z: -2.68, c: 0.3, t: 0.08, k: 0 }], { nv: 14, nu: 2 }));
      k.at(0, 0.2, 0, k => k.wing([{ x: 0, z: -2.35, c: 0.7, t: 0.08, k: 0 }, { x: 0.45, z: -2.55, c: 0.56, t: 0.08, k: 0 }, { x: 0.92, z: -2.8, c: 0.3, t: 0.08, k: 0 }], { nv: 14, nu: 2 }), 0, 0, Math.PI / 2);
      k.use(M.dark).tube([[0, 0.05, -2.85], [0, -0.16, -3.12]], 0.02, 6); k.at(0, -0.24, -3.14, k => wheel(k, 0.085, 0.05));
      k.use(lamp(0xff2010, LAMP.navRed)).at(4.0, 1.12, 0.85, k => k.ball(0.028, 8, 1, 1, 2)); k.use(lamp(0x18ff50, LAMP.navGreen)).at(-4.0, 1.12, 0.85, k => k.ball(0.028, 8, 1, 1, 2));
      b.part("prop", [0, 0, 2.36], k => {
        k.at(0, 0, 0, k => blades(k, 2, 1.12, 0.21, 0.62, M.wood, M.brass), Math.PI / 2);
        k.use(M.alloy).lathe([[0, 0.17], [0.05, 0.155], [0.1, 0.08], [0.12, -0.03], [0.12, -0.08], [0, -0.08]], 20, "z");
      });
      b.part("elevator", [0, 0.25, -2.97], k => k.use(red).mirror(k => k.wing([{ x: 0.06, z: 0.02, c: 0.4, t: 0.06, k: 0 }, { x: 0.8, z: 0.02, c: 0.36, t: 0.06, k: 0 }, { x: 1.18, z: 0.0, c: 0.22, t: 0.06, k: 0 }], { nv: 10 })));
      b.part("rudder", [0, 0.2, -3.02], k => k.at(0, 0, 0, k => k.use(red).wing([{ x: -0.22, z: 0.02, c: 0.38, t: 0.06, k: 0 }, { x: 0.45, z: 0.03, c: 0.46, t: 0.06, k: 0 }, { x: 0.93, z: -0.05, c: 0.26, t: 0.06, k: 0 }], { nv: 10, nu: 2 }), 0, 0, Math.PI / 2));
      for (const s of [1, -1]) b.part(s > 0 ? "aileronL" : "aileronR", [s * 2.7, 1.1, 0.12], k => k.use(red).at(0, 0, 0, k => k.wing([{ x: -0.95, z: 0.02, c: 0.24, t: 0.1, k: 0 }, { x: 1.05, z: 0.02, y: 0.025, c: 0.22, t: 0.1, k: 0 }], { nv: 8, cap: 0.2 }), 0, 0, 0, s, 1, 1));
    },
    anchors: { muzzles: [[-0.18, 0.55, 1.5], [0.18, 0.55, 1.5]], hardpoints: [[-1.9, -0.52, 0.4], [1.9, -0.52, 0.4], [-2.5, -0.5, 0.4], [2.5, -0.5, 0.4]], exhausts: [[0.42, -0.55, 0.8], [-0.42, -0.55, 0.8]], pilot: [0, 0.68, -0.38] },
    prop: 1.12,
  },

  // Light single-engine fighter, two-tone grey.
  jet: {
    size: { span: 8.6, length: 12.4, height: 3.5 }, ground: 1.75, color: 0xffffff, lods: [30, 120, 500],
    frame: { z0: -6.4, length: 13, y0: -1.8, height: 4.2, half: 4.4 },
    lines(d) {
      d.top("M-1.8 1.1L-3.35 3.9M1 1.25L-1.65 4.05M-0.6 0.7L-1.9 1.55L-2.6 2.8M-1.9 1.55L-3 1.3M4 0L4 0.6M-0.2 0L-0.2 0.55M-2.4 0L-2.4 0.6M-3.6 0L-3.6 0.7M-0.2 0.28L-3.6 0.28M-4.4 0.7L-5.2 1.9");
      d.side("M4.6 -0.7L4.6 0.4M3.7 -0.5L3.7 0.2M0.4 -0.8L0.4 0.7M-1.4 -0.8L-1.4 0.8M-3.3 -0.8L-3.3 0.8M3.6 -0.12L-4.8 -0.12M-0.9 -0.6L-0.4 -0.6L-0.4 -0.3L-0.9 -0.3ZM2.4 -0.55L3.2 -0.55L3.2 -0.25L2.4 -0.25ZM-3.9 0.9L-5.1 2M-4.6 0.7L-5.6 2.2M-4.3 1.5L-5.5 1.5M-2.2 -0.5L-1.7 -0.5L-1.7 -0.2L-2.2 -0.2Z");
    },
    livery(d) {
      for (const side of [d.left, d.right]) side(g => {
        const s = side === d.right ? 1 : -1;
        g.fillStyle = "#c8662f"; g.beginPath(); g.moveTo(s * -4.2, -1.95); g.lineTo(s * -5.6, -1.95); g.lineTo(s * -5.7, -2.15); g.lineTo(s * -4.35, -2.15); g.fill();
        g.fillStyle = "rgba(20,24,30,.85)"; g.font = "700 0.42px 'Arial Narrow', sans-serif"; g.textAlign = "center"; g.fillText("S 21", s * -4.75, -1.35);
        g.font = "0.09px sans-serif"; g.fillText("DANGER  INTAKE", s * 1.4, 0.2); g.fillText("RESCUE", s * 3.4, 0.02);
        g.strokeStyle = "#a12b1c"; g.lineWidth = 0.025; g.beginPath(); g.moveTo(s * 1.75, 0.55); g.lineTo(s * 1.95, -0.05); g.lineTo(s * 1.75, -0.6); g.stroke();
      });
      d.top(g => { g.fillStyle = "rgba(20,24,30,.8)"; g.font = "700 0.7px 'Arial Narrow', sans-serif"; g.textAlign = "center"; g.fillText("S 21", 2.6, 1.6); g.fillStyle = "#c8662f"; for (const s of [-1, 1]) g.fillRect(s * 4.02 - 0.12, 0.4, 0.24, 3); });
    },
    build(b) {
      const { k } = b, up = { c: 0x5b656d, r: 0.46, p: 1 }, low = { c: 0x99a2a7, r: 0.46, p: 1 }, nose = { c: 0x2f353a, r: 0.42, p: 0.5 };
      const F = [[-5.4, 0.02, 0.5, 0.48, 0.5, 2], [-4.2, 0.02, 0.64, 0.56, 0.58, 2.2], [-2.6, 0, 0.86, 0.62, 0.66, 2.7], [-0.6, 0, 0.98, 0.68, 0.72, 3.1], [1.0, -0.02, 0.9, 0.66, 0.72, 3], [2.0, -0.04, 0.5, 0.52, 0.62, 2.3], [3.0, -0.06, 0.45, 0.4, 0.54, 2.2], [4.2, -0.1, 0.36, 0.32, 0.4, 2], [5.4, -0.17, 0.2, 0.18, 0.2, 2], [6.35, -0.22, 0.01, 0.01, 0.01, 2]];
      // Counter-shading: dark above, light below, with a soft wavy border.
      const wave = p => p.y - 0.02 - 0.05 * Math.sin(p.z * 1.7), pit = polygon([[0.55, -0.31], [2.5, -0.31], [3.1, -0.16], [3.1, 0.16], [2.5, 0.31], [0.55, 0.31]], 0.12);
      const rim = k.use(up).fuse(F, 44, 34, { blur: 0.55, keep: p => (p.z < 5.15 ? Math.min(wave(p), p.y > 0.1 ? -pit(p.z, p.x) : 1) : -1) });
      k.use(M.black).rim(rim.filter(e => e[0].y > 0.12), 0.35); k.use(M.rubber).bead(rim.filter(e => e[0].y > 0.12), 0.035, 0.012);
      k.use(low).fuse(F, 40, 30, { blur: 0.55, keep: p => (p.z < 5.15 ? -wave(p) : -1) });
      k.use(nose).fuse(F, 40, 30, { blur: 0.55, keep: p => p.z - 5.15 });
      k.use(M.steel).tube([[0, -0.22, 6.3], [0, -0.22, 6.75]], 0.012, 6);
      // Canopy, frame, cockpit.
      const C = [[-0.35, 0.5, 0.02, 0.04, 0.1, 2], [0.3, 0.5, 0.26, 0.3, 0.2, 2.1], [1.3, 0.44, 0.35, 0.55, 0.2, 2.1], [2.2, 0.36, 0.35, 0.54, 0.2, 2.1], [3.0, 0.26, 0.26, 0.32, 0.2, 2], [3.75, 0.16, 0.03, 0.06, 0.1, 2]];
      const frame = p => Math.min(Math.abs(p.z - 0.35), Math.abs(p.z - 2.42)) - 0.05;
      b.glass(g => g.use({ c: 0xffffff, r: 0.03 }).fuse(C, 26, 26, { blur: 0.6, keep: p => p.y - 0.12 }));
      k.use({ ...up, p: 0.5 }).fuse(C, 40, 26, { blur: 0.6, offset: 0.006, keep: p => Math.min(p.y - 0.12, -frame(p)) });
      k.use(M.black).at(0, -0.02, 1.8, k => k.box(0.62, 0.04, 2.6)); k.use(M.cloth).at(0, 0.42, 1.05, k => k.box(0.44, 0.7, 0.14, 0.05), -0.25); k.at(0, 0.78, 0.93, k => k.box(0.26, 0.2, 0.14, 0.05), -0.25);
      k.use({ c: 0x15171a, r: 0.8 }).at(0, 0.4, 2.4, k => k.box(0.6, 0.3, 0.45, 0.06)); k.use(lamp(0x59d98a, LAMP.dash)).at(0, 0.42, 2.17, k => k.box(0.34, 0.14, 0.01, 0.004));
      b.pilot(k, 0, 0.3, 1.32);
      // Intakes with splitter plates.
      k.mirror(k => {
        const I = (u, v, o) => { const a = v * Math.PI * 2, e = 0.55, c = Math.cos(a), s = Math.sin(a), t = u; o.set(0.76 + Math.sign(c) * Math.abs(c) ** e * lerp(0.24, 0.3, t), -0.06 + Math.sign(s) * Math.abs(s) ** e * lerp(0.4, 0.5, t), 2.02 - t * 2.6 + c * -0.2 * (1 - t)); };
        const e = k.use(up).surface(I, 8, k.seg(28), { keep: p => p.y + 0.02 }); k.use(low).surface(I, 8, k.seg(28), { keep: p => -p.y - 0.02 });
        k.use(M.black).surface((u, v, o) => { I(0, v, o); o.x = 0.76 + (o.x - 0.76) * 0.93; o.y = -0.06 + (o.y + 0.06) * 0.95; o.z -= u * 1.6; }, 4, k.seg(28), { flip: true });
        k.at(0.76, -0.06, 0.5, k => k.box(0.5, 0.85, 0.02, 0));
        k.use(up).at(0.52, -0.05, 1.8, k => k.box(0.02, 0.86, 0.9, 0.005));
      });
      // Wing, strakes, tail.
      k.mirror(k => {
        const W = [{ x: 0.7, y: 0.1, z: 1.35, c: 3.3, t: 0.05, k: 0 }, { x: 1.4, y: 0.09, z: 0.75, c: 2.62, t: 0.05, k: 0 }, { x: 4.1, y: 0.02, z: -1.35, c: 1.15, t: 0.045, k: 0 }];
        k.use(up).wing(W, { nv: 20, nu: 2, keep: null });
        k.use(up).wing([{ x: 0.42, y: 0.12, z: 3.0, c: 2.2, t: 0.03, k: 0 }, { x: 0.75, y: 0.11, z: 1.9, c: 1.2, t: 0.03, k: 0 }], { nv: 10, cap: 0.2 });
        k.use(M.dark).at(4.2, 0.02, -1.7, k => k.box(0.06, 0.07, 1.8, 0.02)); k.at(4.2, -0.09, -1.45, k => missile(k, 2.0, 0.055));
        k.use(low).at(2.1, -0.18, -0.55, k => k.box(0.07, 0.3, 1.1, 0.03)); k.at(2.1, -0.42, -0.35, k => missile(k, 2.6, 0.085));
        k.use(lamp(0xffffff, LAMP.strobe)).at(4.13, 0.05, -1.05, k => k.ball(0.03, 8, 1, 1, 2));
        k.use(M.dark).at(1.05, -0.52, -4.6, k => k.box(0.02, 0.3, 1.4, 0.004), 0, 0, 0.35);
      });
      k.use(lamp(0xff2010, LAMP.navRed)).at(4.1, 0.05, -1.35, k => k.ball(0.03, 8, 1, 1, 2)); k.use(lamp(0x18ff50, LAMP.navGreen)).at(-4.1, 0.05, -1.35, k => k.ball(0.03, 8, 1, 1, 2));
      k.use(up).at(0, 0.42, 0, k => k.wing([{ x: 0, z: -2.5, c: 2.9, t: 0.05, k: 0 }, { x: 0.35, z: -3.1, c: 2.2, t: 0.05, k: 0 }, { x: 1.9, z: -4.35, c: 0.95, t: 0.045, k: 0 }], { nv: 16, nu: 2 }), 0, 0, Math.PI / 2);
      for (const s of [1, -1]) b.part(s > 0 ? "tailL" : "tailR", [s * 0.62, -0.02, -4.6], k => k.use(up).at(0, 0, 0, k => k.wing([{ x: 0, z: 0.75, c: 1.65, t: 0.045, k: 0 }, { x: 1.65, z: -0.35, c: 0.75, t: 0.04, k: 0 }], { nv: 14 }), 0, 0, 0, s, 1, 1));
      // Nozzle petals around a glowing core.
      k.use(M.burnt).lathe([[0.49, -5.38], [0.5, -5.6], [0.42, -6.05], [0.39, -6.05], [0.45, -5.6], [0.42, -5.2]], 20, "z");
      k.use(lamp(0xffa060, LAMP.burner)).lathe([[0, -5.25], [0.4, -5.25]], 20, "z");
      k.use(M.dark).at(0.16, 0.36, 3.0, k => gun(k, 0.7, 0.025));
      b.gear([[0, -0.55, 3.0, 0.2, 0.11], [0.95, -0.5, -1.3, 0.28, 0.17], [-0.95, -0.5, -1.3, 0.28, 0.17]], -1.75);
    },
    anchors: { muzzles: [[0.16, 0.36, 3.75]], hardpoints: [[-2.1, -0.5, -0.35], [2.1, -0.5, -0.35], [-4.2, -0.1, -1.4], [4.2, -0.1, -1.4]], exhausts: [[0, 0, -6.1]], pilot: [0, 0.86, 1.45] },
  },

  // Sleek canard delta in ivory and terracotta.
  interceptor: {
    size: { span: 9.6, length: 13.2, height: 3.0 }, ground: 1.6, color: 0xffffff, lods: [30, 120, 500],
    frame: { z0: -6.6, length: 13.8, y0: -1.6, height: 3.8, half: 4.9 },
    lines(d) {
      d.top("M-0.4 1L-4.2 4.5M-4.1 0.7L-4.1 3.4M-4.1 2L-5 2M1.6 0L1.6 0.8M-1.2 0L-1.2 1.6M-2.8 0L-2.8 2.6M-1.2 0.5L-4.6 0.5M4.4 0L4.4 0.4M0.6 0.9L-2.6 3.2M3.2 0.7L2.2 1.6");
      d.side("M4.6 -0.7L4.6 0.4M3.6 -0.6L3.6 0.2M1.2 -0.9L1.2 0.4M-1.4 -0.9L-1.4 0.5M-3.4 -0.8L-3.4 0.6M3.6 -0.2L-5 -0.2M-3.7 0.8L-5.2 1.7M-4.6 0.5L-5.7 1.8M2.2 -0.62L3 -0.62L3 -0.34L2.2 -0.34Z");
    },
    livery(d) {
      const clay = "#b8512f", ink = "#2a1c17";
      for (const side of [d.left, d.right]) side(g => {
        const s = side === d.right ? 1 : -1;
        g.fillStyle = clay; g.beginPath(); g.moveTo(s * 6.8, 0.32); g.quadraticCurveTo(s * 3, 0.02, s * -1, 0.05); g.lineTo(s * -6.6, -0.3); g.lineTo(s * -6.6, -0.6); g.quadraticCurveTo(s * -1, -0.12, s * 2, -0.1); g.quadraticCurveTo(s * 5, -0.08, s * 6.8, 0.26); g.fill();
        g.beginPath(); g.moveTo(s * -3.4, -0.6); g.lineTo(s * -4.6, -1.6); g.lineTo(s * -6.4, -1.6); g.lineTo(s * -6.4, -1.15); g.lineTo(s * -4.6, -0.6); g.fill();
        g.fillStyle = ink; g.font = "600 0.3px Georgia, serif"; g.textAlign = "center"; g.fillText("SUPER TEAM", s * 0.4, 0.42); 
        star(g, s * -5.15, -1.36, 0.17, "#f1e6d4");
      });
      d.top(g => {
        g.fillStyle = clay;
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 1.2, -0.2); g.lineTo(s * 4.9, 3.6); g.lineTo(s * 4.9, 4.4); g.lineTo(s * 1.2, 0.8); g.fill(); g.beginPath(); g.moveTo(s * 4.9, 4.6); g.lineTo(s * 4.9, 5.4); g.lineTo(s * 3.9, 5.4); g.lineTo(s * 3.9, 3.8); g.fill(); star(g, s * 2.6, 3.0, 0.5, clay); }
        g.beginPath(); g.moveTo(-0.14, -6.8); g.lineTo(0.14, -6.8); g.lineTo(0.3, 6.6); g.lineTo(-0.3, 6.6); g.fill();
      });
    },
    build(b) {
      const { k } = b, ivory = { c: 0xe6ddcb, r: 0.3, p: 1 }, clay = { c: 0x9c3f22, r: 0.3, p: 0.5 };
      const F = [[-5.6, 0, 1.0, 0.36, 0.38, 2.6], [-4.0, 0, 1.12, 0.46, 0.5, 2.8], [-1.8, 0, 1.1, 0.55, 0.62, 2.9], [0.4, 0, 0.92, 0.58, 0.68, 2.7], [2.0, -0.04, 0.62, 0.5, 0.6, 2.3], [3.4, -0.1, 0.46, 0.36, 0.42, 2], [5.0, -0.2, 0.26, 0.2, 0.2, 1.9], [6.75, -0.3, 0.006, 0.006, 0.006, 1.8]];
      const pit = polygon([[0.6, -0.3], [2.6, -0.3], [3.3, -0.14], [3.3, 0.14], [2.6, 0.3], [0.6, 0.3]], 0.12);
      const rim = k.use(ivory).fuse(F, 46, 34, { blur: 0.6, keep: p => (p.y > 0 ? -pit(p.z, p.x) : 1) });
      k.use(M.black).rim(rim, 0.35); k.use(M.rubber).bead(rim, 0.035, 0.012);
      const C = [[-0.7, 0.45, 0.02, 0.04, 0.1, 2], [0.2, 0.44, 0.27, 0.3, 0.2, 2], [1.4, 0.36, 0.34, 0.5, 0.2, 2.1], [2.5, 0.24, 0.32, 0.44, 0.2, 2.1], [4.0, 0.02, 0.03, 0.06, 0.1, 2]];
      b.glass(g => g.use({ c: 0xffffff, r: 0.03 }).fuse(C, 28, 26, { blur: 0.6, keep: p => p.y - 0.1 }));
      k.use(clay).fuse(C, 44, 26, { blur: 0.6, offset: 0.006, keep: p => Math.min(p.y - 0.1, 0.05 - Math.abs(p.z - 0.3)) });
      k.use(M.black).at(0, -0.06, 1.9, k => k.box(0.58, 0.04, 2.7)); k.use(M.cloth).at(0, 0.36, 1.15, k => k.box(0.44, 0.66, 0.14, 0.05), -0.3); k.use({ c: 0x15171a, r: 0.8 }).at(0, 0.3, 2.5, k => k.box(0.56, 0.3, 0.45, 0.06));
      b.pilot(k, 0, 0.22, 1.42);
      k.mirror(k => {
        // Caret intakes under the strakes.
        const I = (u, v, o) => { const a = v * Math.PI * 2, e = 0.4, c = Math.cos(a), s = Math.sin(a); o.set(0.74 + Math.sign(c) * Math.abs(c) ** e * lerp(0.28, 0.34, u) - 0.12 * s * (1 - u), -0.26 + Math.sign(s) * Math.abs(s) ** e * lerp(0.33, 0.42, u), 2.5 - u * 3 - (s < 0 ? 0.25 : -0.1) * Math.abs(s) * (1 - u) - c * 0.25 * (1 - u)); };
        k.use(ivory).surface(I, 8, k.seg(30)); k.use(M.black).surface((u, v, o) => { I(0, v, o); o.x = 0.74 + (o.x - 0.74) * 0.94; o.y = -0.26 + (o.y + 0.26) * 0.94; o.z -= u * 1.8; }, 4, k.seg(30), { flip: true }); k.at(0.74, -0.26, 0.9, k => k.box(0.6, 0.72, 0.02, 0));
        k.use(ivory).wing([{ x: 0.5, y: 0.12, z: 1.4, c: 6.2, t: 0.035, k: 0 }, { x: 1.4, y: 0.11, z: -0.2, c: 4.5, t: 0.035, k: 0 }, { x: 4.6, y: 0.04, z: -3.5, c: 1.15, t: 0.03, k: 0 }], { nv: 20, nu: 3 });
        k.use(ivory).at(1.0, 0.35, 0, k => k.wing([{ x: 0, z: -3.3, c: 2.3, t: 0.045, k: 0 }, { x: 1.75, z: -4.9, c: 0.9, t: 0.04, k: 0 }], { nv: 14, nu: 2 }), 0, 0, Math.PI / 2 - 0.42);
        k.use(M.burnt).at(0.52, 0, 0, k => k.lathe([[0.42, -5.5], [0.43, -5.75], [0.35, -6.2], [0.32, -6.2], [0.38, -5.75], [0.36, -5.4]], 18, "z"));
        k.use(lamp(0xffb070, LAMP.burner)).at(0.52, 0, 0, k => k.lathe([[0, -5.45], [0.35, -5.45]], 18, "z"));
        k.use(M.dark).at(2.3, -0.12, -2.0, k => k.box(0.07, 0.22, 1.2, 0.03)); k.at(2.3, -0.3, -1.8, k => missile(k, 2.7, 0.085)); k.at(1.3, -0.42, -1.4, k => missile(k, 2.7, 0.085));
        k.use(M.dark).at(0.62, 0.32, 1.7, k => gun(k, 0.6, 0.026));
        k.use(lamp(0xffffff, LAMP.strobe)).at(4.66, 0.05, -4.1, k => k.ball(0.03, 8, 1, 1, 2));
      });
      k.use(lamp(0xff2010, LAMP.navRed)).at(4.62, 0.06, -3.75, k => k.ball(0.03, 8, 1, 1, 2)); k.use(lamp(0x18ff50, LAMP.navGreen)).at(-4.62, 0.06, -3.75, k => k.ball(0.03, 8, 1, 1, 2));
      for (const s of [1, -1]) b.part(s > 0 ? "canardL" : "canardR", [s * 0.62, 0.12, 2.75], k => k.use(ivory).at(0, 0, 0, k => k.wing([{ x: 0, z: 0.5, c: 1.15, t: 0.04, k: 0 }, { x: 1.2, z: -0.25, c: 0.5, t: 0.035, k: 0 }], { nv: 12 }), 0, 0, 0, s, 1, 1));
      b.gear([[0, -0.5, 3.2, 0.2, 0.11], [1.2, -0.45, -2.0, 0.28, 0.17], [-1.2, -0.45, -2.0, 0.28, 0.17]], -1.6);
    },
    anchors: { muzzles: [[-0.62, 0.32, 2.4], [0.62, 0.32, 2.4]], hardpoints: [[-2.3, -0.35, -1.8], [2.3, -0.35, -1.8], [-1.3, -0.45, -1.4], [1.3, -0.45, -1.4]], exhausts: [[0.52, 0, -6.25], [-0.52, 0, -6.25]], pilot: [0, 0.74, 1.55] },
  },

  // Tilt-rotor transport with side guns and rocket pods.
  gunship: {
    size: { span: 25.4, length: 17.5, height: 6.4 }, ground: 2.6, color: 0xffffff, lods: [55, 200, 800],
    frame: { z0: -9.2, length: 18.4, y0: -2.6, height: 6.4, half: 8.6 },
    lines(d) {
      d.side("M5.2 -1.6L5.2 1.2M2.6 -1.7L2.6 1.2M2.4 -1.35L0.7 -1.35L0.7 0.75L2.4 0.75ZM-0.8 -1.7L-0.8 1.6M-3.2 -1.6L-3.2 1.4M-5 -1.1L-5 1.2M5.2 -0.5L-6.6 -0.1M-4.7 -1.5L-7.4 0.3M4.9 -1.2L3.4 -1.2L3.4 0.5L4.9 0.5Z");
      d.top("M1.4 0.8L1.4 8M-0.55 1L-0.55 8M0.1 3L-0.55 3M0.1 6L-0.55 6M4 0L4 1M-3 0L-3 1.1M-5 0L-5 0.8M2.6 0L2.6 1.2M-1.8 0L-1.8 1.2");
      for (let z = -4.4; z < 2.4; z += 0.8) for (const y of [-0.05]) d.side(`M${z} ${y + 0.45}L${z + 0.42} ${y + 0.45}`, 0.8);
    },
    livery(d) {
      const amber = "#e2801f";
      for (const side of [d.left, d.right]) side(g => {
        const s = side === d.right ? 1 : -1;
        g.fillStyle = amber; g.beginPath(); g.moveTo(s * 9, -0.92); g.lineTo(s * 0.3, -0.92); g.lineTo(s * -0.5, -1.25); g.lineTo(s * -9, -1.25); g.lineTo(s * -9, -1.37); g.lineTo(s * -0.4, -1.37); g.lineTo(s * 0.4, -1.04); g.lineTo(s * 9, -1.04); g.fill();
        g.fillStyle = "#dfe5ea"; g.font = "700 0.46px 'Arial Narrow', Arial, sans-serif"; g.textAlign = "center"; g.fillText("AWS DEFENSE FORCE", s * -3.0, 0.62);
        g.font = "700 0.3px 'Arial Narrow', Arial, sans-serif"; g.fillText("DF-04", s * 4.15, 1.0);
        // Smile-free chevrons on the tail.
        g.fillStyle = amber; for (let i = 0; i < 3; i++) { g.beginPath(); const x = s * (-6.9 - i * 0.42); g.moveTo(x, -3.4); g.lineTo(x - s * 0.2, -3.4); g.lineTo(x + s * 0.1, -2.9); g.lineTo(x - s * 0.2, -2.4); g.lineTo(x, -2.4); g.lineTo(x + s * 0.3, -2.9); g.fill(); }
      });
      d.top(g => { g.fillStyle = amber; for (const s of [-1, 1]) g.fillRect(s * 6.9 - 0.15, -1.5, 0.3, 2.6); g.fillStyle = "#dfe5ea"; g.font = "700 0.9px 'Arial Narrow', Arial, sans-serif"; g.textAlign = "center"; g.fillText("DF-04", 4.2, 0.2); });
    },
    build(b) {
      const { k } = b, hull = { c: 0x39434c, r: 0.5, p: 1 }, plain = { ...hull, p: 0.5 };
      const F = [[-8.3, 1.1, 0.35, 0.3, 0.2, 2.6], [-6.4, 0.75, 0.85, 0.75, 0.75, 3], [-4.2, 0.2, 1.18, 1.2, 1.5, 4], [-1, 0, 1.3, 1.5, 1.7, 4.6], [2.5, 0, 1.3, 1.45, 1.7, 4.4], [5, -0.15, 1.18, 1.25, 1.5, 3.4], [6.9, -0.6, 0.85, 0.8, 0.95, 2.6], [7.9, -0.95, 0.42, 0.35, 0.5, 2.2], [8.3, -1.05, 0.02, 0.02, 0.02, 2]];
      const win = polygon([[5.0, 0.1], [6.0, -0.02], [6.35, -0.42], [5.1, -0.4]], 0.08), door = polygon([[0.8, -1.3], [2.3, -1.3], [2.3, 0.7], [0.8, 0.7]], 0.15), round = (z, y, c) => 0.24 - Math.hypot(z - c, y - 0.35);
      const shield = p => Math.min(p.z - 5.75, p.y + 0.38, 0.86 - Math.abs(p.x), Math.abs(p.x) - 0.045, 7.4 - p.z);
      const glassy = p => Math.max(shield(p), Math.abs(p.x) > 0.8 ? win(p.z, p.y) : -1, ...[-0.4, -1.9, -3.4].map(c => (Math.abs(p.x) > 0.8 ? round(p.z, p.y, c) : -1)));
      const open = p => (Math.abs(p.x) > 1 ? door(p.z, p.y) : -1);
      const edge = k.use(hull).fuse(F, 54, 40, { blur: 0.55, keep: p => -Math.max(glassy(p), open(p)) });
      k.use(M.black).bead(edge, 0.05, 0.01);
      b.glass(g => g.use({ c: 0xffffff, r: 0.04 }).fuse(F, 54, 40, { blur: 0.55, offset: -0.015, keep: glassy }));
      k.use({ c: 0x23282d, r: 0.8 }).fuse(F, 16, 20, { blur: 0.55, offset: 0.09, flip: true, keep: p => -Math.max(glassy(p), open(p)) });
      k.use(M.black).at(0, -1.45, 1, k => k.box(2.3, 0.05, 10)); k.use(M.cloth); for (const x of [-0.45, 0.45]) { k.at(x, -0.7, 5.1, k => k.box(0.55, 0.14, 0.55, 0.05)); k.at(x, -0.3, 4.85, k => k.box(0.55, 0.85, 0.14, 0.05), -0.12); }
      k.use({ c: 0x15171a, r: 0.7 }).at(0, -0.75, 6.2, k => k.box(1.6, 0.45, 0.5, 0.06)); k.use(lamp(0x59b8d9, LAMP.dash)).at(0, -0.58, 5.94, k => k.box(1.1, 0.14, 0.01, 0.004));
      // High wing, engine pods, sponsons, twin tail.
      k.mirror(k => {
        k.use(hull).wing([{ x: 0, y: 1.55, z: 1.5, c: 2.35, t: 0.2 }, { x: 7.0, y: 1.72, z: 1.35, c: 2.1, t: 0.2 }], { nv: 24, nu: 4, cap: 0.2 });
        k.use(hull).at(1.32, -1.1, -1.0, k => k.fuse([[-2.4, 0.1, 0.05, 0.1, 0.1, 2.4], [-1.4, 0, 0.42, 0.42, 0.5, 3], [1.2, 0, 0.46, 0.45, 0.52, 3], [2.4, -0.05, 0.05, 0.08, 0.1, 2.2]], 16, 18, { blur: 0.5 }));
        k.use(hull).wing([{ x: 0, y: 1.35, z: -6.6, c: 1.6, t: 0.12, k: 0 }, { x: 2.7, y: 1.45, z: -6.8, c: 1.4, t: 0.12, k: 0 }], { nv: 14, nu: 2 });
        k.at(2.72, 0.7, 0, k => k.wing([{ x: 0, z: -6.7, c: 1.4, t: 0.1, k: 0 }, { x: 0.9, z: -6.45, c: 2.0, t: 0.1, k: 0 }, { x: 2.6, z: -7.1, c: 1.2, t: 0.1, k: 0 }], { nv: 14, nu: 2 }), 0, 0, Math.PI / 2 - 0.06);
        // Rocket pod.
        k.use(plain).at(3.4, 1.05, 0.6, k => k.box(0.14, 0.7, 1.0, 0.04)); k.use(M.dark).at(3.4, 0.62, 0.7, k => { k.lathe([[0, -1], [0.2, -0.95], [0.27, -0.7], [0.27, 0.85], [0.24, 0.9], [0, 0.9]], 18, "z"); k.use(M.black); for (let i = 0; i < 7; i++) k.at(i ? Math.cos(i * 1.047) * 0.155 : 0, i ? Math.sin(i * 1.047) * 0.155 : 0, 0.905, k => k.cyl(0.055, 0.02, 10, "z")); });
        // Door gun on its arm.
        k.use(M.dark).tube([[1.15, -1.2, 1.55], [1.45, -0.7, 1.55]], 0.05, 8); k.at(1.5, -0.6, 1.5, k => { k.box(0.2, 0.24, 0.6, 0.03); k.at(0, 0.02, 0.3, k => { for (let i = 0; i < 6; i++) k.at(Math.cos(i * 1.047) * 0.045, Math.sin(i * 1.047) * 0.045, 0.45, k => k.cyl(0.016, 0.9, 6, "z")); k.at(0, 0, 0.75, k => k.cyl(0.075, 0.04, 12, "z")); }); }, 0, 0.35);
        k.use(lamp(0xffffff, LAMP.strobe)).at(2.75, 3.3, -8.0, k => k.ball(0.06, 8));
      });
      k.use(M.dark).at(0, -1.75, 6.4, k => { k.ball(0.34, 16); k.at(0.0, -0.05, 0.2, k => gun(k, 1.1, 0.05)); });
      k.use(M.gloss).at(0, -1.5, 7.55, k => k.ball(0.2, 14)); k.use(M.dark); k.at(0, 1.62, 3.2, k => k.box(0.05, 0.4, 0.3, 0.02)); k.at(0, 1.75, -3, k => k.lathe([[0, 0.16], [0.3, 0.12], [0.36, 0], [0.3, -0.1]], 16, "y"));
      // Nacelles tilt; rotors are their children.
      for (const s of [1, -1]) b.part(s > 0 ? "nacelleL" : "nacelleR", [s * 7.45, 1.72, 0.55], k => {
        k.use(plain).at(0, 0, 0, k => k.fuse([[-1.7, 0, 0.3, 0.3, 0.3, 2.2], [-0.9, 0, 0.55, 0.6, 0.62, 2.6], [0.9, 0, 0.56, 0.6, 0.62, 2.5], [1.9, 0, 0.42, 0.42, 0.42, 2], [2.1, 0, 0.36, 0.36, 0.36, 2]], 18, 20, { blur: 0.4 }));
        k.use(M.black).at(0, -0.5, 1.0, k => k.box(0.5, 0.3, 0.5, 0.1)); k.use(M.burnt).at(0, 0, -1.75, k => k.lathe([[0.3, 0.1], [0.32, -0.2], [0.27, -0.25], [0.24, 0]], 16, "z")); k.use(lamp(0xff8a4a, LAMP.burner)).at(0, 0, -1.75, k => k.cyl(0.22, 0.02, 14, "z"));
        k.use(lamp(s > 0 ? 0xff2010 : 0x18ff50, s > 0 ? LAMP.navRed : LAMP.navGreen)).at(s * 0.57, 0.1, 0.3, k => k.ball(0.07, 8));
      });
      for (const s of [1, -1]) b.part(s > 0 ? "rotorL" : "rotorR", [s * 7.45, 1.72, 2.75], k => k.at(0, 0, 0, k => {
        k.spinning(0, 0, 0, 0, k => { blades(k, 3, 5.2, 0.62, 0.34, M.carbon, { c: 0xd9a21c, r: 0.5 }); k.use(M.dark).lathe([[0, 0.62], [0.12, 0.58], [0.3, 0.3], [0.36, 0], [0.36, -0.12], [0, -0.12]], 20, "y"); });
      }, Math.PI / 2));
      b.gear([[0, -1.55, 5.6, 0.32, 0.2], [1.5, -1.35, -1.2, 0.42, 0.28], [-1.5, -1.35, -1.2, 0.42, 0.28]], -2.6);
    },
    anchors: { muzzles: [[0, -1.8, 7.7], [1.7, -0.55, 2.7], [-1.7, -0.55, 2.7]], hardpoints: [[-3.4, 0.62, 1.7], [3.4, 0.62, 1.7]], exhausts: [[7.45, 1.7, -2], [-7.45, 1.7, -2]], pilot: [0.45, 0.2, 5.2] },
  },

  scout: {
    size: { span: 1.75, length: 1.5, height: 0.5 }, ground: 0.28, color: 0xffffff, lods: [10, 40, 160], eye: 1.5,
    build(b) {
      const { k } = b, shell = { c: 0x33383c, r: 0.42 };
      k.use(shell).fuse([[-0.34, 0.02, 0.05, 0.03, 0.03, 2.2], [-0.2, 0.02, 0.13, 0.07, 0.06, 2.8], [0.12, 0.01, 0.15, 0.08, 0.07, 2.8], [0.3, 0, 0.09, 0.05, 0.05, 2.4], [0.38, -0.01, 0.01, 0.01, 0.01, 2]], 16, 16, { blur: 0.4 });
      k.use({ c: 0x8d2a1c, r: 0.45 }).at(0, 0.088, -0.05, k => k.box(0.06, 0.012, 0.22, 0.005)); k.use(M.carbon).at(0, -0.075, -0.04, k => k.box(0.12, 0.05, 0.28, 0.012));
      k.mirror(k => { for (const z of [1, -1]) {
        k.use(M.carbon).tube([[0.1, 0.01, z * 0.12], [0.52, 0.03, z * 0.44]], 0.022, 8, { flat: 0.7 });
        k.use(M.dark).at(0.52, 0.05, z * 0.44, k => { k.cyl(0.05, 0.09, 14); k.use(M.brass).at(0, 0.02, 0, k => k.cyl(0.044, 0.02, 14)); });
        k.use(lamp(z > 0 ? 0xff3018 : 0xffb030, LAMP.eye)).at(0.52, -0.005, z * 0.44, k => k.cyl(0.02, 0.015, 8));
        k.use(M.carbon).tube([[0.13, -0.05, z * 0.1], [0.2, -0.24, z * 0.16], [0.21, -0.27, z * 0.17 + 0.03]], 0.009, 5);
        k.spinning(0.52, 0.11, z * 0.44, 46 * z, k => k.at(0.52, 0.11, z * 0.44, k => rotor(k, 2, 0.31, 0.045)));
      } k.use(M.carbon).tube([[0.21, -0.27, -0.24], [0.21, -0.27, 0.24]], 0.009, 5); });
      k.use(M.dark).at(0, -0.1, 0.27, k => { k.box(0.13, 0.03, 0.05, 0.008); k.use(shell).ball(0.062, 14); k.use(M.gloss).at(0, -0.005, 0.045, k => k.cyl(0.036, 0.04, 14, "z")); k.use(lamp(0xff1a0a, LAMP.eye)).at(0, -0.005, 0.067, k => k.cyl(0.015, 0.004, 10, "z")); });
      k.use(M.dark).at(0, -0.12, 0.02, k => gun(k, 0.42, 0.014)); k.use(M.black).tube([[0.03, 0.08, -0.26], [0.05, 0.24, -0.34]], 0.005, 4);
    },
    anchors: { muzzles: [[0, -0.12, 0.45]], hardpoints: [[0, -0.15, 0]], exhausts: [[0, 0, -0.35]], pilot: [0, 0.2, 0] },
  },

  kamikaze: {
    size: { span: 2.7, length: 2.9, height: 0.75 }, ground: 0.25, color: 0xffffff, lods: [14, 55, 220], eye: 1.2,
    build(b) {
      const { k } = b, skin = { c: 0x5c5f55, r: 0.6 }, dark = { c: 0x3a3d37, r: 0.62 };
      k.use(skin).fuse([[-1.15, 0, 0.09, 0.09, 0.09, 2.2], [-0.7, 0, 0.15, 0.15, 0.14, 2.5], [0.4, 0, 0.17, 0.16, 0.16, 2.6], [1.1, 0, 0.15, 0.14, 0.14, 2.2], [1.45, 0, 0.09, 0.09, 0.09, 2], [1.58, 0, 0.005, 0.005, 0.005, 2]], 22, 18, { blur: 0.5 });
      k.use({ c: 0xb23a1e, r: 0.5 }).fuse([[0.96, 0, 0.158, 0.152, 0.15, 2.3], [1.04, 0, 0.155, 0.147, 0.146, 2.2]], 1, 18);
      k.mirror(k => {
        k.use(skin).wing([{ x: 0.1, y: 0.05, z: 0.42, c: 0.72, t: 0.1 }, { x: 0.45, y: 0.055, z: 0.22, c: 0.5, t: 0.1 }, { x: 1.28, y: 0.1, z: -0.12, c: 0.26, t: 0.09 }], { nv: 14, nu: 2 });
        k.use(dark).at(1.3, 0.12, -0.24, k => k.plate([[-0.16, -0.05], [0.12, -0.05], [-0.06, 0.2], [-0.18, 0.2]], 0.012), 0, -Math.PI / 2, 0);
        k.use(dark).at(0.06, 0.05, -0.78, k => k.wing([{ x: 0, z: 0.1, c: 0.34, t: 0.08, k: 0 }, { x: 0.52, z: -0.06, c: 0.2, t: 0.08, k: 0 }], { nv: 10 }), 0, 0, 0.75);
        k.use(M.dark).at(0.14, -0.08, 0.8, k => k.box(0.03, 0.05, 0.16, 0.01));
      });
      k.use(M.burnt).tube([[0.06, 0.12, -0.85], [0.1, 0.2, -0.95], [0.1, 0.2, -1.1]], 0.022, 7); k.use(M.dark).at(0, 0, -1.18, k => k.cyl(0.075, 0.12, 14, "z"));
      k.use(lamp(0xff1a0a, LAMP.eye)).at(0, -0.02, 1.565, k => k.ball(0.03, 10)); k.use(M.gloss).at(0, -0.14, 1.0, k => k.ball(0.07, 12));
      b.part("prop", [0, 0, -1.27], k => { k.at(0, 0, 0, k => blades(k, 2, 0.4, 0.08, 0.5, M.carbon), Math.PI / 2); k.use(M.dark).cyl(0.045, 0.06, 10, "z"); k.use({ c: 0x1c1f22, r: 0.7, l: LAMP.blur }).lathe([[0.08, 0], [0.4, 0]], 24, "z"); });
    },
    anchors: { muzzles: [[0, 0, 1.6]], hardpoints: [], exhausts: [[0.1, 0.2, -1.1]], pilot: [0, 0.3, 0] },
  },

  bomber: {
    size: { span: 8.6, length: 6.4, height: 1.6 }, ground: 0.95, color: 0xffffff, lods: [25, 90, 380], eye: 1.4,
    build(b) {
      const { k } = b, shell = { c: 0x3a4146, r: 0.48 }, trim = { c: 0xa3481c, r: 0.5 };
      const F = [[-1.75, 0.1, 0.3, 0.16, 0.16, 2.6], [-1.1, 0.08, 0.62, 0.36, 0.34, 3.2], [0.5, 0.05, 0.72, 0.42, 0.38, 3.4], [1.5, 0, 0.5, 0.3, 0.3, 2.8], [2.0, -0.05, 0.16, 0.12, 0.14, 2.2], [2.1, -0.06, 0.01, 0.01, 0.01, 2]];
      k.use(shell).fuse(F, 24, 26, { blur: 0.4 }); k.use(trim).fuse(F, 24, 26, { blur: 0.4, offset: 0.006, keep: p => Math.min(0.09 - Math.abs(p.z + 0.6), p.y - 0.12) });
      k.use(M.dark); for (let i = 0; i < 6; i++) k.at(0, 0.44, -0.1 + i * 0.16, k => k.box(0.5, 0.05, 0.05, 0.01), 0.4);
      k.mirror(k => { for (const [x, z] of [[2.0, 2.15], [3.1, -0.05], [2.0, -2.25]]) {
        k.use(shell).tube([[0.45, 0.05, z * 0.35], [x - 0.95, 0.12, z * 0.92]], 0.13, 10, { flat: 0.6 }); k.use(M.steel).tube([[0.4, -0.12, z * 0.35], [x - 0.95, 0.0, z * 0.92]], 0.03, 6);
        k.at(x, 0.12, z, k => { duct(k, 0.98, 0.44, shell); k.use(M.dark); for (let i = 0; i < 3; i++) k.at(0, -0.08, 0, k => k.box(1.96, 0.05, 0.06, 0.01), 0, i * 1.047); k.at(0, -0.02, 0, k => k.lathe([[0, 0.12], [0.12, 0.09], [0.16, 0], [0.14, -0.2], [0, -0.26]], 14)); k.use(trim).lathe([[1.125, 0.06], [1.128, 0.0]], 30, "y"); k.use(lamp(0xff3018, LAMP.eye)).at(1.12, -0.08, 0, k => k.ball(0.035, 8)); });
        k.spinning(x, 0.16, z, z > 0 ? 30 : -0.0001 + 30, k => k.at(x, 0.16, z, k => rotor(k, 5, 0.95, 0.15)));
      }
        k.use(M.dark).tube([[0.42, -0.25, 0.7], [0.7, -0.85, 0.75]], 0.035, 7); k.tube([[0.42, -0.25, -0.7], [0.7, -0.85, -0.75]], 0.035, 7); k.tube([[0.7, -0.9, -1.15], [0.7, -0.9, 1.15]], 0.035, 7);
        // Bomb rack.
        for (const z of [-0.55, 0.15, 0.85]) k.at(0.24, -0.55, z, k => { k.use({ c: 0x4c5138, r: 0.6 }).lathe([[0, 0.3], [0.05, 0.28], [0.11, 0.18], [0.125, 0.02], [0.1, -0.16], [0.04, -0.27], [0, -0.27]], 14, "z"); k.use({ c: 0xb99426, r: 0.6 }).lathe([[0.117, 0.14], [0.121, 0.11]], 14, "z"); k.use(M.dark).lathe([[0.1, -0.24], [0.1, -0.32]], 10, "z"); k.at(0, 0.16, 0, k => k.box(0.05, 0.12, 0.22, 0.01)); });
      });
      k.use(M.gloss).at(0, -0.22, 1.72, k => k.ball(0.2, 16)); k.use(lamp(0xff1a0a, LAMP.eye)).at(0, 0.02, 2.02, k => k.box(0.34, 0.035, 0.05, 0.01)); k.use(M.dark).at(0, -0.36, 1.2, k => gun(k, 1.0, 0.035));
      k.use(M.black).tube([[0.2, 0.4, -1], [0.24, 1.0, -1.2]], 0.012, 4);
    },
    anchors: { muzzles: [[0, -0.36, 2.25]], hardpoints: [[0.24, -0.55, 0.15], [-0.24, -0.55, 0.15]], exhausts: [[0, 0.1, -1.8]], pilot: [0, 0.6, 0] },
  },

  // Boss: a flying deck on four fans with a hangar mouth and a core.
  carrier: {
    size: { span: 36, length: 46, height: 12 }, ground: 6, color: 0xffffff, lods: [110, 420, 1600], eye: 2,
    frame: { z0: -23, length: 46, y0: -6, height: 13, half: 19 },
    lines(d) {
      for (let z = -20; z < 21; z += 2.6) { d.side(`M${z} -5L${z} 4`, 0.95); d.top(`M${z} 0L${z} 9`, 0.95); }
      for (const y of [-3.2, -1.9, -0.4, 1.1]) d.side(`M-22 ${y}L22 ${y}`, 0.92); for (const x of [1.6, 3.4, 5.4, 7]) d.top(`M-21 ${x}L18 ${x}`, 0.92);
      for (let i = 0; i < 16; i++) d.side(`M${-19 + i * 2.55} ${-1.2 + (i % 3) * 0.5}l1 0l0 .7l-1 0z`, 1);
    },
    livery(d) {
      d.top(g => { g.strokeStyle = "rgba(214,205,180,.75)"; g.lineWidth = 0.22; g.setLineDash([1.6, 1.1]); g.beginPath(); g.moveTo(0, -17); g.lineTo(0, 17); g.stroke(); g.setLineDash([]); g.lineWidth = 0.3; g.beginPath(); g.arc(0, 6, 3.2, 0, 7); g.stroke(); g.font = "800 2.6px Arial"; g.textAlign = "center"; g.fillStyle = "rgba(214,205,180,.8)"; g.fillText("00", 0, -9); g.fillStyle = "#8f2417"; for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(s * 4.4, 15 - i * 3.4); g.lineTo(s * 5.4, 14.2 - i * 3.4); g.lineTo(s * 5.4, 13.2 - i * 3.4); g.lineTo(s * 4.4, 14 - i * 3.4); g.fill(); } });
      for (const side of [d.left, d.right]) side(g => { g.fillStyle = "#8f2417"; g.fillRect(-23, 0.2, 46, 0.35); g.font = "800 1.7px Arial"; g.textAlign = "center"; g.fillStyle = "rgba(214,205,180,.7)"; g.fillText("HIVE 00", 2, 2.6); });
    },
    build(b) {
      const { k } = b, hull = { c: 0x3b4044, r: 0.56, p: 1, m: 0.15 }, plate = { ...hull, p: 0.5 }, red = { c: 0x6d1a10, r: 0.5, p: 0.5 };
      const F = [[-21, 0.4, 2.4, 1.5, 1.6, 4], [-17, 0.2, 6, 2.6, 3.2, 5], [-8, 0, 7.4, 2.9, 4.2, 6], [6, 0, 7.2, 2.9, 4.2, 6], [14, 0, 5.4, 2.8, 3.4, 5], [20, -0.4, 2.8, 1.8, 2, 4], [22.4, -0.6, 0.8, 0.5, 0.6, 3], [22.6, -0.6, 0.02, 0.02, 0.02, 2]];
      const mouth = p => (p.z > 14 ? polygon([[-3.2, -2.3], [3.2, -2.3], [2.4, 0.5], [-2.4, 0.5]], 0.4)(p.x, p.y) : -1);
      const bay = p => (Math.abs(p.x) > 5 ? Math.max(...[-11, -5.2, 0.6, 6.4].map(z => polygon([[z - 1.9, -2.6], [z + 1.9, -2.6], [z + 1.9, -0.9], [z - 1.9, -0.9]], 0.25)(p.z, p.y))) : -1);
      const e = k.use(hull).fuse(F, 60, 48, { blur: 0.3, keep: p => -Math.max(mouth(p), bay(p)) });
      k.use(red).bead(e, 0.35, 0.12); k.use(M.dark).rim(e, 1.6);
      k.use(lamp(0xff5a22, LAMP.eye)).fuse(F, 40, 40, { blur: 0.3, offset: -1.6, keep: p => bay(p) - 0.45 }); k.use(M.black).fuse(F, 40, 40, { blur: 0.3, offset: -1.5, keep: p => Math.max(mouth(p), bay(p)) + 0.2 });
      k.use(lamp(0xff2a10, LAMP.eye)).at(0, -0.9, 19.2, k => k.ball(1.1, 22)); k.use(M.dark).at(0, -0.9, 19.5, k => k.lathe([[1.1, 0.4], [1.5, 0.5], [1.6, 0], [1.2, -0.6]], 26, "z"));
      // Island, masts, deck clutter.
      k.at(3.6, 3.6, -6, k => { k.use(plate).box(2.6, 2.6, 7, 0.35); k.at(0, 1.9, 0.6, k => k.box(2.1, 1.4, 4, 0.3)); k.use(M.gloss).at(0, 2.0, 2.62, k => k.box(1.8, 0.45, 0.06, 0.02)); k.at(-1.06, 2.0, 0.8, k => k.box(0.06, 0.45, 3.2, 0.02)); k.use(M.dark).tube([[0, 2.5, -0.5], [0, 5.4, -0.9]], 0.14, 8); k.at(0, 4.4, -0.8, k => k.box(2.6, 0.12, 0.12, 0.03)); k.at(0, 3.4, -0.7, k => k.box(1.5, 0.5, 0.14, 0.04), 0.2, 0.5); k.use(lamp(0xff2010, LAMP.strobe)).at(0, 5.45, -0.9, k => k.ball(0.14, 8)); });
      k.use(M.dark); for (let i = 0; i < 22; i++) { const x = (Math.sin(i * 7.3) * 0.5 + 0.1) * 9, z = -15 + (i * 5.7) % 28; k.at(x, 2.92, z, k => k.box(0.5 + (i % 3) * 0.5, 0.3 + (i % 4) * 0.16, 0.6 + (i % 5) * 0.4, 0.05), 0, (i % 4) * 1.57); }
      k.use(M.steel); for (let i = 0; i < 7; i++) k.tube([[-5.6, 2.6, -14 + i * 3.6], [-6.9, 1.6, -13.6 + i * 3.6], [-7.35, -0.4, -13.6 + i * 3.6]], 0.11, 7);
      // Turrets.
      for (const [x, y, z] of [[-4.2, 3.0, 9], [4.2, 3.0, 9], [-4.4, 3.0, -12]]) k.at(x, y, z, k => { k.use(plate).lathe([[0, 0.9], [0.7, 0.85], [1.1, 0.4], [1.25, 0]], 20); k.use(M.dark); for (const s of [-0.28, 0.28]) k.at(s, 0.5, 0.7, k => gun(k, 2.6, 0.13)); });
      k.mirror(k => {
        for (const z of [11.5, -13]) {
          k.use(plate).tube([[4.6, -0.6, z * 0.8], [9.2, -0.2, z]], 1.0, 14, { flat: 0.5 }); k.use(M.steel).tube([[5, -2.2, z * 0.8], [9.4, -1.2, z]], 0.22, 8);
          k.at(12.9, 0, z, k => { duct(k, 4.6, 2.4, plate); k.use(red).lathe([[5.16, 0.5], [5.18, 0.1]], 40, "y"); k.use(M.dark); for (let i = 0; i < 4; i++) k.at(0, -0.6, 0, k => k.box(9.2, 0.5, 0.24, 0.04), 0, i * 0.7854); k.lathe([[0, 0.8], [0.7, 0.6], [1.0, 0], [0.8, -1.2], [0, -1.6]], 20); });
        }
        k.use(M.burnt).at(3.2, 0.3, -20.4, k => k.lathe([[1.1, 0.4], [1.2, -0.6], [0.95, -1.6], [0.85, -1.5], [1, -0.4]], 22, "z")); k.use(lamp(0xff7a30, LAMP.burner)).at(3.2, 0.3, -20.8, k => k.cyl(0.95, 0.1, 20, "z"));
      });
      for (const [i, [x, z]] of [[12.9, 11.5], [-12.9, 11.5], [12.9, -13], [-12.9, -13]].entries()) b.part(`fan${i}`, [x, 0.45, z], k => rotor(k, 7, 4.5, 0.8), { spin: 9 * (i % 2 ? 1 : 1) });
    },
    anchors: { muzzles: [[-4.2, 3.5, 12.4], [4.2, 3.5, 12.4], [-4.4, 3.5, -8.6]], hardpoints: [[0, -1, 19], [7, -1.7, -11], [7, -1.7, 0.6], [-7, -1.7, -11], [-7, -1.7, 0.6]], exhausts: [[3.2, 0.3, -22], [-3.2, 0.3, -22]], pilot: [0, 5, 10] },
  },

  // Four-legged ground robot.
  walker: {
    size: { span: 1.9, length: 2.7, height: 1.95 }, ground: 1.18, color: 0xffffff, lods: [16, 60, 240], eye: 1.6,
    build(b) {
      const { k } = b, shell = { c: 0x4a4f49, r: 0.55 }, dark = { c: 0x232629, r: 0.55, m: 0.3 };
      k.use(shell).fuse([[-1.0, 0.02, 0.2, 0.14, 0.12, 3], [-0.7, 0, 0.36, 0.25, 0.2, 4], [0.4, 0, 0.38, 0.27, 0.22, 4.2], [0.85, 0, 0.3, 0.2, 0.18, 3.4], [1.02, 0, 0.14, 0.1, 0.1, 2.6], [1.04, 0, 0.01, 0.01, 0.01, 2]], 22, 22, { blur: 0.3 });
      k.use(dark).at(0, -0.22, -0.1, k => k.box(0.5, 0.14, 1.4, 0.03)); for (let i = 0; i < 5; i++) k.at(0, 0.262, -0.75 + i * 0.12, k => k.box(0.42, 0.03, 0.05, 0.008), 0.3);
      k.use({ c: 0xa8431a, r: 0.5 }).at(0, 0.27, 0.5, k => k.box(0.12, 0.012, 0.4, 0.004)); k.use(lamp(0xff1a0a, LAMP.eye)).at(0, 0.03, 0.985, k => k.box(0.24, 0.045, 0.06, 0.015));
      k.mirror(k => k.use(M.gloss).at(0.2, 0.08, 0.86, k => k.ball(0.045, 10)));
      const legs = [["legFL", 0.46, 0.68, 0], ["legFR", -0.46, 0.68, 0.5], ["legRL", 0.46, -0.62, 0.5], ["legRR", -0.46, -0.62, 0]];
      for (const [name, x, z, phase] of legs) b.part(name, [x, 0, z], k => {
        const s = Math.sign(x);
        k.use(dark).cyl(0.13, 0.2, 16, "x"); k.use(shell).tube([[s * 0.12, 0, 0], [s * 0.16, -0.26, -0.16], [s * 0.15, -0.5, -0.3]], t => 0.105 - t * 0.035, 12);
        k.use(M.steel).tube([[s * 0.12, -0.05, 0.1], [s * 0.15, -0.44, -0.18]], 0.022, 7);
        k.use(dark).at(s * 0.15, -0.52, -0.31, k => k.cyl(0.075, 0.13, 14, "x"));
        k.use(shell).tube([[s * 0.15, -0.52, -0.31], [s * 0.15, -0.8, -0.12], [s * 0.15, -1.08, 0.02]], t => 0.07 - t * 0.03, 10); k.use(M.rubber).at(s * 0.15, -1.12, 0.03, k => k.ball(0.062, 12, 1, 0.95, 1.25));
      }, { swing: phase });
      b.part("turret", [0, 0.27, 0.05], k => { k.use(dark).cyl(0.19, 0.08, 20); k.use(shell).at(0, 0.18, -0.02, k => k.box(0.42, 0.24, 0.52, 0.05)); k.use(dark); for (const x of [-0.27, 0.27]) k.at(x, 0.18, 0, k => { k.box(0.1, 0.18, 0.4, 0.03); k.at(0, 0, 0.2, k => gun(k, 0.75, 0.026)); }); k.use(M.gloss).at(0, 0.2, 0.245, k => k.cyl(0.055, 0.04, 14, "z")); k.use(lamp(0xff1a0a, LAMP.eye)).at(0, 0.2, 0.268, k => k.cyl(0.022, 0.01, 10, "z")); k.use(M.black).tube([[-0.15, 0.3, -0.2], [-0.17, 0.62, -0.26]], 0.007, 4); });
    },
    anchors: { muzzles: [[-0.27, 0.45, 1.05], [0.27, 0.45, 1.05]], hardpoints: [], exhausts: [[0, 0, -1]], pilot: [0, 0.6, 0.2] },
  },

  // Ramped landing craft. Origin at the waterline amidships.
  lander: {
    size: { span: 5.4, length: 14, height: 4.6 }, ground: 0.9, color: 0xffffff, lods: [40, 150, 600], eye: 1.2,
    frame: { z0: -7.4, length: 14.6, y0: -1.2, height: 4, half: 3 },
    lines(d) { for (let z = -6; z < 6.4; z += 1.35) d.side(`M${z} -1L${z} 2.4`, 1); d.side("M-7 0.55L7 0.55M-7 1.5L7 1.5", 0.92); },
    livery(d) { for (const side of [d.left, d.right]) side(g => { const s = side === d.right ? 1 : -1; g.fillStyle = "rgba(205,198,176,.8)"; g.font = "800 0.9px Arial"; g.textAlign = "center"; g.fillText("L-09", s * -3.4, -0.75); g.fillStyle = "#8f2417"; g.fillRect(-7.4, 0.02, 14.8, 0.16); }); },
    build(b) {
      const { k } = b, hull = { c: 0x565d5c, r: 0.62, p: 1 }, plate = { ...hull, p: 0.5 }, dark = { c: 0x2a2e30, r: 0.7 };
      const half = curve([[-7, 2.35], [-4, 2.62], [3, 2.62], [6.9, 2.25]], 2), keel = curve([[-7, -0.8], [2, -0.85], [5, -0.5], [6.9, 0.3]], 1.5), top = curve([[-7, 1.7], [-2, 1.75], [6.9, 2.15]], 1);
      k.mirror(k => {
        const S = (u, v, o) => { const z = lerp(-7, 6.9, u), w = half(z), a = keel(z), t = top(z); if (v < 0.35) o.set(w * 0.9 * v / 0.35, a, z); else { const q = (v - 0.35) / 0.65; o.set(lerp(w * 0.9, w, smooth(0, 0.35, q)), lerp(a, t, q), z); } };
        k.use(hull).surface(S, k.seg(26), [0, 0.18, 0.33, 0.35, 0.37, 0.42, 0.5, 0.62, 0.8, 1]);
        k.use(plate).surface((u, v, o) => { const z = lerp(-7, 6.9, u), w = half(z); o.set(w - 0.3 * v, top(z), z); }, 12, 2, { face: [0, 1, 0] });
        k.use(dark).surface((u, v, o) => { const z = lerp(-3.4, 6.9, u), w = half(z) - 0.3; o.set(w, lerp(-0.25, top(z), v), z); }, 14, 4, { face: [-1, 0, 0] });
        for (let i = 0; i < 9; i++) k.at(half(-2.6 + i * 1.1) - 0.34, 0.75, -2.6 + i * 1.1, k => k.box(0.1, 1.9, 0.1, 0.02));
        k.use(M.steel).tube([[2.1, 2.1, 6.7], [2.05, 1.75, 5.2], [2.2, 1.9, 4]], 0.035, 6); k.tube([[2.3, 2.35, -6.8], [2.45, 2.38, -3.8], [2.48, 2.42, 0], [2.42, 2.5, 4]], 0.022, 6); for (let i = 0; i < 8; i++) { const z = -6.7 + i * 1.5; k.tube([[half(z) - 0.15, top(z), z], [half(z) - 0.15, 2.4, z]], 0.016, 5); }
        k.use(M.rubber); for (let i = 0; i < 6; i++) k.at(half(-5 + i * 2) + 0.02, 0.95, -5 + i * 2, k => k.lathe([[0.2, -0.09], [0.34, -0.09], [0.38, 0], [0.34, 0.09], [0.2, 0.09]], 16, "x"));
      });
      k.use(dark).at(0, -0.26, 1.7, k => k.box(4.5, 0.06, 10.4, 0)); k.use(plate).at(0, 0.45, -7, k => k.box(4.7, 2.5, 0.08, 0.02)); k.at(0, 1.68, -5.2, k => k.box(4.7, 0.08, 3.6, 0.02)); k.at(0, 0.7, -3.42, k => k.box(4.6, 1.95, 0.08, 0.02));
      b.part("ramp", [0, -0.2, 6.85], k => { k.use(plate).at(0, 1.25, 0.05, k => k.box(4.3, 2.6, 0.14, 0.04)); k.use(dark); for (let i = 0; i < 9; i++) k.at(0, 0.2 + i * 0.27, -0.05, k => k.box(3.9, 0.05, 0.05, 0.01)); k.use(M.dark); for (const x of [-1.4, 0, 1.4]) k.at(x, 1.25, 0.14, k => k.box(0.14, 2.3, 0.08, 0.02)); });
      // Armoured wheelhouse and guns.
      k.at(0, 1.72, -5.3, k => { k.use(plate).at(0, 0.75, 0, k => k.box(2.5, 1.5, 2.1, 0.12)); k.use(M.gloss).at(0, 1.02, 1.055, k => k.box(1.9, 0.3, 0.03, 0.01)); for (const s of [-1, 1]) k.at(s * 1.255, 1.02, 0.1, k => k.box(0.03, 0.3, 1.4, 0.01)); k.use(M.dark).tube([[0.7, 1.5, -0.6], [0.7, 3.1, -0.8]], 0.05, 7); k.at(0.7, 2.5, -0.72, k => k.box(1.1, 0.22, 0.12, 0.03)); k.use(lamp(0xff1a0a, LAMP.eye)).at(0, 1.4, 1.07, k => k.box(0.9, 0.07, 0.04, 0.01)); k.use(dark).at(0, 1.52, 0.2, k => k.lathe([[0, 0.45], [0.35, 0.4], [0.52, 0]], 16)); k.at(0, 1.75, 0.6, k => gun(k, 1.4, 0.05)); });
      k.use(M.burnt); for (const s of [-1.7, 1.7]) k.tube([[s, 1.6, -6.3], [s, 2.3, -6.4], [s, 2.45, -6.7]], 0.09, 9);
    },
    anchors: { muzzles: [[0, 3.45, -3.3]], hardpoints: [[0, 0.2, 7.6]], exhausts: [[1.7, 2.5, -6.8], [-1.7, 2.5, -6.8]], pilot: [0, 3, -4.5] },
  },
};
function star(g, x, y, r, color) {
  g.fillStyle = color;
  for (let i = 0; i < 11; i++) { g.save(); g.translate(x, y); g.rotate(i / 11 * Math.PI * 2 + 0.1); g.beginPath(); g.moveTo(-r * 0.1, r * 0.12); g.lineTo(-r * 0.045, r); g.lineTo(r * 0.045, r); g.lineTo(r * 0.1, r * 0.12); g.fill(); g.restore(); }
}

export const AIRCRAFT = Object.fromEntries(Object.entries(KIND).map(([id, d]) => [id, d.size]));

// ---- Assembly -------------------------------------------------------------
function assemble(def, q, merge) {
  const k = new Kit(q), g = merge ? null : new Kit(q), parts = [];
  const helper = {
    k, parts,
    glass(fn) {
      if (!merge) return fn(g);
      const old = k.use; k.use = function () { return old.call(this, M.gloss); }; fn(k); k.use = old; return k;
    },
    part(name, pivot, fn, { spin, swing } = {}) {
      if (merge) {
        const rate = spin ?? (swing !== undefined ? -1e-3 - swing : 0);
        k.spinning(...pivot, rate, k => k.at(...pivot, fn));
      } else { const p = new Kit(q); fn(p); parts.push({ name, pivot, kit: p }); }
    },
    shell(k, hw, y0, y1, z0, z1, mat) { k.use(mat); for (const s of [-1, 1]) k.at(s * hw, (y0 + y1) / 2, (z0 + z1) / 2, k => k.box(0.012, y1 - y0, z1 - z0, 0)); k.at(0, (y0 + y1) / 2, z1, k => k.box(hw * 2, y1 - y0, 0.012, 0)); },
    pilot(k, x, y, z) {
      k.at(x, y, z, k => {
        k.use({ c: 0x4a5238, r: 0.92 }).at(0, 0.02, 0, k => k.ball(0.19, 14, 1, 1.35, 0.72)); k.mirror(k => k.tube([[0.17, 0.14, 0], [0.24, -0.05, 0.12], [0.14, -0.14, 0.42]], 0.05, 8));
        k.use({ c: 0xd9d6cc, r: 0.25 }).at(0, 0.4, 0.01, k => k.ball(0.135, 18, 0.95, 1.05, 1.08)); k.use(M.gloss).at(0, 0.4, 0.035, k => k.ball(0.128, 18, 0.93, 0.72, 1.06)); k.use(M.black).at(0, 0.32, 0.13, k => k.box(0.1, 0.1, 0.09, 0.03));
      });
    },
    gear(legs, floor) {
      helper.part("gear", [0, 0, 0], k => {
        for (const [x, y, z, r, w] of legs) {
          k.use(M.alloy).tube([[x, y, z], [x, floor + r * 1.5, z]], r * 0.17, 8); k.use(M.steel).tube([[x, floor + r * 2, z], [x, floor + r * 1.02, z]], r * 0.11, 8); k.use(M.dark).tube([[x, y, z - r * 1.6], [x, floor + r * 2, z]], r * 0.08, 6);
          for (const s of r > 0.3 ? [-0.62, 0.62] : [0]) k.at(x + s * r, floor + r, z, k => wheel(k, r, w));
        }
      });
    },
  };
  def.build(helper);
  return { solid: k, glass: g, parts };
}

const built = new Map(), looks = new Map();
function level(kind, l, merge) {
  const key = `${kind}:${l}:${+merge}`;
  if (built.has(key)) return built.get(key);
  const q = [1, 0.3, 0.09][l], { solid, glass, parts } = assemble(KIND[kind], q, merge);
  const out = {
    solid: solid.geometry(), glass: glass?.idx.length ? glass.geometry({ ao: false }) : null,
    parts: parts.map(p => ({ name: p.name, pivot: p.pivot, geometry: p.kit.geometry() })),
  };
  built.set(key, out);
  return out;
}
function look(kind) {
  if (!looks.has(kind)) { const d = KIND[kind]; looks.set(kind, { lines: d.lines ? drawLines(d.frame, d.lines) : null, livery: d.livery ? drawLivery(d.frame, d.livery) : null }); }
  return looks.get(kind);
}
const node = (root, p) => { const o = new THREE.Object3D(); o.position.set(...p); root.add(o); return o; };

let discTexture = null;
function propDisc(r) {
  if (!discTexture) {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"); g.translate(64, 64);
    for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2, s = Math.abs(Math.cos(a)) ** 6; g.fillStyle = `rgba(30,24,18,${0.1 + 0.34 * s})`; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 62, a, a + 0.075); g.fill(); }
    g.strokeStyle = "rgba(190,150,80,.4)"; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 60, 0, 7); g.stroke();
    discTexture = new THREE.CanvasTexture(c); discTexture.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ map: discTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, opacity: 0 }));
}

export function createAircraft(kind, { quality = null } = {}) {
  const def = KIND[kind], root = new THREE.Group(), skin = createSkin({ quality, color: def.color, frame: def.frame, ...look(kind), glassTint: 0x0a0f12, glassAlpha: 0.34 });
  skin.dirt = def.dirt ?? (def.eye ? 0.4 : 0.14);
  root.name = `aircraft-${kind}`;
  const lod = new THREE.LOD(), pivots = {}, first = quality?.tier === "low" ? 1 : 0;
  root.add(lod);
  const mesh = (geometry, material, shadow) => { const m = new THREE.Mesh(geometry, material); m.castShadow = shadow; m.receiveShadow = true; return m; };
  for (let l = first; l < 3; l++) {
    const far = l === 2, g = level(kind, l, far), group = new THREE.Group();
    group.add(mesh(g.solid, skin.solid, true));
    if (g.glass) { const m = mesh(g.glass, skin.glass, false); m.renderOrder = 2; group.add(m); }
    for (const p of g.parts) { const m = mesh(p.geometry, skin.solid, true); m.position.set(...p.pivot); group.add(m); (pivots[p.name] ||= []).push(m); }
    lod.addLevel(group, l === first ? 0 : def.lods[l - 1], 0.08);
  }
  // Rotors ride on the tilting nacelles.
  for (const s of ["L", "R"]) if (pivots[`rotor${s}`]) pivots[`rotor${s}`].forEach((r, i) => { const n = pivots[`nacelle${s}`][i]; r.position.sub(n.position); n.add(r); });
  let disc = null;
  if (def.prop) { disc = propDisc(def.prop); disc.position.copy(pivots.prop[0].position); disc.position.z += 0.01; disc.renderOrder = 3; root.add(disc); }
  const a = def.anchors, st = { throttle: 0, pitch: 0, roll: 0, yaw: 0, gear: 1, damage: 0, speed: 0, spin: 0, gait: 0, last: U.uTime.value };
  const turn = (name, axis, v) => { const l = pivots[name]; if (l) for (const m of l) m.rotation[axis] = v; };
  skin.lamps[LAMP.eye] = def.eye || 0; skin.lamps[LAMP.dash] = 0.8;
  const api = {
    kind, root, lod, skin, ground: def.ground, size: { ...def.size, radius: Math.max(def.size.span, def.size.length) / 2 },
    muzzles: a.muzzles.map(p => node(root, p)), hardpoints: a.hardpoints.map(p => node(root, p)), exhausts: a.exhausts.map(p => node(root, p)), pilot: node(root, a.pilot), pivots,
    set(s) {
      const now = U.uTime.value, dt = Math.min(0.1, s.dt ?? Math.max(0, now - st.last));
      st.last = now;
      st.throttle = damp(st.throttle, s.throttle ?? st.throttle, 3, dt);
      for (const c of ["pitch", "roll", "yaw"]) st[c] = damp(st[c], clamp(s[c] ?? 0, -1, 1), 9, dt);
      st.gear = damp(st.gear, s.gear ?? st.gear, 1.6, dt); st.speed = s.speed ?? st.speed;
      if (s.damage !== undefined) skin.damage = st.damage = s.damage;
      st.spin += dt * (st.throttle > 0.01 || st.speed > 4 ? 14 + st.throttle * 60 : 2);
      const p = st.pitch * 0.42, r = st.roll * 0.4;
      turn("elevator", "x", p); turn("rudder", "y", st.yaw * 0.45); turn("aileronL", "x", r); turn("aileronR", "x", -r);
      turn("tailL", "x", p * 0.7 + r * 0.3); turn("tailR", "x", p * 0.7 - r * 0.3); turn("canardL", "x", -p * 0.8 + r * 0.3); turn("canardR", "x", -p * 0.8 - r * 0.3);
      turn("prop", "z", st.spin);
      const tilt = -Math.PI / 2 * (1 - smooth(8, 26, st.speed)); turn("nacelleL", "x", tilt); turn("nacelleR", "x", tilt); turn("rotorL", "z", st.spin * 0.6); turn("rotorR", "z", -st.spin * 0.6);
      for (let i = 0; i < 4; i++) turn(`fan${i}`, "y", st.spin * 0.35);
      turn("ramp", "x", (s.ramp || 0) * 1.75); if (s.aim !== undefined) turn("turret", "y", s.aim);
      st.gait += dt * Math.min(12, st.speed * 3.4); const g = Math.min(0.42, st.speed * 0.2);
      turn("legFL", "x", Math.sin(st.gait) * g); turn("legRR", "x", Math.sin(st.gait) * g); turn("legFR", "x", -Math.sin(st.gait) * g); turn("legRL", "x", -Math.sin(st.gait) * g);
      if (pivots.gear) for (const m of pivots.gear) { m.scale.y = Math.max(0.01, st.gear); m.visible = st.gear > 0.03; }
      if (disc) {
        const fast = smooth(0.08, 0.35, st.throttle);
        disc.material.opacity = fast * 0.85; disc.visible = fast > 0.02; disc.rotation.z = st.spin * 0.37;
      }
      const L = skin.lamps, blink = now % 1.3;
      L[LAMP.burner] = 0.25 + st.throttle ** 3 * 9; L[LAMP.navRed] = L[LAMP.navGreen] = 1.5 + 3 * U.uNight.value; L[LAMP.strobe] = blink < 0.05 || (blink > 0.14 && blink < 0.19) ? 14 : 0.1;
      if (def.eye) L[LAMP.eye] = def.eye * (1.6 + 0.5 * Math.sin(now * 6)) * (st.damage > 0.95 ? 0 : 1);
    },
    setCockpitView(on) { if (disc) disc.position.z = (pivots.prop[0].position.z + (on ? 0 : 0.01)); lod.levels.forEach(l => l.object.children.forEach(m => { if (m.material === skin.glass) m.visible = !on || kind === "biplane"; })); },
    dispose() { root.removeFromParent(); skin.dispose(); if (disc) { disc.geometry.dispose(); disc.material.dispose(); } },
  };
  api.set({ dt: 0 });
  return api;
}

const mat = new THREE.Matrix4(), size = new THREE.Vector3(), GONE = new THREE.Matrix4().makeScale(0, 0, 0);
export function createSwarmMesh(kind, count, { quality = null } = {}) {
  const def = KIND[kind], skin = createSkin({ quality, color: def.color, frame: def.frame, ...look(kind), swarm: true });
  skin.dirt = def.eye ? 0.4 : 0.14;
  skin.lamps[LAMP.eye] = (def.eye || 1) * 1.6; skin.lamps[LAMP.burner] = 3;
  const state = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  state.setUsage(THREE.DynamicDrawUsage);
  const cached = [];
  const geometryAt = l => {
    if (!cached[l]) { const g = new THREE.BufferGeometry().copy(level(kind, l, true).solid); if (!g.attributes.aAnim) g.setAttribute("aAnim", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4)); g.setAttribute("aState", state); cached[l] = g; }
    return cached[l];
  };
  const mesh = new THREE.InstancedMesh(geometryAt(1), skin.solid, count);
  mesh.name = `swarm-${kind}`; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < count; i++) { mesh.setMatrixAt(i, GONE); state.setXYZW(i, 0, i * 0.618 % 1, 0, 1); }
  return Object.assign(mesh, {
    set(i, position, quaternion, { scale = 1, damage = 0, phase = i * 0.618 % 1, flash = 0, speed = 1 } = {}) {
      mesh.setMatrixAt(i, mat.compose(position, quaternion, size.setScalar(scale)));
      state.setXYZW(i, damage, phase, flash, speed);
    },
    hide(i) { mesh.setMatrixAt(i, GONE); },
    commit() { mesh.instanceMatrix.needsUpdate = true; state.needsUpdate = true; },
    setLod(l) { mesh.geometry = geometryAt(l); },
    dispose() { mesh.removeFromParent(); cached.forEach(g => g?.dispose()); skin.dispose(); THREE.InstancedMesh.prototype.dispose.call(mesh); },
  });
}
