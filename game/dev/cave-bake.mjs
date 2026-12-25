// Bakes the caverns: meshes the distance field once, traces how daylight, lamps
// and crystals bounce around it, places every formation, and packs the lot into
// assets/depths/cave.bin. Run: node game/dev/cave-bake.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import * as C from "../js/engine/caves-map.js";
import { SEA_Y, heightAt, rng, clamp, smooth, lerp } from "../js/engine/world-map.js";

const { CAVE_BOX: B, caveField, caveSdf, noise3 } = C, t0 = performance.now(), log = (...a) => console.log(((performance.now() - t0) / 1000).toFixed(1) + "s", ...a);
const rand = rng(77123), mineAt = (x, z) => Math.hypot(x, z + 157), seaAt = (x, z) => Math.hypot(x, z + 308);

// ---- Field samples ----
function sample(h) {
  const nx = Math.ceil((B.x1 - B.x0) / h) + 1, ny = Math.ceil((B.y1 - B.y0) / h) + 1, nz = Math.ceil((B.z1 - B.z0) / h) + 1, v = new Float32Array(nx * ny * nz);
  // Empty rock is most of the box: probe coarsely, then fill in only where something is near.
  const S = 4, near = (x, y, z) => caveField(x, y, z);
  for (let k = 0; k < nz; k += S) for (let j = 0; j < ny; j += S) for (let i = 0; i < nx; i += S) {
    const c = near(B.x0 + (i + S / 2) * h, B.y0 + (j + S / 2) * h, B.z0 + (k + S / 2) * h), skip = c > S * h * 1.3 || c < -S * h * 1.6;
    for (let c3 = k; c3 < Math.min(nz, k + S); c3++) for (let b = j; b < Math.min(ny, j + S); b++) for (let a = i; a < Math.min(nx, i + S); a++)
      v[(c3 * ny + b) * nx + a] = skip ? c : near(B.x0 + a * h, B.y0 + b * h, B.z0 + c3 * h);
  }
  return { h, nx, ny, nz, v };
}
const grad = (x, y, z, e = 0.14) => {
  const g = [caveField(x + e, y, z) - caveField(x - e, y, z), caveField(x, y + e, z) - caveField(x, y - e, z), caveField(x, y, z + e) - caveField(x, y, z - e)], l = Math.hypot(...g) || 1;
  return [-g[0] / l, -g[1] / l, -g[2] / l, l / (2 * e)];
};
// Surfaces of the hillside itself belong to the terrain, except inside the cut-out.
function unwanted(x, y, z) {
  const m = mineAt(x, z), s = seaAt(x, z);
  if (m < 9.5) return m > 7 && caveSdf(x, y, z) > 0.7;
  if (s < 17) return s > 14.6 ? caveSdf(x, y, z) > 0.7 : s > 10.5 && Math.abs(y - heightAt(x, z)) < 0.8 && caveSdf(x, y, z) > 0.7;
  return false;
}

