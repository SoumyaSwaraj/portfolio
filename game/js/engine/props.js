// Street furniture and clutter, written into a Shape so a whole block of it is
// one draw. Everything stands on y = 0 at the origin and faces +z.
import { L } from "./materials.js";
import { budget } from "./shape.js";
import { awning, lanternHead, pick, pot, flowerBox, sign, BLOOMS, IRON, IVY, JOINERY, OAK, OAK_DARK, OAK_GREY, STONE } from "./architecture.js";

const TAU = Math.PI * 2;

export function streetLamp(S, lamps, x, z) {
  S.use(L.metal, IRON, { ground: 0.4 });
  S.lathe(0, 0, 0, [[0.2, 0], [0.2, 0.1], [0.14, 0.16], [0.13, 0.5], [0.095, 0.6], [0.07, 0.95], [0.085, 1.0], [0.05, 1.08], [0.042, 2.5], [0.06, 2.55], [0.04, 2.62], [0.034, 3.02], [0.06, 3.08]], 10);
  S.rod(-0.3, 2.62, 0, 0.3, 2.62, 0, 0.014, 5);
  lanternHead(S, 0, 3.32, 0, 1.55);
  lamps?.push({ x, y: 3.32, z });
}

export function bench(S) {
  S.use(L.metal, IRON, { ground: 0.4 });
  for (const x of [-0.72, 0.72]) { S.rod(x, 0, 0.2, x, 0.42, 0.2, 0.022, 5); S.rod(x, 0, -0.24, x, 0.44, -0.18, 0.022, 5); S.rod(x, 0.44, -0.18, x, 0.88, -0.3, 0.018, 5); S.rod(x, 0.42, 0.22, x, 0.42, -0.2, 0.018, 5); S.rod(x, 0.64, 0.2, x, 0.62, -0.24, 0.018, 5); S.rod(x, 0.42, 0.2, x, 0.64, 0.2, 0.016, 5); }
  S.use(L.oak, 0x8a6a48, { ground: 0, dirt: 0.2 });
  for (let i = 0; i < 4; i++) S.box(0, 0.455, 0.19 - i * 0.125, 1.66, 0.035, 0.1, { bevel: 0.008 });
  for (let i = 0; i < 3; i++) S.box(0, 0.58 + i * 0.13, -0.205 - i * 0.034, 1.66, 0.1, 0.03, { bevel: 0.008, rx: -0.26 });
}

export function crate(S, r, s = 0.62, h = 0.46) {
  S.use(L.oak, pick(r, [0x9a7a54, 0x8a7350, 0xa08a66]), { ground: 0.3, dirt: 0.25 });
  S.box(0, h / 2, 0, s - 0.05, h - 0.04, s * 0.72 - 0.05, { skip: "yY" });
  for (const f of [-1, 1]) { for (let i = 0; i < 3; i++) { S.box(0, h * (i + 0.5) / 3, f * s * 0.36, s, h / 3 - 0.025, 0.018); S.box(f * s * 0.5, h * (i + 0.5) / 3, 0, 0.018, h / 3 - 0.025, s * 0.7); } for (const g of [-1, 1]) S.box(f * (s / 2 - 0.03), h / 2, g * (s * 0.36 + 0.012), 0.05, h, 0.02); }
  S.box(0, 0.05, 0, s - 0.03, 0.02, s * 0.7);
}
/** Produce heaped in an open crate. */
export function fruitCrate(S, r, tint) {
  crate(S, r, 0.6, 0.26);
  for (let i = 0; i < (budget.bevels ? 24 : 16); i++) {
    const k = i % 5, j = Math.floor(i / 5) % 4;
    S.use(L.limestone, tint, { ground: 0, vary: (r() - 0.5) * 0.35 });
    S.lathe(-0.22 + k * 0.11 + (r() - 0.5) * 0.03, 0.2 + r() * 0.05, -0.15 + j * 0.1, [[0.03, 0], [0.058, 0.045], [0.045, 0.095], [0.006, 0.105]], budget.bevels ? 7 : 5);
  }
}
export function barrel(S, r) {
  S.use(L.oak, 0x6e5236, { ground: 0.5, dirt: 0.2 }).lathe(0, 0, 0, [[0.25, 0], [0.31, 0.2], [0.335, 0.42], [0.31, 0.64], [0.25, 0.84], [0.225, 0.84], [0.225, 0.79]], 14).drum(0, 0.78, 0, 0.23, 0.23, 0.02, 14);
  S.use(L.metal, 0x4a4643, { ground: 0.3, dirt: 0.3 });
  for (const [y, k] of [[0.07, 0.282], [0.27, 0.328], [0.55, 0.328], [0.74, 0.288]]) S.drum(0, y, 0, k, k + (y < 0.4 ? 0.006 : -0.006), 0.045, 14, { top: false });
}
export function oilDrum(S, tint) {
  S.use(L.paint, tint, { ground: 0.6, dirt: 0.35 }).drum(0, 0, 0, 0.29, 0.29, 0.88, 16);
  for (const y of [0.02, 0.29, 0.58, 0.86]) S.drum(0, y - 0.012, 0, 0.302, 0.302, 0.024, 16);
}
export function sack(S, r) {
  S.use(L.canvas, pick(r, [0xa8946c, 0x9b8862, 0xb5a27c]), { ground: 0.4, dirt: 0.2 });
  S.lathe(0, 0, 0, [[0.2, 0], [0.27, 0.08], [0.28, 0.28], [0.22, 0.5], [0.09, 0.6], [0.075, 0.64], [0.14, 0.72], [0.02, 0.7]], 9);
}

