// Country roads, the race circuit with its kerbs, the runway and the boardwalk.
// Everything paved shares one material and a handful of merged, culled meshes.
import * as THREE from "three";
import { bindEnv } from "./env.js";
import { COUNTRY_ROADS, CIRCUIT, RUNWAY, heightAt, clamp, smooth, lerp, rng } from "./world-map.js";
import { ground, LAYER } from "./terrain.js";
import { APRON } from "./terrain.worker.js";

const KIND = { road: 0, circuit: 1, runway: 2, apron: 3, kerb: 4, timber: 5 };
const EDGE = 0.55;                    // tarmac beyond the painted edge line

// ---- Geometry sink: one buffer set per spatial batch ----
function sink() {
  const at = [], up = [], lane = [], info = [], index = [];
  return {
    at, index,
    // lane: across, along, half width, kind. info: left line, right line, wear, seed
    vertex(x, y, z, nx, ny, nz, l, i) { at.push(x, y, z); up.push(nx, ny, nz); lane.push(...l); info.push(...i); return at.length / 3 - 1; },
    quad(a, b, c, d) { index.push(a, b, c, b, d, c); },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(up, 3));
      g.setAttribute("aLane", new THREE.Float32BufferAttribute(lane, 4));
      g.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
      g.setIndex(index);
      g.computeBoundingSphere();
      return g;
    },
  };
}

// ---- Centre lines ----
/** Points every `gap` metres with a smoothed tangent, curvature (left positive) and height. */
function resample(road, gap) {
  const p = road.points, n = p.length, loop = road.closed, count = Math.max(2, Math.round(road.length / gap)), out = [];
  const at = s => {
    if (loop) s = ((s % road.length) + road.length) % road.length;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (p[m].s <= s) lo = m; else hi = m - 1; }
    const a = p[lo], b = p[(lo + 1) % n], span = (lo === n - 1 ? road.length : b.s) - a.s;
    const t = lo === n - 1 && !loop ? 0 : clamp((s - a.s) / (span || 1), 0, 1);
    return [lerp(a.x, b.x, t), lerp(a.z, b.z, t)];
  };
  for (let i = 0; i <= count; i++) {
    const s = road.length * i / count, [x, z] = at(s);
    const lo = loop ? s - 1.5 : Math.max(0, s - 1.5), hi = loop ? s + 1.5 : Math.min(road.length, s + 1.5);
    const [ax, az] = at(lo), [bx, bz] = at(hi), l = Math.hypot(bx - ax, bz - az) || 1;
    const [cx, cz] = at(s - 7), [ex, ez] = at(s + 7), t1 = Math.atan2(z - cz, x - cx), t2 = Math.atan2(ez - z, ex - x);
    out.push({ x, z, s, tx: (bx - ax) / l, tz: (bz - az) / l, bend: loop ? Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1)) / 7 : 0 });
  }
  return out;
}

