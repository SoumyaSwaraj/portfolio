// The few big things that make an island worth flying to: pier, lighthouse,
// ruin, beacon and name post. Made once and shared by every island.
import { L } from "./materials.js";
import { Shape } from "./shape.js";
import { rng } from "./world-map.js";
import { glass, lanternHead, sign, wall, IRON, OAK, OAK_DARK, OAK_GREY, STONE } from "./architecture.js";
import { barrel, crate, rowBoat } from "./props.js";

const TAU = Math.PI * 2;
export const PIER = { length: 24, half: 1.25, deck: 0, head: 3.4 };

/** Timber jetty running out along +z with its deck at y = 0 and piles reaching the seabed. */
export function pier(fine) {
  const S = new Shape(fine ? {} : { bevels: false }), r = rng(0x91e7), { length, half, head } = PIER;
  const planks = (z0, z1, w) => { const step = fine ? 0.24 : 3; for (let z = z0; z < z1 - 0.01; z += step) { S.use(L.oak, OAK_GREY, { ground: 0, dirt: 0.15, vary: (r() - 0.5) * 0.3 }).box((r() - 0.5) * 0.05, -0.03 + (r() - 0.5) * 0.012, z + step / 2, w * 2, 0.055, step - 0.022); } };
  planks(-3, length - 5, half); planks(length - 5, length, head);
  S.use(L.oak, OAK_DARK, { ground: 0, dirt: 0.4 });
  for (const c of [-1, 1]) S.box(c * (half - 0.2), -0.17, length / 2 - 1.5, 0.16, 0.22, length + 3, { skip: "zZ" });
  for (let z = 0; z <= length; z += 3) {
    const w = z > length - 5.2 ? head : half;
    for (const c of [-1, 1]) {
      S.use(L.oak, OAK_DARK, { ground: 0, dirt: 0.3 }).drum(c * (w - 0.08), -7, z, 0.15, 0.13, 7.75 + (z % 2) * 0.1, fine ? 9 : 5);
      // Weed and barnacles where the tide works on the pile.
      S.use(L.rubble, 0x6d7a55, { ground: 0, dirt: 0.6 }).drum(c * (w - 0.08), -2.6, z, 0.17, 0.16, 1.7, fine ? 9 : 5, { top: false });
    }
    S.use(L.oak, OAK, { ground: 0 }).box(0, -0.32, z, w * 2, 0.16, 0.16);
    if (fine && z && z <= length - 6) for (const c of [-1, 1]) S.use(L.canvas, 0xa08a62, { ground: 0 }).rope([c * (half - 0.08), 0.66, z - 3], [c * (half - 0.08), 0.66, z], 0.18, 0.018, 6);
  }
  S.use(L.metal, IRON, { ground: 0 }).drum(head - 0.4, 0, length - 0.5, 0.05, 0.04, 2.7, 8); lanternHead(S, head - 0.4, 2.9, length - 0.5, 1.4);
  if (fine) {
    S.push(-head + 0.6, 0, length - 1, 0.4); barrel(S, r); S.pop(); S.push(-head + 0.7, 0, length - 2.1, 0.2); crate(S, r, 0.8, 0.5); S.pop(); S.push(-head + 0.8, 0.5, length - 2.1, 0.5); crate(S, r, 0.5, 0.35); S.pop();
    for (const z of [length - 4.3, length - 1.4]) S.use(L.metal, 0x3a3632, { ground: 0, dirt: 0.4 }).lathe(head - 0.25, 0, z, [[0.13, 0], [0.09, 0.06], [0.08, 0.2], [0.14, 0.25], [0.12, 0.31], [0.01, 0.33]], 10);
  }
  S.push(half + 1.2, -1.02, 9, 0.08); rowBoat(S, 0x3f6472); S.pop();
  return { geometry: S.geometry(), lamps: [{ x: head - 0.4, y: 2.9, z: length - 0.5, power: 1 }] };
}

