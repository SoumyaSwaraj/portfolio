import { safeSpeed, sweepPedestrians } from "./traffic.js";

// The Alpine measures 1.60 × 3.72 m. Test its rotated chassis against
// the four separating axes of each wall, including the corners on turns.
export const HALF_WIDTH = 0.8;
export const HALF_LENGTH = 1.84;

export function resolveCar(x, z, yaw, y, walls, halfWidth = HALF_WIDTH, halfLength = HALF_LENGTH) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const ax = Math.abs(fx), az = Math.abs(fz);
  const extentX = halfLength * ax + halfWidth * az;
  const extentZ = halfLength * az + halfWidth * ax;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const wall of walls) {
      if (y + 1.38 < wall.minY || y + 0.1 > wall.maxY
        || x + extentX <= wall.minX || x - extentX >= wall.maxX
        || z + extentZ <= wall.minZ || z - extentZ >= wall.maxZ) continue;
      const w = (wall.maxX - wall.minX) * 0.5;
      const d = (wall.maxZ - wall.minZ) * 0.5;
      const dx = x - wall.minX - w, dz = z - wall.minZ - d;
      const forward = dx * fx + dz * fz, side = dx * fz - dz * fx;
      const frontGap = halfLength + w * ax + d * az - Math.abs(forward);
      const sideGap = halfWidth + w * az + d * ax - Math.abs(side);
      if (frontGap <= 0 || sideGap <= 0) continue;
      const gapX = w + extentX - Math.abs(dx), gapZ = d + extentZ - Math.abs(dz);
      const gap = Math.min(frontGap, sideGap, gapX, gapZ);
      if (gap < 1e-6) continue;
      if (gap === gapX) x += (dx < 0 ? -gap : gap);
      else if (gap === gapZ) z += (dz < 0 ? -gap : gap);
      else if (gap === frontGap) {
        x += fx * (forward < 0 ? -gap : gap);
        z += fz * (forward < 0 ? -gap : gap);
      } else {
        x += fz * (side < 0 ? -gap : gap);
        z -= fx * (side < 0 ? -gap : gap);
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x, z };
}

export function trafficSpeed(car, pedestrians, dt) {
  const limit = safeSpeed(car, pedestrians, dt);
  // A sudden step in front of a moving bumper cannot remove all momentum
  // in one frame. The sweep handles contacts inside emergency stopping range.
  const speed = Math.max(Math.abs(limit), Math.abs(car.speed) - 29 * dt);
  return Math.sign(car.speed) * speed;
}

export function drive(car, dt, input, pedestrians, walls, terrain, grade) {
  const throttle = -input.iz;
  const steps = Math.max(1, Math.ceil(dt * 120));
  const h = dt / steps;
  let braking = false;
  for (let i = 0; i < steps; i++) {
    const prev = { x: car.x, z: car.z };
    const speed = Math.abs(car.speed);
    const slope = grade(car.x, car.z, car.yaw);
    const opposing = throttle * car.speed < 0;
    if (Math.abs(throttle) < 0.04 || opposing) {
      const decel = opposing ? 23 * Math.abs(throttle) : 3.4 + speed * 0.85;
      car.speed = Math.sign(car.speed) * Math.max(0, speed - decel * h);
      braking ||= opposing;
    } else {
      const forward = throttle > 0;
      const climb = Math.max(0, forward ? slope : -slope);
      const pull = (forward ? 12.5 : 7) * throttle / (1 + climb * 2);
      car.speed += (pull - 0.26 * car.speed - slope * 4) * h;
      car.speed = Math.max(-5, Math.min(17, car.speed));
    }
    const lock = 0.63 / (1 + Math.abs(car.speed) * 0.052);
    car.steer += (input.ix * lock - car.steer) * (1 - Math.exp(-(input.ix ? 10.5 : 15) * h));
    car.yaw -= car.speed / 2.35 * Math.tan(car.steer) * h;
    const safe = trafficSpeed(car, pedestrians, h);
    braking ||= Math.abs(safe) + 0.001 < Math.abs(car.speed);
    car.speed = safe;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const x = car.x + fx * safe * h, z = car.z + fz * safe * h;
    const hit = resolveCar(x, z, car.yaw, terrain(x, z), walls);
    car.x = hit.x;
    car.z = hit.z;
    sweepPedestrians(prev, car, pedestrians, h);
    const push = Math.hypot(hit.x - x, hit.z - z);
    if (push > 1e-5) {
      const normal = ((x - hit.x) * fx + (z - hit.z) * fz) / push;
      if (normal * safe > 0) car.speed *= Math.max(0, 1 - normal * normal);
    }
  }
  return braking;
}