function pave(road, batches) {
  const circuit = road === CIRCUIT, line = resample(road, 1.5), kind = circuit ? KIND.circuit : KIND.road;
  // A spur stops just inside the road it meets, flares, and ducks under its edge.
  const gapToCircuit = p => {
    let best = Infinity;
    for (const c of CIRCUIT.points) { const d = (c.x - p.x) ** 2 + (c.z - p.z) ** 2; if (d < best) best = d; }
    return Math.sqrt(best);
  };
  const joins = [];
  if (circuit) {
    for (const spur of COUNTRY_ROADS) if (spur !== CIRCUIT && spur.id !== "boardwalk") {
      for (const [end, from] of [[spur.points[0], spur.points[4]], [spur.points.at(-1), spur.points.at(-5)]]) {
        if (gapToCircuit(end) < 3) joins.push({ x: end.x, z: end.z, dx: from.x - end.x, dz: from.z - end.z, half: spur.half });
      }
    }
    const deck = COUNTRY_ROADS.find(r => r.id === "boardwalk").points;
    joins.push({ x: deck[0].x, z: deck[0].z, dx: deck[4].x - deck[0].x, dz: deck[4].z - deck[0].z, half: 2.4 });
  }
  let previous = null;
  line.forEach((p, k) => {
    const rx = -p.tz, rz = p.tx;                       // right-hand side of travel
    let half = road.half, drop = 0, left = 1, right = 1;
    if (!circuit) {
      const gap = gapToCircuit(p);
      if (gap < CIRCUIT.half - 0.9) { previous = null; return; }
      const flare = smooth(CIRCUIT.half + 7, CIRCUIT.half - 0.4, gap);
      half += flare * flare * 4.2;
      drop = 0.05 * smooth(CIRCUIT.half + 0.5, CIRCUIT.half - 0.6, gap);
      left = right = 1 - smooth(0, 0.4, flare);
    }
    for (const j of joins) {
      const d = Math.hypot(p.x - j.x, p.z - j.z), open = 1 - smooth(j.half + 2.2, j.half + 3.4, d);
      if (open > 0) { if (j.dx * rx + j.dz * rz > 0) right = Math.min(right, 1 - open); else left = Math.min(left, 1 - open); }
    }
    const cols = circuit ? 8 : 6, key = `${Math.floor(p.x / 110)}:${Math.floor(p.z / 110)}`;
    const make = () => {
      const g = batch(batches, previous?.key ?? key), row = [];
      const lay = (across, y, nx, ny, nz) => row.push(g.vertex(p.x + rx * across, y, p.z + rz * across, nx, ny, nz, [across, p.s, half, kind], [left, right, p.bend, road.half]));
      const h = c => heightAt(p.x + rx * c, p.z + rz * c);
      const tilt = (h(half * 0.7) - h(-half * 0.7)) / (half * 1.4);
      for (let i = 0; i <= cols; i++) {
        const u = i / cols * 2 - 1, across = u * half, crown = 0.045 * (1 - u * u) + 0.012, slope = tilt - 0.09 * u / half, l = 1 / Math.hypot(1, slope);
        if (i === 0) lay(-half - 0.25, h(-half) - 0.45, -rx * 0.5, 0.8, -rz * 0.5);
        lay(across, h(across) + crown - drop, -rx * slope * l, l, -rz * slope * l);
        if (i === cols) lay(half + 0.25, h(half) - 0.45, rx * 0.5, 0.8, rz * 0.5);
      }
      return { row, key, g };
    };
    const here = make();
    if (previous) for (let i = 0; i < here.row.length - 1; i++) here.g.quad(previous.row[i], previous.row[i + 1], here.row[i], here.row[i + 1]);
    if (previous && previous.key !== key) { previous = null; previous = make(); } else previous = here;
  });
  if (circuit) kerbs(line, joins, batches);
}
const batch = (batches, key) => { if (!batches.has(key)) batches.set(key, sink()); return batches.get(key); };