/** White tower with a broad red band, gallery and lantern room. 17 m to the light. */
export const LIGHT_Y = 16.9;
export function lighthouse(fine) {
  const S = new Shape(fine ? {} : { bevels: false }), n = fine ? 30 : 14, R = y => 2.5 - y * 0.075 - 0.35 * Math.sin(Math.min(1, y / 5) * Math.PI / 2);
  S.use(L.rubble, 0xf0e6d6, { ground: 0.7, dirt: 0.2 }).lathe(0, -3, 0, [[3.4, 0], [3.3, 3.2], [3.1, 3.5], [2.5, 3.6]], n);
  const band = (y0, y1, tint, rows = 5) => S.use(L.plaster, tint, { ground: 0, dirt: 0.22 }).lathe(0, 0, 0, Array.from({ length: rows + 1 }, (_, i) => { const y = y0 + (y1 - y0) * i / rows; return [R(y), y]; }), n);
  band(0.5, 6.2, 0xe9e4d8); band(6.2, 10.4, 0x9c3327); band(10.4, 14.6, 0xe9e4d8);
  S.use(L.limestone, STONE, { ground: 0, dirt: 0.5 }).lathe(0, 14.6, 0, [[1.2, -0.5], [1.5, -0.1], [2.2, 0.1], [2.25, 0.3], [1.0, 0.32]], n);
  S.use(L.metal, IRON, { ground: 0 });
  for (let i = 0; i < 18; i++) { const a = i / 18 * TAU, b = (i + 1) / 18 * TAU, s = Math.sin(a) * 2.12, c = Math.cos(a) * 2.12; S.rod(s, 14.9, c, s, 15.95, c, 0.018, 4); for (const y of [15.4, 15.95]) S.rod(s, y, c, Math.sin(b) * 2.12, y, Math.cos(b) * 2.12, 0.016, 4); }
  S.use(L.paint, 0x7f2a22, { ground: 0, dirt: 0.2 }).drum(0, 14.9, 0, 1.25, 1.25, 0.95, n, { top: false });
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; S.push(0, 0, 0, a).rod(0, 15.85, 1.2, 0, 17.8, 1.2, 0.035, 4).pop(); }
  S.use(L.lamp, 0xffffff, { ground: 0 }).lathe(0, 16.1, 0, [[0.18, 0], [0.45, 0.3], [0.52, 0.8], [0.45, 1.3], [0.15, 1.55]], 14);
  S.use(L.paint, 0x7f2a22, { ground: 0, dirt: 0.25 }).lathe(0, 17.75, 0, [[1.42, 0], [1.4, 0.1], [0.95, 0.65], [0.3, 1.05], [0.22, 1.35], [0.02, 1.45]], n);
  S.use(L.metal, IRON, { ground: 0 }).rod(0, 19, 0, 0, 20.3, 0, 0.02, 4);
  S.push(0, 0, 2.28).use(L.limestone, STONE, { ground: 0.5, dirt: 0.3 }).box(0, 1.65, 0.02, 1.5, 2.5, 0.35, { bevel: 0.03 }).use(L.paint, 0x2f4a42, { ground: 0.5 }).box(0, 1.55, 0.2, 1.0, 2.1, 0.05, { bevel: 0.01 }).use(L.brass, 0xb8924a, { ground: 0 }).drum(0.38, 1.5, 0.24, 0.03, 0.03, 0.04, 6).pop();
  for (let i = 0; i < 4; i++) { const y = 4 + i * 2.7; S.push(0, y, 0, i * 1.3).push(0, 0, R(y) + 0.02); glass(S, 0, -0.45, 0.45, 0.55, 0.03, i * 31); S.use(L.limestone, STONE, { ground: 0, dirt: 0.3 }); for (const c of [-1, 1]) S.box(c * 0.36, 0, 0, 0.18, 1.1, 0.12); S.box(0, -0.52, 0.05, 0.95, 0.12, 0.2).box(0, 0.55, 0.02, 0.95, 0.14, 0.14); S.pop().pop(); }
  return { geometry: S.geometry(), lamps: [] };
}

