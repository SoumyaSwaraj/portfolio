// Swaraj Keep: a weathered curtain wall, gatehouse, cloister and great tower.
// Local origin is the centre of the tower on the ground; the gate faces +z.
import { L } from "./engine/materials.js";
import { Shape, budget } from "./engine/shape.js";
import { rng } from "./engine/world-map.js";
import { wall as holed, glass, lanternHead, sign, IRON, IVY, OAK, OAK_DARK, STONE } from "./engine/architecture.js";

const SPAN = 18, CURTAIN = 7.1, THICK = 1.22, GATE = 2.6, SPRING = 2.95, HALF_PI = Math.PI / 2, TAU = Math.PI * 2;
export const KEEP_UPPER = 3.25;
export const KEEP_STAIR = { minX: -7.15, maxX: -5.15, minZ: -79.05, maxZ: -73.15, zBottom: -73.15, zTop: -79.05 };
export const KEEP_LANDING = { minX: -7.76, maxX: -5.05, minZ: -81.35, maxZ: -78.85 };

const SCARLET = 0x7d2430, GILT = 0xc79a4a, WASH = 0xf3e9d8;
const rubble = (S, dirt = 0.18, ground = 0.8) => S.use(L.rubble, WASH, { dirt, ground });
const ashlar = (S, dirt = 0.15, ground = 0.8) => S.use(L.ashlar, 0xf6eddc, { dirt, ground });
const dressed = (S, dirt = 0.35, ground = 0.6) => S.use(L.limestone, STONE, { dirt, ground });

/** Four sides of a square plan; draw() works in a frame whose +z looks outwards. */
function sides(S, reach, draw) { for (let k = 0; k < 4; k++) { const a = k * HALF_PI; S.push(Math.sin(a) * reach, 0, Math.cos(a) * reach, a); draw(k); S.pop(); } }

/** Arched head of cut stones around an opening. */
function voussoirs(S, radius, spring, z, deep, band, n = 15, squash = 1) {
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * Math.PI / n, r = radius + band / 2, key = i === (n - 1) / 2;
    dressed(S, 0.25, 0).box(Math.cos(a) * r, spring + Math.sin(a) * r * squash, z, r * Math.PI / n - 0.015, key ? band * 1.35 : band, deep + (key ? 0.06 : 0), { rz: a - HALF_PI, bevel: 0.02 });
  }
}
/** Merlons with sloping caps along x. */
function battlements(S, half, y, thick, step = 1.92, skipMid = 0) {
  const n = Math.floor(half / step);
  rubble(S, 0.25, 0).box(0, y + 0.28, thick * 0.32, half * 2, 0.56, thick * 0.36, { skip: "y" });
  for (let i = -n; i <= n; i++) {
    if (Math.abs(i * step) < skipMid) continue;
    const w = 1.12 + ((i * 7) % 3) * 0.03;
    rubble(S, 0.28, 0).box(i * step, y + 0.82, thick * 0.32, w, 0.62, thick * 0.36, { skip: "y" });
    dressed(S, 0.5, 0).box(i * step, y + 1.17, thick * 0.32, w + 0.12, 0.12, thick * 0.36 + 0.14, { bevel: 0.04 });
    if (i % 2 === 0) S.use(L.metal, 0x0a0908, { ground: 0 }).box(i * step, y + 0.78, thick * 0.5 + 0.004, 0.08, 0.5, 0.012);
  }
}
function corbels(S, half, y, z, step = 0.72) {
  dressed(S, 0.45, 0);
  for (let x = -half + step / 2; x < half; x += step) S.box(x, y, z + 0.09, 0.2, 0.26, 0.22, { skip: "z", bevel: 0.05 });
}
function slit(S, x, y, z) {
  dressed(S, 0.3, 0);
  for (const c of [-1, 1]) S.box(x + c * 0.16, y, z, 0.2, 1.5, 0.08, { skip: "z", bevel: 0.02 });
  S.box(x, y + 0.82, z, 0.5, 0.18, 0.09, { skip: "z", bevel: 0.02 });
  S.use(L.metal, 0x0a0908, { ground: 0 }).box(x, y, z + 0.005, 0.12, 1.42, 0.012, { skip: "z" });
}
function keepWindow(S, x, y, seed, fine, w = 0.92, h = 1.36) {
  glass(S, x, y - h / 2, y + h / 2, w, -0.17, seed, 0.3);
  S.use(L.metal, 0x2c2b29, { ground: 0 });
  if (fine) { S.box(x, y, -0.15, 0.045, h, 0.03); for (const t of [-0.22, 0.22]) S.box(x, y + t * h, -0.15, w, 0.03, 0.03); }
  dressed(S, 0.3, 0);
  for (const c of [-1, 1]) for (let i = 0; i < (fine ? 4 : 1); i++) { const n = fine ? 4 : 1, wide = i % 2 ? 0.26 : 0.17; S.box(x + c * (w / 2 + wide / 2), y - h / 2 + h * (i + 0.5) / n, 0.02, wide, h / n - 0.012, 0.1, { skip: "z", bevel: fine ? 0.015 : 0 }); }
  S.box(x, y - h / 2 - 0.09, 0.09, w + 0.55, 0.16, 0.28, { skip: "z", bevel: 0.03 }).box(x, y + h / 2 + 0.12, 0.04, w + 0.6, 0.22, 0.16, { skip: "z", bevel: 0.03 });
}

