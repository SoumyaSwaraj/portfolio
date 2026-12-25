// Race logic without any drawing: track geometry, racing line, rival drivers,
// lap counting and order. Runs in node for the tests.
import { clamp, lerp } from "../engine/world-map.js";

const wrap = (v, n) => ((v % n) + n) % n;
export const angleDiff = (a, b) => { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

/**
 * Resample a closed road to an even spacing and find the racing line.
 * Points: {x, z, tx, tz (forward), lx, lz (left), k signed curvature (+ left), o racing-line offset to the left, lk line curvature,
 * kv vertical curvature (− over a crest), bank slope across the road (+ left side higher), y}
 */
export function buildTrack(road, step = 3, heightAt = null) {
  const src = road.points, n = src.length, length = road.length, count = Math.round(length / step), pts = [];
  for (let i = 0, j = 0; i < count; i++) {
    const s = i / count * length;
    while (j < n - 1 && src[j + 1].s <= s) j++;
    const a = src[j], b = src[(j + 1) % n], end = j + 1 < n ? b.s : length, t = (s - a.s) / (end - a.s || 1);
    pts.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), s });
  }
  const at = i => pts[wrap(i, count)];
  // Even the samples out a little: the spline has kinks between its own segments.
  for (let pass = 0; pass < 2; pass++) { const c = pts.map((p, i) => [(at(i - 1).x + 2 * p.x + at(i + 1).x) / 4, (at(i - 1).z + 2 * p.z + at(i + 1).z) / 4]); pts.forEach((p, i) => { [p.x, p.z] = c[i]; }); }
  let run = 0;
  pts.forEach((p, i) => {
    const a = at(i - 1), b = at(i + 1), l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l; p.lx = p.tz; p.lz = -p.tx; p.o = 0; p.s = run; run += Math.hypot(b.x - p.x, b.z - p.z);
  });
  const signed = (a, b, c) => { const x1 = b.x - a.x, z1 = b.z - a.z, x2 = c.x - b.x, z2 = c.z - b.z; return angleDiff(Math.atan2(x2, z2), Math.atan2(x1, z1)) / ((Math.hypot(x1, z1) + Math.hypot(x2, z2)) / 2 || 1); };
  pts.forEach((p, i) => { p.k = signed(at(i - 3), p, at(i + 3)); });
  // Elastic band inside the kerbs: shortest-path and least-curvature pulls combined.
  const room = road.half - 1.35, pos = i => { const p = at(i); return { x: p.x + p.lx * p.o, z: p.z + p.lz * p.o }; };
  for (let pass = 0; pass < 700; pass++) for (let q = 0; q < count; q++) {
    const i = pass & 1 ? count - 1 - q : q, p = pts[i], a = pos(i - 1), b = pos(i + 1), c = pos(i - 2), d = pos(i + 2);
    const mx = (4 * (a.x + b.x) - (c.x + d.x)) / 6, mz = (4 * (a.z + b.z) - (c.z + d.z)) / 6, sx = (a.x + b.x) / 2, sz = (a.z + b.z) / 2;
    const want = (mx * 0.82 + sx * 0.18 - p.x) * p.lx + (mz * 0.82 + sz * 0.18 - p.z) * p.lz;
    p.o = clamp(p.o + (want - p.o) * 0.6, -room, room);
  }
  pts.forEach((p, i) => { p.lk = signed(pos(i - 3), pos(i), pos(i + 3)); });
  pts.forEach((p, i) => { const q = pos(i); p.y = heightAt ? heightAt(q.x, q.z) : 0; p.bank = heightAt ? (heightAt(q.x + p.lx * 1.5, q.z + p.lz * 1.5) - heightAt(q.x - p.lx * 1.5, q.z - p.lz * 1.5)) / 3 : 0; });
  pts.forEach((p, i) => { p.kv = (at(i - 3).y - 2 * p.y + at(i + 3).y) / (3 * step) ** 2; });
  return { points: pts, count, length: run, step: run / count, half: road.half, at, linePoint: pos };
}

