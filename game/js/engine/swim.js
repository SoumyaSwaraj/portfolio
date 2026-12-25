// Moving through water, and on foot below ground. One set of forces covers
// wading, floating, crawling, diving and leaping, so nothing ever switches
// abruptly: buoyancy, gravity, drag, stroke and surge act on whatever part of
// the body is under.
//
// createSwim({ocean, caves?, fx?, underwater?, audio?, heightAt?, colliders?}) -> {
//   takes(body)             true when step() should move this body instead of the walker:
//                           water deeper than the waist, or inside the caves
//   step(body, input, dt)   body {x, y (feet), z, yaw, vx, vy, vz}; input {ix, iz (-1 forwards), yaw, pitch (look, up is
//                           positive), sprint, up, down, jump}. Writes body.swim {on, under, depth, level, breath 0..1, pitch,
//                           speed, stroke, sprint, wade 0..1, grounded, leap}
//   wade(body)              0 dry .. 1 waist deep; the walker multiplies its speed by 1 - 0.62 * wade
//   camera(rig, body, look, dt)   see swimCamera
//   vents                   [[x, y, z]] where bubbles refill the lungs; ledges(x, z, y) -> height or null for ladders and piers
//   reset(body), state() }
import { SEA_Y, clamp, lerp, heightAt as mapHeight } from "./world-map.js";
import { caveAt, cavePush, caveClear } from "./caves-map.js";

export const LUNGS = 60;               // seconds of air, before it turns into a nudge upwards
const TALL = 1.75, REST = 1.42;        // feet hang this far below the surface when treading water
const H = 1 / 120, ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const fresh = () => ({ on: false, under: false, depth: 0, level: SEA_Y, breath: 1, pitch: 0, speed: 0, stroke: 0, sprint: false, wade: 0, grounded: false, leap: false, cave: false, floor: 0, roof: Infinity });

/**
 * Where the camera wants to be. Pure: rig {x, y, z, fov, roll} is eased in place and
 * returned, with rig.tx, ty, tz the point to look at.
 * look {yaw, pitch, distance = 4.4}: yaw is the direction from the body to the camera, as in the walking view.
 */
export function swimCamera(rig, body, look, dt, { levelAt = () => SEA_Y, floorAt = null, time = 0 } = {}) {
  const s = body.swim, far = (look.distance ?? 4.4) + clamp(s.speed - 3, 0, 4) * 0.22, cp = Math.cos(look.pitch), k = ease(s.leap ? 12 : 7.5, dt);
  const hx = body.x, hy = body.y + (s.under ? 1.0 : 1.45), hz = body.z;
  let x = hx + Math.sin(look.yaw) * cp * far, y = hy - Math.sin(look.pitch) * far + (s.under ? 0.35 : 0.75), z = hz + Math.cos(look.yaw) * cp * far;
  if (s.cave) { const t = caveClear(hx, hy, hz, x, y, z, 0.32); x = hx + (x - hx) * t; y = hy + (y - hy) * t; z = hz + (z - hz) * t; }
  else if (floorAt) y = Math.max(y, floorAt(x, z) + 0.45);
  // A lens on the waterline sees neither world. It stays above for a swimmer at
  // the surface and only follows below once the head has been under for a moment.
  const level = levelAt(x, z); rig.below = clamp((rig.below ?? 0) + dt * (s.under && s.depth > 0.35 ? 4 : -4), 0, 1);
  if (rig.below > 0.5) y = Math.min(y, level - 0.42); else if (body.y < level + 1) y = Math.max(y, level + 0.42);
  if (rig.x === undefined) { rig.x = x; rig.y = y; rig.z = z; rig.fov = 60; rig.roll = 0; }
  rig.x += (x - rig.x) * k; rig.y += (y - rig.y) * k; rig.z += (z - rig.z) * k;
  // While easing from one side to the other, cross the surface quickly.
  const gap = rig.y - level; if (Math.abs(gap) < 0.3 && Math.abs(y - level) > 0.3) rig.y += Math.sign(y - level) * dt * 3.2;
  const sway = s.on ? 1 : 0; rig.tx = hx; rig.ty = hy + (s.under ? 0.05 : 0.1) + Math.sin(time * 0.9) * 0.05 * sway; rig.tz = hz;
  rig.fov += (60 + clamp(s.speed - 2, 0, 5) * 1.7 + (s.under ? 3 : 0) - rig.fov) * ease(3, dt);
  rig.roll += (sway * (Math.sin(time * 0.55) * 0.011 + Math.sin(time * 0.31 + 1) * 0.008) - rig.roll) * ease(2, dt);
  return rig;
}

