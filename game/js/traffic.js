// Metres, seconds. Both checks take pedestrians at the START of the vehicle step.
const HALF_WIDTH = 0.85;
const HALF_LENGTH = 1.65;
const RADIUS = 0.38;
const STOP_GAP = 0.65;
const HEADWAY = 0.7;
const RECOVERY = 1.4;
const DRAG = 3.6;

function sameLevel(car, ped) {
  return Math.abs((car.y ?? 0) - (ped.y ?? 0)) < 1.5;
}

function overlapWindow(offset, velocity, extent) {
  if (Math.abs(velocity) < 1e-8) return Math.abs(offset) <= extent ? [-Infinity, Infinity] : null;
  const center = -offset / velocity;
  const half = extent / Math.abs(velocity);
  return [center - half, center + half];
}

// Sweep the pedestrian disc in car space. Both axes must overlap at the SAME
// time; a person who clears the lane before the bumper arrives is safe.
function contactTime(x, z, vx, vz) {
  const side = overlapWindow(x, vx, HALF_WIDTH + RADIUS);
  const length = overlapWindow(z, vz, HALF_LENGTH + RADIUS);
  if (!side || !length) return Infinity;
  const enter = Math.max(0, side[0], length[0]);
  const exit = Math.min(side[1], length[1]);
  if (enter > exit) return Infinity;

  // The expanded box has round corners. Refine a corner entry against
  // the actual bumper corner so a diagonal near miss isn't a strike.
  const px = x + vx * enter;
  const pz = z + vz * enter;
  const dx = Math.abs(px) - HALF_WIDTH;
  const dz = Math.abs(pz) - HALF_LENGTH;
  if (dx <= 0 || dz <= 0) return enter;
  const outside = dx * dx + dz * dz - RADIUS * RADIUS;
  if (outside <= 0) return enter;
  const dot = dx * Math.sign(px) * vx + dz * Math.sign(pz) * vz;
  const speed2 = vx * vx + vz * vz;
  const discriminant = dot * dot - speed2 * outside;
  if (dot >= 0 || discriminant < 0) return Infinity;
  const hit = enter + (-dot - Math.sqrt(discriminant)) / speed2;
  return hit <= exit ? hit : Infinity;
}

// Positive root of gap = speed * delay + speed² / (2 * braking).
function stoppingSpeed(gap, delay, braking) {
  const b = braking * delay;
  return Math.sqrt(b * b + 2 * braking * gap) - b;
}

// Apply after acceleration/steering, before integrating the signed velocity.
export function safeSpeed(car, pedestrians, dt, braking = 20) {
  const speed = Math.abs(car.speed);
  if (!speed || dt <= 0 || braking <= 0) return car.speed;
  const sign = Math.sign(car.speed);
  const fx = Math.sin(car.yaw) * sign;
  const fz = Math.cos(car.yaw) * sign;
  const response = HEADWAY + dt;
  let available = Infinity;
  for (const ped of pedestrians) {
    if (!sameLevel(car, ped)) continue;
    const dx = ped.x - car.x;
    const dz = ped.z - car.z;
    const ahead = dx * fx + dz * fz;
    const vx = ped.vx ?? 0;
    const vz = ped.vz ?? 0;
    const closing = speed - (vx * fx + vz * fz);
    if (ahead < 0 || closing <= 0) continue;
    const t = contactTime(dx * fz - dz * fx, ahead, vx * fz - vz * fx, -closing);
    available = Math.min(available, t - STOP_GAP / Math.max(speed, closing));
  }

  // Rate-limit normal braking, but always leave enough distance to stop
  // after this step, even if the controller keeps reapplying throttle.
  if (available >= response + speed / (2 * braking)) return car.speed;
  const gap = Math.max(0, speed * available);
  const target = stoppingSpeed(gap, response, braking);
  if (target < 0.05) return 0;
  const emergency = stoppingSpeed(gap, dt, braking);
  return sign * Math.min(emergency, Math.max(target, speed - braking * dt));
}

// Use actual displacement (including wall slides), not the intended route.
// Leave unhit pedestrians alone; a hit replaces their motion at contact.
export function sweepPedestrians(previous, car, pedestrians, dt) {
  if (dt <= 0) return 0;
  const vx = (car.x - previous.x) / dt;
  const vz = (car.z - previous.z) / dt;
  const travelSpeed = Math.hypot(vx, vz);
  const speed = Math.min(travelSpeed, Math.abs(car.speed));
  if (speed < 0.5) return 0;
  const fx = Math.sin(car.yaw);
  const fz = Math.cos(car.yaw);
  const kick = Math.min(9, speed * 0.6);
  let hits = 0;
  for (const ped of pedestrians) {
    if (ped.impactTime > 0 || !sameLevel(car, ped)) continue;
    const dx = ped.x - previous.x;
    const dz = ped.z - previous.z;
    const dvx = (ped.vx ?? 0) - vx;
    const dvz = (ped.vz ?? 0) - vz;
    const t = contactTime(dx * fz - dz * fx, dx * fx + dz * fz,
      dvx * fz - dvz * fx, dvx * fx + dvz * fz);
    if (t > dt || (t === 0 && dx * dvx + dz * dvz >= 0)) continue;

    // Deflect off-centre contacts outwards in the actual direction of travel.
    const offset = ((dx + dvx * t) * vz - (dz + dvz * t) * vx) / travelSpeed;
    const side = Math.max(-1, Math.min(1, offset / HALF_WIDTH)) * 0.6;
    ped.x += (ped.vx ?? 0) * t;
    ped.z += (ped.vz ?? 0) * t;
    ped.vx = (vx + side * vz) * kick / travelSpeed;
    ped.vz = (vz - side * vx) * kick / travelSpeed;
    ped.impactTime = RECOVERY;
    ped.impactTilt = 0.15;
    hits++;
  }
  return hits;
}

// Call once per pedestrian per tick. Even the final recovery tick consumes
// movement; normal controls/AI resume on the next call.
export function recoverPedestrian(ped, dt, resolve, groundHeight) {
  if (!(ped.impactTime > 0)) return false;
  if (dt <= 0) return true;
  const elapsed = Math.min(dt, ped.impactTime);
  const decay = Math.exp(-DRAG * elapsed);
  const distanceFactor = (1 - decay) / DRAG;
  const steps = Math.max(1, Math.ceil(Math.hypot(ped.vx, ped.vz) * distanceFactor / 0.2));
  for (let i = 0; i < steps; i++) {
    const pos = resolve(ped.x + ped.vx * distanceFactor / steps,
      ped.z + ped.vz * distanceFactor / steps, ped.y ?? 0);
    ped.x = pos.x;
    ped.z = pos.z;
    ped.y = groundHeight(ped.x, ped.z);
  }
  ped.impactTime -= elapsed;
  ped.vx = ped.impactTime > 0 ? ped.vx * decay : 0;
  ped.vz = ped.impactTime > 0 ? ped.vz * decay : 0;
  const fall = Math.min(1, 0.12 + (RECOVERY - ped.impactTime) / 0.16);
  const rise = Math.min(1, ped.impactTime / 0.55);
  ped.impactTilt = 1.25 * fall * rise * rise * (3 - 2 * rise);
  return true;
}
