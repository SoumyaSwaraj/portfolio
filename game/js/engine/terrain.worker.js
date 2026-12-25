// Ground jobs that must stay off the main thread: chunk sampling, shore maps
// and texture decoding. The same functions are exported so terrain.js can run
// them in slices on the main thread where module workers are unavailable.
import {
  heightAt, roadAt, islandInCell, biomeAt, BIOMES, SEA_Y, RUNWAY, CELL, clamp, smooth, lerp, hash32,
} from "./world-map.js";

export const QUADS = 32;            // height cells along a chunk edge
export const HGRID = QUADS + 1;     // height samples along an edge
export const SGRID = QUADS * 2 + 1; // surface texels along an edge, on vertices and edge midpoints
export const SHORE = 256;           // samples along a shore map edge
export const APRON = { x0: 199, x1: RUNWAY.x - RUNWAY.half + 0.5, z0: 14, z1: 35 };

// name, metres per tile, roughness at depth and at the top of the relief, relief in metres
export const LAYERS = [
  ["sand", 2, 0.94, 0.88, 0.012], ["grass", 2, 1, 0.82, 0.05], ["meadow", 2.4, 1, 0.84, 0.05],
  ["forest", 2.2, 1, 0.86, 0.035], ["dirt", 2.4, 0.98, 0.86, 0.03], ["rock", 4.4, 0.95, 0.74, 0.12],
  ["gravel", 1.15, 1, 0.72, 0.035], ["snow", 3, 0.75, 0.55, 0.03], ["ash", 2, 1, 0.8, 0.035],
  ["asphalt", 1.6, 0.98, 0.8, 0.006], ["concrete", 3, 0.95, 0.82, 0.003], ["wood", 1.6, 0.96, 0.78, 0.006],
];

// ---- Chunks ---------------------------------------------------------------
const PAD = 4, EXT = SGRID + PAD * 2;
const ext = new Float32Array(EXT * EXT);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

// The mesh dips under every paved surface so the paving never fights it for depth.
function carve(x, z, step) {
  const slack = Math.min(0.6, 1.1 - step * 0.35);
  if (Math.abs(x) > 252 || Math.abs(z) > 252) return 0;
  let inside = Math.min(RUNWAY.half - Math.abs(x - RUNWAY.x), RUNWAY.length / 2 - Math.abs(z - RUNWAY.z));
  inside = Math.max(inside, Math.min(x - APRON.x0, APRON.x1 + 2 - x, z - APRON.z0, APRON.z1 - z));
  let depth = 0.4;
  if (x * x + z * z > 104 * 104) {
    const hit = roadAt(x, z, Math.max(0, -slack));
    if (hit && hit.half - hit.d > inside) { inside = hit.half - hit.d; if (hit.road.id === "boardwalk") depth = 0.85; }
  }
  return inside > slack ? depth * Math.min(1, inside - slack + 0.35) : 0;
}