/** Round tower with battered foot, corbelled fighting top and a bell-cast slate cap. */
function tower(S, x, z, base, radius, height, { flag, fine, slits = true }) {
  const seg = fine ? 28 : 12, top = base + height, r = radius;
  S.push(x, base, z);
  rubble(S, 0.15, base ? 0 : 0.85).lathe(0, 0, 0, base ? [[r, 0], [r, height - 1.0]] : [[r * 1.16, 0], [r * 1.05, 0.9], [r, 1.7], [r * 0.995, height * 0.55], [r, height - 1.0]], seg);
  dressed(S, 0.45, 0).lathe(0, height * 0.52, 0, [[r, 0], [r * 1.05, 0.04], [r * 1.05, 0.18], [r, 0.24]], seg);
  dressed(S, 0.4, 0).lathe(0, height - 1.05, 0, [[r, 0], [r * 1.05, 0.1], [r * 1.18, 0.34], [r * 1.2, 0.5], [r * 1.2, 0.58]], seg);
  if (fine) for (let i = 0; i < seg; i++) { const a = i / seg * TAU; S.push(0, height - 1.0, 0, a).box(0, 0, r * 1.1, 0.16, 0.3, r * 0.2, { skip: "z", bevel: 0.03 }).pop(); }
  rubble(S, 0.3, 0).lathe(0, height - 0.5, 0, [[r * 1.2, 0], [r * 1.2, 0.62]], seg);
  dressed(S, 0.55, 0).lathe(0, height + 0.12, 0, [[r * 1.2, 0], [r * 1.26, 0.03], [r * 1.26, 0.12], [r * 1.12, 0.16]], seg);
  // Open belfry stage under the eaves throws a dark band of shade.
  const posts = 8;
  S.use(L.oak, OAK_DARK, { ground: 0, dirt: 0.3 }).drum(0, height + 0.2, 0, r * 0.86, r * 0.86, 0.95, seg, { top: false });
  for (let i = 0; i < posts; i++) { const a = (i + 0.5) / posts * TAU; S.push(0, height + 0.7, 0, a).box(0, 0, r * 1.12, 0.14, 1.0, 0.14, { skip: "yY" }).pop(); }
  const eave = r * 1.42, tall = r * 2.15;
  S.use(L.slate, 0xf2f2f2, { ground: 0, dirt: 0.2 }).lathe(0, height + 1.12, 0, [[eave, 0], [r * 1.12, tall * 0.16], [r * 0.82, tall * 0.36], [r * 0.42, tall * 0.68], [0.06, tall]], seg);
  S.use(L.oak, OAK_DARK, { ground: 0 }).lathe(0, height + 1.06, 0, [[r * 0.5, 0.1], [eave, 0], [eave, 0.06]], seg);
  S.use(L.brass, GILT, { ground: 0, dirt: 0.2 }).lathe(0, height + 1.12 + tall - 0.16, 0, [[0.1, 0], [0.11, 0.1], [0.05, 0.16], [0.13, 0.3], [0.05, 0.44], [0.02, 0.9]], 10);
  if (slits) for (let i = 0; i < 4; i++) { S.push(0, 0, 0, i * HALF_PI + 0.4).push(0, 0, r * 0.985); slit(S, 0, height * 0.32, 0); slit(S, 0, height * 0.72, 0); S.pop().pop(); }
  if (flag) {
    const y = height + 1.12 + tall + 0.5;
    S.use(L.oak, 0x6d5a44, { ground: 0 }).rod(0, y - 0.6, 0, 0, y + 1.75, 0, 0.035, 6);
    // Swallow-tailed pennant; the free end moves most.
    const at = (i, h) => { const t = i / 8, w = 0.92 - t * 0.12; return [0.04 + t * 2.1, y + 1.65 - (h ? w : 0) - t * 0.16 * (h ? -1 : 1), Math.sin(t * 5) * 0.16 * t]; };
    for (let i = 0; i < 8; i++) {
      S.use(L.canvas, SCARLET, { ground: 0, sway: 0.1 + i * 0.1, seed: 40, dirt: 0.1 });
      const [a, b, c, d] = [at(i, 1), at(i + 1, 1), at(i + 1, 0), at(i, 0)];
      if (i === 7) b[1] += 0.28;
      S.quad(a, b, c, d).quad(b, a, d, c);
    }
  }
  S.pop();
  return top;
}