// ---- Surface nets ----
function mesh(g) {
  const { h, nx, ny, nz, v } = g, id = new Int32Array(nx * ny * nz).fill(-1), pos = [], quads = [];
  const at = (i, j, k) => v[(k * ny + j) * nx + i];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0, sx = 0, sy = 0, sz = 0, n = 0;
    const c = [at(i, j, k), at(i + 1, j, k), at(i, j + 1, k), at(i + 1, j + 1, k), at(i, j, k + 1), at(i + 1, j, k + 1), at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1)];
    for (let q = 0; q < 8; q++) if (c[q] < 0) mask |= 1 << q;
    if (!mask || mask === 255) continue;
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) {
      if ((c[a] < 0) === (c[b] < 0)) continue;
      const t = c[a] / (c[a] - c[b]); n++;
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
    }
    let p = [B.x0 + (i + sx / n) * h, B.y0 + (j + sy / n) * h, B.z0 + (k + sz / n) * h];
    for (let q = 0; q < 2; q++) { const d = caveField(...p), [a, b, c2, s] = grad(...p), m = clamp(d / Math.max(s, 0.5), -h * 0.3, h * 0.3); p = [p[0] + a * m, p[1] + b * m, p[2] + c2 * m]; }
    id[(k * ny + j) * nx + i] = pos.length; pos.push(p);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = at(i, j, k) < 0, I = (x, y, z) => id[(z * ny + y) * nx + x];
    for (const [b, q] of [[at(i + 1, j, k) < 0, [I(i, j - 1, k - 1), I(i, j, k - 1), I(i, j, k), I(i, j - 1, k)]], [at(i, j + 1, k) < 0, [I(i - 1, j, k - 1), I(i - 1, j, k), I(i, j, k), I(i, j, k - 1)]], [at(i, j, k + 1) < 0, [I(i - 1, j - 1, k), I(i, j - 1, k), I(i, j, k), I(i - 1, j, k)]]]) {
      if (a === b || q.includes(-1)) continue;
      // Face the open side.
      quads.push(a ? [q[3], q[2], q[1], q[0]] : q);
    }
  }
  const keep = quads.filter(q => !q.every(i => unwanted(...pos[i])) && q.filter(i => unwanted(...pos[i])).length < 2);
  const map = new Int32Array(pos.length).fill(-1), out = [];
  for (const q of keep) for (let i = 0; i < 4; i++) { if (map[q[i]] < 0) { map[q[i]] = out.length; out.push(pos[q[i]]); } q[i] = map[q[i]]; }
  for (let i = 0; i < id.length; i++) if (id[i] >= 0) id[i] = map[id[i]];
  return { pos: out, quads: keep, id };
}

const fine = sample(0.72); log("field", fine.nx, fine.ny, fine.nz);
const hi = mesh(fine); log("fine mesh", hi.pos.length, "verts", hi.quads.length * 2, "tris");
const lowGrid = sample(1.35), lo = mesh(lowGrid); log("coarse mesh", lo.pos.length, "verts", lo.quads.length * 2, "tris");

