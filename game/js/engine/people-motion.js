// Procedural body language. Feet are locked to the ground from heel strike to
// toe-off, the pelvis rides over them on gait curves, and legs are solved to
// match, so nothing skates at any speed, slope or turn.
import { B, BONES, Rig, clamp, damp, ease, mix, qAxis, qBetween, qCopy, qEuler, qFrame, qLerp, qMul, qRot, qSet } from "./people-rig.js";
import { Ragdoll } from "./people-ragdoll.js";

const { PI, sin, cos, abs, max, min, sqrt, atan2, hypot } = Math, TAU = PI * 2;
const curve = (...kv) => v => { let i = 0; while (i < kv.length - 4 && v > kv[i + 2]) i += 2; return mix(kv[i + 1], kv[i + 3], clamp((v - kv[i]) / (kv[i + 2] - kv[i]), 0, 1)); };
// Speed in metres per second for a 0.9 m leg.
const CADENCE = curve(0, 1.0, 0.5, 1.25, 0.9, 1.6, 1.4, 1.88, 2.0, 2.2, 2.6, 2.65, 3.5, 2.8, 5, 3.1, 7, 3.75, 9, 4.3);
const DUTY = curve(0, 0.68, 1.4, 0.60, 2.0, 0.56, 2.5, 0.42, 3.5, 0.35, 5, 0.29, 8, 0.22);
const LIFT = curve(0, 0.03, 1.4, 0.05, 2, 0.08, 3, 0.17, 5, 0.33, 8, 0.44);
const BOB = curve(0, 0.006, 1.4, 0.021, 1.9, 0.024, 2.5, -0.036, 3.5, -0.046, 8, -0.034);
const SINK = curve(0, 0.008, 1.4, 0.018, 2.5, 0.05, 5, 0.068, 8, 0.075);
const TOE_OFF = curve(0, 0.45, 1.4, 0.95, 3, 1.05, 8, 1.2), STRIKE = curve(0, 0.06, 1.4, 0.34, 2.2, 0.3, 4, 0.08, 8, -0.12);
const SWING = curve(0, 0.06, 0.8, 0.24, 1.4, 0.4, 2.2, 0.55, 3.5, 0.62, 8, 1.0), ELBOW = curve(0, 0.24, 1.4, 0.34, 2, 0.6, 2.8, 1.35, 8, 1.6);

const SIDES = ["L", "R"], ARM = SIDES.map(s => ({ clav: B["clav" + s], arm: B["arm" + s], armT: B["armT" + s], fore: B["fore" + s], foreT: B["foreT" + s], hand: B["hand" + s], fingers: ["index", "mid", "ring", "pinky"].map(n => [B[n + "1" + s], B[n + "2" + s]]), thumb: [B["thumb1" + s], B["thumb2" + s]] }));
const LEG = SIDES.map(s => ({ thigh: B["thigh" + s], thighT: B["thighT" + s], shin: B["shin" + s], shinT: B["shinT" + s], foot: B["foot" + s], toe: B["toe" + s] }));
const T = new Float64Array(64), ONE_SHOT = { throw: 1.15, hit: 0.65 };
const FREE = new Set(["fly", "swim", "sit", "drive", "fall"]);  // actions that do not stand on their feet

/** Arm pose in chest space: upper-arm rotation (canonical, arm hanging = identity), bends, and an optional absolute hand. */
class Arm {
  constructor() { this.q = new Float64Array(4); this.q[3] = 1; this.elbow = 0.2; this.pron = 0; this.wrist = 0; this.curl = 0.35; this.point = 0; this.spread = 0; this.hand = new Float64Array(4); this.hold = 0; }
  set(side, flex, abd, twist, elbow, pron = 0, wrist = 0, curl = 0.15) {
    qEuler(T, 0, -flex, 0, 0); qAxis(T, 4, 0, 0, 1, side * abd); qAxis(T, 8, 0, 1, 0, -side * twist); qMul(T, 12, T, 4, T, 0); qMul(this.q, 0, T, 12, T, 8);
    this.elbow = elbow; this.pron = pron; this.wrist = wrist; this.curl = curl; this.point = 0; this.hold = 0;
  }
  blend(a, b, t) { qLerp(this.q, 0, a.q, 0, b.q, 0, t); for (const k of ["elbow", "pron", "wrist", "curl", "point"]) this[k] = mix(a[k], b[k], t); if (a.hold && b.hold) qLerp(this.hand, 0, a.hand, 0, b.hand, 0, t); else qCopy(this.hand, 0, a.hold ? a.hand : b.hand, 0); this.hold = mix(a.hold, b.hold, t); }
}

/** One damped spring. */
class Spring {
  constructor(k, d) { this.k = k; this.d = d; this.x = 0; this.v = 0; }
  step(target, dt) { const n = dt > 0.02 ? 2 : 1, h = dt / n; for (let i = 0; i < n; i++) { this.v += ((target - this.x) * this.k - this.v * this.d) * h; this.x += this.v * h; } return this.x; }
}