/** Roofless chapel: standing gable with a tall arch, broken side walls, fallen drums. */
export function ruin(fine) {
  const S = new Shape(fine ? {} : { bevels: false }), r = rng(0x4a11);
  const stone = () => S.use(L.ashlar, 0xe8decb, { ground: 0.8, dirt: 0.35 });
  for (const f of [0, 1]) { S.push(0, 0, -5 + (f ? 0.35 : -0.35), f ? 0 : Math.PI); stone(); wall(S, 4, -1, 6.4, [{ s: 0, w: 1.9, y0: 1.2, y1: 3.4, rise: 1.5 }], fine); S.pop(); }
  for (let i = 0; i < 9; i++) { const x = -3.7 + i * 0.93, h = 1.9 * (1 - Math.abs(x) / 4.6) + r() * 0.5; stone().box(x, 6.3 + h / 2, -5, 0.92, h, 0.68, { bevel: 0.04 }); }
  for (const c of [-1, 1]) for (let i = 0; i < 10; i++) { const h = Math.max(0.35, 4.6 - i * 0.42 + (r() - 0.5) * 1.3) * (i === 4 ? 0.3 : 1); stone().box(c * 4, h / 2 - 0.6, -4.4 + i * 0.95, 0.7, h + 1.2, 0.94, { bevel: 0.04 }); }
  for (const c of [-1, 1]) for (let i = 0; i < 3; i++) {
    const h = [3.4, 1.5, 2.4][(i + (c > 0 ? 1 : 0)) % 3];
    S.use(L.limestone, STONE, { ground: 0.8, dirt: 0.4 }).box(c * 2.2, 0.1, -2.4 + i * 2.6, 0.95, 0.4, 0.95, { bevel: 0.05 }).lathe(c * 2.2, 0.3, -2.4 + i * 2.6, [[0.36, 0], [0.34, h * 0.5], [0.32, h - 0.1], [0.24, h], [0.02, h - 0.06]], fine ? 14 : 7);
  }
  for (let i = 0; i < 14; i++) { const a = r() * TAU, d = 2 + r() * 4.5, s = 0.25 + r() * 0.4; stone().box(Math.sin(a) * d, s * 0.25, Math.cos(a) * d + 1, s * 1.6, s, s, { bevel: 0.05, ry: r() * 3, rx: (r() - 0.5) * 0.6, rz: (r() - 0.5) * 0.5 }); }
  S.use(L.limestone, STONE, { ground: 0.8, dirt: 0.4 }).push(0.6, 0.3, 3.4, 0.7, Math.PI / 2).drum(0, 0, 0, 0.33, 0.33, 1.7, fine ? 12 : 7, { bottom: true }).pop();
  return { geometry: S.geometry(), lamps: [] };
}

/** Watch beacon: drystone tower with an iron fire basket that burns after dark. */
export function beacon(fine) {
  const S = new Shape(fine ? {} : { bevels: false }), n = fine ? 18 : 9;
  S.use(L.rubble, 0xe9dfcf, { ground: 0.6, dirt: 0.25 }).lathe(0, -1.5, 0, [[2.2, 0], [2.0, 1.6], [1.75, 4.2], [1.7, 5.0]], n);
  S.use(L.limestone, STONE, { ground: 0, dirt: 0.5 }).lathe(0, 3.5, 0, [[1.7, 0], [1.95, 0.08], [1.95, 0.3], [0.1, 0.32]], n);
  S.use(L.metal, IRON, { ground: 0, dirt: 0.3 });
  for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, s = Math.sin(a), c = Math.cos(a); S.rod(s * 0.35, 4.3, c * 0.35, s * 0.75, 5.2, c * 0.75, 0.025, 4); }
  for (const c of [-1, 1]) S.rod(c * 0.4, 3.8, 0, c * 0.3, 4.4, 0, 0.04, 5).rod(0, 3.8, c * 0.4, 0, 4.4, c * 0.3, 0.04, 5);
  S.use(L.lamp, 0xffffff, { ground: 0, seed: 9 }).lathe(0, 4.45, 0, [[0.3, 0], [0.55, 0.35], [0.35, 0.8], [0.05, 1.3]], 9);
  return { geometry: S.geometry(), lamps: [{ x: 0, y: 5, z: 0, power: 1.6 }] };
}

/** Two planks with the island's name on a post, plus stepping stones given as local [x, y, z]. */
export function namePost(name, signs, stones) {
  const S = new Shape(), [a, ...b] = name.split(" "), r = rng(name.length * 977);
  S.use(L.oak, OAK_GREY, { ground: 0.6, dirt: 0.2 }).box(0, 0.9, 0, 0.15, 2.6, 0.15, { bevel: 0.015 });
  [a, b.join(" ")].forEach((word, i) => {
    const y = 1.86 - i * 0.36;
    S.use(L.oak, OAK, { ground: 0, dirt: 0.2 }).box(0, y, 0.1, 1.34, 0.32, 0.045, { bevel: 0.01, rz: (i - 0.5) * 0.03 });
    sign(S, signs?.(word, "word"), 0, y, 0.126, 1.2, 0.27, 0.3);
  });
  for (const [x, y, z] of stones) S.use(L.flagstone, 0xe6dccb, { ground: 0, dirt: 0.4 }).push(x, y, z, r() * 6).drum(0, -0.12, 0, 0.42 + r() * 0.12, 0.38 + r() * 0.12, 0.17, 7).pop();
  return S.geometry();
}
