// Flight model, stunt scoring and chase camera. No THREE import, so the same
// code runs in node tests. Body axes: +z nose, +y up, pilot's right is -x.
import { SEA_Y, RUNWAY, clamp, heightAt, normalAt, surfaceAt } from "./world-map.js";

const G = 9.81;
export const CRAFT = {
  biplane: {
    name: "Tiger biplane", cruise: 46, stall: 17, thrust: 12.5, boost: 1.75, drag: 0.0029, induced: 0.11, path: 0.24,
    roll: 2.5, pitch: 1.35, yaw: 0.55, maxG: 5.5, gear: 1.3, span: 8.2, crit: 0.29, takeoff: 22, idle: 0.24, camera: [15, 4.1], response: 6.5,
  },
  jet: {
    name: "Skyshield jet", cruise: 100, stall: 30, thrust: 21, boost: 1.95, drag: 0.00092, induced: 0.034, path: 0.2,
    roll: 3.7, pitch: 1.5, yaw: 0.4, maxG: 8.5, gear: 1.8, span: 8.6, crit: 0.31, takeoff: 40, idle: 0.3, camera: [21, 5.2], response: 8,
  },
};
export const STRIPS = [
  { id: "runway", x: RUNWAY.x, z: RUNWAY.z, y: RUNWAY.y, half: RUNWAY.half, length: RUNWAY.length, yaw: RUNWAY.yaw },
  { id: "town", x: 68, z: 68, y: 0, half: 6, length: 24, yaw: -Math.PI / 2 },
];
export const TERRAIN = { heightAt, normalAt, surfaceAt, seaAt: () => SEA_Y };

const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * step(dt, input, world). input: {pitch, roll, yaw (-1..1, + is nose up / right), throttle (0..1), boost, brake,
 * aim: {x, y, z} | null (unit direction to fly towards), assist (default true), trick: 0 | -1 | 1 (aileron roll)}.
 * world: {heightAt, normalAt, seaAt, surfaceAt?, colliders?(x, z, r), walls?, wakes?}. Defaults to the shared map.
 */