/** Fills heights (Float32, HGRID²), surface and zone (Uint8 RGBA, SGRID²). Yields between rows. */
export function* chunkSteps(job, out) {
  const { x, z, size } = job, step = size / (SGRID - 1);
  const { heights, surface, zone } = out;
  for (let j = 0; j < EXT; j++) {
    const pz = z + (j - PAD) * step;
    for (let i = 0; i < EXT; i++) ext[j * EXT + i] = heightAt(x + (i - PAD) * step, pz);
    yield;
  }
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < HGRID; j++) {
    for (let i = 0; i < HGRID; i++) {
      const h = ext[(j * 2 + PAD) * EXT + i * 2 + PAD] - carve(x + i * step * 2, z + j * step * 2, step * 2);
      heights[j * HGRID + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  for (let j = 0; j < SGRID; j++) {
    const pz = z + j * step;
    for (let i = 0; i < SGRID; i++) {
      const px = x + i * step, e = (j + PAD) * EXT + i + PAD, o = (j * SGRID + i) * 4;
      const h = ext[e], gx = (ext[e + 1] - ext[e - 1]) / (2 * step), gz = (ext[e + EXT] - ext[e - EXT]) / (2 * step);
      const l = 1 / Math.sqrt(1 + gx * gx + gz * gz);
      let shade = 0, bowl = 0;
      for (const [dx, dz] of DIRS) {
        const run = Math.hypot(dx, dz) * step, plane = gx * dx * step + gz * dz * step;
        const near = (ext[e + dx + dz * EXT] - h - plane) / run;
        const mid = (ext[e + 2 * dx + 2 * dz * EXT] - h - 2 * plane) / (2 * run);
        const far = (ext[e + 4 * dx + 4 * dz * EXT] - h - 4 * plane) / (4 * run);
        shade += Math.max(0, near, mid, far);
        bowl += mid + far;
      }
      surface[o] = (-gx * l * 0.5 + 0.5) * 255 + 0.5;
      surface[o + 1] = (-gz * l * 0.5 + 0.5) * 255 + 0.5;
      surface[o + 2] = 255 / (1 + shade * 0.34);
      surface[o + 3] = clamp(0.5 + bowl * 0.3, 0, 1) * 255;
      zoneAt(px, pz, zone, o);
    }
    if (j % 8 === 0) yield;
  }
  out.min = min; out.max = max;
}
// Radius of the main island's waterline by bearing. Low ground far inside it is turf, not beach.
const RIM = new Float32Array(360);
for (let i = 0; i < 360; i++) {
  const c = Math.cos(i * Math.PI / 180), s = Math.sin(i * Math.PI / 180);
  let r = 215;
  while (r < 400 && heightAt(c * r, s * r) > SEA_Y) r += 3;
  RIM[i] = r;
}
function rimAt(x, z) {
  const a = (Math.atan2(z, x) * 180 / Math.PI + 360) % 360, i = Math.floor(a) % 360;
  return lerp(RIM[i], RIM[(i + 1) % 360], a - Math.floor(a));
}

/** r: biome, g: paving proximity (0.5 at the edge), b: worn track, a: 0 coast, 0.5 inland, 1 kept town lawn */
function zoneAt(x, z, zone, o) {
  const r = Math.hypot(x, z);
  let paved = 0, track = 0, biome = 0, inland = 0;
  if (r < 530) {
    inland = 0.5 * smooth(44, 66, rimAt(x, z) - r) + 0.5 * smooth(122, 100, r);
    if (r > 104) {
      const hit = roadAt(x, z, 5);
      if (hit && hit.road.id !== "boardwalk") paved = 0.5 - (hit.d - hit.half) / 8;
      else if (hit) track = smooth(3, -1, hit.d - hit.half) * 0.6;
    }
    const strip = Math.max(Math.abs(x - RUNWAY.x) - RUNWAY.half, Math.abs(z - RUNWAY.z) - RUNWAY.length / 2);
    const apron = Math.max(APRON.x0 - x, x - APRON.x1, APRON.z0 - z, z - APRON.z1);
    paved = Math.max(paved, 0.5 - Math.min(strip, apron) / 8);
  } else {
    const isle = islandInCell(Math.floor(x / CELL), Math.floor(z / CELL));
    if (isle) {
      biome = Math.max(0, BIOMES.indexOf(isle.biome));
      biome = [1, 0, 2, 3, 4][biome];
      for (const p of isle.pads) track = Math.max(track, smooth(p.r + 5, p.r - 6, Math.hypot(x - p.x, z - p.z)) * 0.75);
      for (const s of isle.roads) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        track = Math.max(track, smooth(s.half + 1.6, s.half - 0.6, Math.hypot(x - s.ax - dx * t, z - s.az - dz * t)));
      }
    }
  }
  zone[o] = biome * 51;
  zone[o + 1] = clamp(paved, 0, 1) * 255;
  zone[o + 2] = clamp(track, 0, 1) * 255;
  zone[o + 3] = inland * 255;
}
export const chunkBuffers = () => ({ heights: new Float32Array(HGRID * HGRID), surface: new Uint8Array(SGRID * SGRID * 4), zone: new Uint8Array(SGRID * SGRID * 4), min: 0, max: 0 });

/** False when a square holds nothing but deep open water, so no chunk is needed. */
export function landNear(x, z, size) {
  const gap = (cx, cz) => Math.hypot(Math.max(x - cx, 0, cx - x - size), Math.max(z - cz, 0, cz - z - size));
  if (gap(0, 0) < 500) return true;
  for (let ix = Math.floor(x / CELL); ix <= Math.floor((x + size) / CELL); ix++) {
    for (let iz = Math.floor(z / CELL); iz <= Math.floor((z + size) / CELL); iz++) {
      const isle = islandInCell(ix, iz);
      if (isle && gap(isle.x, isle.z) < isle.radius * 1.35 + 110) return true;
    }
  }
  return false;
}

// ---- Shore maps: seabed height and signed distance to the waterline --------
const bits = new Uint32Array(1), float = new Float32Array(bits.buffer);
function toHalf(v) {                     // enough range here: |v| stays within 0..1000
  float[0] = v;
  const x = bits[0], sign = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112;
  return e <= 0 ? sign : sign | (e << 10) | ((x >> 13) & 1023);
}
/** heights and dist are Float32 SHORE², packed holds both as half floats. dist is positive offshore. */
export function* shoreSteps({ x, z, step }, out) {
  const { heights: h, dist: d } = out, n = SHORE, far = n * step;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) h[j * n + i] = heightAt(x + (i + 0.5) * step, z + (j + 0.5) * step) - SEA_Y;
    if (j % 4 === 0) yield;
  }
  // Seed the cells that touch the waterline, then sweep the eikonal equation.
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = j * n + i, c = h[o];
      let best = far;
      if (i > 0 && c * h[o - 1] <= 0) best = Math.min(best, step * c / (c - h[o - 1] || 1));
      if (i < n - 1 && c * h[o + 1] <= 0) best = Math.min(best, step * c / (c - h[o + 1] || 1));
      if (j > 0 && c * h[o - n] <= 0) best = Math.min(best, step * c / (c - h[o - n] || 1));
      if (j < n - 1 && c * h[o + n] <= 0) best = Math.min(best, step * c / (c - h[o + n] || 1));
      d[o] = best;
    }
  }
  for (let pass = 0; pass < 8; pass++) {
    const fx = pass & 1, fz = pass & 2;
    for (let b = 0; b < n; b++) {
      const j = fz ? n - 1 - b : b;
      for (let a = 0; a < n; a++) {
        const i = fx ? n - 1 - a : a, o = j * n + i;
        const u = Math.min(i ? d[o - 1] : far, i < n - 1 ? d[o + 1] : far), v = Math.min(j ? d[o - n] : far, j < n - 1 ? d[o + n] : far);
        const m = Math.min(u, v), k = Math.abs(u - v);
        const t = k >= step ? m + step : (u + v + Math.sqrt(2 * step * step - k * k)) / 2;
        if (t < d[o]) d[o] = t;
      }
    }
    yield;
  }
  for (let o = 0; o < n * n; o++) {
    if (h[o] > 0) d[o] = -d[o];
    out.packed[o * 2] = toHalf(h[o]); out.packed[o * 2 + 1] = toHalf(d[o]);
  }
}
export const shoreBuffers = () => ({ heights: new Float32Array(SHORE * SHORE), dist: new Float32Array(SHORE * SHORE), packed: new Uint16Array(SHORE * SHORE * 2) });