/** Fastest speed at each point for a car: corner limit, then braking and traction passes. */
export function speedProfile(track, tuning, { grip = 1, brake = 0.92, power = 1 } = {}) {
  const { points, count, step } = track, G = 9.81, v = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Crests unload the tyres and off-camber turns push outwards; both cost corner speed.
    const p = points[i], k = Math.max(1e-4, Math.abs(p.lk)), mu = tuning.grip * grip * 0.93, base = mu * G - p.bank * Math.sign(p.lk) * G, lift = tuning.down * mu * G / tuning.top ** 2 + mu * Math.min(0, p.kv);
    v[i] = Math.min(tuning.top * 0.98, Math.sqrt(Math.max(base, 2) / Math.max(k - lift, 9 / tuning.top ** 2)));
  }
  for (let pass = 0; pass < 2; pass++) for (let i = count * 2; i-- > 0;) { const a = i % count, b = (i + 1) % count; v[a] = Math.min(v[a], Math.sqrt(v[b] ** 2 + 2 * tuning.grip * G * brake * 0.86 * step)); }
  for (let i = 0; i < count * 2; i++) { const a = i % count, b = (i + 1) % count, acc = Math.min(tuning.power * power / tuning.mass / Math.max(8, v[a]), G * 0.95); v[b] = Math.min(v[b], Math.sqrt(v[a] ** 2 + 2 * acc * step)); }
  return v;
}

/** Where a point lies on the track. hint keeps the search local, so crossing sections never confuse it. */
export function locate(track, x, z, hint = -1, out = {}) {
  const { points, count, step } = track, span = hint < 0 ? count / 2 : 14;
  let best = Infinity, i = 0;
  for (let k = -Math.floor(span); k <= span; k++) { const j = wrap((hint < 0 ? 0 : hint) + k, count), p = points[j], d = (x - p.x) ** 2 + (z - p.z) ** 2; if (d < best) { best = d; i = j; } }
  const p = points[i], dx = x - p.x, dz = z - p.z, along = clamp(dx * p.tx + dz * p.tz, -step, step);
  out.i = i; out.s = wrap(p.s + along, track.length); out.side = dx * p.lx + dz * p.lz; out.dist = Math.sqrt(best);
  return out;
}

/** Counts distance, laps and direction for one car. */
export function createProgress(track, laps) {
  const where = { i: 0, s: 0, side: 0, dist: 0 };
  const p = {
    where, dist: 0, lap: 0, lapTime: 0, laps: [], best: Infinity, time: 0, finished: false, finishTime: 0, wrong: 0, off: 0,
    place(x, z) { locate(track, x, z, -1, where); p.dist = where.s > track.length / 2 ? where.s - track.length : where.s; p.lap = 0; p.lapTime = p.time = 0; p.laps = []; p.best = Infinity; p.finished = false; p.wrong = p.off = 0; return p; },
    /** Returns "lap", "finish" or "". */
    update(x, z, vx, vz, dt) {
      const last = where.s; locate(track, x, z, where.i, where);
      if (where.dist > 60) locate(track, x, z, -1, where);
      let d = where.s - last; if (d > track.length / 2) d -= track.length; else if (d < -track.length / 2) d += track.length;
      // Jumps ahead across the infield do not count.
      p.dist += clamp(d, -30, 30);
      const t = track.points[where.i], along = vx * t.tx + vz * t.tz;
      p.wrong = along < -2.5 ? p.wrong + dt : 0; p.off = Math.abs(where.side) > track.half + 0.6 ? p.off + dt : 0;
      if (p.finished) return "";
      p.time += dt; p.lapTime += dt;
      const lap = Math.floor(p.dist / track.length);
      if (lap <= p.lap) return "";
      // Interpolate the crossing inside the frame for honest times.
      const over = clamp((p.dist - lap * track.length) / Math.max(along, 1), 0, dt), time = p.lapTime - over;
      p.lap = lap; p.laps.push(time); p.lastLap = time; p.lapTime = over; p.newBest = time < p.best; if (p.newBest) p.best = time;
      if (lap >= laps) { p.finished = true; p.finishTime = p.time - over; return "finish"; }
      return "lap";
    },
  };
  return p;
}