export function bicycle(S, tint) {
  const R = 0.335, wheel = (x) => {
    S.push(x, R, 0);
    S.use(L.canvas, 0x1f1e1d, { ground: 0 });
    for (let i = 0; i < 18; i++) { const a = i / 18 * TAU, b = (i + 1) / 18 * TAU; S.rod(Math.cos(a) * R, Math.sin(a) * R, 0, Math.cos(b) * R, Math.sin(b) * R, 0, 0.017, 4); }
    S.use(L.metal, 0xb5b5b0, { ground: 0 });
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; S.rod(0, 0, 0, Math.cos(a) * R, Math.sin(a) * R, 0, 0.0028, 3); }
    S.pop();
  };
  wheel(-0.52); wheel(0.52);
  S.use(L.paint, tint, { ground: 0, dirt: 0.15 });
  const seat = [-0.17, 0.82], crank = [-0.08, 0.3], head = [0.36, 0.8], low = [0.39, 0.66];
  const tube = (a, b, r = 0.016) => S.rod(a[0], a[1], 0, b[0], b[1], 0, r, 6);
  tube(seat, crank); tube([-0.155, 0.77], head); tube(crank, low); tube(crank, [-0.52, R], 0.011); tube([-0.155, 0.74], [-0.52, R], 0.009); tube([0.35, 0.88], low, 0.018); tube(low, [0.52, R], 0.013);
  S.use(L.metal, 0x8f8f8a, { ground: 0 }).rod(0.34, 0.9, 0, 0.33, 0.98, 0, 0.012, 5).rod(0.33, 0.98, -0.26, 0.33, 0.98, 0.26, 0.011, 5).rod(-0.08, 0.3, -0.09, -0.08, 0.3, 0.09, 0.012, 5).rod(-0.08, 0.3, 0.09, 0.06, 0.2, 0.09, 0.008, 4).push(-0.08, 0.3, 0.03, 0, Math.PI / 2).drum(0, 0, 0, 0.09, 0.09, 0.006, 12).pop();
  S.use(L.oak, 0x4a2f1e, { ground: 0 }).box(-0.19, 0.87, 0, 0.26, 0.05, 0.13, { bevel: 0.02 });
  for (const z of [-0.24, 0.24]) S.rod(0.33, 0.98, z, 0.2, 0.96, z, 0.015, 5);
  S.use(L.oak, 0xa98a5c, { ground: 0 });
  for (let i = 0; i < 5; i++) S.box(0.5, 0.78 + i * 0.045, 0, 0.24 + i * 0.012, 0.03, 0.32 + i * 0.012, { skip: "yY" });
}