export function createFlight(kind = "biplane", start = {}) {
  const c = CRAFT[kind], kL = 1 / (c.path * c.cruise);
  const s = {
    kind, x: 0, y: 60, z: 0, vx: 0, vy: 0, vz: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, rx: -1, ry: 0, rz: 0,
    yaw: 0, pitch: 0, roll: 0, speed: 0, vs: 0, agl: 0, ground: 0, overSea: false, alpha: 0, g: 1,
    throttle: 0.6, power: 0.6, rpm: 0.6, boost: 1, boosting: false, slip: 0, stall: 0, buffet: 0, grounded: false, landed: "",
    hp: 1, alive: true, wp: 0, wq: 0, wr: 0, pitchIn: 0, rollIn: 0, yawIn: 0, gear: 1, time: 0, trick: 0,
  };
  const events = [];
  let graze = 0, trickLeft = 0, trickDir = 0, airTime = 0;
  const emit = (type, value = 0) => { if (events.length < 32) events.push({ type, x: s.x, y: s.y, z: s.z, value }); };

  function axes() {
    const { qx: x, qy: y, qz: z, qw: w } = s;
    s.fx = 2 * (x * z + w * y); s.fy = 2 * (y * z - w * x); s.fz = 1 - 2 * (x * x + y * y);
    s.ux = 2 * (x * y - w * z); s.uy = 1 - 2 * (x * x + z * z); s.uz = 2 * (y * z + w * x);
    s.rx = -(1 - 2 * (y * y + z * z)); s.ry = -2 * (x * y + w * z); s.rz = -2 * (x * z - w * y);
    s.yaw = Math.atan2(s.fx, s.fz);
    s.pitch = Math.asin(clamp(s.fy, -1, 1));
    // Horizontal right (h) and its perpendicular up, both square to the nose.
    const hl = Math.hypot(s.fx, s.fz) || 1e-6, hx = -s.fz / hl, hz = s.fx / hl;
    s.roll = Math.atan2(s.ux * hx + s.uz * hz, s.rx * hx + s.rz * hz);
  }
  function setAngles(yaw, pitch, roll) {
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(-pitch / 2), sp = Math.sin(-pitch / 2), cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
    // q = yaw(y) * pitch(x) * roll(z)
    const ax = cy * sp, ay = sy * cp, az = -sy * sp, aw = cy * cp;
    s.qx = ax * cr + ay * sr; s.qy = ay * cr - ax * sr; s.qz = az * cr + aw * sr; s.qw = aw * cr - az * sr;
    axes();
  }
  function spin(wx, wy, wz, dt) {
    const l = Math.hypot(wx, wy, wz) * dt;
    if (l < 1e-9) return;
    const k = Math.sin(l / 2) / (l / dt), dw = Math.cos(l / 2), dx = wx * k, dy = wy * k, dz = wz * k;
    const { qx: x, qy: y, qz: z, qw: w } = s;
    let nx = dw * x + dx * w + dy * z - dz * y, ny = dw * y + dy * w + dz * x - dx * z;
    let nz = dw * z + dz * w + dx * y - dy * x, nw = dw * w - dx * x - dy * y - dz * z;
    const n = 1 / Math.hypot(nx, ny, nz, nw);
    s.qx = nx * n; s.qy = ny * n; s.qz = nz * n; s.qw = nw * n;
  }
  function place({ x = 0, y, z = 0, yaw = 0, pitch = 0, speed, grounded = false } = {}, world = TERRAIN) {
    s.x = x; s.z = z;
    s.ground = Math.max(world.heightAt(x, z), SEA_Y);
    s.grounded = grounded;
    s.y = grounded ? s.ground + c.gear : y ?? s.ground + 60;
    setAngles(yaw, pitch, 0);
    s.speed = speed ?? (grounded ? 0 : c.cruise);
    s.vx = s.fx * s.speed; s.vy = s.fy * s.speed; s.vz = s.fz * s.speed;
    s.wp = s.wq = s.wr = s.stall = s.buffet = s.slip = 0;
    s.throttle = s.power = grounded ? 0 : 0.62; s.boost = 1; s.hp = 1; s.alive = true; s.gear = grounded ? 1 : 0;
    graze = trickLeft = airTime = 0;
    events.length = 0;
  }
  function crash(severity, water) {
    if (graze > 0 || !s.alive) return;
    graze = 0.5;
    s.hp = Math.max(0, s.hp - severity);
    if (s.hp <= 0) { s.alive = false; emit(water ? "ditch" : "destroyed", severity); } else emit("graze", severity);
  }

  function taxi(dt, input, world) {
    const boosted = s.boosting ? c.boost : 1;
    s.speed += (s.power * c.thrust * 0.8 * boosted - c.drag * s.speed * s.speed - (s.power < 0.05 ? 1.1 : 0.25) - (input.brake || s.throttle < 0.02 ? 8.5 : 0)) * dt;
    s.speed = Math.max(0, s.speed);
    const turn = clamp(s.speed * 0.16, 0, 0.9) / (1 + s.speed * 0.045);
    const steer = clamp((input.roll || 0) + (input.yaw || 0), -1, 1);
    const yaw = s.yaw - steer * turn * dt;
    s.x += Math.sin(yaw) * s.speed * dt; s.z += Math.cos(yaw) * s.speed * dt;
    const h = world.heightAt(s.x, s.z), ahead = world.heightAt(s.x + Math.sin(yaw) * 3, s.z + Math.cos(yaw) * 3);
    const lift = s.speed > c.takeoff * 0.8 ? 0.07 : 0;
    setAngles(yaw, damp(s.pitch, clamp((ahead - h) / 3, -0.3, 0.35) + lift, 8, dt), damp(s.roll, 0, 8, dt));
    s.vy = (h + c.gear - s.y) / Math.max(dt, 1e-3);
    s.y = h + c.gear; s.ground = h; s.agl = 0; s.overSea = false;
    s.vx = s.fx * s.speed; s.vz = s.fz * s.speed;
    s.wp = s.wq = s.wr = s.alpha = s.stall = 0; s.g = 1;
    s.buffet = clamp(s.speed / c.takeoff, 0, 1) * 0.12;
    if (h < SEA_Y - 0.3) { s.grounded = false; s.speed *= 0.5; crash(1, true); return; }
    // The wings do the work once fast enough: easy to unstick, impossible to miss.
    if (s.speed > c.takeoff && ((input.pitch || 0) > 0.15 || s.speed > c.takeoff * 1.3 || input.aim?.y > 0.06)) {
      setAngles(yaw, Math.max(s.pitch, 0.13), 0);
      s.grounded = false; s.landed = ""; airTime = 0;
      s.vx = s.fx * s.speed; s.vy = 2.2; s.vz = s.fz * s.speed; s.y += 0.15;
      emit("takeoff", s.speed);
    }
  }

  function fly(dt, input, world) {
    airTime += dt;
    const v = Math.max(1, Math.hypot(s.vx, s.vy, s.vz)), vf = s.vx * s.fx + s.vy * s.fy + s.vz * s.fz;
    const vu = s.vx * s.ux + s.vy * s.uy + s.vz * s.uz, vr = s.vx * s.rx + s.vy * s.ry + s.vz * s.rz;
    const alpha = Math.atan2(-vu, Math.max(vf, 1)), over = Math.abs(alpha) / c.crit;
    s.alpha = alpha;

    // ---- control law
    const authority = clamp((v / c.stall) ** 2 * 0.42, 0.12, 1);
    const qMax = Math.min(c.pitch * authority, c.maxG * G / v);
    const assist = input.assist !== false;
    let p = 0, q = 0, r = 0, wy = 0;
    const pitchIn = clamp(input.pitch || 0, -1, 1), rollIn = clamp(input.roll || 0, -1, 1), yawIn = clamp(input.yaw || 0, -1, 1);
    if (input.trick && trickLeft <= 0) { trickDir = Math.sign(input.trick); trickLeft = Math.PI * 2; }
    if (trickLeft > 0) {
      // Barrel roll: a full aileron roll with a little pull draws a corkscrew.
      p = trickDir * c.roll * 1.45 * Math.max(0.6, authority); q = qMax * 0.3;
      trickLeft -= Math.abs(s.wp) * dt;
      s.trick = trickDir;
    } else {
      s.trick = 0;
      const steep = Math.abs(s.pitch) > 0.95, inverted = Math.abs(s.roll) > 1.75;
      if (input.aim) {
        const a = input.aim, ar = a.x * s.rx + a.y * s.ry + a.z * s.rz, au = a.x * s.ux + a.y * s.uy + a.z * s.uz, af = a.x * s.fx + a.y * s.fy + a.z * s.fz;
        const err = Math.acos(clamp(af, -1, 1)), pull = clamp((err - 0.05) / 0.3, 0, 1);
        const seek = Math.atan2(ar, Math.max(au, 0.02) + (af < 0 ? 0.6 : 0.12)), level = -wrap(s.roll);
        p = clamp((level * (1 - pull) + seek * pull * 1.15) * 3.4, -1, 1) * c.roll * authority;
        q = clamp(au * 4.2 + (Math.abs(s.roll) < 1.4 ? (1 / Math.max(0.35, Math.cos(s.roll)) - 1) * 0.35 : 0), -0.55, 1) * qMax;
        r = clamp(ar * 2.6, -1, 1) * c.yaw * authority;
      } else if (assist) {
        if (steep || inverted) {
          p = rollIn ? rollIn * c.roll * 0.75 * authority : Math.abs(pitchIn) > 0.25 ? 0 : clamp(-wrap(s.roll) * 2.2, -1, 1) * c.roll * authority * (steep ? 0.4 : 1);
        } else p = clamp((rollIn * 1.22 - s.roll) * 3.6, -1, 1) * c.roll * authority;
        q = pitchIn * (pitchIn < 0 ? 0.62 : 1) * qMax;
        if (!steep && !inverted) {
          // Coordinated turn about the world's up, plus a gentle return to level flight.
          const bank = clamp(s.roll, -1.3, 1.3);
          wy = -clamp(G * Math.tan(bank) * 1.3 / v, -qMax, qMax) * clamp(1.4 - Math.abs(s.pitch), 0, 1);
          if (Math.abs(pitchIn) < 0.12) q += clamp((clamp(alpha, 0, 0.2) * 0.9 + (airTime < 4.5 && s.throttle > 0.5 ? 0.2 : 0) - s.pitch) * 1.5, -0.5, 0.5) * Math.cos(bank);
        } else if (Math.abs(pitchIn) < 0.12) q += clamp(-s.pitch * 1.2, -0.6, 0.6) * Math.cos(s.roll);
        r = yawIn * c.yaw * authority;
      } else { p = rollIn * c.roll * authority; q = pitchIn * qMax; r = yawIn * c.yaw * authority; }
    }
    if (over > 0.85 && q * alpha > 0) q *= clamp((1.15 - over) / 0.3, assist ? 0 : 0.35, 1);
    const stalled = over > 1 || v < c.stall * 0.92;
    s.stall = damp(s.stall, stalled ? 1 : 0, stalled ? 5 : 2.2, dt);
    if (s.stall > 0.25) { q -= 0.85 * s.stall; p += Math.sin(s.time * 2.3) * 0.7 * s.stall; }
    // Terrain cushion: the assist pulls up before an accidental dive into the ground.
    if (assist && !input.brake && s.vy < -3 && trickLeft <= 0) {
      const eta = s.agl / -s.vy;
      if (eta < 1.5 && s.agl > 0 && !(s.vy > -8 && s.throttle < 0.35)) q = Math.max(q, qMax * clamp(1.5 - eta, 0, 1) * Math.sign(s.uy || 1));
    }
    const k = c.response;
    s.wp = damp(s.wp, p, k, dt); s.wq = damp(s.wq, q, k, dt); s.wr = damp(s.wr, r, k * 0.6, dt);
    // Nose weathervanes into the airflow, so slips die out naturally.
    const vane = 1.1 * clamp(v / c.cruise, 0, 1.4), sx = s.vx / v, sy = s.vy / v, sz = s.vz / v;
    const slipYaw = (sx * s.rx + sy * s.ry + sz * s.rz) * vane;
    spin(
      s.fx * s.wp + s.rx * s.wq - s.ux * (s.wr + slipYaw),
      s.fy * s.wp + s.ry * s.wq - s.uy * (s.wr + slipYaw) + wy,
      s.fz * s.wp + s.rz * s.wq - s.uz * (s.wr + slipYaw), dt);
    axes();
    s.pitchIn = damp(s.pitchIn, clamp(q / qMax, -1, 1), 10, dt); s.rollIn = damp(s.rollIn, clamp(p / c.roll, -1, 1), 10, dt); s.yawIn = damp(s.yawIn, yawIn, 10, dt);

    // ---- forces
    const nearGround = clamp(1 - s.agl / (c.span * 1.2), 0, 1);
    let cl = alpha;
    if (over > 1) cl = Math.sign(alpha) * c.crit * Math.max(0.35, 1 - (over - 1) * 1.6);
    const lift = Math.min(kL * v * v * cl * (1 + 0.35 * nearGround), c.maxG * 1.5 * G);
    const ceiling = clamp(1 - (s.y - 620) / 320, 0.15, 1);
    let wake = 0;
    if (world.wakes) for (const w of world.wakes) {
      const dx = s.x - w.x, dy = s.y - w.y, dz = s.z - w.z, along = -(dx * w.dx + dy * w.dy + dz * w.dz);
      if (along > 6 && along < 95 && Math.hypot(dx + w.dx * along, dy + w.dy * along, dz + w.dz * along) < 7 + along * 0.05) wake = 1;
    }
    s.slip = damp(s.slip, wake, 2.5, dt);
    const thrust = s.power * c.thrust * ceiling * (s.boosting ? c.boost : 1) * (1 + s.slip * 0.55);
    const dragA = (c.drag * (1 + 2.6 * (input.brake ? 1 : 0) + s.stall * 3) + c.induced * cl * cl * (1 - 0.4 * nearGround)) * v;
    // Lift acts square to the airflow, in the plane of the wings.
    let lx = s.ux - sx * (s.ux * sx + s.uy * sy + s.uz * sz), ly = s.uy - sy * (s.ux * sx + s.uy * sy + s.uz * sz), lz = s.uz - sz * (s.ux * sx + s.uy * sy + s.uz * sz);
    const ll = 1 / Math.max(1e-4, Math.hypot(lx, ly, lz)); lx *= ll; ly *= ll; lz *= ll;
    const side = -vr * Math.min(3.2 * v / c.cruise, 6);
    s.vx += (s.fx * thrust + lx * lift - s.vx * dragA + s.rx * side) * dt;
    s.vy += (s.fy * thrust + ly * lift - s.vy * dragA + s.ry * side - G) * dt;
    s.vz += (s.fz * thrust + lz * lift - s.vz * dragA + s.rz * side) * dt;
    s.g = damp(s.g, lift / G, 9, dt);
    s.buffet = damp(s.buffet, clamp((over - 0.72) * 1.6, 0, 1) + s.stall * 0.6 + (s.boosting ? 0.1 : 0) + s.slip * 0.15, 8, dt);
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    s.speed = Math.hypot(s.vx, s.vy, s.vz); s.vs = s.vy;
    contact(world);
  }

  function contact(world) {
    const land = world.heightAt(s.x, s.z), sea = world.seaAt ? world.seaAt(s.x, s.z) : SEA_Y;
    s.overSea = land < sea; s.ground = s.overSea ? sea : land;
    const wing = Math.abs(s.ry) * c.span * 0.5;
    s.agl = s.y - c.gear * clamp(s.uy, 0.35, 1) - s.ground;
    if (s.agl <= 0 || (wing > 1 && s.y - wing < s.ground)) {
      if (s.overSea) {
        const fast = s.speed > c.stall * 1.05;
        if (fast && s.vy > -9 && Math.abs(s.roll) < 0.75) {
          if (graze <= 0) { emit("skip", s.speed); graze = 0.35; }
          s.y = s.ground + c.gear + 0.05; s.vy = Math.max(1.6, -s.vy * 0.5); s.vx *= 0.955; s.vz *= 0.955;
          setAngles(s.yaw, Math.max(s.pitch, 0.05), s.roll * 0.6);
        } else { s.y = s.ground + 0.6; s.vx *= 0.3; s.vz *= 0.3; s.vy = 0; crash(1, true); }
        return;
      }
      const n = world.normalAt(s.x, s.z), vn = s.vx * n.x + s.vy * n.y + s.vz * n.z;
      if (n.y > 0.95 && Math.abs(s.roll) < 0.55 && s.pitch > -0.3 && s.pitch < 0.6 && vn > -8.5 && s.uy > 0) {
        s.grounded = true; s.speed = Math.hypot(s.vx, s.vz); s.throttle = Math.min(s.throttle, 0.35);
        s.y = land + c.gear;
        const strip = STRIPS.find(t => Math.hypot(s.x - t.x, s.z - t.z) < t.length / 2 + 20);
        s.landed = strip?.id || "field";
        if (airTime > 1.5) emit("touchdown", clamp(1 + vn / 8.5, 0, 1));
        return;
      }
      s.y = Math.max(s.y, s.ground + c.gear * 0.8 + 0.1);
      const into = Math.min(vn, -2);
      s.vx -= n.x * into * 1.35; s.vy -= n.y * into * 1.35; s.vz -= n.z * into * 1.35;
      const keep = clamp(1 + vn * 0.012, 0.45, 0.95);
      s.vx *= keep; s.vy *= keep; s.vz *= keep;
      const flat = Math.hypot(s.vx, s.vz);
      setAngles(Math.atan2(s.vx, s.vz), Math.max(Math.atan2(s.vy, flat), 0.05), s.roll * 0.4);
      crash(vn < -26 ? 1 : 0.12 + -vn * 0.022, false);
      return;
    }
    if (s.agl > 45) return;
    let hit = 0;
    if (world.walls) for (const w of world.walls) {
      if (s.x > w.minX - 1.5 && s.x < w.maxX + 1.5 && s.z > w.minZ - 1.5 && s.z < w.maxZ + 1.5 && s.y - 0.8 < (w.maxY ?? 6) && s.y + 1 > (w.minY ?? 0)) { hit = 0.3; break; }
    }
    if (!hit && world.colliders) {
      const list = world.colliders(s.x, s.z, 3);
      if (list) for (const t of list) if (Math.hypot(s.x - t.x, s.z - t.z) < (t.r || 0.5) + 1.4 && s.y - 1 < (t.top ?? t.y + (t.h ?? 6))) { hit = 0.14; break; }
    }
    if (hit && graze <= 0) { s.vx *= 0.72; s.vz *= 0.72; s.vy = Math.max(s.vy, 7); setAngles(s.yaw, Math.max(s.pitch, 0.18), s.roll * 0.5); crash(hit, false); }
  }

  function step(dt, input = {}, world = TERRAIN) {
    if (!(dt > 0)) return s;
    dt = Math.min(dt, 0.1);
    const n = Math.ceil(dt / (1 / 120) - 1e-6), h = dt / n;
    for (let i = 0; i < n; i++) {
      s.time += h; graze = Math.max(0, graze - h);
      if (input.throttle !== undefined) s.throttle = clamp(input.throttle, 0, 1);
      if (!s.alive) { wreck(h, world); continue; }
      s.boosting = !!input.boost && s.boost > (s.boosting ? 0 : 0.08);
      s.boost = clamp(s.boost + (s.boosting ? -h / 5.5 : h / 11), 0, 1);
      s.power = damp(s.power, s.boosting ? 1 : s.throttle, s.boosting ? 4 : 1.8, h);
      s.rpm = damp(s.rpm, clamp(c.idle + s.power * (1 - c.idle) * (0.82 + 0.18 * s.speed / c.cruise) + (s.boosting ? 0.12 : 0), 0, 1.2), 5, h);
      s.gear = damp(s.gear, s.grounded || (s.agl < 25 && s.throttle < 0.4) ? 1 : 0, 1.6, h);
      if (s.grounded) taxi(h, input, world); else fly(h, input, world);
    }
    return s;
  }
  function wreck(dt, world) {
    s.power = damp(s.power, 0, 3, dt); s.vy -= G * dt; s.vx *= Math.exp(-0.5 * dt); s.vz *= Math.exp(-0.5 * dt);
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    spin(s.fx * 3, s.fy * 3, s.fz * 3, dt); axes();
    const h = Math.max(world.heightAt(s.x, s.z), world.seaAt ? world.seaAt(s.x, s.z) : SEA_Y) + 0.6;
    if (s.y < h) { s.y = h; s.vx = s.vy = s.vz = 0; }
    s.speed = Math.hypot(s.vx, s.vy, s.vz);
  }
  place(start);
  return { kind, spec: c, state: s, events, step, place, setAngles, damage(v) { if (s.alive) { s.hp = Math.max(0, s.hp - v); if (s.hp <= 0) { s.alive = false; emit("destroyed", v); } } }, repair(v) { s.hp = Math.min(1, s.hp + v); } };
}