export const DIFFICULTY = {
  easy: { label: "Relaxed", skill: 0.84, band: 0.13, errors: 1.7 }, normal: { label: "Club", skill: 0.925, band: 0.075, errors: 1 }, hard: { label: "Expert", skill: 0.985, band: 0.03, errors: 0.45 },
};

/** A rival: follows the line, brakes for corners, looks for gaps, and sometimes gets it wrong. */
export function createDriver(track, car, { skill = 0.92, nerve = 0.5, errors = 1, seed = 1 } = {}) {
  const t = car.tuning, profile = speedProfile(track, t, { grip: 0.97, brake: 0.8 }), input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, tow: 0 };
  let a = seed * 7919 + 13, lane = 0, laneWant = 0, slip = 0, slipKind = 0, nextSlip = 6, stuck = 0, back = 0, burn = 0;
  const rand = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  nextSlip = 5 + rand() * 14;
  return {
    input, profile, get mistake() { return slip > 0 ? slipKind : 0; }, get stuck() { return stuck; },
    /** others: [{car, progress}], gap: metres ahead (+) of the player, band: rubber-band strength. */
    control(dt, progress, others, gap = 0, band = 0.06, boost = 0) {
      const { i, side } = progress.where, v = Math.max(0, car.speed), look = 5.5 + v * 0.42, ahead = Math.round(look / track.step);
      // Traffic: pass on the roomier side, tuck in behind when there is none.
      let limit = Infinity; laneWant *= Math.exp(-0.5 * dt); input.tow = 0;
      for (const o of others) {
        if (o.car === car) continue;
        const d = o.progress.dist - progress.dist, across = o.progress.where.side - side;
        if (d > -1.5 && d < 9 + v * 0.5 && Math.abs(across) < 2.35) {
          const closing = v - o.car.speed, line = track.points[wrap(i + ahead, track.count)].o, room = track.half - 1.2;
          const goLeft = o.progress.where.side < 0 ? 1 : -1, spot = clamp(o.progress.where.side + goLeft * 2.7, -room, room);
          laneWant = spot - line;
          if (d > 2 && d < 5.2 + closing * 0.9 && Math.abs(across) < 1.75) limit = Math.min(limit, Math.max(3, o.car.speed + (d - 4.6) * (0.9 + nerve)));
          if (d > 4 && d < 20 && Math.abs(across) < 1.4) input.tow = 1;
        } else if (Math.abs(d) < 4.6 && Math.abs(across) < 2.6) laneWant = clamp(laneWant - Math.sign(across || 1) * 0.9, -4, 4);
      }
      lane += clamp(laneWant - lane, -4.2 * dt, 4.2 * dt);
      // Mistakes: brake too late, run wide, or lift for no reason.
      nextSlip -= dt * errors; if (slip > 0) slip -= dt; else if (nextSlip < 0) { slip = 0.7 + rand() * 0.9; slipKind = 1 + Math.floor(rand() * 3); nextSlip = 9 + rand() * 20; }
      const wide = slip > 0 && slipKind === 2 ? 1.6 : 0;
      const p = track.points[wrap(i + ahead, track.count)], o = clamp(p.o + lane - Math.sign(p.k) * wide, -track.half + 1, track.half - 1), tx = p.x + p.lx * o, tz = p.z + p.lz * o;
      const angle = angleDiff(Math.atan2(tx - car.x, tz - car.z), car.yaw), reach = Math.hypot(tx - car.x, tz - car.z), need = Math.atan(2 * t.wb * Math.sin(angle) / Math.max(3, reach));
      const lock = t.lock / (1 + (Math.hypot(car.vx, car.vz) / 19) ** 1.35);
      input.steer += (clamp(need / lock * 1.12, -1, 1) - input.steer) * Math.min(1, 14 * dt);
      const horizon = wrap(i + Math.round(v * 0.12 / track.step), track.count);
      let want = profile[horizon] * (skill + clamp(-gap / 120, -1, 1) * band) * (slip > 0 && slipKind === 1 ? 1.1 : slip > 0 && slipKind === 3 ? 0.8 : 1) * (1 - 0.12 * Math.min(1, Math.abs(lane) / 3)) + boost;
      if (Math.abs(angle) > 0.5) want = Math.min(want, 12);
      if (Math.abs(side) > track.half + 0.5) want = Math.min(want, 16);
      want = Math.min(want, limit);
      const e = want - v;
      input.throttle = e > 0 ? clamp(0.25 + e * 0.55, 0, 1) : 0; input.brake = e < -1 ? clamp(-e * 0.28, 0, 1) : 0; input.handbrake = false;
      burn = gap < -70 && e > 6 && Math.abs(input.steer) < 0.2 ? Math.min(1.5, burn + dt) : Math.max(0, burn - dt * 0.5); input.nitro = burn > 0.3 && burn < 1.5;
      // Nose against a wall: reverse out, then carry on.
      stuck = v < 1.5 && input.throttle > 0.3 ? stuck + dt : Math.max(0, stuck - dt * 2);
      if (stuck > 1.2) { back = 1.1; stuck = 0; }
      if (back > 0) { back -= dt; input.throttle = 0; input.brake = 1; input.steer = -input.steer; }
      return input;
    },
  };
}