export function planter(S, r, w = 1.3) {
  S.use(L.limestone, STONE, { ground: 0.6, dirt: 0.3 }).box(0, 0.24, 0, w, 0.48, 0.52, { bevel: 0.03, skip: "y" }).box(0, 0.5, 0, w + 0.08, 0.07, 0.6, { bevel: 0.02 });
  S.use(L.oak, 0x2a2018, { ground: 0 }).quad([-w / 2 + 0.05, 0.542, 0.24], [w / 2 - 0.05, 0.542, 0.24], [w / 2 - 0.05, 0.542, -0.24], [-w / 2 + 0.05, 0.542, -0.24]);
  S.leaves(0, 0.72, 0, w * 0.46, 0.24, 0.26, Math.round(w * 130), 0.13, r, IVY, 0.25);
  S.leaves(0, 0.84, 0, w * 0.45, 0.2, 0.26, Math.round(w * 70), 0.075, r, [pick(r, BLOOMS), pick(r, BLOOMS)], 0.3);
}

export function marketStall(S, r, tints, goods) {
  S.use(L.oak, OAK_GREY, { ground: 0.4 });
  for (const x of [-1.15, 1.15]) for (const z of [-0.7, 0.75]) S.box(x, z > 0 ? 1.06 : 1.22, z, 0.075, z > 0 ? 2.12 : 2.44, 0.075, { skip: "y" });
  S.box(0, 0.84, 0.1, 2.4, 0.05, 1.05, { bevel: 0.01 }).box(0, 0.62, 0.62, 2.36, 0.4, 0.03).box(0, 0.28, -0.1, 2.3, 0.04, 0.8);
  S.push(0, 2.5, -0.78);
  awning(S, 0, 0, 0, 2.7, 1.75, tints);
  S.pop();
  S.use(L.canvas, tints[0], { ground: 0, sway: 0.05, dirt: 0.2 }).quad([-1.2, 1.1, -0.74], [1.2, 1.1, -0.74], [1.2, 2.42, -0.76], [-1.2, 2.42, -0.76]).quad([1.2, 1.1, -0.75], [-1.2, 1.1, -0.75], [-1.2, 2.42, -0.77], [1.2, 2.42, -0.77]);
  for (let i = 0; i < 6; i++) { S.push(-0.78 + (i % 3) * 0.78, 0.86 + (i > 2 ? 0.02 : 0.1), i > 2 ? 0.36 : -0.12, 0, i > 2 ? 0.16 : 0.1); fruitCrate(S, r, goods[i % goods.length]); S.pop(); }
  S.push(-0.5, 0.3, -0.1); sack(S, r); S.pop(); S.push(0.35, 0.3, -0.05, 0.3); crate(S, r, 0.55, 0.4); S.pop();
}

/** Basin, pedestal and two bowls; the water surface ripples in the shader. */
export function fountain(S) {
  const stone = (d = 0.35) => S.use(L.limestone, 0xbcae94, { ground: 0.7, dirt: d });
  stone().lathe(0, 0, 0, [[2.45, 0], [2.45, 0.14], [2.3, 0.18], [2.22, 0.24], [2.22, 0.5], [2.34, 0.56], [2.36, 0.66], [2.3, 0.7], [2.02, 0.7], [1.98, 0.66], [1.98, 0.2]], 40);
  stone(0.5).lathe(0, 0.1, 0, [[0.62, 0], [0.6, 0.3], [0.4, 0.42], [0.3, 0.7], [0.26, 1.0], [0.34, 1.12], [0.7, 1.24], [1.04, 1.42], [1.1, 1.5], [1.04, 1.52], [0.92, 1.44], [0.2, 1.36], [0.18, 1.7], [0.15, 1.95], [0.28, 2.04], [0.52, 2.16], [0.56, 2.22], [0.5, 2.23], [0.1, 2.14], [0.09, 2.4], [0.14, 2.5], [0.1, 2.62], [0.02, 2.7]], 28);
  S.use(L.water, 0xffffff, { ground: 0 });
  S.drum(0, 0.55, 0, 2.0, 2.0, 0.004, 40).drum(0, 1.575, 0, 0.98, 0.98, 0.004, 28).drum(0, 2.29, 0, 0.46, 0.46, 0.004, 18);
  // Threads of water spilling over each lip, bent by their own speed, with foam where they land.
  const spill = (r0, y0, r1, y1, n) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + (i % 3) * 0.07, s = Math.sin(a), c = Math.cos(a), w = 0.008 + (i % 4) * 0.003;
      S.use(L.paint, 0xc9dade, { ground: 0, sway: 0.12, seed: i * 11 });
      let p = null;
      for (let k = 0; k <= 4; k++) { const t = k / 4, r = r0 + (r1 - r0) * Math.sqrt(t) + 0.02, q = [s * r, y0 + (y1 - y0) * t * t, c * r]; if (p) S.rod(...p, ...q, w * (1 + t), 4); p = q; }
      S.use(L.paint, 0xe4eef0, { ground: 0 }).drum(s * r1, y1, c * r1, 0.07 + (i % 3) * 0.02, 0.02, 0.018, 7);
    }
  };
  spill(1.08, 1.56, 1.32, 0.555, 22); spill(0.54, 2.27, 0.72, 1.58, 13);
}