function curtainSide(S, k, fine, signs) {
  const gate = k === 0, hole = gate ? [{ s: 0, w: GATE * 2, y0: 0, y1: SPRING, rise: GATE }] : [], z = THICK / 2;
  for (const back of [0, 1]) {
    S.push(0, 0, back ? -z : z, back ? Math.PI : 0);
    rubble(S); holed(S, SPAN, 0, CURTAIN, hole, fine);
    for (const c of gate ? [-1, 1] : [0]) {
      const w = gate ? SPAN - GATE - 0.5 : SPAN * 2, x = c * (GATE + 0.5 + w / 2);
      // Battered foot throws rain off the wall.
      rubble(S, 0.3).quad([x - w / 2, 0, 0.34], [x + w / 2, 0, 0.34], [x + w / 2, 1.05, 0], [x - w / 2, 1.05, 0]);
      dressed(S, 0.45).box(x, 1.08, 0.03, w, 0.14, 0.12, { skip: "z", bevel: 0.03 });
    }
    dressed(S, 0.5, 0).box(0, CURTAIN - 0.42, 0.06, SPAN * 2, 0.16, 0.16, { skip: "z", bevel: 0.03 });
    if (fine && !back) corbels(S, SPAN, CURTAIN - 0.16, 0);
    S.pop();
  }
  dressed(S, 0.45, 0).box(0, CURTAIN + 0.02, 0.05, SPAN * 2, 0.14, THICK + 0.34, { bevel: 0.03 });
  battlements(S, SPAN - 0.6, CURTAIN + 0.08, THICK + 0.3);
  for (const x of [-13, -9, -5, 0, 5, 9, 13]) {
    if (gate && Math.abs(x) < 7) continue;
    rubble(S, 0.2).box(x, 2.6, z + 0.3, 0.95, 5.2, 0.62, { skip: "zy", bevel: 0.03 });
    dressed(S, 0.55, 0).quad([x - 0.54, 5.2, z + 0.7], [x + 0.54, 5.2, z + 0.7], [x + 0.54, 5.95, z], [x - 0.54, 5.95, z]).box(x, 5.16, z + 0.34, 1.08, 0.12, 0.76, { skip: "z", bevel: 0.03 });
    if (fine) slit(S, x + 2, 4.1, z);
  }
  if (!gate) { if (fine && k !== 2) ivySheet(S, k === 1 ? -7 : 6, z, 5.4, rng(0x51 + k)); return; }
  // Gate passage: soffit, portcullis teeth, nailed oak leaves folded back.
  const n = 14, d = z - 0.24;
  ashlar(S, 0.35);
  for (let i = 0; i < n; i++) {
    const p = i / n * Math.PI, q = (i + 1) / n * Math.PI, a = [-Math.cos(p) * GATE, SPRING + Math.sin(p) * GATE], b = [-Math.cos(q) * GATE, SPRING + Math.sin(q) * GATE];
    S.quad([a[0], a[1], -d], [b[0], b[1], -d], [b[0], b[1], d], [a[0], a[1], d]);
  }
  S.quad([-GATE, 0, d], [-GATE, 0, -d], [-GATE, SPRING, -d], [-GATE, SPRING, d]).quad([GATE, 0, -d], [GATE, 0, d], [GATE, SPRING, d], [GATE, SPRING, -d]);
  for (const f of [z + 0.02, -z - 0.02]) voussoirs(S, GATE, SPRING, f, 0.2, 0.5, 21);
  for (const c of [-1, 1]) for (let i = 0; i < 7; i++) { const w = i % 2 ? 0.62 : 0.42; dressed(S, 0.3).box(c * (GATE + w / 2), SPRING / 7 * (i + 0.5), z + 0.02, w, SPRING / 7 - 0.015, 0.16, { skip: "z", bevel: 0.025 }); }
  S.use(L.oak, OAK_DARK, { ground: 0, dirt: 0.3 });
  for (let i = -5; i <= 5; i++) { const x = i * 0.46, y = SPRING + Math.sqrt(Math.max(0, GATE * GATE - x * x)); S.box(x, (y + 4.62) / 2, 0, 0.09, Math.max(0.1, y - 4.62), 0.09); S.use(L.metal, IRON, { ground: 0 }).drum(x, 4.42, 0, 0.004, 0.06, 0.2, 4).use(L.oak, OAK_DARK, { ground: 0, dirt: 0.3 }); }
  for (const y of [4.8, 5.2]) S.box(0, y, 0.02, Math.sqrt(GATE * GATE - (y - SPRING) ** 2) * 2, 0.09, 0.07);
  for (const c of [-1, 1]) {
    S.push(c * (GATE - 0.08), 0.03, -z, c > 0 ? HALF_PI + 0.1 : HALF_PI - 0.1);
    for (let i = 0; i < 8; i++) S.use(L.oak, OAK, { ground: 0.6, dirt: 0.25 }).box(0.15 + i * 0.3, 2.0, 0, 0.29, 4 + 0.6 * Math.sin(i / 8 * HALF_PI), 0.09, { bevel: 0.008 });
    S.use(L.metal, IRON, { ground: 0.3, dirt: 0.3 });
    for (const y of [0.7, 2.1, 3.5]) { S.box(1.15, y, 0, 2.3, 0.1, 0.12); if (fine) for (let i = 0; i < 8; i++) for (const f of [-0.07, 0.07]) S.box(0.15 + i * 0.3, y, f, 0.06, 0.06, 0.03); }
    S.pop();
  }
  if (signs) sign(S, signs("SWARAJ KEEP", "carved"), 0, SPRING + GATE + 0.98, z + 0.03, 4.4, 0.3, 0.3);
}