let seedOf = 1;
export class Motion {
  constructor(rig, { heightAt, seed = seedOf++, armed = false, lift = 0 }) {
    this.rig = rig; this.f = rig.frame; this.heightAt = heightAt; this.armed = armed; this.lift = lift;
    const r = k => { const s = sin(seed * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
    this.r = r; this.time = r(1) * 50; this.phase = r(2); this.speed = 0; this.moving = 0; this.drop = 0; this.turn = 0; this.first = true;
    this.style = { swing: mix(0.85, 1.15, r(3)), sway: mix(0.8, 1.25, r(4)), stance: mix(0.085, 0.125, r(5)), toe: mix(0.08, 0.2, r(6)), pose: Math.floor(r(7) * 4), lean: mix(-0.02, 0.03, r(8)) };
    this.feet = SIDES.map((_, i) => ({ i, side: i ? -1 : 1, down: true, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, tilt: 0, sx: 0, sy: 0, sz: 0, syaw: 0, stilt: 0, t: 0, time: 0.4, step: false, ax: 0, ay: 0, az: 0, toe: 0 }));
    this.base = [new Arm(), new Arm()]; this.act = [new Arm(), new Arm()]; this.old = [new Arm(), new Arm()]; this.arms = [new Arm(), new Arm()];
    this.action = "idle"; this.last = "idle"; this.since = 9; this.fade = 1; this.free = 0;
    this.leanF = new Spring(60, 13); this.leanS = new Spring(60, 13); this.bounce = new Spring(170, 17); this.flinch = new Spring(120, 13); this.recoil = new Spring(420, 30); this.hair = new Spring(70, 7); this.hairS = new Spring(70, 7); this.tail = new Spring(55, 8);
    this.headYaw = 0; this.headPitch = 0; this.eyeYaw = 0; this.eyePitch = 0; this.saccade = 0; this.sx = 0; this.sy = 0; this.blink = 2 * r(9); this.jaw = 0; this.vy = 0; this.aimYaw = 0; this.aimPitch = 0;
    this.chest = new Float64Array(4); this.elev = [0, 0]; this.elevF = [0, 0]; this.idlePose = this.style.pose; this.idleAt = 6 + r(10) * 12; this.idleFade = 1; this.shot = 0; this.muzzle = new Float64Array(6); this.gun = 0; this.ragdoll = null; this.wake = 0; this.snapshot = null;
  }

  update(s, dt) {
    if (this.first) this.place(s);
    this.time += dt; this.since += dt;
    let action = s.action || "idle";
    if (action !== this.action) { for (let i = 0; i < 2; i++) this.old[i].blend(this.arms[i], this.arms[i], 0); this.last = this.action; this.action = action; this.since = 0; this.fade = 0; if (action === "hit") this.flinch.v += 9; }
    if (ONE_SHOT[action] && this.since > ONE_SHOT[action]) action = "idle";
    this.now = action; this.fade = min(1, this.fade + dt / (action === "fire" || this.last === "fire" ? 0.1 : 0.32));
    if (action === "fall") return this.fall(s, dt);
    if (this.ragdoll) { this.snapshot = Float32Array.from(this.rig.q); this.snapP = Float32Array.from(this.rig.p); this.ragdoll = null; this.wake = 1; this.place(s); }

    const c = this.c = cos(s.yaw), d = this.d = sin(s.yaw), vx = s.vx * c - s.vz * d, vz = s.vx * d + s.vz * c, scale = sqrt(0.9 / (this.f.len.L.thigh + this.f.len.L.shin));
    const v = hypot(vx, vz), before = this.speed; this.speed += (v - this.speed) * damp(14, dt); const sp = this.speed * scale;
    const vy = dt > 0 ? (s.y - this.py) / dt : 0, dyaw = Math.atan2(sin(s.yaw - this.pyaw), cos(s.yaw - this.pyaw)); this.py = s.y; this.pyaw = s.yaw;
    if (!s.grounded) this.vy = vy; else if (this.air > 0.12) { this.bounce.v += clamp(this.vy, -9, 0) * 0.32; this.vy = 0; }
    this.air = s.grounded === false ? (this.air || 0) + dt : 0;
    const accel = dt > 0 ? clamp((this.speed - before) / dt, -14, 14) : 0; this.turn += ((dt > 0 ? dyaw / dt : 0) - this.turn) * damp(8, dt);
    const dirX = v > 0.05 ? vx / v : 0, dirZ = v > 0.05 ? vz / v : 1;
    const walk = this.moving += ((v > 0.12 ? 1 : 0) - this.moving) * damp(v > 0.12 ? 11 : 7, dt), free = this.free += ((FREE.has(action) || this.air > 0.08 ? 1 : 0) - this.free) * damp(9, dt);
    this.leanF.step(clamp(accel * 0.018, -0.16, 0.2) + (dirZ > -0.3 ? 1 : -0.6) * curve(0, 0, 1.4, 0.035, 2.5, 0.11, 5, 0.21, 8, 0.30)(sp) * walk, dt);
    this.leanS.step(clamp(-this.turn * this.speed * 0.022, -0.3, 0.3), dt); this.bounce.step(0, dt); this.flinch.step(0, dt); this.recoil.step(0, dt);

    const cycle = CADENCE(sp) / 2 / mix(1, 0.92, (1 / scale - 1)); this.phase = (this.phase + cycle * dt * (v > 0.12 ? 1 : 0)) % 1;
    const ph = this.phase * TAU, tm = this.time;
    // Pelvis ---------------------------------------------------------------
    const { q, p } = this.rig, J = this.f.J, drift = sin(tm * 0.31 + this.r(11) * 9) + 0.6 * sin(tm * 0.73 + 2), rest = (1 - walk) * (1 - free), shift = clamp(drift * 1.4, -1, 1) * rest * this.style.sway, breath = sin(tm * 1.55);
    const yawP = -cos(ph) * curve(0, 0.03, 1.4, 0.10, 3, 0.15, 8, 0.2)(sp) * walk * dirZ, rollP = sin(ph + 0.35) * curve(0, 0.02, 1.4, 0.055, 3, 0.05, 8, 0.03)(sp) * walk + shift * 0.045;
    const sway = sin(ph) * curve(0, 0.018, 1.4, 0.02, 3, 0.012, 8, 0.004)(sp) * walk + shift * 0.042;
    const strafe = dirX * walk * curve(0, 0.1, 2, 0.5, 4, 0.7)(sp), aiming = action === "aim" || action === "fire";
    this.gun += ((this.armed && !FREE.has(action) ? 1 : 0) - this.gun) * damp(9, dt);
    qEuler(q, B.pelvis * 4, this.leanF.x * 0.55 + this.style.lean * rest, yawP + strafe * 0.35 - (aiming ? 0.42 : 0) * this.fade, rollP + this.leanS.x * 0.4);
    let py = J[B.pelvis * 3 + 1] - SINK(sp) * walk - rest * (0.002 + abs(shift) * 0.010) + BOB(sp) * walk * cos(2 * (ph - DUTY(sp) * PI)) + clamp(this.bounce.x, -0.34, 0.06) - abs(this.flinch.x) * 0.04 - (aiming ? 0.045 : 0);
    if (action === "cheer") py += max(0, sin(this.since * 7.4)) * 0.035 - 0.012;
    p[0] = sway; p[1] = py; p[2] = -this.leanF.x * 0.10 - this.flinch.x * 0.03;
    // Feet -----------------------------------------------------------------
    if (free < 0.98) this.stride(s, dt, sp, v, vx, vz, walk);
    this.freeLegs(s, action, tm, sp, v);
    if (free > 0.001) this.freeBody(s, action, tm, sp, v, free, dt);
    let need = 0;
    for (const f of this.feet) if (f.down || !f.gait) { const k = this.f.len[SIDES[f.i]], hip = this.hipAt(f.i), h = hypot(f.ax - hip[0], f.az - hip[2]), reach = (k.thigh + k.shin) * 0.9965; need = max(need, hip[1] - f.ay - sqrt(max(reach * reach - h * h, 0.04))); }
    const want = max(need, 0) * (1 - free); this.drop = want > this.drop ? mix(this.drop, want, damp(38, dt)) : mix(this.drop, want, damp(12, dt)); p[1] -= this.drop;
    // Torso counter-rotates; the head stays level on top of it ---------------
    const twist = cos(ph) * curve(0, 0.03, 1.4, 0.13, 3, 0.28, 8, 0.36)(sp) * walk * dirZ - yawP, up = this.leanF.x * 0.5, fl = this.flinch.x, talk = action === "talk" ? 1 : 0;
    const bend = -this.style.lean * rest + (aiming ? 0.10 : 0) - fl * 0.16 + (action === "cheer" ? -0.10 : 0) + this.bounce.x * -0.7;
    this.aimYaw = s.aimYaw === undefined ? 0 : atan2(sin(s.aimYaw - s.yaw), cos(s.aimYaw - s.yaw)); this.aimPitch = s.aimPitch || 0;
    const aim = aiming ? this.fade : 0, chestYaw = twist + aim * (0.12 + clamp(this.aimYaw, -1.1, 1.1)) - strafe * 0.25 + talk * sin(tm * 0.9) * 0.05 - fl * 0.12 + (this.spineYaw || 0);
    const each = (i, k, extra) => { qEuler(T, 48, (up + bend) * k + extra, chestYaw * k, -rollP * k * 1.15 + this.leanS.x * 0.2 * k + shift * -0.02); this.rig.follow(i, T, 48); };
    each(B.spine, 0.28, this.spinePitch || 0); each(B.spine2, 0.34, (this.spinePitch || 0) * 0.8); each(B.chest, 0.38, breath * 0.008 + (this.spinePitch || 0) * 0.6 - aim * this.aimPitch * 0.35); qCopy(this.chest, 0, q, B.chest * 4);
    this.look(s, dt, action, aim, breath);
    // Arms -------------------------------------------------------------------
    this.baseArms(ph, sp, walk, breath, rest, dt); const e = ease(this.fade), done = this.fade >= 1;
    for (let i = 0; i < 2; i++) if (!this.pose(i, action, s, tm, breath, sp)) this.act[i].blend(this.base[i], this.base[i], 0);
    if (this.gun > 0.01) this.rifle(s, aim, walk, sp, ph);
    for (let i = 0; i < 2; i++) { if (done) this.arms[i].blend(this.act[i], this.act[i], 0); else this.arms[i].blend(this.old[i], this.act[i], e); if (this.gun > 0.01) this.arms[i].blend(this.arms[i], this.held[i], ease(this.gun)); this.applyArm(i, this.arms[i], breath); }
    if (this.gun > 0.01) this.settle();
    for (let i = 0; i < 2; i++) this.leg(i, free);
    this.loose(dt, accel, ph, sp, walk);
    if (this.wake > 0) this.getUp(dt);
    this.first = false;
  }

  /** Stand both feet under the body; used on the first frame and after teleports. */
  place(s) {
    this.c = cos(s.yaw); this.d = sin(s.yaw); this.py = s.y; this.pyaw = s.yaw; this.air = 0;
    for (const f of this.feet) { this.home(f, s); f.x = f.hx; f.z = f.hz; f.yaw = f.hyaw; this.ground(f, s); f.y = f.gy; f.tilt = f.gt; f.roll = f.gr; f.down = true; f.step = false; f.pitch = 0; f.gait = false; }
  }
  home(f, s, ahead = 0, vx = 0, vz = 0) {
    const w = this.stand(), lx = f.side * w, lz = -0.02 + (f.i ? -0.03 : 0.03); f.hx = s.x + lx * this.c + lz * this.d + vx * ahead; f.hz = s.z - lx * this.d + lz * this.c + vz * ahead; f.hyaw = s.yaw + f.side * this.style.toe;
  }
  stand() { const J = this.f.J; return J[B.thighL * 3] * 0.55 + this.style.stance * 0.55; }
  /** Ground height, slope along the foot and across it, at the foot's target. */
  ground(f, s, x = f.x, z = f.z, yaw = f.yaw) {
    const H = this.heightAt, a = sin(yaw), b = cos(yaw), L = this.f.len[SIDES[f.i]].ball; let m = H(x, z), t = H(x + a * L, z + b * L), h = H(x - a * 0.06, z - b * 0.06), o = H(x + b * 0.05, z - a * 0.05), n = H(x - b * 0.05, z + a * 0.05);
    if (abs(m - s.y) > 0.55) m = t = h = o = n = s.y;
    f.gt = clamp(atan2(h - t, L + 0.06), -0.6, 0.6); f.gr = clamp(atan2(o - n, 0.1), -0.35, 0.35); f.gy = max(m, mix(h, t, 0.06 / (L + 0.06)));
  }

  stride(s, dt, sp, v, vx, vz, walk) {
    const duty = DUTY(sp), cycle = CADENCE(sp) / 2, stance = duty / cycle, going = v > 0.12, wx = s.vx, wz = s.vz, c = this.c, d = this.d;
    for (const f of this.feet) {
      const L = this.f.len[SIDES[f.i]], h = (this.phase + f.i * 0.5) % 1;
      if (going) {
        f.gait = true;
        const down = h < duty;
        if (down && !f.down) { f.down = true; f.x = f.tx; f.z = f.tz; f.y = f.gy; f.yaw = f.tyaw; f.tilt = f.gt; f.roll = f.gr; }
        if (!down && f.down) { f.down = false; f.step = false; f.sx = f.x; f.sy = f.y; f.sz = f.z; f.syaw = f.yaw; f.stilt = f.tilt; f.aim = 0; f.spitch = f.pitch; }
        // A foot left too far behind by a sudden change of direction lets go early.
        if (down && hypot(f.x - s.x, f.z - s.z) > stance * v * 0.62 + 0.42) { f.x += (s.x - f.x) * damp(9, dt); f.z += (s.z - f.z) * damp(9, dt); }
        if (down) {
          const t = h / duty, st = STRIKE(sp), rise = sp > 2.2 ? 0.38 : 0.52; f.pitch = t < 0.16 ? -st * (1 - ease(t / 0.16)) : t > rise ? (TOE_OFF(sp) - max(f.tilt, 0) * 0.8) * ((t - rise) / (1 - rise)) ** 1.55 : 0;
        } else {
          const t = (h - duty) / (1 - duty), left = (1 - t) * (1 - duty) / cycle; this.home(f, s, left + stance * mix(0.50, 0.38, clamp(sp - 1.4, 0, 1)), wx, wz);
          const narrow = curve(0, 0, 1.4, 0.35, 3, 0.75, 8, 0.95)(sp), side = f.side * this.stand() * narrow; f.tx = f.hx - side * c; f.tz = f.hz + side * d; f.tyaw = f.hyaw - f.side * this.style.toe * min(sp * 0.25, 0.8);
          if (f.aim-- <= 0 || t > 0.86) { this.ground(f, s, f.tx, f.tz, f.tyaw); f.aim = t > 0.86 ? 99 : 6; }
          const k = mix(ease(t), t, 0.35), up = sin(PI * min(t * (sp > 2.2 ? 1.22 : 1.08), 1)) ** (sp > 2.2 ? 1.25 : 1); f.x = mix(f.sx, f.tx, k); f.z = mix(f.sz, f.tz, k);
          const climb = f.gy - f.sy; f.y = mix(f.sy, f.gy, climb > 0 ? ease(t * 1.7) : ease(t * 1.4 - 0.4)) + LIFT(sp) * up; f.yaw = f.syaw + atan2(sin(f.tyaw - f.syaw), cos(f.tyaw - f.syaw)) * ease(t); f.tilt = mix(f.stilt, f.gt, ease(t)); f.roll = f.gr * ease(t);
          f.pitch = t < 0.62 ? mix(f.spitch, sp > 2.4 ? 0.5 : -0.05, ease(t / 0.62)) : mix(sp > 2.4 ? 0.5 : -0.05, -STRIKE(sp), ease((t - 0.62) / 0.38));
        }
      } else {
        // Standing: shuffle a foot home only when it has drifted or the body has turned away from it.
        const other = this.feet[1 - f.i];
        if (f.gait) { f.gait = false; if (!f.down) { f.step = true; f.down = false; f.t = 0; f.time = 0.26; f.sx = f.x; f.sy = f.y; f.sz = f.z; f.syaw = f.yaw; f.stilt = f.tilt; f.spitch = f.pitch; f.high = 0; } }
        this.home(f, s); const off = hypot(f.hx - f.x, f.hz - f.z), spin = abs(atan2(sin(f.hyaw - f.yaw), cos(f.hyaw - f.yaw)));
        if (!f.step && !other.step && (off > 0.13 || spin > 0.5 || (off > 0.055 && this.moving < 0.12 && this.since > 0.1 && this.speed < 0.03))) { f.step = true; f.down = false; f.t = 0; f.time = 0.34 + min(off, 0.4) * 0.35; f.sx = f.x; f.sy = f.y; f.sz = f.z; f.syaw = f.yaw; f.stilt = f.tilt; f.spitch = f.pitch; f.high = 0.045 + off * 0.1; }
        if (f.step) {
          f.t += dt / f.time; const t = min(f.t, 1), k = ease(t); this.ground(f, s, f.hx, f.hz, f.hyaw); f.x = mix(f.sx, f.hx, k); f.z = mix(f.sz, f.hz, k); f.y = mix(f.sy, f.gy, k) + f.high * sin(PI * t); f.yaw = f.syaw + atan2(sin(f.hyaw - f.syaw), cos(f.hyaw - f.syaw)) * k; f.tilt = mix(f.stilt, f.gt, k); f.roll = f.gr * k; f.pitch = mix(f.spitch, 0, ease(t * 1.5)) + 0.22 * sin(PI * t) * (1 - t);
          if (t >= 1) { f.step = false; f.down = true; f.pitch = 0; }
        } else f.pitch *= 1 - damp(12, dt);
      }
      this.anklePoint(f, s, L);
    }
  }
  /** Ankle position in model space after rolling over the heel or the ball. */
  anklePoint(f, s, L) {
    const hx = f.x - s.x, hz = f.z - s.z, x = hx * this.c - hz * this.d, z = hx * this.d + hz * this.c, y = f.y - s.y; f.lyaw = atan2(sin(f.yaw - s.yaw), cos(f.yaw - s.yaw));
    const th = f.pitch + f.tilt, h = L.ankle, b = L.ball, st = sin(f.pitch), ct = cos(f.pitch); let up, fwd;
    if (f.pitch > 0) { const r = h - L.ballY; up = L.ballY + r * ct + b * st; fwd = b + r * st - b * ct; } else { const a = 0.05; up = h * ct - a * st; fwd = -a + h * st + a * ct; }
    const cy = cos(f.lyaw), sy = sin(f.lyaw), tt = sin(f.tilt); f.ax = x + sy * fwd; f.az = z + cy * fwd; f.ay = y + up - tt * fwd * 0.5; f.ath = th; f.toe = f.pitch > 0 ? -f.pitch * (f.down ? 0.92 : 0.35) : 0;
  }
  hipAt(i) { const J = this.f.J, t = LEG[i].thigh, r = qRot(this.rig.q, B.pelvis * 4, J[t * 3] - J[0], J[t * 3 + 1] - J[1], J[t * 3 + 2] - J[2]); r[0] += this.rig.p[0]; r[1] += this.rig.p[1]; r[2] += this.rig.p[2]; return r; }

  /** Targets for legs that are not standing: seat, saddle of a cockpit, water, air. */
  freeLegs(s, action, tm, sp, v) {
    for (const f of this.feet) {
      const x = f.side, i = f.i; f.fx = x * 0.10; f.fy = 0.08; f.fz = 0; f.fth = 0; f.fyaw = x * 0.12; f.pole = 0;
      if (action === "sit") { f.fx = x * 0.13; f.fz = 0.46 + i * 0.05; f.fy = this.f.len.L.ankle; }
      else if (action === "drive") { f.fx = x * 0.11 - 0.02; f.fz = 0.74; f.fy = 0.17; f.fth = -0.75 + (i ? 0.12 * sin(tm * 0.7) : 0); f.pole = 0.35; }
      else if (action === "swim") { const k = sin(tm * (v > 0.3 ? 9 : 3.2) + i * PI), flat = clamp(v / 0.9, 0, 1); f.fx = x * mix(0.16, 0.09, flat); f.fy = mix(0.16 + k * 0.10, 0.10 + k * 0.08, flat); f.fz = mix(0.12 - k * 0.12, -0.03 + k * 0.17, flat); f.fth = mix(0.5, 1.15, flat); }
      else if (action === "fly") { const k = clamp(v / 9, 0, 1), w = sin(tm * 2.1 + i * 2.2); f.fx = x * mix(0.11, 0.06, k); f.fy = mix(0.17 + i * 0.11, 0.05, k); f.fz = mix(-0.10 - i * 0.05, -0.06, k) + w * 0.03; f.fth = mix(0.75, 1.2, k); }
      else { const k = clamp(this.vy * 0.06, -0.4, 0.4); f.fx = x * 0.11; f.fy = 0.20 + i * 0.09 - k * 0.12; f.fz = 0.16 - i * 0.30 * (0.5 + min(sp * 0.2, 0.6)); f.fth = 0.45 + i * 0.25; }
    }
  }
  /** Whole-body attitude for seated, swimming and flying figures. */
  freeBody(s, action, tm, sp, v, k, dt) {
    const { p, q } = this.rig, J = this.f.J; let y = p[1], z = p[2], pitch = 0, spine = 0, roll = 0;
    if (action === "sit") { y = (s.seat ?? 0.46) + 0.085; pitch = -0.10; spine = 0.045; z = -0.02; }
    else if (action === "drive") { y = 0.34; pitch = -0.42; spine = 0.10; z = -0.10; roll = clamp(-(s.steer || 0), -1, 1) * 0.05; }
    else if (action === "swim") { const f = clamp(v / 0.9, 0, 1); pitch = mix(0.12, 1.42, f); y = mix(-0.42 + 0.03 * sin(tm * 3.2), -0.13 + 0.015 * sin(tm * 4.5), f); roll = sin(tm * 4.5) * 0.35 * f; spine = -0.10 * f; }
    else if (action === "fly") { const f = clamp(v / 9, 0, 1); pitch = mix(0.05, 1.28, ease(f)); y = J[1] + 0.10 * f + 0.03 * sin(tm * 1.3) - pitch * 0.12; roll = clamp(-this.turn * 0.5, -0.7, 0.7); spine = -0.09 * f; }
    this.spinePitch = mix(this.spinePitch || 0, spine, damp(8, dt)); T[0] = q[0]; T[1] = q[1]; T[2] = q[2]; T[3] = q[3]; qEuler(T, 4, pitch, 0, roll); qLerp(q, 0, T, 0, T, 4, ease(k)); p[1] = mix(p[1], y, ease(k)); p[2] = mix(p[2], z, ease(k));
  }
  leg(i, free) {
    const f = this.feet[i], L = this.f.len[SIDES[i]], b = LEG[i], { q, p } = this.rig, k = ease(free), rigid = this.now === "swim" || this.now === "fly"; let ax = f.ax, ay = f.ay, az = f.az, th = f.ath || 0, yaw = f.lyaw || 0;
    this.rig.carry(b.thigh);
    if (k > 0.001) {
      let x = f.fx, y = f.fy, z = f.fz; if (rigid) { const J = this.f.J, r = qRot(q, 0, x - J[0], y - J[1], z - J[2]); x = r[0] + p[0]; y = r[1] + p[1]; z = r[2] + p[2]; }
      ax = mix(ax, x, k); ay = mix(ay, y, k); az = mix(az, z, k); th = mix(th, f.fth, k); yaw = mix(yaw, f.fyaw, k);
    }
    const o = b.thigh * 3; let dx = ax - p[o], dy = ay - p[o + 1], dz = az - p[o + 2], l = hypot(dx, dy, dz), top = (L.thigh + L.shin) * 0.9985; if (l > top) { const g = top / l; dx *= g; dy *= g; dz *= g; l = top; } l = max(l, abs(L.thigh - L.shin) + 0.05); dx /= l; dy /= l; dz /= l;
    // Knees point where the foot points, softened towards the pelvis, and a little outward.
    const kw = yaw * 0.7 + f.side * (0.05 + f.pole * k); let kx = sin(kw), ky = 0.0, kz = cos(kw); if (rigid || k > 0.5 && this.now !== "drive") { const r = qRot(q, 0, sin(kw * 0.6), 0, cos(kw * 0.6)); kx = mix(kx, r[0], k); ky = mix(0, r[1], k); kz = mix(kz, r[2], k); }
    let g = kx * dx + ky * dy + kz * dz; kx -= g * dx; ky -= g * dy; kz -= g * dz; g = 1 / (hypot(kx, ky, kz) || 1); kx *= g; ky *= g; kz *= g;
    const a = Math.acos(clamp((L.thigh * L.thigh + l * l - L.shin * L.shin) / (2 * L.thigh * l), -1, 1)), ca = cos(a), sa = sin(a), tx = dx * ca + kx * sa, ty = dy * ca + ky * sa, tz = dz * ca + kz * sa, hx = ky * tz - kz * ty, hy = kz * tx - kx * tz, hz = kx * ty - ky * tx;
    const C = this.f.canon; qFrame(T, 0, tx, ty, tz, hx, hy, hz); qMul(q, b.thigh * 4, T, 0, C, b.thigh * 4); qCopy(q, b.thighT * 4, q, b.thigh * 4); this.rig.carry(b.thighT); this.rig.carry(b.shin);
    const sx = p[o] + dx * l - p[b.shin * 3], sy = p[o + 1] + dy * l - p[b.shin * 3 + 1], sz = p[o + 2] + dz * l - p[b.shin * 3 + 2]; qFrame(T, 0, sx, sy, sz, hx, hy, hz); qMul(q, b.shin * 4, T, 0, C, b.shin * 4); qCopy(q, b.shinT * 4, q, b.shin * 4); this.rig.carry(b.shinT); this.rig.carry(b.foot);
    qEuler(T, 0, th, yaw - f.side * abs(L.toeYaw), -(f.roll || 0) * (1 - k)); if (rigid) { qMul(T, 4, q, 0, T, 0); qLerp(T, 0, T, 0, T, 4, k); } qCopy(q, b.foot * 4, T, 0);
    qLerp(q, b.shinT * 4, q, b.shin * 4, q, b.foot * 4, 0.18); this.rig.carry(b.toe); qEuler(T, 4, mix(f.toe || 0, 0, k), 0, 0); qMul(q, b.toe * 4, q, b.foot * 4, T, 4);
  }

  baseArms(ph, sp, walk, breath, rest, dt) {
    const run = clamp((sp - 2) / 1.2, 0, 1), amp = SWING(sp) * this.style.swing; if ((this.idleAt -= dt) < 0) { this.idleAt = 9 + this.r(this.time) * 16; this.idlePose = Math.floor(this.r(this.time + 3) * 5); this.idleFade = 0; }
    this.idleFade = min(1, this.idleFade + dt * 0.9);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, leg = cos(ph + i * PI), a = this.base[i], fwd = -leg, idle = 1 - walk; a.set(side, mix(0.02 + 0.012 * breath, fwd * amp + mix(0.02, -0.10, run), walk), mix(0.10, mix(0.075, 0.16, run), walk), mix(0.05, mix(0.15, 0.55, run), walk), mix(0.22 + 0.01 * breath, ELBOW(sp) + (0.5 + 0.5 * fwd) * mix(0.26, 0.42, run), walk), mix(0.12, mix(0.1, 0.25, run), walk), 0.04, mix(0.14, mix(0.18, 0.85, run), walk));
      if (rest > 0.02 && !this.armed && this.idlePose < 3 && this.now === "idle") {
        const k = ease(this.idleFade) * rest, t = this.tmp || (this.tmp = new Arm());
        if (this.idlePose === 0 && i === 1) t.set(side, -0.42, 0.42, -0.35, 1.52, -0.9, 0.5, 0.5);        // hand on hip
        else if (this.idlePose === 1) t.set(side, -0.36, 0.12, 0.55, 0.72 + i * 0.1, 0.7, 0.1, 0.3);     // hands clasped behind
        else if (this.idlePose === 2) t.set(side, 0.10, 0.12, 0.62, 1.05 + i * 0.05, 0.75, 0.15, 0.35);     // hands together in front
        else continue;
        a.blend(a, t, k);
      }
    }
  }
  /** Fill this.act[i] for an action; false leaves the arm to the walk or idle. */
  pose(i, action, s, tm, breath) {
    const a = this.act[i], side = i ? -1 : 1, t = this.since, n = (k, o = 0) => sin(tm * k + o + this.r(20 + i) * 6);
    switch (action) {
      case "talk": { const beat = max(0, n(1.7) * 0.6 + n(2.9, 1) * 0.5), on = i ? 1 : clamp(0.35 + n(0.37, 2), 0, 1); a.set(side, 0.12 + 0.30 * beat * on, 0.13 + 0.10 * on, 0.28 * on, mix(0.35, 1.25 + 0.25 * n(2.2), on), -0.75 * on, -0.15 * beat, 0.12); return true; }
      case "wave": if (!i) return false; a.set(side, 0.35, 1.45, 0.1, 1.55 + 0.34 * sin(t * 11), 0, 0, 0.0); this.aimHand(a, i, 0.10, 1, 0.05 + 0.38 * sin(t * 11 - 0.7), 0, 0, 1, -0.38 * sin(t * 11 - 0.7)); return true;
      case "point": { if (!i) return false; const L = s.lookAt; let yaw = this.aimYaw, pitch = this.aimPitch; if (L) { const x = L.x - s.x, z = L.z - s.z; yaw = atan2(x * this.c - z * this.d, x * this.d + z * this.c); pitch = atan2(L.y - s.y - 1.4, hypot(x, z)); } this.reach(a, i, sin(yaw) * 0.66 - 0.17, 1.42 + pitch * 0.6, cos(yaw) * 0.66 + 0.02, -0.4, -1, -0.2, true); a.curl = 1.25; a.point = 1; return true; }
      case "cheer": { const u = sin(t * 7.4 + i * 0.5); a.set(side, 2.5 + 0.18 * u, 0.42, -0.3, 0.55 - 0.35 * u, 0.2, 0, 1.3); return true; }
      case "sit": this.reach(a, i, side * 0.15, this.rig.p[1] + 0.085, 0.30, side * 0.8, -0.3, -0.7); this.aimHand(a, i, -side * 0.25, -0.18, 1, 0, -1, -0.1); a.curl = 0.4; return true;
      case "drive": { const w = s.wheel || WHEEL, r = w.r, g = (i ? 0.25 : PI - 0.25) - clamp(s.steer || 0, -1.4, 1.4), x = cos(g) * r * -1, u = sin(g) * r; this.reach(a, i, w.x - x * -1, w.y + u * cos(w.tilt), w.z + u * -sin(w.tilt) * -1 - 0.035, side * 0.75, -1, -0.2); const gx = -sin(g), gy = cos(g); this.aimHand(a, i, gx * 0.0 + side * -0.35, 0.62, 0.72, side * -0.9, -0.2, 0.25); a.curl = 1.35; return true; }
      case "throw": { if (!i) { a.set(side, mix(0.9, 0.1, ease((t - 0.35) * 4)), 0.5, 0, 0.5, 0, 0, 0.3); return true; } const w = ease(t / 0.34), r = ease((t - 0.36) / 0.16), f = ease((t - 0.52) / 0.5); a.set(side, mix(mix(-0.2, 0.9, w), mix(1.9, 0.55, f), r), mix(1.35 * w, mix(0.55, 0.15, f), r), mix(-1.35 * w, 0.4, r), mix(1.85 * w, mix(0.15, 0.5, f), r), 0, 0, r > 0.3 ? 0.15 : 1.2); this.spineYaw = (r > 0 ? mix(-0.55, 0.55, r) * (1 - f) : -0.55 * w); return true; }
      case "hit": { const k = clamp(1 - t / 0.6, 0, 1); a.set(side, 0.55 * k, 0.45 * k + 0.1, 0.2, 0.3 + 0.9 * k, 0, 0, 0.7); return true; }
      case "fly": { const k = clamp(this.speed / 9, 0, 1); if (i) a.set(side, mix(0.25 + 0.05 * n(1.3), 3.0, ease(k)), mix(0.5, 0.05, k), 0, mix(0.45, 0.06, k), 0, 0, mix(0.3, 0.9, k)); else a.set(side, mix(0.2 + 0.05 * n(1.1), -0.18, k), mix(0.5, 0.16, k), 0, mix(0.4, 0.12, k), 0, 0, 0.35); return true; }
      case "swim": { const k = clamp(this.speed / 0.9, 0, 1), g = tm * 4.5 + i * PI, w = sin(tm * 3.2 + i * 0.4); if (k < 0.5) a.set(side, 0.75 + 0.15 * w, 0.75 + 0.25 * w, 0.2, 0.7, 0.4, 0, 0.1); else a.set(side, 1.5 + 1.55 * cos(g), 0.35 + 0.25 * max(0, sin(g)), 0.3, 0.25 + 0.95 * max(0, sin(g)), 0, 0, 0.12); return true; }
      default: if (this.air > 0.08) { a.set(side, 0.35 + side * 0.12, 0.62 + 0.06 * n(3), 0, 0.7, 0, 0, 0.4); return true; } if (action !== "throw") this.spineYaw = 0; return false;
    }
  }
  /** Solve an arm so the wrist (or palm) meets a model-space point with the elbow towards (ex, ey, ez). */
  reach(a, i, x, y, z, ex, ey, ez, straight = false) {
    const s = SIDES[i], L = this.f.len[s], J = this.f.J, { q, p } = this.rig, b = ARM[i]; this.shoulder(i); const o = b.arm * 3; let dx = x - p[o], dy = y - p[o + 1], dz = z - p[o + 2], l = hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; l = clamp(l, 0.12, (L.arm + L.fore) * (straight ? 0.995 : 0.99));
    let g = ex * dx + ey * dy + ez * dz; ex -= g * dx; ey -= g * dy; ez -= g * dz; g = 1 / (hypot(ex, ey, ez) || 1); ex *= g; ey *= g; ez *= g;
    const w = Math.acos(clamp((L.arm * L.arm + l * l - L.fore * L.fore) / (2 * L.arm * l), -1, 1)), c = cos(w), n = sin(w), ux = dx * c + ex * n, uy = dy * c + ey * n, uz = dz * c + ez * n;
    // Canonical arm: -y along the bone, +z the way the forearm folds (away from the elbow direction), x = y × z.
    qFrame(T, 0, ux, uy, uz, uy * ez - uz * ey, uz * ex - ux * ez, ux * ey - uy * ex); qSet(T, 4, -this.chest[0], -this.chest[1], -this.chest[2], this.chest[3]); qMul(a.q, 0, T, 4, T, 0);
    a.elbow = PI - Math.acos(clamp((L.arm * L.arm + L.fore * L.fore - l * l) / (2 * L.arm * L.fore), -1, 1)); a.pron = 0; a.wrist = 0; a.point = 0; a.hold = 0;
  }
  /** Absolute hand attitude: finger direction and palm normal in model space. */
  aimHand(a, i, fx, fy, fz, px, py, pz) { qFrame(T, 0, fx, fy, fz, px, py, pz); qMul(a.hand, 0, T, 0, this.f.grip[SIDES[i]], 0); a.hold = 1; }
  shoulder(i) {
    const b = ARM[i], side = i ? -1 : 1, up = this.elev[i], fwd = this.elevF[i]; qEuler(T, 32, 0, -side * fwd, side * up); this.rig.follow(b.clav, T, 32); this.rig.carry(b.arm);
  }
  applyArm(i, a, breath) {
    const b = ARM[i], side = i ? -1 : 1, { q } = this.rig, C = this.f.canon; this.shoulder(i); qMul(T, 0, this.chest, 0, a.q, 0);
    const dir = qRot(T, 0, 0, -1, 0), u = dir[1], fz = dir[2]; this.elev[i] = mix(this.elev[i], clamp((u + 0.55) * 0.34, 0, 0.42) + 0.008 * breath, 0.35); this.elevF[i] = mix(this.elevF[i], clamp(fz * 0.2, -0.1, 0.24), 0.35);
    qMul(q, b.armT * 4, T, 0, C, b.arm * 4);
    // Half of the axial twist stays at the shoulder so sleeves wind up gradually.
    const J = this.f.J, x = J[b.fore * 3] - J[b.arm * 3], y = J[b.fore * 3 + 1] - J[b.arm * 3 + 1], z = J[b.fore * 3 + 2] - J[b.arm * 3 + 2], l = 1 / hypot(x, y, z), r = qRot(this.chest, 0, x * l, y * l, z * l), rx = r[0], ry = r[1], rz = r[2], g = qRot(q, b.armT * 4, x * l, y * l, z * l); qBetween(T, 8, rx, ry, rz, g[0], g[1], g[2]); qMul(T, 12, T, 8, this.chest, 0); qLerp(q, b.arm * 4, T, 12, q, b.armT * 4, 0.5);
    this.rig.carry(b.armT); this.rig.carry(b.fore); qEuler(T, 4, -a.elbow, 0, 0); qMul(T, 8, T, 0, T, 4); qMul(q, b.fore * 4, T, 8, C, b.fore * 4);
    qAxis(T, 16, 0, 1, 0, -side * a.pron); qMul(T, 20, T, 8, T, 16); qEuler(T, 24, 0, 0, -side * a.wrist); qMul(T, 28, T, 20, T, 24); qMul(T, 36, T, 28, C, b.hand * 4); if (a.hold > 0.001) qLerp(T, 36, T, 36, a.hand, 0, a.hold);
    // The far half of the forearm carries the roll of the hand.
    qSet(T, 40, -q[b.fore * 4], -q[b.fore * 4 + 1], -q[b.fore * 4 + 2], q[b.fore * 4 + 3]); qMul(T, 44, T, 40, T, 36); const fx = J[b.hand * 3] - J[b.fore * 3], fy = J[b.hand * 3 + 1] - J[b.fore * 3 + 1], fzz = J[b.hand * 3 + 2] - J[b.fore * 3 + 2], fl = 1 / hypot(fx, fy, fzz), roll = 2 * atan2((T[44] * fx + T[45] * fy + T[46] * fzz) * fl, T[47]); qAxis(T, 52, fx * fl, fy * fl, fzz * fl, atan2(sin(roll), cos(roll)) * 0.55); qMul(q, b.foreT * 4, q, b.fore * 4, T, 52);
    this.rig.carry(b.foreT); this.rig.carry(b.hand); qCopy(q, b.hand * 4, T, 36);
    for (let k = 0; k < 4; k++) { const c = a.point && k === 0 ? 0.05 : a.curl * (1 + k * 0.10), [u1, u2] = b.fingers[k]; qAxis(T, 0, 0.05, 0, side * -0.99, c * 0.9); this.rig.follow(u1, T, 0); qAxis(T, 0, 0.05, 0, side * -0.99, c * 1.15); this.rig.follow(u2, T, 0); }
    qAxis(T, 0, 0.35, 0.80 * -side, -0.45 * side, min(a.curl, 1) * 0.38); this.rig.follow(b.thumb[0], T, 0); qAxis(T, 0, 0.35, 0.80 * -side, -0.45 * side, min(a.curl, 1.1) * 0.5); this.rig.follow(b.thumb[1], T, 0);
  }

  look(s, dt, action, aim, breath) {
    const { q } = this.rig, L = s.lookAt; let yaw = 0, pitch = 0; const chestF = qRot(this.chest, 0, 0, 0, 1), cy = atan2(chestF[0], chestF[2]), flat = action === "fly" || action === "swim";
    if (L && !flat) { const x = L.x - s.x, z = L.z - s.z, lx = x * this.c - z * this.d, lz = x * this.d + z * this.c, eye = this.f.J[B.eyeL * 3 + 1] + this.lift; yaw = atan2(lx, lz); pitch = -atan2(L.y - s.y - eye, max(hypot(x, z), 0.3)); if (abs(yaw) > 2.0) { yaw = 0; pitch = 0; } }
    else { const t = this.time; if (this.moving < 0.4 && !flat) { yaw = 0.30 * clamp(sin(t * 0.23 + this.r(12) * 9) * 1.8, -1, 1) * this.style.sway; pitch = 0.05 * sin(t * 0.41); } else pitch = 0.04; if (this.turn) yaw += clamp(this.turn * 0.16, -0.5, 0.5); }
    if (aim > 0) { yaw = mix(yaw, this.aimYaw, aim); pitch = mix(pitch, -this.aimPitch, aim); }
    const rel = clamp(yaw - cy, -1.25, 1.25), nod = action === "talk" ? 0.05 * sin(this.time * 2.3) * sin(this.time * 0.8) : 0; pitch = clamp(pitch, -0.7, 0.75) + nod;
    const k = damp(aim > 0 ? 16 : 6.5, dt); this.headYaw += (rel - this.headYaw) * k; this.headPitch += (pitch - this.headPitch) * k;
    if ((this.saccade -= dt) < 0) { this.saccade = 0.5 + this.r(this.time) * 2.4; this.sx = (this.r(this.time + 1) - 0.5) * 0.16; this.sy = (this.r(this.time + 2) - 0.5) * 0.08; }
    // Undo the chest's pitch and roll so the gaze stays level, then turn neck and head in shares.
    const hy = cy + this.headYaw * 0.86, wild = flat ? 0.45 : 1; qEuler(T, 0, this.headPitch * 0.9 - (flat ? (action === "fly" ? 0.9 * clamp(this.speed / 9, 0, 1) : 0.5) : 0), hy, aim * -0.16 + this.leanS.x * 0.15 - this.flinch.x * 0.1); if (flat) { qMul(T, 4, this.chest, 0, T, 0); qCopy(T, 0, T, 4); }
    this.rig.carry(B.neck); qLerp(q, B.neck * 4, this.chest, 0, T, 0, 0.42 * wild + (flat ? 0.1 : 0)); this.rig.carry(B.head); qCopy(q, B.head * 4, T, 0);
    const ey = clamp(yaw - hy, -0.5, 0.5) + this.sx, ep = clamp(pitch - this.headPitch * 0.9, -0.3, 0.3) + this.sy; this.eyeYaw += (ey - this.eyeYaw) * damp(38, dt); this.eyePitch += (ep - this.eyePitch) * damp(38, dt);
    if ((this.blink -= dt) < -0.16) this.blink = 1.6 + this.r(this.time + 5) * 4.4; const shut = this.blink < 0 ? sin(clamp(-this.blink / 0.16, 0, 1) * PI) : 0;
    qEuler(T, 4, this.eyePitch, this.eyeYaw, 0); for (const n of [B.eyeL, B.eyeR]) this.rig.follow(n, T, 4);
    qEuler(T, 4, shut * 0.62 + this.eyePitch * 0.55 + 0.02, this.eyeYaw * 0.12, 0); for (const n of [B.lidUL, B.lidUR]) this.rig.follow(n, T, 4); qEuler(T, 4, -shut * 0.12 + this.eyePitch * 0.3, 0, 0); for (const n of [B.lidDL, B.lidDR]) this.rig.follow(n, T, 4);
    const speak = action === "talk" ? max(0, sin(this.time * 13.1) * 0.5 + sin(this.time * 8.3 + 1) * 0.5 + 0.15) * (0.55 + 0.45 * sin(this.time * 1.9)) : action === "cheer" ? 0.9 : 0; this.jaw += (speak - this.jaw) * damp(20, dt); qEuler(T, 4, this.jaw * 0.13 + breath * 0.002, 0, 0); this.rig.follow(B.jaw, T, 4);
  }

  /** Hands on a rifle: carried across the chest, or shouldered along the aim. Fills this.held and the prop bone. */
  rifle(s, aim, walk, sp, ph) {
    this.held ||= [new Arm(), new Arm()]; const { q, p } = this.rig, up = ease(aim), J = this.f.J; if (this.now === "fire" && aim > 0.8 && this.time - this.shot > 0.115) { this.shot = this.time; this.recoil.v += 2.1; }
    const kick = this.recoil.x, c = B.chest * 3, S = J[B.armR * 3], yaw = this.aimYaw, pitch = this.aimPitch + kick * 0.25;
    // Shouldered: the line of the barrel is absolute. Carried: it hangs diagonally from the chest.
    qEuler(T, 0, -pitch, yaw, 0); const run = clamp((sp - 2) / 2, 0, 1) * walk; qEuler(T, 4, 0.62 - run * 0.9, 0.95, 0.30 - run * 0.2); qMul(T, 8, this.chest, 0, T, 4); const cy = Math.atan2(2 * (this.chest[3] * this.chest[1] + this.chest[0] * this.chest[2]), 1 - 2 * (this.chest[0] ** 2 + this.chest[1] ** 2)); void cy; qLerp(q, B.prop * 4, T, 8, T, 0, up);
    let r = qRot(this.chest, 0, S * 0.66, J[B.armR * 3 + 1] - J[c + 1] - 0.02, 0.10); const ax = p[c] + r[0], ay = p[c + 1] + r[1] + 0.055, az = p[c + 2] + r[2]; r = qRot(T, 0, 0, 0, 0.015 - kick * 0.05); const sx = ax + r[0], sy = ay + r[1], sz = az + r[2];
    r = qRot(this.chest, 0, S * 0.72, J[B.armR * 3 + 1] - J[c + 1] - 0.235 + 0.012 * sin(ph * 2) * walk, 0.205 + run * 0.03); const i = B.prop * 3; p[i] = mix(p[c] + r[0], sx, up); p[i + 1] = mix(p[c + 1] + r[1], sy, up); p[i + 2] = mix(p[c + 2] + r[2], sz, up);
    // Grip points in rifle space: butt at the origin, barrel along +z.
    for (let k = 0; k < 2; k++) {
      const h = this.held[k], g = k ? GRIP : FORE, o = B.prop * 4; let w = qRot(q, o, g[0], g[1], g[2]); const x = w[0] + p[i], y = w[1] + p[i + 1], z = w[2] + p[i + 2]; w = qRot(q, o, g[3], g[4], g[5]); const fx = w[0], fy = w[1], fz = w[2]; w = qRot(q, o, g[6], g[7], g[8]); const px = w[0], py = w[1], pz = w[2], hl = this.f.len[SIDES[k]].hand * 0.82;
      this.reach(h, k, x - fx * hl - px * 0.022, y - fy * hl - py * 0.022, z - fz * hl - pz * 0.022, k ? -0.85 : 0.35, -1, k ? -0.25 : 0.1); this.aimHand(h, k, fx, fy, fz, px, py, pz); h.curl = k ? 1.05 : 0.95;
    }
  }
  settle() {
    const { q, p } = this.rig, o = B.prop * 4, i = B.prop * 3, m = this.muzzle; let r = qRot(q, o, 0, 0.045, 0.80); m[0] = p[i] + r[0]; m[1] = p[i + 1] + r[1]; m[2] = p[i + 2] + r[2]; r = qRot(q, o, 0, 0, 1); m[3] = r[0]; m[4] = r[1]; m[5] = r[2];
  }

  /** Hair, coat tails and skirts trail the body. */
  loose(dt, accel, ph, sp, walk) {
    const { q } = this.rig, C = this.chest; this.hair.step(clamp(-accel * 0.05 - this.speed * 0.045 + sin(ph * 2) * 0.07 * walk, -0.8, 0.5), dt); this.hairS.step(clamp(this.turn * 0.12, -0.5, 0.5), dt); qEuler(T, 0, -this.hair.x, 0, this.hairS.x); this.rig.follow(B.hair, T, 0);
    const l = qRot(q, B.thighL * 4, 0, -1, 0)[2], r = qRot(q, B.thighR * 4, 0, -1, 0)[2], f = max(l, r, 0), b = min(l, r, 0); this.rig.carry(B.tailF); this.rig.carry(B.tailB); this.tail.step(-this.speed * 0.03, dt);
    qEuler(T, 0, -f * 1.05, 0, 0); qMul(q, B.tailF * 4, q, 0, T, 0); qEuler(T, 0, -b * 0.95 - this.tail.x, 0, 0); qMul(q, B.tailB * 4, q, 0, T, 0);
    if (this.gun <= 0.01) this.rig.scale[B.prop] = 0; else this.rig.scale[B.prop] = 1;
  }

  fall(s, dt) {
    if (!this.ragdoll) { const c = cos(s.yaw), d = sin(s.yaw); this.ragdoll = new Ragdoll(this.rig, (x, z) => { const h = this.heightAt(s.x + x * c + z * d, s.z - x * d + z * c); return abs(h - s.y) > 1.2 ? 0 : h - s.y; }, s.vx * c - s.vz * d, s.vx * d + s.vz * c, this.r(30 + this.time)); }
    this.ragdoll.step(dt); this.rig.scale[B.prop] = this.armed ? 1 : 0; this.first = false;
  }
  getUp(dt) {
    this.wake = max(0, this.wake - dt / 1.25); const k = ease(this.wake), { q, p } = this.rig; for (let i = 0; i < BONES; i++) qLerp(q, i * 4, q, i * 4, this.snapshot, i * 4, k); p[0] = mix(p[0], this.snapP[0], k); p[1] = mix(p[1], this.snapP[1], k); p[2] = mix(p[2], this.snapP[2], k); for (let i = 1; i < BONES; i++) if (i !== B.prop) this.rig.carry(i);
  }
}

// Default steering wheel, relative to the floor under the driver's hips.
const WHEEL = { x: 0, y: 0.80, z: 0.40, r: 0.17, tilt: 0.42 };
// Rifle grips: position, finger direction, palm normal.
const GRIP = [0, -0.035, 0.235, 0.12, -0.42, 0.9, 1, 0.1, -0.1], FORE = [0, 0.012, 0.50, -0.45, 0.35, 0.82, -0.35, 0.93, 0];