export function well(S, r) {
  S.use(L.rubble, 0xffffff, { ground: 0.7, dirt: 0.2 }).drum(0, 0, 0, 0.82, 0.8, 0.78, 20, { top: false }).drum(0, 0, 0, 0.56, 0.56, 0.78, 16, { top: false, flip: true });
  S.use(L.limestone, STONE, { ground: 0, dirt: 0.4 }).lathe(0, 0.76, 0, [[0.86, 0], [0.88, 0.06], [0.84, 0.11], [0.56, 0.11], [0.54, 0.02]], 20);
  S.use(L.water, 0x66706c, { ground: 0 }).drum(0, 0.28, 0, 0.56, 0.56, 0.004, 16);
  S.use(L.oak, OAK, { ground: 0 });
  for (const x of [-0.72, 0.72]) S.box(x, 1.35, 0, 0.11, 1.35, 0.11, { bevel: 0.012 });
  S.rod(-0.8, 1.55, 0, 0.86, 1.55, 0, 0.055, 8);
  S.use(L.metal, IRON, { ground: 0 }).rod(0.86, 1.55, 0, 0.86, 1.32, 0, 0.012, 4).rod(0.86, 1.32, 0, 1.02, 1.32, 0, 0.012, 4);
  S.use(L.canvas, 0xa38b62, { ground: 0 }).rod(0, 1.5, 0.05, 0, 1.12, 0.05, 0.01, 4);
  S.use(L.oak, OAK_GREY, { ground: 0 }).lathe(0, 0.86, 0.05, [[0.1, 0], [0.13, 0.24], [0.115, 0.24], [0.1, 0.05]], 10);
  for (const c of [1, -1]) { S.push(0, 2.03, 0, c > 0 ? 0 : Math.PI).use(L.rooftile, 0xffffff, { ground: 0, dirt: 0.25 }).quad([-1.05, 0, 0.78], [1.05, 0, 0.78], [1.05, 0.55, 0], [-1.05, 0.55, 0]).use(L.oak, OAK_DARK, { ground: 0 }).quad([-1.05, 0.52, 0], [1.05, 0.52, 0], [1.05, -0.03, 0.78], [-1.05, -0.03, 0.78]).quad([-1.05, -0.04, 0.78], [1.05, -0.04, 0.78], [1.05, 0, 0.78], [-1.05, 0, 0.78]).pop(); }
}

export function signpost(S, signs, labels) {
  S.use(L.oak, OAK_GREY, { ground: 0.6 }).box(0, 1.35, 0, 0.13, 2.7, 0.13, { bevel: 0.015, skip: "y" });
  S.use(L.metal, IRON, { ground: 0 }).drum(0, 2.7, 0, 0.1, 0.01, 0.14, 8);
  labels.forEach(([text, yaw], i) => {
    const y = 2.42 - i * 0.26, w = 1.15;
    S.push(0, y, 0, yaw - Math.PI / 2).use(L.oak, 0xd8cfba, { ground: 0, dirt: 0.2 }).box(w / 2, 0, 0.09, w, 0.2, 0.035, { bevel: 0.006 });
    S.quad([w, -0.1, 0.107], [w + 0.13, 0, 0.107], [w, 0.1, 0.107], [w, 0.1, 0.107]).quad([w, 0.1, 0.073], [w + 0.13, 0, 0.073], [w, -0.1, 0.073], [w, -0.1, 0.073]);
    const rect = signs?.(text, "finger");
    if (rect) { sign(S, rect, w / 2, 0, 0.109, w - 0.06, 0.16, 0.1); S.push(w / 2, 0, 0.071, Math.PI); sign(S, rect, 0, 0, 0, w - 0.06, 0.16, 0.1); S.pop(); }
    S.pop();
  });
}