// ---- Tracing against the sampled field ----
function dist(x, y, z) {
  const { h, nx, ny, nz, v } = fine, u = (x - B.x0) / h, w = (y - B.y0) / h, q = (z - B.z0) / h, i = u | 0, j = w | 0, k = q | 0;
  if (u < 0 || w < 0 || q < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return 1;
  const a = u - i, b = w - j, c = q - k, o = (k * ny + j) * nx + i, p = o + nx, r = o + nx * ny, s = r + nx;
  const e = (v[o] * (1 - a) + v[o + 1] * a) * (1 - b) + (v[p] * (1 - a) + v[p + 1] * a) * b, f = (v[r] * (1 - a) + v[r + 1] * a) * (1 - b) + (v[s] * (1 - a) + v[s + 1] * a) * b;
  return e * (1 - c) + f * c;
}
const outsideY = (x, z) => { const m = mineAt(x, z), s = seaAt(x, z); return m < 9 || s < 16 ? heightAt(x, z) : Infinity; };
/** Returns -1 for sky, a vertex index for rock, -2 when lost. `far` limits the ray. */
const HIT = { t: 0, sky: 0 };
function trace(m, x, y, z, dx, dy, dz, far = 90) {
  let t = 0.25;
  for (let i = 0; i < 70 && t < far; i++) {
    const px = x + dx * t, py = y + dy * t, pz = z + dz * t;
    if (py > 31.6 && Math.hypot(px + 10.4, pz + 225.6) < 6) { HIT.t = t; HIT.sky = 5.5; return -1; }
    if (pz > -152 || (pz > -157 && py > outsideY(px, pz))) { HIT.t = t; HIT.sky = 1.5; return -1; }
    if (pz < -316.5 || (pz < -299 && py > outsideY(px, pz) + 0.4)) { HIT.t = t; HIT.sky = dy > -0.1 ? 1.0 : 0.35; return -1; }
    const d = dist(px, py, pz);
    if (d > -0.02) {
      HIT.t = t;
      const { h, nx, ny, nz } = fine, i0 = ((px - B.x0) / h) | 0, j0 = ((py - B.y0) / h) | 0, k0 = ((pz - B.z0) / h) | 0;
      for (let r = 0; r < 3; r++) for (let c = -r; c <= r; c++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        const e = i0 + a, f = j0 + b, g = k0 + c;
        if (e < 0 || f < 0 || g < 0 || e >= nx || f >= ny || g >= nz) continue;
        const v = m.id[(g * ny + f) * nx + e]; if (v >= 0) return v;
      }
      return -2;
    }
    t += Math.max(-d * 0.9, 0.12);
  }
  HIT.t = Math.min(t, far);
  return -3;
}
const P = hi.pos, V = P.length, nor = P.map(p => grad(...p, 0.3));

// ---- Where everything stands ----
function ground(x, z, y) { const c = C.caveAt(x, y, z); return c ? c.floor : null; }
const props = { frame: [], lamp: [], crystal: [], waker: [], shroom: [], thread: [], down: [], up: [], rock: [], fern: [], rail: [] };
{ // Timber sets along the gallery, a lantern on every second one, rails between.
  const line = C.GALLERY.slice(0, 6), pts = []; let run = 0, next = 0.6, n = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], l = Math.hypot(b[0] - a[0], b[2] - a[2]), yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
    for (; next < run + l; next += 3.6) {
      const t = (next - run) / l, x = lerp(a[0], b[0], t), z = lerp(a[2], b[2], t), y = ground(x, z, lerp(a[1], b[1], t) - 1.4); if (y === null) continue;
      const roof = C.caveAt(x, y, z).ceiling; let left = 0, right = 0; const sx = Math.cos(yaw), sz = -Math.sin(yaw);
      while (left < 3.4 && caveField(x - sx * left, y + 1.2, z - sz * left) < 0) left += 0.05;
      while (right < 3.4 && caveField(x + sx * right, y + 1.2, z + sz * right) < 0) right += 0.05;
      const w = clamp(Math.min(left, right) - 0.05, 1.5, 2.3), top = clamp(roof - y - 0.12, 2.6, 3.3);
      props.frame.push([x, y, z, w, top, 0, 1, yaw]);
      if (n % 2 === 0) props.lamp.push([x + sx * (w - 0.55), y + top - 0.75, z + sz * (w - 0.55), 0, 1, 0, 1, yaw]);
      n++;
    }
    run += l;
  }
  for (let d = 0; d < run; d += 1) { let q = 0; for (let i = 0; i < line.length - 1; i++) { const a = line[i], b = line[i + 1], l = Math.hypot(b[0] - a[0], b[2] - a[2]); if (d <= q + l) { const t = (d - q) / l, x = lerp(a[0], b[0], t), z = lerp(a[2], b[2], t); props.rail.push([x, ground(x, z, lerp(a[1], b[1], t) - 1.4) ?? a[1] - 2, z, 0, 1, 0, 1, Math.atan2(b[0] - a[0], b[2] - a[2])]); break; } q += l; } }
}
// Lanterns left standing on the way down and at the landings.
for (const [x, z, y] of [[6.8, -203.2, 7], [15.8, -207, 5], [26, -212.4, 1.5], [21.5, -214, 1], [33, -222.8, 1], [-33.6, -214, 0], [-20.5, -207, 0.5]]) { const f = ground(x, z, y); if (f !== null) props.lamp.push([x, f + 0.02, z, 0, 0, 0, 1, rand() * 6]); }
const inBox = (p, e, k = 1.25) => ((p[0] - e.x) / e.rx) ** 2 + ((p[1] - e.y) / e.ry) ** 2 + ((p[2] - e.z) / e.rz) ** 2 < k;
function scatter(list, count, gap, accept, build) {
  let made = 0;
  for (let tries = 0; tries < count * 400 && made < count; tries++) {
    const i = Math.floor(rand() * V), p = P[i], n = nor[i];
    if (!accept(p, n, i) || list.some(q => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < gap)) continue;
    list.push(build(p, n, i)); made++;
  }
  return made;
}
const put = (p, n, s) => [p[0], p[1], p[2], n[0], n[1], n[2], s, rand()];
const inGrotto = p => p[0] < -46 && inBox(p, C.GROTTO), inHall = p => p[0] > 35 && inBox(p, C.HALL), inCavern = p => p[0] > -42 && p[0] < 28 && inBox(p, C.CAVERN);
scatter(props.crystal, 13, 4.2, p => inGrotto(p) && p[1] > -5 && p[1] < 6, (p, n) => put(p, n, 1.1 + rand() ** 1.5 * 1.3));
{ // Smaller growth gathers around each great cluster, as it does in a geode.
  const hearts = props.crystal.slice(); scatter(props.crystal, 40, 0.65, p => inGrotto(p) && hearts.some(h => { const d = Math.hypot(h[0] - p[0], h[1] - p[1], h[2] - p[2]); return d > 0.7 && d < 2.6; }), (p, n) => put(p, n, 0.35 + rand() * 0.6));
}
scatter(props.crystal, 60, 5, p => p[0] < -20 && p[0] > -46 && p[1] < 5 && (inCavern(p) || p[0] < -40), (p, n) => put(p, n, 0.4 + rand() * 0.4));
scatter(props.waker, 46, 5, p => inCavern(p) && p[1] > -9 && p[1] < 21, (p, n) => put(p, n, 0.8 + rand() ** 2 * 1.6));
scatter(props.shroom, 64, 1.2, (p, n) => inHall(p) && n[1] > 0.45 && p[1] > -1.6 && p[1] < 5, (p, n) => put(p, n, 0.5 + rand() ** 2 * 1.5));
scatter(props.shroom, 16, 2, (p, n) => p[0] > 20 && p[0] < 36 && n[1] > 0.5 && p[1] > -1.8 && p[1] < 4, (p, n) => put(p, n, 0.35 + rand() * 0.4));
scatter(props.thread, 420, 0.55, (p, n) => inHall(p) && n[1] < -0.35 && p[1] > 4.5, (p, n) => put(p, n, 0.35 + rand() * 1.1));
const dry = p => p[2] < -170 && p[2] > -262;
scatter(props.down, 260, 1.5, (p, n) => dry(p) && n[1] < -0.62 && p[1] > 2.5 && !(p[1] > 21 && Math.hypot(p[0] + 13, p[2] + 229) < 7) && noise3(p[0] * 0.13, 2, p[2] * 0.13) > -0.25, (p, n) => put(p, n, 0.5 + rand() ** 2.2 * 2.6));
scatter(props.up, 120, 1.6, (p, n) => dry(p) && n[1] > 0.8 && p[1] > -9 && !C.RAMP.some(r => Math.hypot(r[0] - p[0], r[1] - p[2]) < r[3] + 1.6) && Math.hypot(p[0] - C.ISLET.x, p[2] - C.ISLET.z) > 7 && Math.abs(p[2] + 221) + Math.abs(p[0] - 34) > 7 && noise3(p[0] * 0.13, 2, p[2] * 0.13) > -0.15, (p, n) => put(p, n, 0.35 + rand() ** 2 * 1.3));
scatter(props.rock, 230, 0.9, (p, n) => n[1] > 0.72 && p[2] < -152.5 && p[2] > -318 && !(p[2] > -200 && Math.abs(n[0]) < 0.12 && rand() < 0.8), (p, n) => put(p, n, 0.18 + rand() ** 3 * 1.1));
scatter(props.fern, 90, 0.55, (p, n) => n[1] > 0.6 && p[1] > SEA_Y + 0.35 && Math.hypot(p[0] - C.ISLET.x, p[2] - C.ISLET.z) < 7.6, (p, n) => put(p, n, 0.45 + rand() * 0.6));
scatter(props.fern, 26, 0.7, (p, n) => p[2] > -160 && p[2] < -152 && n[1] > 0.2 && n[1] < 0.9 && p[1] > 14.6, (p, n) => put(p, n, 0.35 + rand() * 0.45));
log("props", Object.entries(props).map(([k, v]) => `${k}:${v.length}`).join(" "));