function ivySheet(S, x, z, h, r) {
  for (let i = 0; i < 620 * budget.leaves; i++) {
    const t = r(), y = t * h * (0.75 + 0.25 * Math.sin(x)), w = 2.6 * (1 - t * 0.55);
    S.use(L.leaf, IVY[Math.floor(r() * IVY.length)], { ground: 0, sway: 0.1, seed: Math.floor(r() * 255) }).leaf(x + (r() + r() - 1) * w, y, z + 0.05 + r() * 0.16, r() * 6.28, 0.3 + r() * 0.9, (0.17 + r() * 0.12) / Math.sqrt(budget.leaves));
  }
}

function banner(S, x, y, z, w, h) {
  S.use(L.oak, OAK_DARK, { ground: 0 }).box(x, y + h / 2, z, w + 0.34, 0.07, 0.07);
  const rows = 5;
  for (let j = 0; j < rows; j++) {
    const a = y + h / 2 - h * j / rows, b = a - h / rows, bow = q => Math.sin(q * 2.4) * 0.05;
    S.use(L.canvas, SCARLET, { ground: 0, sway: 0.03 + j * 0.05, seed: 77, dirt: 0.2 });
    const p = [[x - w / 2, b, z + bow(j + 1)], [x + w / 2, b, z + bow(j + 1.4)], [x + w / 2, a, z + bow(j + 0.4)], [x - w / 2, a, z + bow(j)]];
    S.quad(...p).quad(p[1], p[0], p[3], p[2]);
  }
  for (const [k, t] of [[0.5, 0xb8955a], [0.36, SCARLET], [0.2, 0xb8955a]]) S.use(L.canvas, t, { ground: 0 }).box(x, y + 0.15, z + 0.075 - k * 0.02, k, k, 0.05, { rz: Math.PI / 4, skip: "z" });
}

function cloister(S, fine) {
  // Frame: +z points at the curtain wall, the arcade stands at z = -1.93.
  S.use(L.oak, OAK, { ground: 0, dirt: 0.2 });
  for (let i = -12; i <= 12; i += fine ? 1 : 3) S.box(i, 3.86, 0.1, 0.12, 0.16, 4.2, { rx: -0.12 });
  S.box(0, 3.63, -1.93, 24.6, 0.24, 0.3);
  S.use(L.rooftile, 0xf2dccb, { ground: 0, dirt: 0.2 }).quad([12.4, 4.05, -2.45], [-12.4, 4.05, -2.45], [-12.4, 4.85, 2.1], [12.4, 4.85, 2.1]);
  S.use(L.oak, OAK_DARK, { ground: 0 }).quad([-12.4, 4.0, -2.45], [12.4, 4.0, -2.45], [12.4, 4.8, 2.1], [-12.4, 4.8, 2.1]);
  for (const c of [-1, 1]) rubble(S, 0.2, 0).quad([c * 12.4, 3.6, c * 2.1], [c * 12.4, 3.6, -c * 2.1], [c * 12.4, c > 0 ? 4.05 : 4.8, -c * 2.1], [c * 12.4, c > 0 ? 4.8 : 4.05, c * 2.1]);
  const holes = Array.from({ length: 6 }, (_, i) => ({ s: (i - 2.5) * 4, w: 3.44, y0: 2.3, y1: 2.35, rise: 1.12 }));
  for (const f of [0, 1]) { S.push(0, 0, -1.93 + (f ? 0.19 : -0.19), f ? 0 : Math.PI); ashlar(S, 0.2, 0); holed(S, 12.28, 2.35, 3.6, holes, false); if (fine && !f) for (const o of holes) { S.push(o.s, 0, 0); voussoirs(S, 1.72, 2.35, 0.01, 0.06, 0.2, 13, 0.651); S.pop(); } S.pop(); }
  for (let n = -3; n <= 3; n++) {
    dressed(S, 0.4, 0.8).box(n * 4, 0.17, -1.93, 0.62, 0.34, 0.62, { bevel: 0.03, skip: "y" }).box(n * 4, 2.26, -1.93, 0.6, 0.18, 0.6, { bevel: 0.05 });
    dressed(S, 0.2, 0.5).lathe(n * 4, 0.34, -1.93, [[0.27, 0], [0.27, 0.07], [0.22, 0.13], [0.215, 1.0], [0.2, 1.72], [0.24, 1.76], [0.28, 1.84]], fine ? 16 : 7);
  }
}