/** Raised red and white kerbs on the inside of tight corners and at their exits. */
function kerbs(line, joins, batches) {
  const n = line.length - 1, want = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const b = line[i].bend;
    if (Math.abs(b) > 0.019) {
      const inner = b > 0 ? 1 : 0;                     // heading turns towards +right when positive
      for (let k = -5; k <= 6; k++) want[inner][(i + k + n) % n] = 1;
      for (let k = 6; k <= 16; k++) if (Math.abs(line[(i + 16) % n].bend) < 0.012) want[1 - inner][(i + k) % n] = 1;
    }
  }
  for (const side of [0, 1]) {
    const sign = side ? 1 : -1;
    let last = null;
    for (let k = 0; k <= n; k++) {
      const i = k % n, p = line[i], rx = -p.tz * sign, rz = p.tx * sign;
      const blocked = joins.some(j => Math.hypot(p.x - j.x, p.z - j.z) < j.half + 5.2 && j.dx * rx + j.dz * rz > 0);
      if (!want[side][i] || blocked) { last = null; continue; }
      const ramp = Math.min(1, ...[1, 2, 3].map(e => (want[side][(i + e) % n] && want[side][(i - e + n) % n] ? 1 : e / 4)));
      const g = batch(batches, last?.key ?? `${Math.floor(p.x / 110)}:${Math.floor(p.z / 110)}`), row = [];
      const profile = [[-0.12, 0.005], [0.05, 0.03], [0.55, 0.075], [0.95, 0.085], [1.08, -0.35]];
      for (const [out, y] of profile) {
        const across = CIRCUIT.half + out, x = p.x + rx * across, z = p.z + rz * across;
        row.push(g.vertex(x, heightAt(x, z) + (y > 0 ? y * ramp : y) + 0.012, z, rx * (out > 1 ? 0.8 : -0.09), 1, rz * (out > 1 ? 0.8 : -0.09), [out, p.s, 1, KIND.kerb], [1, 1, 0, 0]));
      }
      if (last) for (let j = 0; j < row.length - 1; j++) side ? g.quad(last.row[j], last.row[j + 1], row[j], row[j + 1]) : g.quad(row[j], row[j + 1], last.row[j], last.row[j + 1]);
      last = { row, key: last?.key ?? `${Math.floor(p.x / 110)}:${Math.floor(p.z / 110)}` };
    }
  }
}

function runway(batches) {
  const { x, z, half, length } = RUNWAY, L = length / 2, step = 7.5, parts = 6;
  const slab = (g, x0, x1, z0, z1, kind) => {
    const nx = Math.max(1, Math.round((x1 - x0) / 5.5)), nz = Math.max(1, Math.round((z1 - z0) / step)), first = g.at.length / 3;
    for (let j = -1; j <= nz + 1; j++) for (let i = -1; i <= nx + 1; i++) {
      const rim = i < 0 || j < 0 || i > nx || j > nz, u = clamp(i, 0, nx) / nx, v = clamp(j, 0, nz) / nz;
      const px = lerp(x0, x1, u) + (i < 0 ? -0.2 : i > nx ? 0.2 : 0), pz = lerp(z0, z1, v) + (j < 0 ? -0.2 : j > nz ? 0.2 : 0);
      g.vertex(px, heightAt(px, pz) + (rim ? -0.4 : 0.03), pz, 0, 1, 0, [px - x, pz - z, half, kind], [1, 1, 0, 0]);
    }
    const w = nx + 3;
    for (let j = 0; j < nz + 2; j++) for (let i = 0; i < nx + 2; i++) { const a = first + j * w + i; g.quad(a + 1, a, a + w + 1, a + w); }
  };
  for (let i = 0; i < parts; i += 2) slab(batch(batches, `run${i}`), x - half, x + half, z - L + length * i / parts, z - L + length * (i + 2) / parts, KIND.runway);
  slab(batch(batches, "run2"), APRON.x0, x - half + 0.21, APRON.z0, APRON.z1, KIND.apron);
}