/** Awards for flying well. update() returns an award {name, points, combo} on the frame it is earned, else null. */
export function createStunts() {
  const t = { loop: 0, roll: 0, low: 0, inverted: 0, knife: 0, canyon: 0, wake: 0, cool: 0, combo: 1, timer: 0, score: 0, best: 0, count: 0 };
  const award = { name: "", points: 0, combo: 1 };
  const give = (name, points) => {
    t.combo = t.timer > 0 ? Math.min(5, t.combo + 1) : 1; t.timer = 5;
    award.name = name; award.combo = t.combo; award.points = Math.round(points * t.combo);
    t.score += award.points; t.best = Math.max(t.best, award.points); t.count++;
    return award;
  };
  return {
    state: t,
    event(type, value = 1) {
      if (type === "skip") return give("Water skip", 150);
      if (type === "touchdown") return give(value > 0.72 ? "Butter landing" : "Landing", value > 0.72 ? 400 : 120);
      if (type === "ring") return give("Ring", 100);
      if (type === "takeoff") return null;
      return null;
    },
    update(dt, s, world = TERRAIN) {
      t.timer = Math.max(0, t.timer - dt); t.cool = Math.max(0, t.cool - dt);
      if (!s.alive || s.grounded) { t.loop = t.roll = t.low = t.inverted = t.knife = t.canyon = 0; return null; }
      t.loop = Math.abs(s.wq) > 0.25 && Math.abs(s.wp) < 1.2 ? t.loop + s.wq * dt : t.loop * Math.exp(-3 * dt);
      t.roll = Math.abs(s.wp) > 0.7 ? t.roll + s.wp * dt : t.roll * Math.exp(-4 * dt);
      const fast = s.speed > CRAFT[s.kind].cruise * 0.72;
      t.low = fast && s.agl < 7 ? t.low + dt : 0;
      t.inverted = s.uy < -0.65 ? t.inverted + dt : 0;
      t.knife = Math.abs(s.ry) > 0.9 ? t.knife + dt : 0;
      const wall = d => world.heightAt(s.x + s.rx * d - s.fx * 0, s.z + s.rz * d) > s.y + 2;
      t.canyon = fast && (wall(16) || wall(-16)) ? t.canyon + dt : 0;
      t.wake = s.slip > 0.6 ? t.wake + dt : 0;
      if (Math.abs(t.loop) > 5.7) { const up = t.loop > 0; t.loop = 0; return give(up ? "Loop" : "Outside loop", up ? 500 : 900); }
      if (Math.abs(t.roll) > 5.8) { t.roll = 0; return give(s.agl < 25 ? "Low barrel roll" : "Barrel roll", s.agl < 25 ? 450 : 250); }
      if (t.cool > 0) return null;
      if (t.low > 1) { t.low = 0; t.cool = 1.2; return give(s.overSea ? "Wave skimmer" : "Low pass", 180); }
      if (t.canyon > 0.35) { t.canyon = 0; t.cool = 1.4; return give("Near miss", 260); }
      if (t.inverted > 1.6) { t.inverted = 0; t.cool = 1; return give("Inverted", 220); }
      if (t.knife > 1.2) { t.knife = 0; t.cool = 1; return give("Knife edge", 240); }
      if (t.wake > 1.5) { t.wake = 0; t.cool = 1; return give("Slipstream", 160); }
      return null;
    },
  };
}