export function createSwim({ ocean = null, caves = null, fx = null, underwater = null, audio = null, heightAt = mapHeight, colliders = null } = {}) {
  const hall = { floor: 0, ceiling: 0, room: "" }, p = { x: 0, y: 0, z: 0 }, n = { x: 0, y: 0, z: 0 }, vents = [];
  let bubbleT = 0, phase = 0, paddle = 0;
  const levelAt = (x, z, cave) => (cave && z > -290 ? SEA_Y : ocean?.heightAt?.(x, z) ?? SEA_Y);
  /** Floor and roof around a body, below ground or out on the seabed. */
  function space(s, x, y, z) {
    const c = caveAt(x, y, z, hall);
    s.cave = !!c && c.ceiling < 60; s.room = c ? c.room : "";
    if (c) { s.floor = c.floor; s.roof = c.ceiling; } else { s.floor = heightAt(x, z); s.roof = Infinity; }
  }
  const inWater = (s, y) => s.level - y;

  function substep(body, input, h, s) {
    const sink = inWater(s, body.y), wet = clamp(sink / TALL, 0, 1), swimming = s.on, look = input.pitch || 0;
    // Stick to world: forwards runs away from the camera.
    const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw); let fx_ = input.ix * cos + input.iz * sin, fz = -input.ix * sin + input.iz * cos; const push = Math.min(1, Math.hypot(fx_, fz)); if (push > 1e-3) { const l = Math.hypot(fx_, fz); fx_ /= l; fz /= l; }
    if (!swimming) {
      const ground = body.y <= s.floor + 0.04, top = (input.sprint ? 7.6 : 3.6) * (1 - 0.62 * s.wade), k = ease(push > 0.08 ? 11 : 15, h) * (ground ? 1 : 0.25);
      body.vx += (fx_ * push * top - body.vx) * k; body.vz += (fz * push * top - body.vz) * k;
      if (ground && input.jump && s.wade < 0.8) { body.vy = 6.2; s.grounded = false; }
      body.vy -= 20 * h * (1 - wet * 0.8);
    } else {
      const down = input.down ? 1 : 0, up = input.up ? 1 : 0, tired = s.breath <= 0, dive = s.under || down || (look < -0.42 && push > 0.3 && input.iz < -0.3);
      // Forward along the gaze when under water, along the surface otherwise.
      const ahead = push * clamp(-input.iz * 1.4, -1, 1), tilt = dive ? Math.sin(look) * ahead : 0, flat = dive ? Math.sqrt(1 - tilt * tilt) : 1;
      let wy = clamp(tilt + (up - down) * 0.9, -1, 1); if (!s.under && !dive) wy = Math.max(0, wy); if (tired) wy = Math.max(wy, 0.55);
      const rate = input.sprint ? 1.75 : 1.15, effort = Math.min(1, push + Math.abs(wy)); phase += rate * h * (0.35 + 0.65 * effort) * Math.PI * 2; s.stroke = phase;
      // Each stroke surges and glides. Terminal speed: about 2.8 m/s at an easy crawl, 5.4 flat out.
      const beat = 1 + 0.42 * Math.sin(phase) * effort, thrust = (input.sprint && !tired ? 12.6 : 5.0) * beat * wet, damp = Math.exp(-0.62 * h);
      const speed = Math.hypot(body.vx, body.vy, body.vz), drag = 1 / (1 + 0.30 * wet * speed * h);
      body.vx = body.vx * damp * drag + fx_ * push * flat * thrust * h; body.vz = body.vz * damp * drag + fz * push * flat * thrust * h;
      const flow = !s.cave && ocean?.flowAt ? ocean.flowAt(body.x, body.z) : null, sway = Math.exp(-Math.max(0, s.depth) * 0.35) * wet;
      if (flow) { const k = ease(0.9, h) * sway; body.vx += flow.x * k * 0.55; body.vz += flow.z * k * 0.55; }
      // Buoyancy: rest with the head out; just short of weightless below.
      const lift = Math.min(sink / REST, dive ? 1.0 : 1.05), held = s.under || dive ? 0 : 1;
      body.vy += (-9.8 + 9.8 * Math.max(0, lift)) * h + wy * thrust * h * (s.under || dive || up ? 1 : 0) + (dive && !s.under ? -6 * h : 0) + (s.under && effort < 0.1 ? 0.28 * h : 0);
      if (sink > 0) {
        const surface = held && sink < REST * 1.25 && body.vy < 3.2;
        // Near the surface the body rides the wave rather than bouncing on it.
        if (surface) body.vy = lerp(body.vy, s.lift, ease(3.4, h)); else body.vy *= damp * drag * Math.exp(-(effort < 0.1 ? 0.9 : 0.25) * wet * h);
      }
      // A fast swimmer near the surface can kick clear of it.
      if (up && input.sprint && !s.leap && sink > 0.5 && sink < TALL * 1.35 && speed > 3.6 && body.vy > -0.5) { body.vy = Math.max(body.vy, 4.2 + speed * 0.42); body.vx *= 1.12; body.vz *= 1.12; s.leap = true; }
      if (s.leap && sink > 0.9 && body.vy < 0) s.leap = false;
    }
    body.x += body.vx * h; body.y += body.vy * h; body.z += body.vz * h;
  }
  function collide(body, s, input) {
    // Caves push back along their real walls; outside, only the seabed does.
    if (s.cave || s.room) {
      for (const [oy, r] of s.on ? [[1.0, 0.42]] : [[1.5, 0.3], [0.85, 0.36]]) {
        p.x = body.x; p.y = body.y + oy; p.z = body.z;
        if (!cavePush(p, r, n)) continue;
        if (!s.on && n.y > 0.55) continue;             // floors are handled by height
        body.x = p.x; body.z = p.z; if (s.on) body.y = p.y - oy;
        const into = body.vx * n.x + body.vy * n.y + body.vz * n.z; if (into < 0) { body.vx -= n.x * into; body.vz -= n.z * into; if (s.on) body.vy -= n.y * into; }
      }
    } else {
      const before = s.floor; space(s, body.x, body.y, body.z);
      // Too steep to walk up from the water: slide along it instead.
      if (s.on && s.floor > body.y + 0.55 && s.floor > before) { const e = 0.5, gx = heightAt(body.x + e, body.z) - heightAt(body.x - e, body.z), gz = heightAt(body.x, body.z + e) - heightAt(body.x, body.z - e), l = Math.hypot(gx, gz) || 1, into = (body.vx * gx + body.vz * gz) / l; if (into > 0) { body.vx -= gx / l * into; body.vz -= gz / l * into; } body.x -= gx / l * 0.05; body.z -= gz / l * 0.05; }
    }
    const list = colliders?.(body.x, body.y + 0.9, body.z, 1.2);
    if (list) for (const c of list) {
      // A thing with a height is an upright post or hull; one without is a ball.
      const cy = c.h !== undefined ? clamp(body.y + 0.9, c.y ?? -Infinity, (c.y ?? 0) + c.h) : c.y ?? body.y + 0.9, dx = body.x - c.x, dy = body.y + 0.9 - cy, dz = body.z - c.z, d = Math.hypot(dx, dy, dz), gap = c.r + 0.36 - d;
      if (gap <= 0 || d < 1e-4) continue;
      const nx = dx / d, ny = dy / d, nz = dz / d, into = body.vx * nx + body.vy * ny + body.vz * nz; body.x += nx * gap; body.y += ny * gap; body.z += nz * gap; if (into < 0) { body.vx -= nx * into; body.vy -= ny * into; body.vz -= nz * into; }
    }
    space(s, body.x, body.y, body.z);
    if (body.y + TALL > s.roof && s.on) { body.y = Math.max(s.floor, s.roof - TALL * (s.roof - s.floor < 2 ? 0.9 : 1)); if (body.vy > 0) body.vy = 0; }
    s.grounded = false;
    if (body.y <= s.floor) { body.y = s.floor; if (body.vy < 0) body.vy = 0; s.grounded = true; }
    else if (!s.on && body.vy <= 0.05 && s.floor > body.y - 0.55) { body.y = s.floor; body.vy = 0; s.grounded = true; }
    // Out over an edge: swim or jump at a pier, a rock shelf or a hull and you haul yourself up.
    if (s.on && !s.under && (input.up || input.jump || -input.iz > 0.5)) {
      const ax = body.x - Math.sin(input.yaw) * 0.85, az = body.z - Math.cos(input.yaw) * 0.85, c = s.cave || s.room ? caveAt(ax, s.level + 0.7, az, hall) : null, shelf = api.ledges?.(ax, az, s.level) ?? (c ? c.floor : s.cave ? -99 : heightAt(ax, az));
      if (shelf > s.level + 0.25 && shelf < s.level + 1.35) { body.vy = Math.max(body.vy, 3.4 + (shelf - s.level) * 1.6); body.vx = -Math.sin(input.yaw) * 1.7; body.vz = -Math.cos(input.yaw) * 1.7; s.climb = 0.45; }
    }
  }

  const api = {
    vents, ledges: null,
    takes(body) {
      const s = body.swim ||= fresh(), level = levelAt(body.x, body.z, s.cave), c = caveAt(body.x, body.y, body.z, hall);
      return !!c || s.on || s.climb > 0 || (body.y < level - 0.2 && level - heightAt(body.x, body.z) > 1.15 && body.y < level - 0.9);
    },
    wade(body) { const level = levelAt(body.x, body.z, body.swim?.cave); return clamp((level - body.y - 0.45) / 0.8, 0, 1); },
    levelAt: (x, z) => levelAt(x, z, !!underwater && underwater.surfaceAt(x, z) === SEA_Y),
    step(body, input, dt) {
      const s = body.swim ||= fresh(), wasUnder = s.under, wasOn = s.on, vy0 = body.vy || 0, last = s.level;
      body.vx ||= 0; body.vy ||= 0; body.vz ||= 0; dt = Math.min(dt, 0.1);
      space(s, body.x, body.y, body.z); s.level = levelAt(body.x, body.z, s.cave); s.lift = wasOn ? clamp((s.level - last) / Math.max(dt, 1e-3), -1.2, 1.2) : 0;
      const parts = Math.max(1, Math.ceil(dt / H - 1e-6)), h = dt / parts; s.climb = Math.max(0, (s.climb || 0) - dt);
      for (let i = 0; i < parts; i++) {
        const deep = s.level - s.floor, sink = s.level - body.y;
        // Float from the chest up; stand again once the floor is a little shallower than that.
        if (!s.on && sink > 1.22 && !(s.climb > 0)) s.on = true; else if (s.on && ((s.grounded && deep < 1.12) || (sink < 0.15 && s.floor > body.y - 0.3) || (sink < -0.6 && !s.leap))) { s.on = false; s.leap = false; }
        s.wade = clamp((sink - 0.45) / 0.8, 0, 1);
        substep(body, input, h, s); collide(body, s, input);
        // The mouth is what matters, wherever the feet are.
        const over = s.level - (body.y + (s.on ? 1.5 : 1.6)); s.depth = Math.max(0, over); s.under = over > (s.under ? 0.02 : 0.10);
      }
      s.speed = Math.hypot(body.vx, body.vy, body.vz); s.sprint = !!input.sprint && s.speed > 3;
      const flat = Math.hypot(body.vx, body.vz); s.pitch += ((s.on ? (s.under || s.leap ? Math.atan2(body.vy, Math.max(flat, 0.8)) : 0) : 0) - s.pitch) * ease(6, dt);
      if (flat > 0.35 && (Math.abs(input.ix) + Math.abs(input.iz) > 0.08 || s.leap)) { const want = Math.atan2(body.vx, body.vz), d = Math.atan2(Math.sin(want - body.yaw), Math.cos(want - body.yaw)); body.yaw += d * ease(s.on ? 6 : 12, dt); }

      // ---- Air ----
      const vent = s.under && vents.some(v => Math.abs(v[0] - body.x) < 1.6 && Math.abs(v[2] - body.z) < 1.6 && body.y + 1.5 > v[1] && body.y < v[1] + 7);
      s.breath = clamp(s.breath + (s.under && !vent ? -dt / LUNGS * (s.sprint ? 1.5 : 1) : dt / (vent ? 3 : 4.5)), 0, 1); s.vent = vent;

      // ---- What the water shows and says ----
      const hx = body.x + Math.sin(body.yaw) * 0.5, hz = body.z + Math.cos(body.yaw) * 0.5, sea = !s.cave, sink = s.level - body.y;
      if (!wasOn && !wasUnder && sink > 0.3 && vy0 < -2.4) {
        const force = clamp(-vy0 / 9, 0.25, 1.5); if (fx?.splash) fx.splash(body.x, s.level, body.z, 0.7 + force * 1.5); else ocean?.splash?.(body.x, body.z, force); caves?.ripple?.(body.x, body.z, 2);
        underwater?.bubbles(body.x, body.y + 0.6, body.z, Math.round(6 + force * 14), 0.035, 0.9); audio?.play?.(force > 0.7 ? "dive" : "splash", { x: body.x, y: s.level, z: body.z, gain: 0.3 + force * 0.5 });
      }
      if (s.leap && !s.air && sink < 0.2) { s.air = true; fx?.splash?.(body.x, s.level, body.z, 0.8); caves?.ripple?.(body.x, body.z, 1.2); }
      if (s.air && sink > 0.5 && body.vy < 0) { s.air = false; fx?.splash?.(body.x, s.level, body.z, 1.2); underwater?.bubbles(body.x, body.y + 1, body.z, 12, 0.03, 0.8); audio?.play?.("splash", { x: body.x, y: s.level, z: body.z, gain: 0.5 }); caves?.ripple?.(body.x, body.z, 1.6); }
      if (wasUnder && !s.under && s.breath < 0.7) audio?.play?.("surface-gasp", { gain: 0.5 });
      if (sink > 0.12 && !s.under) {
        if (sea && flat > 0.8) ocean?.wake?.("player", body.x, body.z, body.yaw, flat * (s.on ? 0.8 : 0.5), 0.55);
        const beat = s.on ? Math.floor(phase / Math.PI) : Math.floor((paddle += flat * dt) / 0.75);
        if (beat !== s.beat && (flat > 0.5 || s.on)) {
          s.beat = beat; const side = beat % 2 ? 0.45 : -0.45, rx = hx + Math.cos(body.yaw) * side, rz = hz - Math.sin(body.yaw) * side, size = s.on ? (s.sprint ? 0.13 : flat > 0.6 ? 0.08 : 0.035) : 0.05 + flat * 0.01;
          if (sea) ocean?.ripple?.(rx, rz, size); else caves?.ripple?.(rx, rz, size * 7);
          if (s.on && flat > 1) audio?.play?.("swim-stroke", { x: body.x, y: s.level, z: body.z, gain: s.sprint ? 0.35 : 0.2 });
        }
      }
      if (s.under && underwater && (bubbleT -= dt * (0.7 + s.speed * 0.6)) < 0) {
        bubbleT = 0.9 + Math.random() * 1.2; underwater.bubbles(hx, body.y + 1.5, hz, 2 + (s.sprint ? 4 : 1), 0.016, 0.12);
        if (s.sprint) underwater.bubbles(body.x - Math.sin(body.yaw) * 0.8, body.y + 0.6, body.z - Math.cos(body.yaw) * 0.8, 5, 0.018, 0.35);
      }
      return s;
    },
    camera: (rig, body, look, dt, time = 0) => swimCamera(rig, body, look, dt, { levelAt: (x, z) => levelAt(x, z, body.swim.cave), floorAt: heightAt, time }),
    reset(body) { body.swim = fresh(); },
    state: () => ({ vents: vents.length }),
  };
  return api;
}