/** Runs of tight track: {a, b, apex (indices), dir (+1 left), radius}. */
export function findCorners(track, radius = 48) {
  const { points, count, at } = track, tight = i => Math.abs(at(i).k) > 1 / radius, list = [];
  let i = 0; while (i < count && tight(i)) i++;
  for (let n = 0; n < count; n++, i++) {
    if (!tight(i)) continue;
    const c = { a: wrap(i, count), dir: Math.sign(at(i).k), apex: i, radius: 0 }; let peak = 0, gap = 0, last = i;
    for (let j = i; gap < 3 && j < i + count; j++) { if (tight(j) && Math.sign(at(j).k) === c.dir) { last = j; gap = 0; if (Math.abs(at(j).k) > peak) { peak = Math.abs(at(j).k); c.apex = j; } } else gap++; }
    c.b = wrap(last, count); c.apex = wrap(c.apex, count); c.radius = 1 / peak; n += last - i; i = last; list.push(c);
  }
  return list;
}

/** Guard rails where the road bends or the ground falls away: [left, right] flags per point. free(x, z) is false across side roads. */
export function placeRails(track, corners, heightAt, free = () => true) {
  const { points, count, half } = track, rails = [new Uint8Array(count), new Uint8Array(count)];
  points.forEach((p, i) => { for (const side of [0, 1]) { const s = side ? -1 : 1, edge = heightAt(p.x + p.lx * s * half, p.z + p.lz * s * half), out = heightAt(p.x + p.lx * s * (half + 8), p.z + p.lz * s * (half + 8)); if (edge - out > 1.7) rails[side][i] = 1; } });
  for (const c of corners) { const n = wrap(c.b - c.a, count) + 9; for (let j = -2; j < n; j++) rails[c.dir > 0 ? 1 : 0][wrap(c.a + j, count)] = 1; }
  for (const side of [0, 1]) {
    const r = rails[side], s = side ? -1 : 1;
    // Close short gaps, drop stubs, then open the junctions.
    for (let pass = 0; pass < 2; pass++) { const want = pass ? 1 : 0; for (let i = 0; i < count; i++) if (r[i] === want && r[wrap(i - 1, count)] !== want) { let n = 0; while (n < count && r[wrap(i + n, count)] === want) n++; if (n < 5) for (let j = 0; j < n; j++) r[wrap(i + j, count)] = 1 - want; } }
    points.forEach((p, i) => { if (!free(p.x + p.lx * s * (half + 1.4), p.z + p.lz * s * (half + 1.4))) r[i] = 0; });
  }
  return rails;
}
export const RAIL = 1.15;
/** Keep a car inside the rails. Returns the closing speed of a hit, or 0. */
export function hitRails(car, track, where, rails, reach = RAIL) {
  const p = track.points[where.i], limit = track.half + reach, [hw, hl] = car.tuning.half, f = Math.sin(car.yaw), g = Math.cos(car.yaw); let hit = 0;
  if (Math.abs(where.side) < limit - hl - 0.4 || Math.abs(where.side) > limit + 2.5) return 0;
  const s = where.side > 0 ? 1 : -1; if (!rails[s > 0 ? 0 : 1][where.i]) return 0;
  // The rail follows the bend, so measure against the local arc rather than the tangent.
  for (const e of [1, -1]) {
    const ox = g * hw, oz = -f * hw, flank = Math.sign(ox * p.lx + oz * p.lz) * s || 1, px = car.x + f * hl * e + ox * flank, pz = car.z + g * hl * e + oz * flank;
    const dx = px - p.x, dz = pz - p.z, along = dx * p.tx + dz * p.tz, over = (dx * p.lx + dz * p.lz - 0.5 * p.k * along * along) * s - limit;
    if (over <= 0) continue;
    const nx = -s * (p.lx + p.tx * p.k * along), nz = -s * (p.lz + p.tz * p.k * along), l = Math.hypot(nx, nz), before = car.hit; car.hit = 0;
    car.bump(nx / l, nz / l, over, px, pz, 0.12); hit = Math.max(hit, car.hit); car.hit = Math.max(before, car.hit);
  }
  return hit;
}