// ---- Textures --------------------------------------------------------------
async function pixels(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const { width, height } = bitmap;
  const canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width, height }) : new OffscreenCanvas(width, height);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { data: g.getImageData(0, 0, width, height).data, width, height };
}
/** Colour + relief height, and tangent slope + roughness + cavity, for one ground layer. */
export async function decodeLayer({ base, index, sharp }) {
  const [name, , roughLow, roughHigh] = LAYERS[index];
  const [colour, relief] = await Promise.all([pixels(`${base}${name}${sharp ? "-1k" : ""}.webp`), pixels(`${base}${name}-m.webp`)]);
  const n = colour.width, m = relief.width, a = new Uint8Array(n * n * 4), b = new Uint8Array(m * m * 4);
  const r = relief.data, heightAtTexel = 2 * m * m;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 4, s = (heightAtTexel + Math.floor(j * m / n) * m + Math.floor(i * m / n)) * 4;
      a[o] = colour.data[o]; a[o + 1] = colour.data[o + 1]; a[o + 2] = colour.data[o + 2]; a[o + 3] = r[s];
    }
  }
  for (let i = 0; i < m * m; i++) {
    const h = r[(heightAtTexel + i) * 4] / 255;
    b[i * 4] = r[i * 4]; b[i * 4 + 1] = r[(m * m + i) * 4];
    b[i * 4 + 2] = lerp(roughLow, roughHigh, h) * 255;
    b[i * 4 + 3] = lerp(0.5, 1, smooth(0.05, 0.6, h)) * 255;
  }
  return { index, size: n, colour: a, reliefSize: m, relief: b };
}
/** rg: ripple slope, b: foam lace, a: caustics */
export async function decodeSea({ base }) {
  const { data, width } = await pixels(`${base}sea.webp`), n = width / 2, out = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 4, at = (x, y) => data[((j + y * n) * width + i + x * n) * 4];
      out[o] = at(0, 0); out[o + 1] = at(1, 0); out[o + 2] = at(0, 1); out[o + 3] = at(1, 1);
    }
  }
  return { size: n, data: out };
}
/** Four independent tileable noises, each stretched to the full 0..1 range. */
export function makeNoise(n = 256) {
  const out = new Uint8Array(n * n * 4), v = new Float32Array(n * n);
  for (let c = 0; c < 4; c++) {
    const base = [4, 5, 6, 16][c], octaves = [6, 6, 5, 4][c];
    v.fill(0);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0, f = base, amp = 1; k < octaves; k++, f *= 2, amp *= 0.55) {
      const at = (i, j) => hash32(((i % f) + f) % f, ((j % f) + f) % f, 977 * c + k * 31) / 4294967296;
      for (let j = 0; j < n; j++) {
        const y = j / n * f, j0 = Math.floor(y), ty = y - j0, wy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
        for (let i = 0; i < n; i++) {
          const x = i / n * f, i0 = Math.floor(x), tx = x - i0, wx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
          v[j * n + i] += amp * lerp(lerp(at(i0, j0), at(i0 + 1, j0), wx), lerp(at(i0, j0 + 1), at(i0 + 1, j0 + 1), wx), wy);
        }
      }
    }
    for (const a of v) { if (a < lo) lo = a; if (a > hi) hi = a; }
    for (let i = 0; i < n * n; i++) out[i * 4 + c] = (v[i] - lo) / (hi - lo) * 255;
  }
  return out;
}

const run = steps => { while (!steps.next().done); };
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: job }) => {
    try {
      if (job.type === "chunk") {
        run(chunkSteps(job, job.out));
        self.postMessage({ type: "chunk", id: job.id, out: job.out }, [job.out.heights.buffer, job.out.surface.buffer, job.out.zone.buffer]);
      } else if (job.type === "shore") {
        run(shoreSteps(job, job.out));
        self.postMessage({ type: "shore", id: job.id, out: job.out }, [job.out.heights.buffer, job.out.dist.buffer, job.out.packed.buffer]);
      } else if (job.type === "layer") {
        const out = await decodeLayer(job);
        self.postMessage({ type: "layer", id: job.id, out }, [out.colour.buffer, out.relief.buffer]);
      } else if (job.type === "sea") {
        const out = await decodeSea(job);
        self.postMessage({ type: "sea", id: job.id, out }, [out.data.buffer]);
      } else if (job.type === "noise") {
        const out = makeNoise();
        self.postMessage({ type: "noise", id: job.id, out }, [out.buffer]);
      }
    } catch (error) {
      self.postMessage({ type: "failed", id: job.id, message: String(error) });
    }
  };
  self.postMessage({ type: "hello" });
}