/** Everything seen from outside. Returns {geometry, lamps} around the tower's centre. */
export function buildKeep(spec, { lod = 0, signs = null } = {}) {
  const fine = lod === 0, S = new Shape(fine ? {} : { bevels: false }), lamps = [], h = spec.h, half = spec.w / 2 + 0.27;
  sides(S, SPAN, k => curtainSide(S, k, fine, fine ? signs : null));
  for (const c of [-1, 1]) {
    for (const z of [-SPAN, SPAN]) tower(S, c * SPAN, z, 0, 2.05, 11.45, { flag: true, fine });
    tower(S, c * 5.25, SPAN, 0, 1.78, 9.3, { flag: false, fine });
    S.push(c * 15.32, 0, 0, c * HALF_PI); cloister(S, fine); S.pop();
    banner(S, c * 5.25, 4.42, 19.95, 1.15, 3.2); banner(S, c * SPAN, 4.42, 20.3, 1.15, 3.2);
    if (fine) for (const [x, y, z] of [[c * 3.35, 3.5, 19.0], [c * 2.6, 3.1, 8.75]]) {
      S.use(L.metal, IRON, { ground: 0 }).rod(x, y, z - 0.35, x, y + 0.05, z, 0.025, 5); lanternHead(S, x, y + 0.2, z, 1.5); lamps.push({ x, y, z, power: 0.9 });
    }
  }
  // Yard.
  S.use(L.flagstone, 0xe6dccb, { ground: 0, dirt: 0.4 });
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { const x = -17.7 + i * 5.9, z = -17.7 + j * 5.9; S.quad([x, 0.03, z + 5.9], [x + 5.9, 0.03, z + 5.9], [x + 5.9, 0.03, z], [x, 0.03, z], null, [0.35, 0.45, 0.3, 0.5]); }
  dressed(S, 0.3, 0);
  for (let i = 0; i < 6; i++) for (const c of [-1, 1]) S.box(c, 0.03, 9.28 + i * 1.92, 1.96, 0.05, 1.88, { skip: "y", bevel: 0.012 });
  // Great tower.
  sides(S, half - 0.27, k => {
    const door = k ? [] : [{ s: 0, w: 2.5, y0: 0, y1: 1.78, rise: 1.25 }], at = [];
    for (const x of [-4.2, 0, 4.2]) for (const y of [1.8, 5.1, 8.1]) if (k || x || y > 4) at.push([x, y]);
    const holes = [...door, ...at.map(([x, y]) => ({ s: x, w: 0.92, y0: y - 0.68, y1: y + 0.68 }))];
    S.push(0, 0, 0.27); ashlar(S, 0.14); holed(S, half, 0, h, holes, fine);
    at.forEach(([x, y], i) => keepWindow(S, x, y, k * 31 + i * 17, fine));
    for (const c of door.length ? [-1, 1] : [0]) { const w = door.length ? half - 1.75 : half * 2, x = c * (1.75 + w / 2); rubble(S, 0.3).quad([x - w / 2, 0, 0.24], [x + w / 2, 0, 0.24], [x + w / 2, 0.86, 0], [x - w / 2, 0.86, 0]); dressed(S, 0.4).box(x, 0.9, 0.03, w, 0.14, 0.12, { skip: "z", bevel: 0.03 }); }
    for (const y of [3.35, 6.6]) dressed(S, 0.45, 0).box(0, y, 0.04, half * 2, 0.14, 0.12, { skip: "z", bevel: 0.03 });
    if (fine) corbels(S, half, h - 0.42, 0, 0.6);
    dressed(S, 0.5, 0).box(0, h - 0.2, 0.12, half * 2 + 0.3, 0.2, 0.34, { bevel: 0.04 });
    S.push(0, h - 0.1, 0.02); battlements(S, half - 0.4, 0, 0.9, 1.7); S.pop();
    if (!k) {
      voussoirs(S, 1.25, 1.78, 0.03, 0.18, 0.34, 15);
      for (const c of [-1, 1]) for (let i = 0; i < 5; i++) { const w = i % 2 ? 0.44 : 0.3; dressed(S, 0.3).box(c * (1.25 + w / 2), 1.78 / 5 * (i + 0.5), 0.03, w, 0.34, 0.16, { skip: "z", bevel: 0.02 }); }
      dressed(S, 0.4).box(0, 0.03, 0.2, 3.4, 0.07, 0.6, { bevel: 0.02, skip: "y" });
      // One oak leaf stands open into the hall.
      S.push(-1.22, 0.05, -0.5, 1.45);
      for (let i = 0; i < 5; i++) S.use(L.oak, OAK, { ground: 0.5, dirt: 0.2 }).box(0.13 + i * 0.25, 1.2 + i * 0.09, 0, 0.24, 2.4 + i * 0.18, 0.08, { bevel: 0.008 });
      S.use(L.metal, IRON, { ground: 0 }).box(0.62, 0.6, 0, 1.2, 0.08, 0.11).box(0.62, 1.9, 0, 1.2, 0.08, 0.11); S.pop();
    }
    S.pop();
  });
  // Lead and slate roof behind the parapet, then the central turret.
  const lo = 7.9, hi = 3.3, y0 = h + 0.25, y1 = h + 3.4;
  S.use(L.slate, 0xf2f2f2, { ground: 0, dirt: 0.2 });
  sides(S, 0, () => S.quad([-lo, y0, lo], [lo, y0, lo], [hi, y1, hi], [-hi, y1, hi]));
  tower(S, 0, 0, h + 2.4, 2.9, 6.6, { flag: true, fine, slits: false });
  for (let i = 0; i < 6; i++) { S.push(0, h + 5.6, 0, i * TAU / 6 + 0.3).push(0, 0, 2.93); keepWindow(S, 0, 0, i * 23, fine, 0.62, 1.2); S.pop().pop(); }
  for (const x of [-8.55, 8.55]) for (const z of [-8.55, 8.55]) tower(S, x, z, 0, 1.36, 11.8, { flag: false, fine });
  return { geometry: S.geometry(), lamps, triangles: S.triangles, height: h + 14 };
}