// ---- Light ----
// Channels: 0 day, 1 lamps, 2 crystals and fungi, 3 the crystals that wake.
const CH = 4, direct = new Float32Array(V * CH), lamps = [];
for (const p of props.lamp) lamps.push([p[0], p[1] - (p[4] ? 0.15 : -0.35), p[2], 1, 5.2]);
for (const p of props.crystal) lamps.push([p[0] + p[3] * 0.7 * p[6], p[1] + p[4] * 0.7 * p[6], p[2] + p[5] * 0.7 * p[6], 2, 1.9 * p[6]]);
for (const p of props.shroom) lamps.push([p[0] + p[3] * 0.35, p[1] + 0.45 * p[6], p[2] + p[5] * 0.35, 2, 0.5 * p[6]]);
for (let i = 0; i < props.thread.length; i += 7) { const p = props.thread[i]; lamps.push([p[0], p[1] - 0.6, p[2], 2, 0.9]); }
for (const p of props.waker) lamps.push([p[0] + p[3] * 0.8 * p[6], p[1] + p[4] * 0.8 * p[6], p[2] + p[5] * 0.8 * p[6], 3, 7 * p[6]]);
function lampLight(x, y, z, n, out, o) {
  for (const [lx, ly, lz, ch, power] of lamps) {
    let dx = lx - x, dy = ly - y, dz = lz - z; const l = Math.hypot(dx, dy, dz); if (l > 34) continue;
    dx /= l; dy /= l; dz /= l; const c = n ? n[0] * dx + n[1] * dy + n[2] * dz : 0.5; if (c <= 0) continue;
    const e = power * c / (l * l + 0.35); if (e < 0.0006) continue;
    trace(hi, x + (n ? n[0] * 0.12 : 0), y + (n ? n[1] * 0.12 : 0), z + (n ? n[2] * 0.12 : 0), dx, dy, dz, Math.max(0.3, l - 0.45));
    if (HIT.t >= l - 0.5) out[o + ch] += e;
  }
}
for (let i = 0; i < V; i++) lampLight(...P[i], nor[i], direct, i * CH);
log("direct");
const RAYS = 128, golden = Math.PI * (3 - Math.sqrt(5)), hits = new Int32Array(V * RAYS), skyIn = new Float32Array(V), ao = new Float32Array(V);
for (let i = 0; i < V; i++) {
  const n = nor[i], [x, y, z] = P[i], up = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], spin = rand() * 6.283;
  let tx = up[1] * n[2] - up[2] * n[1], ty = up[2] * n[0] - up[0] * n[2], tz = up[0] * n[1] - up[1] * n[0]; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l;
  const bx = n[1] * tz - n[2] * ty, by = n[2] * tx - n[0] * tz, bz = n[0] * ty - n[1] * tx; let s = 0, o = 0;
  for (let r = 0; r < RAYS; r++) {
    const u = (r + 0.5) / RAYS, q = Math.sqrt(u), c = Math.sqrt(1 - u), a = r * golden + spin, ca = Math.cos(a) * q, sa = Math.sin(a) * q;
    const v = trace(hi, x + n[0] * 0.15, y + n[1] * 0.15, z + n[2] * 0.15, tx * ca + bx * sa + n[0] * c, ty * ca + by * sa + n[1] * c, tz * ca + bz * sa + n[2] * c);
    hits[i * RAYS + r] = v; if (v === -1) s += HIT.sky; o += Math.min(1, HIT.t / 3.2);
  }
  skyIn[i] = s / RAYS; ao[i] = o / RAYS;
}
log("rays");
const total = new Float32Array(V * CH); let bounce = new Float32Array(V * CH);
for (let i = 0; i < V; i++) { direct[i * CH] = skyIn[i]; for (let c = 0; c < CH; c++) total[i * CH + c] = bounce[i * CH + c] = direct[i * CH + c]; }
for (let pass = 0; pass < 5; pass++) {
  const next = new Float32Array(V * CH);
  for (let i = 0; i < V; i++) for (let r = 0; r < RAYS; r++) { const v = hits[i * RAYS + r]; if (v < 0) continue; for (let c = 0; c < CH; c++) next[i * CH + c] += bounce[v * CH + c]; }
  for (let i = 0; i < V * CH; i++) { next[i] *= 0.46 / RAYS; total[i] += next[i]; }
  bounce = next;
}
// One soft pass hides ray noise without washing out contact shadows.
const ring = Array.from({ length: V }, () => new Set()); for (const q of hi.quads) for (let i = 0; i < 4; i++) { ring[q[i]].add(q[(i + 1) % 4]); ring[q[i]].add(q[(i + 3) % 4]); }
for (let pass = 0; pass < 2; pass++) { const c = total.slice(), a = ao.slice(); for (let i = 0; i < V; i++) { const n = ring[i].size; if (!n) continue; for (let k = 0; k < CH; k++) { let s = 0; for (const j of ring[i]) s += c[j * CH + k]; total[i * CH + k] = c[i * CH + k] * 0.45 + s / n * 0.55; } let s = 0; for (const j of ring[i]) s += a[j]; ao[i] = a[i] * 0.5 + s / n * 0.5; } }
log("bounces");
const RANGE = [6, 8, 5, 8], enc = (v, c) => Math.round(255 * Math.sqrt(clamp(v / RANGE[c], 0, 1)));
{ const s = [0, 0, 0, 0]; for (let i = 0; i < V; i++) for (let c = 0; c < 4; c++) s[c] = Math.max(s[c], total[i * CH + c]); log("peaks", s.map(v => v.toFixed(2)).join(" ")); }