// ---- Open country ----------------------------------------------------------
// Grip and rolling drag by surface. Loose ground lets go early but gently.
export const SURFACES = {
  asphalt: { grip: 1, drag: 0.012, loose: 0 }, cobble: { grip: 0.93, drag: 0.016, loose: 0 }, wood: { grip: 0.88, drag: 0.018, loose: 0 },
  grass: { grip: 0.66, drag: 0.055, loose: 0.6 }, dirt: { grip: 0.72, drag: 0.04, loose: 0.8 }, sand: { grip: 0.56, drag: 0.12, loose: 1 }, rock: { grip: 0.74, drag: 0.05, loose: 0.3 },
  snow: { grip: 0.45, drag: 0.05, loose: 0.9 }, ash: { grip: 0.58, drag: 0.08, loose: 1 }, water: { grip: 0.4, drag: 0.45, loose: 0 },
};
// power W, top m/s, grip in g, down = extra g of load at top speed, axles in metres.
export const CAR_TUNING = {
  alpine: { mass: 940, power: 118e3, top: 52, grip: 1.12, down: 0.05, wb: 2.25, track: 1.33, cg: 0.42, front: 0.48, drive: 0, gears: 4, lock: 0.6, spring: 1.75, half: [0.8, 1.84], r: 0.29 },
  gt: { mass: 1280, power: 420e3, top: 76, grip: 1.55, down: 0.9, wb: 2.68, track: 1.67, cg: 0.32, front: 0.5, drive: 0, gears: 6, lock: 0.5, spring: 2.9, half: [0.97, 2.26], r: 0.34 },
  hyper: { mass: 1080, power: 440e3, top: 82, grip: 1.62, down: 1.2, wb: 2.78, track: 1.68, cg: 0.28, front: 0.45, drive: 0, gears: 7, lock: 0.48, spring: 3.2, half: [1.0, 2.32], r: 0.345 },
  rally: { mass: 1230, power: 290e3, top: 62, grip: 1.36, down: 0.3, wb: 2.57, track: 1.58, cg: 0.4, front: 0.52, drive: 0.5, gears: 6, lock: 0.62, spring: 2.0, half: [0.93, 1.98], r: 0.325, looseGrip: 0.35 },
  sedan: { mass: 1450, power: 150e3, top: 56, grip: 1.05, down: 0.02, wb: 2.7, track: 1.52, cg: 0.5, front: 0.56, drive: 1, gears: 6, lock: 0.58, spring: 1.6, half: [0.91, 2.25], r: 0.325 },
  jeep: { mass: 2300, power: 190e3, top: 38, grip: 1.0, down: 0, wb: 2.95, track: 1.76, cg: 0.75, front: 0.5, drive: 0.5, gears: 5, lock: 0.62, spring: 1.5, half: [1.05, 2.4], r: 0.455, looseGrip: 0.3 },
};
const STEP = 1 / 120, G = 9.81, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Four sprung wheels under a rigid body with heave, pitch, roll and yaw.
 * world: { heightAt(x, z), surfaceAt?(x, z, h), colliders?(x, z, r) -> [{x, z, r} | {minX, maxX, minZ, maxZ, minY, maxY}] }
 * Returned object doubles as the car state. step(dt, { throttle, brake, steer -1..1 (+ = left), handbrake, nitro, tow 0..1 (slipstream) }) advances
 * whole 1/120 s ticks and leaves the remainder for next time, so every frame rate drives the same car.
 * Read pose for drawing: it is interpolated between ticks.
 */