/** Chase camera with lag. shake(v) adds trauma. opts: {lookBack, reduced, aspect}. */
export function createChaseCamera(camera, spec = CRAFT.biplane) {
  let cx = 0, cy = 0, cz = 1, ux = 0, uy = 1, uz = 0, px = 0, py = 0, pz = 0, back = 1, trauma = 0, time = 0, fov = 62, ready = false;
  return {
    reset() { ready = false; },
    shake(v) { trauma = Math.min(1, trauma + v); },
    get trauma() { return trauma; },
    update(dt, s, { lookBack = false, reduced = false, zoom = 0, world = TERRAIN } = {}) {
      const v = Math.max(1, s.speed), trust = s.grounded ? 0 : 0.35;
      let tx = s.fx * (1 - trust) + s.vx / v * trust, ty = s.fy * (1 - trust) + s.vy / v * trust, tz = s.fz * (1 - trust) + s.vz / v * trust;
      // Bank follows the horizon in ordinary turns and the aircraft through loops.
      const steep = Math.max(clamp((Math.abs(s.pitch) - 0.75) / 0.5, 0, 1), clamp((-s.uy + 0.1) / 0.6, 0, 1)) * (s.trick ? 0.15 : 1);
      const follow = (reduced ? 0.12 : 0.36) * (1 - steep) + steep;
      if (!ready) { cx = tx; cy = ty; cz = tz; ux = 0; uy = 1; uz = 0; back = lookBack ? -1 : 1; }
      const k = 1 - Math.exp(-5.2 * dt), ku = 1 - Math.exp(-(3.5 + steep * 4) * dt);
      cx += (tx - cx) * k; cy += (ty - cy) * k; cz += (tz - cz) * k;
      ux += (s.ux * follow - ux) * ku; uy += (s.uy * follow + 1 - follow - uy) * ku; uz += (s.uz * follow - uz) * ku;
      const l = 1 / Math.max(1e-4, Math.hypot(cx, cy, cz)), nx = cx * l, ny = cy * l, nz = cz * l;
      let d = nx * ux + ny * uy + nz * uz, ax = ux - nx * d, ay = uy - ny * d, az = uz - nz * d;
      const al = 1 / Math.max(1e-3, Math.hypot(ax, ay, az)); ax *= al; ay *= al; az *= al;
      back = lookBack ? -1 : 1;
      const pace = clamp(s.speed / spec.cruise, 0, 2), portrait = clamp(1.25 - (camera.aspect || 1.6), 0, 0.7);
      const dist = spec.camera[0] * (1 + portrait * 0.35) * (0.9 + pace * 0.12 + (s.boosting ? 0.1 : 0)) * (1 - zoom * 0.45), high = spec.camera[1];
      let gx = s.x - nx * dist * back + ax * high, gy = s.y - ny * dist * back + ay * high, gz = s.z - nz * dist * back + az * high;
      const floor = Math.max(world.heightAt(gx, gz), SEA_Y) + 1.6;
      gy = Math.max(gy, floor);
      px = gx; py = gy; pz = gz; ready = true;
      time += dt; trauma = Math.max(0, trauma - dt * 1.7);
      const shake = reduced ? 0 : (trauma * trauma * 1.1 + s.buffet * 0.14 + Math.max(0, Math.abs(s.g) - 3.5) * 0.02);
      const n = (f, o) => Math.sin(time * f + o) * 0.6 + Math.sin(time * f * 2.3 + o * 1.7) * 0.4;
      camera.position.set(px + n(31, 1) * shake, py + n(37, 4) * shake, pz + n(29, 7) * shake);
      camera.up.set(ax, ay, az);
      const ahead = 60 * back;
      camera.lookAt(s.x + nx * ahead + ax * high * 0.55, s.y + ny * ahead + ay * high * 0.55, s.z + nz * ahead + az * high * 0.55);
      const wide = 60 + portrait * 16 + (reduced ? 0 : clamp(pace - 0.6, 0, 1.2) * 9 + (s.boosting ? 7 : 0)) - zoom * 22;
      fov = damp(fov, wide, 3.2, dt);
      if (Math.abs(camera.fov - fov) > 0.02) { camera.fov = fov; camera.updateProjectionMatrix(); }
    },
  };
}