export function noticeBoard(S, signs, title) {
  S.use(L.oak, OAK, { ground: 0.5 });
  for (const x of [-0.72, 0.72]) S.box(x, 1.05, 0, 0.1, 2.1, 0.1, { skip: "y", bevel: 0.012 });
  S.box(0, 1.45, 0, 1.4, 1.04, 0.07).box(0, 2.14, 0, 1.8, 0.05, 0.42, { rx: 0.18 }).box(0, 0.92, 0.03, 1.4, 0.06, 0.09).box(0, 1.98, 0.03, 1.4, 0.06, 0.09);
  sign(S, signs?.(title, "notice"), 0, 1.45, 0.038, 1.3, 0.96, 0.15);
}

/** Washing between two wall points, moving in the breeze. */
export function laundry(S, r, a, b) {
  const sag = 0.35, at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  S.use(L.canvas, 0x9b907c, { ground: 0 }).rope(a, b, sag, 0.007, 10);
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]), ux = (b[0] - a[0]) / len, uz = (b[2] - a[2]) / len;
  let d = 0.5;
  while (d < len - 0.7) {
    const w = 0.42 + r() * 0.75, h = 0.55 + r() * 0.65, [x, y, z] = at(d / len), y2 = at((d + w) / len)[1], tint = pick(r, [0xe8e4da, 0xdfe3e4, 0xe9dcc0, 0xb0452f, 0x4e6f86, 0xe8e4da, 0xc7b184]);
    const rows = 4, seed = Math.floor(r() * 255);
    for (let k = 0; k < rows; k++) {
      const t0 = k / rows, t1 = (k + 1) / rows, o0 = Math.sin(t0 * 2 + seed) * 0.03, o1 = Math.sin(t1 * 2 + seed) * 0.05;
      S.use(L.canvas, tint, { ground: 0, sway: 0.12 + t1 * 0.5, seed });
      const p = (q, t, o) => [x + ux * w * q - uz * o, (q ? y2 : y) - h * t, z + uz * w * q + ux * o];
      S.quad(p(0, t1, o1), p(1, t1, o1), p(1, t0, o0), p(0, t0, o0)); S.quad(p(1, t1, o1), p(0, t1, o1), p(0, t0, o0), p(1, t0, o0));
    }
    d += w + 0.1 + r() * 0.35;
  }
}

export function handcart(S, r) {
  S.use(L.oak, 0x7d6446, { ground: 0.4, dirt: 0.25 }).box(0, 0.62, 0, 1.0, 0.05, 1.6, { bevel: 0.01 });
  for (const c of [-1, 1]) { S.box(c * 0.5, 0.78, 0, 0.035, 0.3, 1.6).box(c * 0.36, 0.6, 1.35, 0.06, 0.06, 1.3); }
  S.box(0, 0.78, -0.8, 1.0, 0.3, 0.035);
  for (const c of [-1, 1]) {
    S.push(c * 0.6, 0.45, -0.1, Math.PI / 2);
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, b = (i + 1) / 16 * TAU; S.rod(Math.cos(a) * 0.44, Math.sin(a) * 0.44, 0, Math.cos(b) * 0.44, Math.sin(b) * 0.44, 0, 0.032, 4); if (i % 2) S.rod(0, 0, 0, Math.cos(a) * 0.43, Math.sin(a) * 0.43, 0, 0.018, 4); }
    S.rod(0, 0, -0.06, 0, 0, 0.06, 0.07, 8); S.pop();
  }
  for (let i = 0; i < 3; i++) { S.push(-0.2 + (i % 2) * 0.42, 0.65, -0.45 + i * 0.42, r() * 3); i === 1 ? crate(S, r, 0.5, 0.36) : sack(S, r); S.pop(); }
}