/** Collision for the curtain wall, towers and cloister piers. */
export function keepColliders(spec, walls) {
  const add = (x, z, w, d, h, bottom = 0) => walls.push({ minX: x - w / 2, maxX: x + w / 2, minZ: spec.z + z - d / 2, maxZ: spec.z + z + d / 2, minY: bottom, maxY: h });
  add(0, -SPAN, 36, THICK, CURTAIN);
  add(0, SPAN, GATE * 2, THICK, CURTAIN, 5.24);
  for (const c of [-1, 1]) {
    add(c * SPAN, 0, THICK, 36, CURTAIN);
    add(c * (SPAN + GATE) / 2, SPAN, SPAN - GATE, THICK, CURTAIN);
    for (const z of [-SPAN, SPAN]) add(c * SPAN, z, 4.1, 4.1, 11.45);
    add(c * 5.25, SPAN, 3.56, 3.56, 9.3);
    for (let n = -3; n <= 3; n++) add(c * 13.39, n * 4, 0.56, 0.56, 3.6);
  }
}

/** Great hall, stair and upper rooms. Pushes its partitions to walls; same plan as ever. */
export function buildKeepRooms(spec, walls) {
  const S = new Shape(), up = KEEP_UPPER, r = rng(0x5ee9), lamps = [];
  const oak = (tint = OAK) => S.use(L.oak, tint, { ground: 0, dirt: 0.08 }), stone = (d = 0.15) => S.use(L.limestone, 0xbcae96, { ground: 0, dirt: d });
  const plaster = (worn = false) => S.use(worn ? L.plasterworn : L.plaster, 0xd3c7b0, { ground: 0, dirt: 0.12 }), cloth = (t = SCARLET) => S.use(L.canvas, t, { ground: 0 }), gilt = () => S.use(L.brass, GILT, { ground: 0 });
  const b = (x, y, z, w, h, d, o) => S.box(x, y, z, w, h, d, o);
  const solid = (x, z, w, d, y0, y1) => walls.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y0, maxY: y1 });
  const section = (x, z, w, d, y0, y1) => { solid(x, z, w, d, y0, y1); plaster(); b(x, (y0 + y1) / 2, z - spec.z, w, y1 - y0, d); oak(); b(x, y0 + 0.14, z - spec.z, w + 0.08, 0.28, d + 0.08); };
  const I = 7.72;
  S.use(L.flagstone, 0xf0e4d2, { ground: 0, dirt: 0.2 }).quad([-I, 0.045, I], [I, 0.045, I], [I, 0.045, -I], [-I, 0.045, -I]);
  plaster(); b(0, 6.64, 0, 15.65, 0.2, 15.65);
  // Inner faces of the outer walls, with deep window embrasures.
  sides(S, I, k => {
    const at = []; for (const x of [-4.2, 0, 4.2]) for (const y of [1.8, 5.1]) if (k !== 0 || x || y > 4) if (k !== 2 || x) at.push([-x, y]);
    S.push(0, 0, 0, Math.PI); plaster(true);
    holed(S, I, 0, 6.6, [...(k ? [] : [{ s: 0, w: 2.5, y0: 0, y1: 1.78, rise: 1.25 }]), ...at.map(([x, y]) => ({ s: x, w: 0.92, y0: y - 0.68, y1: y + 0.68 }))], false);
    for (const [x, y] of at) {
      S.use(L.daylight, 0xffffff, { ground: 0 }).quad([x - 0.46, y - 0.68, -0.2], [x + 0.46, y - 0.68, -0.2], [x + 0.46, y + 0.68, -0.2], [x - 0.46, y + 0.68, -0.2], [[-0.4, -0.7], [0.4, -0.7], [0.4, 0.7], [-0.4, 0.7]]);
      S.use(L.metal, 0x2c2b29, { ground: 0 }); b(x, y, -0.18, 0.045, 1.36, 0.03); b(x, y + 0.24, -0.18, 0.92, 0.035, 0.03); b(x, y - 0.24, -0.18, 0.92, 0.035, 0.03);
      stone(); b(x, y - 0.73, 0.02, 1.2, 0.1, 0.24, { bevel: 0.02 });
    }
    S.pop();
  });
  const rug = (x, y, z, w, d) => { cloth(); b(x, y, z, w, 0.018, d); S.use(L.canvas, 0xb8955a, { ground: 0 }); for (const c of [-1, 1]) { b(x + c * (w / 2 - 0.16), y + 0.004, z, 0.07, 0.018, d - 0.2); b(x, y + 0.004, z + c * (d / 2 - 0.16), w - 0.2, 0.018, 0.07); } };
  rug(0.6, 0.055, -0.6, 5.05, 4.2);
  for (const y of [0, up]) {
    for (const z of [-6.4, -3.6, 0, 3.6, 6.4]) { const cut = !y && z >= -1.1 && z <= 4.85; oak(OAK_DARK); b(cut ? 1.4 : 0, y + 2.99, z, cut ? 12.85 : 15.65, 0.17, 0.2, { bevel: 0.015 }); }
    for (const x of [-6, 6]) for (const z of [-5.8, 5.8]) {
      if (!y && x < 0 && z > 0) continue;
      S.use(L.metal, IRON, { ground: 0 }).rod(x, y + 2.4, z, x, y + 2.95, z, 0.015, 5); lanternHead(S, x, y + 2.22, z, 1.4); S.use(L.glow, 0xffb45a, { ground: 0 }).drum(x, y + 2.12, z, 0.03, 0.02, 0.12, 6);
      lamps.push({ x, y: y + 2.2, z, indoor: true });
    }
  }
  // Hearth.
  solid(0, spec.z - 7.13, 3, 0.94, 0, 2.8);
  S.use(L.ashlar, 0xf0e6d6, { ground: 0, dirt: 0.2 });
  for (const c of [-1, 1]) b(c * 1.23, 0.75, -7.13, 0.54, 1.5, 0.94, { bevel: 0.02 });
  b(0, 2.15, -7.13, 3, 1.3, 0.94, { bevel: 0.02 });
  S.use(L.brick, 0x4a3a32, { ground: 0 }).quad([-0.96, 0, -7.45], [0.96, 0, -7.45], [0.96, 1.5, -7.45], [-0.96, 1.5, -7.45]);
  stone(0.3); b(0, 1.62, -6.62, 3.32, 0.19, 0.4, { bevel: 0.04 }); b(0, 0.07, -6.35, 2.6, 0.1, 0.8, { bevel: 0.02 });
  for (let i = 0; i < 5; i++) { S.use(L.oak, 0x33271d, { ground: 0 }).rod(-0.5 + i * 0.22, 0.2 + (i % 2) * 0.1, -7.25, -0.35 + i * 0.2, 0.22 + (i % 3) * 0.06, -6.85, 0.06, 7); }
  for (let i = 0; i < 9; i++) { const x = (r() - 0.5) * 0.9, h = 0.2 + r() * 0.35; S.use(L.glow, i % 3 ? 0xff7a22 : 0xffb347, { ground: 0, seed: i * 20 }).drum(x, 0.24, -7.05 + (r() - 0.5) * 0.2, 0.07, 0.004, h, 6, { top: false }); }
  lamps.push({ x: 0, y: 0.9, z: -6.2, indoor: true, power: 1.5 });
  for (const x of [-2.45, 2.45]) banner(S, x, 1.85, -7.5, 0.86, 1.5);
  // Library wall upstairs.
  for (const x of [-5.85, -2.5, 2.25, 5.85]) {
    const z = -7.08; oak(OAK_DARK); b(x, up + 1.2, z - 0.1, 2.45, 2.4, 0.05);
    for (let k = 0; k < 6; k++) {
      const y = up + 0.16 + k * 0.43; oak(); b(x, y, z + 0.15, 2.5, 0.05, 0.5, { bevel: 0.006 });
      for (let i = 0, c = -1.12; k < 5 && c < 1.05; i++) { const w = 0.04 + r() * 0.05, h = 0.22 + r() * 0.12; if (r() < 0.93) { S.use(L.paint, [0x5b1f22, 0x24384a, 0x2f4a34, 0x8a6a34, 0x3c2a22, 0xb5a582][Math.floor(r() * 6)], { ground: 0, dirt: 0.2 }); b(x + c + w / 2, y + 0.025 + h / 2, z + 0.22 + r() * 0.03, w, h, 0.24, { skip: "yz" }); } c += w + 0.004; }
    }
    oak(); for (const c of [-1.19, 1.19]) b(x + c, up + 1.2, z + 0.14, 0.095, 2.4, 0.54, { bevel: 0.01 });
  }
  rug(0.2, up + 0.012, 1.15, 2.2, 9.7);
  // Stair.
  const steps = 12, run = KEEP_STAIR.zBottom - KEEP_STAIR.zTop, rise = up / steps, tread = run / steps, wide = KEEP_STAIR.maxX - KEEP_STAIR.minX, sx = (KEEP_STAIR.minX + KEEP_STAIR.maxX) / 2;
  for (let i = 0; i < steps; i++) {
    const z = KEEP_STAIR.zBottom - tread * (i + 0.5) - spec.z;
    S.use(L.ashlar, 0xf0e6d6, { ground: 0, dirt: 0.2 }); b(sx, (i + 1) * rise / 2 - 0.02, z, wide, (i + 1) * rise - 0.04, tread + 0.02);
    stone(0.3); b(sx, (i + 1) * rise - 0.02, z + 0.02, wide + 0.04, 0.05, tread + 0.06, { bevel: 0.014 });
    oak(OAK_DARK); if (i % 2 === 0) b(-5.13, rise * (i + 0.5) + 0.48, z, 0.07, 1.05, 0.07, { bevel: 0.01 });
  }
  // Upper floor slabs around the stairwell.
  const slab = (x0, x1, z0, z1) => { const x = (x0 + x1) / 2, z = (z0 + z1) / 2 - spec.z; S.use(L.boards, 0xffffff, { ground: 0, dirt: 0.1 }); b(x, up - 0.02, z, x1 - x0, 0.04, z1 - z0); plaster(); b(x, up - 0.11, z, x1 - x0, 0.14, z1 - z0); };
  slab(KEEP_LANDING.minX, KEEP_LANDING.maxX, KEEP_LANDING.minZ, KEEP_LANDING.maxZ);
  slab(-5.05, 7.76, -85.76, -70.24); slab(-7.76, -5.05, -85.76, -81.35); slab(-7.76, -5.05, -73.15, -70.24);
  oak(OAK_DARK); b(-5.13, up / 2 + 1, -76.1 - spec.z, 0.1, 0.1, Math.hypot(run, up), { rx: Math.atan2(up, run), bevel: 0.02 });
  solid(-5.13, -76.1, 0.13, 5.76, 0, up + 1.05);
  solid(sx, KEEP_STAIR.zTop, wide, 0.14, 0, up - 0.24);
  b(-6.15, up + 0.88, 4.88, 2.28, 0.1, 0.12, { bevel: 0.02 });
  for (const x of [-7.2, -6.65, -6.15, -5.6, -5.1]) b(x, up + 0.45, 4.88, 0.08, 0.9, 0.08, { bevel: 0.01 });
  solid(-6.15, -73.12, 2.2, 0.16, up, up + 1.12);
  // Partitions and their door frames.
  section(3.55, -82.96, 0.22, 5.52, 0, 3.07); section(3.55, -78.35, 0.22, 0.4, 0, 3.07); section(5.6, -78.15, 4.25, 0.22, 0, 3.07);
  section(-3.15, -82.55, 9.1, 0.22, up, 6.6); section(5.39, -82.55, 4.65, 0.22, up, 6.6);
  oak(); for (const z of [-80.02, -78.48]) b(3.55, 1.35, z - spec.z, 0.26, 2.7, 0.14, { bevel: 0.012 }); b(3.55, 2.7, -79.25 - spec.z, 0.26, 0.16, 1.7, { bevel: 0.012 });
  plaster(); b(3.55, 2.93, -79.25 - spec.z, 0.2, 0.3, 1.5);
  oak(); for (const x of [1.48, 3.02]) b(x, up + 1.25, -82.55 - spec.z, 0.14, 2.5, 0.26, { bevel: 0.012 }); b(2.25, up + 2.5, -82.55 - spec.z, 1.7, 0.16, 0.26, { bevel: 0.012 });
  plaster(); b(2.25, up + 2.97, -82.55 - spec.z, 1.5, 0.78, 0.2);
  return { geometry: S.geometry(), lamps, triangles: S.triangles };
}