/** The paving mesh is laid with a crown above the height map; o is the distance from the centre line. */
export const roadCrown = (o, half) => (Math.abs(o) < half ? 0.045 * (1 - (o / half) ** 2) + 0.012 : 0);

/** How well a car sits in the wake of another, 0..1. */
export function slipstream(car, others) {
  let best = 0; const f = Math.sin(car.yaw), g = Math.cos(car.yaw);
  if (car.speed < 18) return 0;
  for (const o of others) { if (o === car) continue; const dx = o.x - car.x, dz = o.z - car.z, along = dx * f + dz * g, across = Math.abs(dx * g - dz * f); if (along > 3.5 && along < 24 && across < 1.7 && o.speed > 15) best = Math.max(best, (1 - across / 1.7) ** 0.5 * (1 - (along - 3.5) / 20.5)); }
  return best;
}
/** Nitro: earned by sliding and by following closely, spent on demand. */
export function createNitro(level = 0.35) {
  const n = { level, active: false, from: "", update(dt, want, car, tow) { const slide = Math.min(0.5, car.drift) * Math.min(1, car.speed / 22); n.from = slide > 0.05 ? "drift" : tow > 0.15 ? "slipstream" : ""; n.level = clamp(n.level + (slide * 0.42 + tow * 0.11) * dt, 0, 1); n.active = want && n.level > (n.active ? 0 : 0.08); if (n.active) n.level = Math.max(0, n.level - 0.27 * dt); return n.active; } };
  return n;
}

/** Lap recorder at a fixed rate; frames are [x, y, z, yaw, pitch, roll] packed as integers for storage. */
export function createGhost(rate = 10) {
  let data = [], t = 0; const SCALE = [50, 50, 50, 2000, 2000, 2000], out = new Float32Array(6);
  return {
    begin() { data = []; t = 0; },
    record(dt, pose) { t += dt; while (data.length / 6 <= t * rate) data.push(Math.round(pose.x * 50), Math.round(pose.y * 50), Math.round(pose.z * 50), Math.round(angleDiff(pose.yaw, 0) * 2000), Math.round(pose.pitch * 2000), Math.round(pose.roll * 2000)); },
    take: () => data,
    at(d, time) { const n = d.length / 6, f = clamp(time * rate, 0, n - 1.001), i = Math.floor(f), u = f - i; for (let k = 0; k < 6; k++) { const a = d[i * 6 + k] / SCALE[k], b = d[Math.min(n - 1, i + 1) * 6 + k] / SCALE[k]; out[k] = k === 3 ? a + angleDiff(b, a) * u : a + (b - a) * u; } return out; },
  };
}

/** Order on the road: finishers by time, the rest by distance. */
export function standings(entries) {
  return entries.slice().sort((a, b) => (a.progress.finished !== b.progress.finished ? (a.progress.finished ? -1 : 1) : a.progress.finished ? a.progress.finishTime - b.progress.finishTime : b.progress.dist - a.progress.dist));
}
export const formatTime = t => (isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}` : "–");