/** Planks, stringers, posts and rope rail from the coast road down to the sand. */
function boardwalk(batches) {
  const road = COUNTRY_ROADS.find(r => r.id === "boardwalk"), g = batch(batches, "deck"), line = resample(road, 0.165), rand = rng(77);
  const box = (cx, cy, cz, ax, az, wide, high, long, tint, tiltY = 0) => {      // `long` runs along (ax, az), `wide` across it
    const bx = -az, bz = ax, faces = [[0, 1, 0], [0, -1, 0], [ax, 0, az], [-ax, 0, -az], [bx, 0, bz], [-bx, 0, -bz]];
    for (const [nx, ny, nz] of faces) {
      if (ny < 0 && high < 0.1) continue;
      const corners = [];
      const [ux, uy, uz] = ny ? [ax, 0, az] : [0, 1, 0], [vx, vy, vz] = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const ox = nx + ux * a + vx * b, oy = ny + uy * a + vy * b, oz = nz + uz * a + vz * b;
        const l = (ox * ax + oz * az) * long / 2, w = (ox * bx + oz * bz) * wide / 2, h = oy * high / 2;
        const px = cx + ax * l + bx * w, pz = cz + az * l + bz * w, py = cy + h + tiltY * l;
        corners.push(g.vertex(px, py, pz, nx, ny, nz, high > long ? [w, h + tint * 7, 1, KIND.timber] : [w + h, l + tint * 7, 1, KIND.timber], [1, 1, tint, tint]));
      }
      g.quad(...corners);
    }
  };
  const half = road.half - 0.25;
  line.forEach((p, i) => {
    const gap = Math.hypot(p.x - CIRCUIT.points[0].x, p.z - CIRCUIT.points[0].z);
    if (gap < CIRCUIT.half + 0.15) return;
    const y = heightAt(p.x, p.z) + 0.02, rx = -p.tz, rz = p.tx, next = line[Math.min(i + 6, line.length - 1)], prev = line[Math.max(i - 6, 0)];
    const run = Math.hypot(next.x - prev.x, next.z - prev.z) || 1, grade = (heightAt(next.x, next.z) - heightAt(prev.x, prev.z)) / run;
    const skew = (rand() - 0.5) * 0.02;
    box(p.x + rx * (rand() - 0.5) * 0.07, y - 0.022 + (rand() - 0.5) * 0.008, p.z + rz * (rand() - 0.5) * 0.07, rx + p.tx * skew, rz + p.tz * skew, 0.15, 0.045, half * 2 + rand() * 0.08, rand());
    if (i % 9 === 0) for (const side of [-0.82, 0, 0.82]) box(p.x + rx * half * side, y - 0.15, p.z + rz * half * side, p.tx, p.tz, 0.09, 0.2, 1.56, rand(), grade);
    if (i % 15 === 4) for (const side of [-1, 1]) {
      const px = p.x + rx * (half + 0.02) * side, pz = p.z + rz * (half + 0.02) * side;
      box(px, y + 0.02, pz, p.tx, p.tz, 0.13, 2.0, 0.13, rand());
      if (i + 15 < line.length) for (const h of [0.9, 0.5]) box(px + p.tx * 1.24, y + h + grade * 1.24, pz + p.tz * 1.24, p.tx, p.tz, 0.05, h > 0.6 ? 0.1 : 0.07, 2.52, rand(), grade);
    }
  });
}