export function createCarPhysics(world, kind = "gt", { assist = 1, wet = 0 } = {}) {
  const t = CAR_TUNING[kind] || CAR_TUNING.gt, m = t.mass, k = m / 4 * (2 * Math.PI * t.spring) ** 2, c = 2 * 0.42 * Math.sqrt(k * m / 4);
  const Iz = m * (t.wb * t.wb + t.track * t.track) * 0.115, Ix = m * t.wb * t.wb * 0.2, Ir = m * t.track * t.track * 0.24;
  const zf = t.wb * (1 - t.front), zr = -t.wb * t.front, hx = t.track / 2;
  const wheels = [[hx, zf], [-hx, zf], [hx, zr], [-hx, zr]].map(([x, z]) => ({ x, z, h: 0, gx: 0, gz: 0, load: 0, travel: 0, contact: true, slip: 0, spin: 0, surface: "asphalt" }));
  const s = {
    kind, tuning: t, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0,
    speed: 0, lateral: 0, steer: 0, throttle: 0, brake: 0, gear: 1, rpm: 0.15, shift: 0, nitro: 0, drift: 0, air: 0, landing: 0, hit: 0, hitX: 0, hitZ: 0, loose: 0, grip: 1, wet, assist, wheels,
    pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, travel: [0, 0, 0, 0] },
  };
  const old = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, travel: [0, 0, 0, 0] };
  let rest = 0, tick = 0, braking = false;
  const gearTop = g => t.top * (0.2 + 0.8 * (g / t.gears) ** 1.15) * 1.06;

  function sample() {
    const f = Math.sin(s.yaw), g = Math.cos(s.yaw);
    for (const w of wheels) w.h = world.heightAt(s.x + w.x * g + w.z * f, s.z - w.x * f + w.z * g);
    // Slope from the four contact patches themselves: no extra terrain reads.
    const ahead = ((wheels[0].h + wheels[1].h) - (wheels[2].h + wheels[3].h)) / (2 * t.wb), left = ((wheels[0].h + wheels[2].h) - (wheels[1].h + wheels[3].h)) / (2 * t.track);
    for (const w of wheels) { w.gx = ahead * f + left * g; w.gz = ahead * g - left * f; w.sx = s.x; w.sz = s.z; w.sy = s.yaw; }
    if (world.surfaceAt && tick % 8 === 0) { const w = wheels[(tick / 8) % 4]; w.surface = world.surfaceAt(s.x + w.x * g + w.z * f, s.z - w.x * f + w.z * g, w.h, Math.min(1, (w.gx * w.gx + w.gz * w.gz) * 0.5)); }
  }

  function advance(input) {
    if (tick++ % 2 === 0) sample();
    const f = Math.sin(s.yaw), g = Math.cos(s.yaw), h = STEP;
    const vf = s.vx * f + s.vz * g, vl = s.vx * g - s.vz * f, v = Math.hypot(s.vx, s.vz);
    s.speed = vf; s.lateral = vl;
    s.throttle += (clamp(input.throttle || 0, 0, 1) - s.throttle) * 0.12; s.brake += (clamp(input.brake || 0, 0, 1) - s.brake) * 0.2;
    const slide = v > 4 ? Math.atan2(-vl, Math.abs(vf)) : 0;   // + when the tail hangs out to the right
    // Steering: lock shrinks with speed, and the assist feeds in opposite lock during a slide.
    const lock = t.lock / (1 + (v / 19) ** 1.35), want = clamp(input.steer || 0, -1, 1) * lock - clamp(slide, -0.6, 0.6) * 0.55 * s.assist * Math.min(1, v / 12);
    s.steer += clamp(want - s.steer, -3.4 * h, 3.4 * h);

    // Engine, automatic box, reverse once stopped.
    const reversing = s.brake > 0.1 && s.throttle < 0.1 && vf < 1.2;
    if (s.shift > 0) s.shift -= h;
    else if (vf > gearTop(s.gear) * 0.965 && s.gear < t.gears) { s.gear++; s.shift = 0.11; }
    else if (s.gear > 1 && vf < gearTop(s.gear - 1) * 0.74) { s.gear--; s.shift = 0.07; }
    const rev = clamp(Math.abs(vf) / gearTop(s.gear), 0, 1.05), slipSpin = Math.max(wheels[2].spin, wheels[0].spin * (t.drive > 0.4 ? 1 : 0));
    s.rpm += (clamp(0.16 + rev * 0.84 + slipSpin * 0.25 + (s.air > 0.1 ? s.throttle * 0.2 : 0), 0.14, 1) - s.rpm) * 0.14;
    const curve = 0.72 + 0.42 * rev - 0.2 * rev ** 3, boost = input.nitro ? 1 : 0;
    s.nitro += (boost - s.nitro) * 0.06;
    let drive = s.shift > 0 ? 0 : s.throttle * Math.min(t.power * curve / Math.max(6, Math.abs(vf)), m * G * 1.05) * (vf > t.top ? 0.1 : 1);
    drive += s.nitro * m * 6.2 * (vf < t.top * 1.18 ? 1 : 0);
    let brake = s.brake * m * G * 1.5;
    if (reversing) { drive = vf > -9 ? -s.brake * m * 4.5 : 0; brake = 0; }
    if (s.throttle > 0.1 && vf < -0.5) brake = s.throttle * m * G;
    braking = !reversing && s.brake > 0.08;

    let Fx = 0, Fz = 0, Mz = 0, Fy = -m * G * 1.12, Mp = 0, Mr = 0, contacts = 0, loose = 0, grip = 0, slipMax = 0, dragC = 0;
    const down = t.down * m * G * Math.min(1.3, (v / t.top) ** 2);
    const over = clamp(Math.abs(slide) - 0.05, 0, 1), dyaw = s.yaw;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], rear = i > 1, px = w.x * g + w.z * f, pz = -w.x * f + w.z * g;
      const of = Math.sin(w.sy), og = Math.cos(w.sy);
      const ground = w.h + w.gx * (s.x + px - w.sx - (w.x * og + w.z * of)) + w.gz * (s.z + pz - w.sz - (-w.x * of + w.z * og));
      const corner = s.y - s.pitch * w.z + s.roll * w.x, cornerV = s.vy - s.pitchRate * w.z + s.rollRate * w.x;
      const vx = s.vx + s.yawRate * pz, vz = s.vz - s.yawRate * px;
      const x = ground - corner, share = (rear ? t.front : 1 - t.front) / 2;
      const still = m * G * 1.12 * (rear ? zf : -zr) / t.wb / 2;
      let N = still + down * share * 1.0 + k * x + c * clamp(w.gx * vx + w.gz * vz - cornerV, -3, 3);
      if (x > 0.09) N += k * 5 * (x - 0.09);
      N = clamp(N, 0, m * G * 3.5);
      w.contact = N > 1; w.load = N; w.travel = clamp(x, -0.13, 0.09);
      Fy += N - down * share; Mp -= N * w.z; Mr += N * w.x;
      Mp += down * share * w.z;
      if (!w.contact) { w.slip = 0; w.spin *= 0.98; continue; }
      contacts++;
      const surf = SURFACES[w.surface] || SURFACES.asphalt, mu = t.grip * (surf.grip + (1 - surf.grip) * (surf.loose ? t.looseGrip || 0 : 0)) * (1 - 0.2 * s.wet) * (N / (still + down * share + 1)) ** -0.12;
      loose += surf.loose / 4; grip += surf.grip / 4; dragC += surf.drag * N;
      const a = s.yaw + (rear ? 0 : s.steer), wf = Math.sin(a), wg = Math.cos(a);
      const along = vx * wf + vz * wg, side = vx * wg - vz * wf;
      const angle = Math.atan2(side, Math.abs(along) + 1.2), hand = rear && input.handbrake;
      // Grip rises to a peak near 8 degrees and falls away slowly after it.
      const q = Math.abs(angle) / (0.14 + 0.1 * surf.loose), lateral = q < 1 ? q * (2 - q) : Math.max(0.78, 1 - 0.09 * (q - 1));
      const low = Math.min(1, v / 1.5);
      let lat = -Math.sign(angle) * lateral * low * (hand ? 0.42 : 1), lon = 0;
      const powered = rear ? 1 - t.drive : t.drive;
      lon += drive * powered / 2;
      const stop = Math.min(brake * (rear ? 0.4 : 0.6) / 2, m * Math.abs(along) / h / 4);
      lon -= Math.sign(along) * stop;
      if (hand) lon -= Math.sign(along) * Math.min(mu * N * 0.75, m * Math.abs(along) / h / 4);
      const limit = mu * N;
      lon /= limit;
      // Friction circle, with a little traction control so full throttle stays drivable.
      const cap = drive * powered > 0 && !hand ? 1 - 0.42 * s.assist * Math.min(1, Math.abs(lat)) : 1, asked = Math.abs(lon);
      lon = clamp(lon, -cap, cap);
      w.spin += ((asked > 1.02 && drive * powered > 0 ? Math.min(1, asked - 1) : 0) - w.spin) * 0.15;
      const room = Math.sqrt(Math.max(0.12, 1 - lon * lon * (0.72 + 0.28 * (rear ? 1 : 0))));
      lat *= room * (rear ? 1.06 : 1);
      w.slip += (clamp(Math.max(q * 0.42 - 0.35, w.spin, hand ? Math.min(1, v / 14) : 0, asked > 1.05 ? 0.4 : 0), 0, 1) * Math.min(1, v / 5) - w.slip) * 0.2;
      slipMax = Math.max(slipMax, w.slip);
      const fx = (wf * lon + wg * lat) * limit, fz = (wg * lon - wf * lat) * limit;
      Fx += fx; Fz += fz; Mz += pz * fx - px * fz;
    }
    // Tyre forces act at the ground, below the centre of mass: that is the weight transfer.
    const Fl = Fx * f + Fz * g, Fs = Fx * g - Fz * f;
    Mp -= Fl * t.cg; Mr += Fs * t.cg;
    if (contacts) { const p = contacts / 4; Fx -= m * G * wheels[0].gx * p * 0.8; Fz -= m * G * wheels[0].gz * p * 0.8; }
    const drag = (t.power / (t.top ** 3) * v * v * 0.92 * (1 - 0.35 * (input.tow || 0)) + dragC) / Math.max(v, 0.6) * Math.min(1, v);
    Fx -= s.vx * drag; Fz -= s.vz * drag;
    // Assist: help the nose reach the yaw rate the driver asked for, never beyond what the tyres could hold.
    if (contacts > 2 && v > 3) {
      const hold = t.grip * G * 1.25 * (grip || 1) / v, askedYaw = clamp(vf * Math.tan(clamp(input.steer || 0, -1, 1) * lock) / t.wb, -hold, hold);
      const free = input.handbrake ? 0.25 : 1 - 0.55 * Math.min(1, over * 2.2) * (s.throttle > 0.4 ? 1 : 0.3);
      Mz += (askedYaw - s.yawRate) * Iz * 3.4 * s.assist * free;
      // Spins are no fun: past 45 degrees the tail is pushed back into line.
      if (Math.abs(slide) > 0.75) Mz -= Math.sign(slide) * (Math.abs(slide) - 0.75) * Iz * 26 * s.assist;
    }
    s.vx += Fx / m * h; s.vz += Fz / m * h; s.vy += Fy / m * h;
    s.yawRate += Mz / Iz * h; s.pitchRate += Mp / Ix * h; s.rollRate += Mr / Ir * h;
    if (!contacts) { s.air += h; s.pitchRate += (-s.pitch * 1.4 - s.pitchRate * 0.8) * h; s.rollRate += (-s.roll * 3 - s.rollRate * 1.5) * h; s.yawRate *= 1 - 0.6 * h; }
    else { if (s.air > 0.12) s.landing = Math.max(s.landing, Math.min(1, -s.vy / 7 + s.air * 0.2)); s.air = 0; }
    if (v < 0.35 && s.throttle < 0.05 && !reversing && contacts) { s.vx *= 0.8; s.vz *= 0.8; s.yawRate *= 0.8; }
    s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h;
    s.yaw = dyaw + s.yawRate * h; s.pitch = clamp(s.pitch + s.pitchRate * h, -0.7, 0.7); s.roll = clamp(s.roll + s.rollRate * h, -0.6, 0.6);
    // Never sink: a hard floor for frames where the ground rises faster than the springs.
    const floor = (wheels[0].h + wheels[1].h + wheels[2].h + wheels[3].h) / 4 - 0.16;
    if (s.y < floor) { s.y = floor; if (s.vy < 0) s.vy = 0; }
    s.loose = loose; s.grip = grip; s.drift = contacts && v > 7 ? Math.max(0, Math.abs(slide) - 0.13) : 0;
    s.slip = slipMax;
    if (world.colliders && tick % 2 === 0) collide();
  }

  function bump(nx, nz, depth, px, pz, bounce = 0.22) {
    s.x += nx * depth; s.z += nz * depth;
    const rx = px - s.x, rz = pz - s.z, vx = s.vx + s.yawRate * rz, vz = s.vz - s.yawRate * rx, vn = vx * nx + vz * nz;
    if (vn >= 0) return;
    const rn = rz * nx - rx * nz, j = -(1 + bounce) * vn / (1 / m + rn * rn / Iz);
    const tx = -nz, tz = nx, vt = vx * tx + vz * tz, rub = clamp(-vt * m * 0.12, -j * 0.22, j * 0.22);
    s.vx += (nx * j + tx * rub) / m; s.vz += (nz * j + tz * rub) / m; s.yawRate = clamp(s.yawRate + rn * j / Iz * 0.55, -3.2, 3.2);
    if (-vn > s.hit) { s.hit = -vn; s.hitX = px; s.hitZ = pz; }
  }
  function collide() {
    const [hw, hl] = t.half, f = Math.sin(s.yaw), g = Math.cos(s.yaw);
    for (const o of world.colliders(s.x, s.z, hl + 2)) {
      if (o.r !== undefined) {
        if (o.minY !== undefined && s.y > (o.maxY ?? 9e9)) continue;
        const dx = o.x - s.x, dz = o.z - s.z, a = clamp(dx * f + dz * g, -hl, hl), b = clamp(dx * g - dz * f, -hw, hw);
        const px = s.x + f * a + g * b, pz = s.z + g * a - f * b, ex = px - o.x, ez = pz - o.z, d = Math.hypot(ex, ez);
        if (d >= o.r) continue;
        if (d > 1e-4) bump(ex / d, ez / d, o.r - d, px, pz); else bump(-f, -g, o.r, px, pz);
      } else {
        const r = resolveCar(s.x, s.z, s.yaw, s.y, [o], hw, hl), dx = r.x - s.x, dz = r.z - s.z, d = Math.hypot(dx, dz);
        if (d > 1e-5) { const ax = Math.abs(dx) > Math.abs(dz) ? hl * Math.abs(f) + hw * Math.abs(g) : 0; bump(dx / d, dz / d, d, s.x - dx / d * Math.max(ax, hw), s.z - dz / d * hw); }
      }
    }
  }

  const keys = ["x", "y", "z", "yaw", "pitch", "roll"];
  Object.assign(s, {
    get braking() { return braking; },
    bump,
    place(x, z, yaw, speed = 0) {
      s.x = x; s.z = z; s.yaw = yaw; s.vx = Math.sin(yaw) * speed; s.vz = Math.cos(yaw) * speed;
      s.vy = s.yawRate = s.pitchRate = s.rollRate = s.steer = s.throttle = s.brake = s.air = s.hit = s.landing = s.drift = s.nitro = 0; s.speed = speed; s.gear = 1;
      while (s.gear < t.gears && speed > gearTop(s.gear) * 0.9) s.gear++;
      tick = 0; rest = 0; sample();
      const [a, b, d, e] = wheels.map(w => w.h);
      s.y = (a + b) / 2 * (-zr / t.wb) + (d + e) / 2 * (zf / t.wb); s.pitch = -(a + b - d - e) / (2 * t.wb); s.roll = (a + d - b - e) / (2 * t.track);
      for (const key of keys) old[key] = s.pose[key] = s[key];
      return s;
    },
    step(dt, input) {
      rest += Math.min(dt, 0.1);
      s.landing = 0; s.hit = 0;
      while (rest >= STEP - 1e-9) {
        for (const key of keys) old[key] = s[key];
        for (let i = 0; i < 4; i++) old.travel[i] = wheels[i].travel;
        advance(input);
        rest = Math.max(0, rest - STEP);
      }
      const a = rest / STEP, p = s.pose;
      for (const key of keys) p[key] = old[key] + (s[key] - old[key]) * a;
      for (let i = 0; i < 4; i++) p.travel[i] = old.travel[i] + (wheels[i].travel - old.travel[i]) * a;
      return s;
    },
  });
  return s;
}

