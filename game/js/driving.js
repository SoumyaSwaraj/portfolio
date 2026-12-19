import { safeSpeed, sweepPedestrians } from "./traffic.js";

// The Alpine measures 1.568 × 3.310 m. Test its rotated chassis against
// the four separating axes of each wall, including the corners on turns.
export const HALF_WIDTH = 0.8;
export const HALF_LENGTH = 1.66;

export function resolveCar(x, z, yaw, y, walls) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const ax = Math.abs(fx), az = Math.abs(fz);
  const extentX = HALF_LENGTH * ax + HALF_WIDTH * az;
  const extentZ = HALF_LENGTH * az + HALF_WIDTH * ax;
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
      const frontGap = HALF_LENGTH + w * ax + d * az - Math.abs(forward);
      const sideGap = HALF_WIDTH + w * az + d * ax - Math.abs(side);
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