// ---- Material ----
/** White-on-black runway numerals, drawn once. r: paint coverage. */
function numerals() {
  const c = Object.assign(document.createElement("canvas"), { width: 256, height: 128 }), g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, 256, 128);
  g.fillStyle = "#fff"; g.font = "bold 118px Arial, Helvetica, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  ["18", "36"].forEach((t, i) => { g.save(); g.translate(64 + i * 128, 68); g.scale(0.86, 1); g.fillText(t, 0, 0); g.restore(); });
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  return t;
}
const PARS = `
precision highp sampler2DArray;
uniform sampler2DArray tColour, tRelief; uniform sampler2D tNoise, tNumerals;
uniform float uWet;
varying vec4 vLane, vInfo; varying vec3 vSpot;
vec3 rN; float rRough, rSpec;
float line(float d, float w) { float a = fwidth(d) + 0.004; return 1.0 - smoothstep(w - a, w + a, abs(d)); }
vec3 paving() {
  float across = vLane.x, along = vLane.y, half_ = vLane.z, dist = distance(cameraPosition, vSpot); int kind = int(vLane.w + 0.5);
  vec2 p = vSpot.xz;
  vec4 n1 = texture(tNoise, p * 0.017), n2 = texture(tNoise, p * 0.093 + 0.3), n3 = texture(tNoise, p.yx * 0.71);
  vec3 N = normalize(rN), c; vec4 r; vec2 bump; float spec = 1.0, old = n1.r;
  if (kind == ${KIND.timber}) {
    vec2 uv = vec2(vLane.x + vInfo.w * 0.7, vLane.y * 0.5) / 1.6;
    c = texture(tColour, vec3(uv, ${LAYER.wood}.0)).rgb * (0.62 + 0.62 * vInfo.w); r = texture(tRelief, vec3(uv, ${LAYER.wood}.0));
    c *= mix(1.0, 0.72, n2.r * 0.8); c = mix(c, vec3(0.50, 0.41, 0.29) * (0.8 + 0.4 * n3.a), smoothstep(0.62, 0.8, n2.g * 0.7 + n3.r * 0.35) * 0.55 * step(0.6, N.y));
    bump = (r.xy * 2.0 - 1.0) * 0.8; rRough = mix(r.z, 0.32, uWet * 0.8); rSpec = 0.8;
    c *= mix(1.0, 0.55, uWet * 0.8);
    rN = normalize(N + vec3(bump.x, 0.0, bump.y) * step(0.5, N.y));
    return c;
  }
  bool slab = kind == ${KIND.runway} || kind == ${KIND.apron};
  float layer = slab ? ${LAYER.concrete}.0 : ${LAYER.asphalt}.0, size = slab ? 3.0 : 1.6;
  vec2 uv = p / size, uv2 = (p * mat2(0.79, 0.61, -0.61, 0.79) + 7.3) / (size * 1.37);
  float swap = smoothstep(0.42, 0.58, n2.b * 0.6 + n1.g * 0.4);
  c = mix(texture(tColour, vec3(uv, layer)).rgb, texture(tColour, vec3(uv2, layer)).rgb, swap);
  r = mix(texture(tRelief, vec3(uv, layer)), texture(tRelief, vec3(uv2, layer)), swap);
  bump = r.xy * 2.0 - 1.0; float rough = r.z, paint = 0.0; vec3 paintColour = vec3(0.62, 0.61, 0.57);
  float worn = n3.r * 0.55 + n2.r * 0.45;
  if (kind == ${KIND.kerb}) {
    float stripe = step(0.5, fract(along / 2.0));
    c = mix(vec3(0.42, 0.035, 0.025), vec3(0.60, 0.59, 0.56), stripe) * (0.75 + 0.4 * n2.r);
    float scuff = texture(tNoise, vec2(across * 0.9, along * 0.13)).a;
    c = mix(c, vec3(0.06), smoothstep(0.42, 0.8, scuff * 0.7 + n2.g * 0.4) * 0.6 * smoothstep(0.85, 0.1, across));
    c = mix(c, texture(tColour, vec3(uv, ${LAYER.concrete}.0)).rgb * 0.7, smoothstep(0.60, 0.68, texture(tNoise, p * 1.9).a * 0.6 + n3.a * 0.45) * 0.8); rough = 0.62; bump *= 0.4;
  } else if (!slab) {
    // Sun-bleached binder, with the two wheel tracks of each lane polished dark.
    c = mix(c, vec3(0.068), 0.45) * (1.6 + 0.45 * old); c = mix(c, vec3(dot(c, vec3(0.333))) * vec3(1.04, 1.0, 0.94), 0.5);
    float lane = abs(across) - half_ * 0.5, track = exp(-pow((abs(lane) - 0.78) / 0.34, 2.0));
    if (kind == ${KIND.circuit}) {
      // Racing line: rubber pulled to the inside of each corner.
      float apex = clamp(vInfo.z * 70.0, -1.0, 1.0) * half_ * 0.55, rubber = exp(-pow((across - apex) / 1.9, 2.0));
      track = max(track * 0.55, rubber * (0.75 + 0.35 * n1.b));
      c = mix(c, vec3(0.026, 0.026, 0.028), 0.62 * track * (0.7 + 0.3 * n2.r));
      // Skid marks into braking zones.
      float skid = smoothstep(0.10, 0.0, abs(abs(across - apex * 0.6 - 0.6 * sin(along * 0.021)) - 0.75) - 0.05) * smoothstep(0.55, 0.8, texture(tNoise, vec2(along * 0.0061, 0.3)).r) * (0.4 + 0.6 * n3.r);
      c *= 1.0 - 0.34 * skid; rough -= 0.12 * track;
    } else { c *= 1.0 - 0.30 * track * (0.6 + 0.4 * n2.r); rough -= 0.08 * track; }
    // Oil drip between the tracks.
    c *= 1.0 - 0.14 * exp(-pow(lane / 0.3, 2.0)) * n2.a;
    // Square-cut repair patches.
    vec2 cell = vec2(floor(along / 13.0), across > 0.0 ? 1.0 : 0.0); vec2 pick = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
    float inAlong = abs(fract(along / 13.0) * 13.0 - 6.5 + pick.y * 3.0) - (1.0 + 2.2 * pick.y), inAcross = abs(abs(across) - half_ * 0.5) - half_ * (0.18 + 0.2 * pick.x);
    float box = max(inAlong, inAcross), mend = step(pick.x, kind == ${KIND.circuit} ? 0.13 : 0.3), aa = fwidth(box) + 0.01;
    float inside = mend * (1.0 - smoothstep(-aa, aa, box)), seam = mend * (1.0 - smoothstep(0.02, 0.05 + aa, abs(box)));
    c = mix(c, c * mix(0.55, 0.78, pick.y), inside); c = mix(c, vec3(0.022), seam * 0.8); rough = mix(rough, 0.9, seam);
    // Cracks: thin iso-lines of warped noise, denser towards the crumbling edges.
    float near = 1.0 - smoothstep(9.0, 28.0, dist);
    if (near > 0.0) {
      vec2 w = p + (n2.rg - 0.5) * 1.6; float f = texture(tNoise, w * 0.037).r - 0.5, g = texture(tNoise, w.yx * 0.081 + 0.2).g - 0.5;
      // Divide by the slope of the field so every crack keeps a hairline width in metres.
      float ground_ = max(length(vec2(length(dFdx(p)), length(dFdy(p)))), 1e-4);
      f = abs(f) / max(length(vec2(dFdx(f), dFdy(f))) / ground_, 0.02); g = abs(g) / max(length(vec2(dFdx(g), dFdy(g))) / ground_, 0.04);
      float edge = smoothstep(half_ - 1.8, half_ - 0.3, abs(across)), tired = smoothstep(0.45, 0.75, n1.b + edge * 0.35);
      float crack = max(1.0 - smoothstep(0.004, 0.016 + 0.012 * tired, f), (1.0 - smoothstep(0.003, 0.014, g)) * tired) * near * clamp(0.018 / ground_, 0.0, 1.0) * (1.0 - inside) * smoothstep(0.35, 0.55, n2.b + tired * 0.4);
      c *= 1.0 - 0.75 * crack; bump *= 1.0 + crack; rough = mix(rough, 1.0, crack);
    }
    // Paint.
    float border = half_ - ${EDGE.toFixed(2)};
    paint = max(line(across + border, 0.07) * vInfo.x, line(across - border, 0.07) * vInfo.y);
    float dash = kind == ${KIND.circuit} ? 0.0 : smoothstep(0.0, 0.05, abs(fract(along / 9.0) - 0.5) - 0.33);
    paint = max(paint, line(across, 0.06) * dash * vInfo.x);
    if (kind == ${KIND.circuit}) {
      float grid = min(along, 9999.0);
      vec2 chk = floor(vec2(across, along - 2.0) / 0.65); float in_ = step(2.0, along) * step(along, 3.95) * step(abs(across), border);
      if (in_ > 0.0) { paint = 1.0; paintColour = mix(vec3(0.03), vec3(0.62), mod(chk.x + chk.y, 2.0)); }
      // Starting boxes behind the line, one per side.
      float slot = fract((along + 1200.0) / 8.0) * 8.0;
      float back = step(uLap - 44.0, along) * line(slot - (across > 0.0 ? 2.0 : 6.0), 0.07) * step(abs(abs(across) - half_ * 0.46), 1.25);
      paint = max(paint, back);
    }
    // Windblown grit and grass seed creep in from the verge.
    float dust = smoothstep(half_ - 1.1, half_ - 0.05, abs(across) + (n2.r - 0.5) * 1.3 + (n3.a - 0.5) * 0.5);
    vec4 grit = texture(tColour, vec3(p / 1.6, ${LAYER.gravel}.0)); dust *= smoothstep(0.25, 0.6, dust * 0.9 + grit.a * 0.5);
    paint *= 1.0 - dust; c = mix(c, grit.rgb * vec3(0.8, 0.72, 0.6), dust * 0.9); rough = mix(rough, 0.95, dust);
    bump = mix(bump, texture(tRelief, vec3(p / 1.6, ${LAYER.gravel}.0)).xy * 2.0 - 1.0, dust);
  } else {
    // Slabs with sealed joints, tyre rubber at the touchdown zones.
    c *= vec3(0.80, 0.78, 0.74) * (0.78 + 0.4 * old);
    vec2 j = abs(fract(vec2(across + 5.5, along) / vec2(5.5, 7.5)) - 0.5) * vec2(5.5, 7.5); float joint = max(j.x - 2.75 , j.y - 3.75);
    vec2 slabId = floor(vec2(across + 5.5, along) / vec2(5.5, 7.5)); c *= 0.92 + 0.16 * fract(sin(dot(slabId, vec2(12.9, 78.2))) * 43758.5);
    float seam = smoothstep(-0.05 - fwidth(joint), -0.015, joint); c = mix(c, vec3(0.06), seam * 0.65 * (1.0 - 0.6 * smoothstep(40.0, 200.0, dist))); rough = mix(rough, 0.7, seam);
    float stain = smoothstep(0.55, 0.85, n2.r * 0.5 + n1.b * 0.55); c *= 1.0 - 0.22 * stain;
    float grass = smoothstep(0.68, 0.8, n2.g * 0.6 + n3.r * 0.35) * seam; c = mix(c, vec3(0.07, 0.09, 0.03), grass);
    if (kind == ${KIND.runway}) {
      float end = ${(RUNWAY.length / 2).toFixed(1)} - abs(along), rubberLane = exp(-pow((abs(across) - 2.0) / 1.5, 2.0));
      float streak = texture(tNoise, vec2(across * 0.55, along * 0.012)).a;
      c = mix(c, vec3(0.045), rubberLane * smoothstep(14.0, 34.0, end) * smoothstep(92.0, 48.0, end) * (0.45 + 0.5 * streak));
      c *= 1.0 - 0.18 * exp(-pow(across / 2.4, 2.0));
      paint = line(abs(across) - ${(RUNWAY.half - 0.9).toFixed(2)}, 0.22);
      paint = max(paint, line(across, 0.19) * step(0.42, fract(along / 15.0)) * step(34.0, end));
      paint = max(paint, line(fract(abs(across) / 1.8) * 1.8 - 0.9, 0.42) * step(abs(across), 9.0) * step(0.9, abs(across)) * step(4.0, end) * step(end, 16.0));
      paint = max(paint, line(abs(across) - 4.6, 0.75) * step(46.0, end) * step(end, 58.0));
      paint = max(paint, line(abs(across) - 3.6, 0.35) * step(70.0, end) * step(end, 80.0));
      // Numerals read from the approach at each end.
      float dir = sign(along); vec2 num = vec2(across * dir / 5.6 + 0.5, 1.0 - (end - 19.5) / 9.0);
      if (num.x > 0.0 && num.x < 1.0 && num.y > 0.0 && num.y < 1.0) paint = max(paint, textureGrad(tNumerals, vec2(num.x * 0.5 + (dir > 0.0 ? 0.5 : 0.0), 1.0 - num.y), dFdx(vec2(across / 11.2, along / 9.0)), dFdy(vec2(across / 11.2, along / 9.0))).r);
    } else {
      // Yellow lead-in line, tie-down stains.
      paint = line(along - 15.5 + smoothstep(-16.0, -11.0, across) * 0.0, 0.09); paintColour = vec3(0.55, 0.36, 0.04);
    }
  }
  // Paint wears off the tops of the stones first.
  paint *= 1.0 - smoothstep(0.50, 0.74, worn) * 0.85; paint *= 0.94 - 0.35 * smoothstep(0.4, 0.9, r.w) * n3.g;
  c = mix(c, paintColour * (0.72 + 0.3 * n2.r), clamp(paint, 0.0, 1.0)); rough = mix(rough, 0.55, paint * 0.8);
  // Rain darkens, films and pools in the wheel tracks.
  if (uWet > 0.01) {
    float pool = smoothstep(0.52, 0.66, n1.g * 0.5 + n2.b * 0.55) * smoothstep(0.3, 0.9, uWet);
    c *= mix(1.0, 0.5, uWet * (1.0 - paint * 0.5)); rough = mix(rough, 0.24, uWet * 0.85); rough = mix(rough, 0.05, pool); bump *= 1.0 - max(uWet * 0.5, pool);
  }
  bump *= 1.0 - smoothstep(20.0, 90.0, dist) * 0.7;
  c *= mix(0.75, 1.0, r.w);
  rRough = rough; rSpec = spec;
  rN = normalize(N + vec3(bump.x, 0.0, bump.y) * 0.8);
  return c;
}`;

function roadMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.name = "paving";
  const uniforms = { tColour: ground.colour, tRelief: ground.relief, tNoise: ground.noise, tNumerals: { value: numerals() } };
  material.onBeforeCompile = shader => {
    bindEnv(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aLane, aInfo; varying vec4 vLane, vInfo; varying vec3 vSpot, vUpward;")
      .replace("#include <begin_vertex>", `
        // Rise a little with distance: the ground's coarser levels must never show through.
        float away = distance(position, cameraPosition);
        vec3 transformed = position + vec3(0.0, max(away - 70.0, 0.0) * 0.0032, 0.0);
        vLane = aLane; vInfo = aInfo; vSpot = position; vUpward = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vUpward;\n${PARS.replace("uLap", CIRCUIT.length.toFixed(1))}`)
      .replace("#include <map_fragment>", "rN = vUpward; diffuseColor.rgb = paving();")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(rRough, 0.04, 1.0);")
      .replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 nonPerturbedNormal = normalize(vNormal); vec3 normal = normalize((viewMatrix * vec4(rN, 0.0)).xyz);");
  };
  material.customProgramCacheKey = () => "paving";
  material.userData.uniforms = uniforms;
  return material;
}

export function createRoads({ scene, quality }) {
  const batches = new Map(), group = new THREE.Group(), material = roadMaterial();
  for (const road of COUNTRY_ROADS) if (road.id !== "boardwalk") pave(road, batches);
  runway(batches);
  boardwalk(batches);
  for (const [key, g] of batches) {
    if (!g.index.length) continue;
    const mesh = new THREE.Mesh(g.build(), material);
    mesh.name = `paving-${key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = key === "deck";
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  group.name = "roads";
  group.visible = false;
  scene.add(group);
  ground.load(quality).then(() => { group.visible = true; });
  const far = quality.settings.viewDistance;
  return {
    group, materials: [material],
    update(focus, camera) {
      for (const mesh of group.children) {
        const s = mesh.geometry.boundingSphere;
        mesh.visible = s.center.distanceTo(camera.position) - s.radius < far;
      }
    },
    state: () => ({ batches: group.children.length, triangles: group.children.reduce((n, m) => n + m.geometry.index.count / 3, 0) }),
    dispose() { scene.remove(group); group.children.forEach(m => m.geometry.dispose()); material.userData.uniforms.tNumerals.value.dispose(); material.dispose(); },
  };
}