// ---- Pack ----
const grid = new Map(), cell = p => `${Math.floor(p[0] / 3)},${Math.floor(p[1] / 3)},${Math.floor(p[2] / 3)}`;
P.forEach((p, i) => { const k = cell(p); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
function nearLight(p, n = null) {
  const w = [0, 0, 0, 0, 0]; let sum = 0; const [cx, cy, cz] = [0, 1, 2].map(i => Math.floor(p[i] / 3));
  for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const i of grid.get(`${cx + a},${cy + b},${cz + c}`) || []) {
    const q = P[i], d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), k = Math.max(0, n ? nor[i][0] * n[0] + nor[i][1] * n[1] + nor[i][2] * n[2] : 1) / (0.05 + d ** 3);
    sum += k; w[0] += ao[i] * k; for (let e = 0; e < 4; e++) w[e + 1] += total[i * CH + e] * k;
  }
  return sum ? w.map(v => v / sum) : [1, 0, 0, 0, 0];
}
const blobs = [], header = { box: B, range: RANGE, meshes: [], props: {} }; let offset = 0;
/** Per-channel differences: the same bytes, packed to half the size by gzip. */
function delta(array, stride) { const out = new array.constructor(array.length), n = array.length / stride; for (let c = 0; c < stride; c++) for (let i = 0, last = 0; i < n; i++) { const v = array[i * stride + c]; out[c * n + i] = v - last; last = v; } return out; }
const add = array => { const at = offset, bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength); blobs.push(bytes); offset += bytes.length; const pad = (4 - offset % 4) % 4; if (pad) { blobs.push(Buffer.alloc(pad)); offset += pad; } return at; };
const SX = 65535 / (B.x1 - B.x0), SY = 65535 / (B.y1 - B.y0), SZ = 65535 / (B.z1 - B.z0);
function pack(m, name) {
  const rooms = new Map();
  for (const q of m.quads) {
    const c = [0, 1, 2].map(k => (m.pos[q[0]][k] + m.pos[q[1]][k] + m.pos[q[2]][k] + m.pos[q[3]][k]) / 4); let r = C.roomAt(...c);
    // The cavern is split into quarters so only what the camera faces is drawn.
    if (r === "cavern") r += c[0] < C.CAVERN.x ? (c[2] < C.CAVERN.z ? "-nw" : "-sw") : (c[2] < C.CAVERN.z ? "-ne" : "-se");
    if (!rooms.has(r)) rooms.set(r, []); rooms.get(r).push(q);
  }
  for (const [room, quads] of rooms) {
    const map = new Map(), order = []; const idx = [];
    // Vertices are numbered in the order they are used: better for the GPU cache and for gzip.
    const use = i => { if (!map.has(i)) { map.set(i, order.length); order.push(i); } return map.get(i); };
    for (const q of quads) {
      const [a, b, c, d] = q, L = (i, j) => Math.hypot(...[0, 1, 2].map(k => m.pos[i][k] - m.pos[j][k]));
      if (L(a, c) < L(b, d)) idx.push(use(a), use(b), use(c), use(a), use(c), use(d)); else idx.push(use(a), use(b), use(d), use(b), use(c), use(d));
    }
    const n = order.length, pos = new Uint16Array(n * 4), normal = new Int8Array(n * 4), light = new Uint8Array(n * 4);
    order.forEach((i, o) => {
      const p = m.pos[i], g = m === hi ? nor[i] : grad(...p, 0.45), e = m === hi ? [ao[i], ...[0, 1, 2, 3].map(c => total[i * CH + c])] : nearLight(p, g);
      const moss = Math.max(smooth(9.5, 3, Math.hypot(p[0] - C.ISLET.x, p[2] - C.ISLET.z)) * smooth(SEA_Y, SEA_Y + 0.7, p[1]) * smooth(12, 5, p[1]), smooth(-161, -156, p[2]) * smooth(-0.1, 0.35, noise3(p[0] * 0.45, p[1] * 0.4, p[2] * 0.45)) * 0.7) * smooth(0.05, 0.7, g[1] + noise3(p[0] * 0.7, p[1] * 0.7, p[2] * 0.7) * 0.4);
      pos.set([Math.round((p[0] - B.x0) * SX), Math.round((p[1] - B.y0) * SY), Math.round((p[2] - B.z0) * SZ), Math.round(65535 * Math.sqrt(clamp(e[4] / RANGE[3], 0, 1)))], o * 4);
      normal.set([Math.round(g[0] * 127), Math.round(g[1] * 127), Math.round(g[2] * 127), Math.round(127 * clamp(moss, 0, 1))], o * 4);
      light.set([Math.round(255 * clamp(e[0], 0, 1)), enc(e[1], 0), enc(e[2], 1), enc(e[3], 2)], o * 4);
    });
    if (n > 65535) throw new Error(`${room} has too many vertices`);
    const box = [0, 1, 2].map(k => [Math.min(...order.map(i => m.pos[i][k])), Math.max(...order.map(i => m.pos[i][k]))]);
    header.meshes.push({ lod: name, room, verts: n, count: idx.length, box, pos: add(delta(pos, 4)), normal: add(delta(normal, 4)), light: add(delta(light, 4)), index: add(delta(new Uint16Array(idx), 3)) });
  }
}
pack(hi, "hi"); pack(lo, "lo");
for (const [name, list] of Object.entries(props)) {
  const out = new Float32Array(list.length * 13);
  list.forEach((p, i) => { const up = name === "down" ? [p[3], p[4], p[5]] : null, at = name === "lamp" || name === "frame" ? [p[0], p[1] + (name === "frame" ? 1.5 : 0), p[2]] : [p[0], p[1], p[2]]; out.set([...p.slice(0, 8), ...nearLight(at, up)], i * 13); });
  header.props[name] = { count: list.length, at: add(out) };
}
{ // The lake: a flat sheet wherever still water meets open cave, with its depth and light.
  const S = 1.5, x0 = B.x0, z0 = -293, nx = Math.ceil((B.x1 - x0) / S), nz = Math.ceil((-196 - z0) / S), id = new Map(), data = [], idx = [];
  const wet = (i, j) => dist(x0 + i * S, SEA_Y - 0.1, z0 + j * S) < 0;
  const vert = (i, j) => {
    const k = j * 1000 + i; if (id.has(k)) return id.get(k);
    const x = x0 + i * S, z = z0 + j * S; let y = SEA_Y - 0.1; while (dist(x, y, z) < 0 && y > -19) y -= 0.15;
    const l = nearLight([x, SEA_Y, z]); data.push(x, z, Math.max(0, SEA_Y - y), l[1], l[2], l[3], l[4], Math.min(1, -dist(x, SEA_Y, z) / 3)); id.set(k, data.length / 8 - 1); return id.get(k);
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (wet(i, j) || wet(i + 1, j) || wet(i, j + 1) || wet(i + 1, j + 1)) { const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1); idx.push(a, c, b, b, c, d); }
  header.lake = { verts: data.length / 8, count: idx.length, data: add(new Float32Array(data)), index: add(new Uint16Array(idx)) };
  // The waterfall leaves the north-east wall.
  let t = 0; const dx = 0.76, dz = -0.65, y = 11.5; while (dist(C.CAVERN.x + dx * t, y, C.CAVERN.z + dz * t) < 0) t += 0.1;
  const x = C.CAVERN.x + dx * t, z = C.CAVERN.z + dz * t; header.fall = { x, y, z, dx: -dx, dz: -dz, light: nearLight([x - dx * 2, 4, z - dz * 2]) };
}
// Light in the open, for people, fish and mist: a coarse grid of all-round irradiance.
{
  const S = 4, nx = Math.ceil((B.x1 - B.x0) / S), ny = Math.ceil((B.y1 - B.y0) / S), nz = Math.ceil((B.z1 - B.z0) / S), out = new Uint8Array(nx * ny * nz * 4), acc = new Float32Array(4), seen = new Uint8Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let x = B.x0 + (i + 0.5) * S, y = B.y0 + (j + 0.5) * S, z = B.z0 + (k + 0.5) * S, best = 0, d0 = dist(x, y, z);
    if (d0 > -0.3) for (let q = 0; q < 24; q++) { const a = x + (rand() - 0.5) * S, b = y + (rand() - 0.5) * S, c = z + (rand() - 0.5) * S, d = dist(a, b, c); if (d < best) { best = d; [x, y, z] = [a, b, c]; } }
    if (dist(x, y, z) > -0.3) continue;
    const cell2 = (k * ny + j) * nx + i; acc.fill(0); seen[cell2] = 1;
    lampLight(x, y, z, null, acc, 0);
    for (let r = 0; r < 96; r++) { const u = 1 - 2 * (r + 0.5) / 96, q = Math.sqrt(1 - u * u), a = r * golden, v = trace(hi, x, y, z, Math.cos(a) * q, u, Math.sin(a) * q); if (v === -1) acc[0] += HIT.sky / 96; else if (v >= 0) for (let c = 0; c < 4; c++) acc[c] += total[v * CH + c] * 0.46 / 96; }
    for (let c = 0; c < 4; c++) out[cell2 * 4 + c] = enc(acc[c], c);
  }
  // Cells inside the rock borrow from open neighbours so blending never picks up black.
  for (let pass = 0; pass < 3; pass++) { const done = seen.slice(); for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const o = (k * ny + j) * nx + i; if (done[o]) continue; let n = 0; const s = [0, 0, 0, 0]; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const e = i + a, f = j + b, g = k + c; if (e < 0 || f < 0 || g < 0 || e >= nx || f >= ny || g >= nz) continue; const q = (g * ny + f) * nx + e; if (!done[q]) continue; n++; for (let h = 0; h < 4; h++) s[h] += out[q * 4 + h]; } if (n) { seen[o] = 1; for (let h = 0; h < 4; h++) out[o * 4 + h] = s[h] / n; } } }
  header.probes = { size: S, nx, ny, nz, at: add(out) };
}
const json = Buffer.from(JSON.stringify(header)), lead = Buffer.alloc(4); lead.writeUInt32LE(json.length + (4 - json.length % 4) % 4);
const body = Buffer.concat([lead, json, Buffer.alloc((4 - json.length % 4) % 4, 32), ...blobs]), zipped = gzipSync(body, { level: 9 });
const dir = new URL("../assets/depths/", import.meta.url); mkdirSync(dir, { recursive: true });
writeFileSync(new URL("cave.bin", dir), zipped);
log("wrote", (body.length / 1024).toFixed(0), "KB raw,", (zipped.length / 1024).toFixed(0), "KB packed", header.meshes.map(m => `${m.lod}:${m.room}:${m.count / 3}`).join(" "));