/** Push two cars apart and trade momentum. Each is treated as three discs along its length. */
export function collideCars(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, reach = a.tuning.half[1] + b.tuning.half[1];
  if (dx * dx + dz * dz > reach * reach || Math.abs(a.y - b.y) > 1.6) return 0;
  const ra = a.tuning.half[0], rb = b.tuning.half[0], la = a.tuning.half[1] - ra, lb = b.tuning.half[1] - rb;
  const af = Math.sin(a.yaw), ag = Math.cos(a.yaw), bf = Math.sin(b.yaw), bg = Math.cos(b.yaw);
  let depth = 0, nx = 0, nz = 0, px = 0, pz = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const ax = a.x + af * la * i, az = a.z + ag * la * i, ex = b.x + bf * lb * j - ax, ez = b.z + bg * lb * j - az, d = Math.hypot(ex, ez) || 1e-4, o = ra + rb - d;
    if (o > depth) { depth = o; nx = ex / d; nz = ez / d; px = ax + nx * ra; pz = az + nz * ra; }
  }
  if (!depth) return 0;
  const total = a.tuning.mass + b.tuning.mass, wa = b.tuning.mass / total, wb = a.tuning.mass / total;
  a.x -= nx * depth * wa; a.z -= nz * depth * wa; b.x += nx * depth * wb; b.z += nz * depth * wb;
  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (vn >= 0) return 0;
  const j = -1.25 * vn;
  a.vx -= nx * j * wa; a.vz -= nz * j * wa; b.vx += nx * j * wb; b.vz += nz * j * wb;
  // A nudge turns the car, but not enough to end anyone's race.
  a.yawRate = clamp(a.yawRate - ((pz - a.z) * nx - (px - a.x) * nz) * j * 0.05, -2, 2); b.yawRate = clamp(b.yawRate + ((pz - b.z) * nx - (px - b.x) * nz) * j * 0.05, -2, 2);
  a.hit = Math.max(a.hit, -vn); b.hit = Math.max(b.hit, -vn); a.hitX = b.hitX = px; a.hitZ = b.hitZ = pz;
  return -vn;
}