export function logPile(S, r, w = 1.8) {
  for (let row = 0; row < 4; row++) for (let i = 0; i < Math.round(w / 0.17) - (row % 2); i++) {
    const rad = 0.07 + r() * 0.025, x = -w / 2 + 0.1 + i * 0.17 + (row % 2) * 0.085, y = 0.09 + row * 0.15;
    S.use(L.oak, pick(r, [0x5d4a36, 0x6b5640, 0x4f3f2f]), { ground: 0.4, dirt: 0.3 }).push(x, y, -0.25, 0, Math.PI / 2).drum(0, 0, 0, rad, rad, 0.5, 7, { top: false }).pop();
    S.use(L.oak, 0xb0946a, { ground: 0 }).push(x, y, 0.25, 0, Math.PI / 2).drum(0, 0, 0, rad, rad, 0.002, 7).pop();
  }
}
export function cafeTable(S, r, tint) {
  S.use(L.metal, IRON, { ground: 0.2 }).drum(0, 0, 0, 0.22, 0.03, 0.05, 10).rod(0, 0.03, 0, 0, 0.72, 0, 0.022, 6);
  S.use(L.limestone, 0xd8d2c4, { ground: 0 }).drum(0, 0.72, 0, 0.34, 0.35, 0.028, 18, { bottom: true });
  S.use(L.paint, 0xe8e4da, { ground: 0 }).lathe(0.1, 0.75, 0.06, [[0.02, 0], [0.035, 0.05], [0.03, 0.05]], 8).drum(0.1, 0.748, 0.06, 0.06, 0.065, 0.008, 10);
  for (const c of [-1, 1]) {
    S.push(c * 0.62, 0, 0, -c * Math.PI / 2 + (r() - 0.5) * 0.5).use(L.metal, IRON, { ground: 0.2 });
    for (const [x, z] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) S.rod(x, 0, z, x * 0.9, z < 0 ? 0.88 : 0.45, z * 0.9, 0.01, 4);
    S.rod(-0.15, 0.86, -0.153, 0.15, 0.86, -0.153, 0.01, 4).rod(-0.15, 0.66, -0.153, 0.15, 0.66, -0.153, 0.008, 4);
    S.use(L.paint, tint, { ground: 0 }).drum(0, 0.44, 0, 0.19, 0.19, 0.03, 12); S.pop();
  }
}
export function aBoard(S, signs, title) {
  S.use(L.oak, OAK_DARK, { ground: 0.4 });
  for (const c of [1, -1]) { S.push(0, 0, c * 0.17, c > 0 ? 0 : Math.PI, -0.18).box(0, 0.46, 0, 0.56, 0.92, 0.03); sign(S, signs?.(title, "notice"), 0, 0.5, 0.017, 0.48, 0.7, 0.1); S.pop(); }
}
export function rowBoat(S, tint) {
  const n = 10, L2 = 1.9, at = (i, side, h) => { const t = i / n * 2 - 1, w = 0.68 * (1 - Math.abs(t) ** 2.6) * (0.55 + 0.45 * h); return [side * w, 0.08 + h * (0.46 + 0.16 * t * t) + 0.14 * t * t * (1 - h), t * L2]; };
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const a = at(i, s, k / 3), b = at(i + 1, s, k / 3), c = at(i + 1, s, (k + 1) / 3), d = at(i, s, (k + 1) / 3);
    S.use(L.paint, k === 2 ? 0xe4ddcc : tint, { ground: 0.3, dirt: 0.25 }); s > 0 ? S.quad(b, a, d, c) : S.quad(a, b, c, d);
    S.use(L.oak, 0x8a7050, { ground: 0, dirt: 0.2 }); s > 0 ? S.quad(a, b, c, d) : S.quad(b, a, d, c);
  }
  S.use(L.oak, 0x9c8260, { ground: 0 });
  for (const z of [-0.8, 0.1, 0.95]) S.box(0, 0.4, z, 1.15, 0.035, 0.24);
  S.rod(-0.4, 0.5, -0.9, 0.35, 0.5, 1.1, 0.02, 5);
}
export { flowerBox, pot, JOINERY };
