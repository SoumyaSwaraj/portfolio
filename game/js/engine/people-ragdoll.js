// A light ragdoll: fourteen verlet points joined by rods, dropped from whatever
// pose the body was in, then read back as bone rotations until it settles.
import { B, qBetween, qCopy, qFrame, qMul, qRot } from "./people-rig.js";

const POINTS = ["thighL", "thighR", "armL", "armR", "head", "foreL", "foreR", "handL", "handR", "shinL", "shinR", "footL", "footR"];
const RODS = [[0, 1], [0, 2], [1, 3], [0, 3], [1, 2], [2, 3], [2, 4], [3, 4], [0, 4], [1, 4], [2, 5], [3, 6], [5, 7], [6, 8], [0, 9], [1, 10], [9, 11], [10, 12]];
// Soft minimum distances keep elbows, knees and the neck from folding through the body.
const APART = [[2, 7, 0.22], [3, 8, 0.22], [0, 11, 0.36], [1, 12, 0.36], [4, 0, 0.58], [4, 1, 0.58], [9, 10, 0.12], [11, 12, 0.10], [7, 0, 0.12], [8, 1, 0.12]];
const RADIUS = [0.10, 0.10, 0.09, 0.09, 0.11, 0.05, 0.05, 0.035, 0.035, 0.07, 0.07, 0.055, 0.055], N = POINTS.length, T = new Float64Array(16);

export class Ragdoll {
  constructor(rig, ground, vx, vz, r) {
    this.rig = rig; this.ground = ground; this.x = new Float64Array(N * 3); this.o = new Float64Array(N * 3); this.time = 0; this.rest = 0;
    const J = rig.frame.J; this.len = RODS.map(([a, b]) => { const i = B[POINTS[a]] * 3, j = B[POINTS[b]] * 3; return Math.hypot(J[i] - J[j], J[i + 1] - J[j + 1], J[i + 2] - J[j + 2]); });
    const push = 0.9, side = (r - 0.5) * 2;
    for (let i = 0; i < N; i++) { const b = B[POINTS[i]] * 3, h = rig.p[b + 1], k = 1 / 120; for (let c = 0; c < 3; c++) this.x[i * 3 + c] = rig.p[b + c]; this.o[i * 3] = this.x[i * 3] - (vx + side * 0.5 * h) * k; this.o[i * 3 + 1] = this.x[i * 3 + 1]; this.o[i * 3 + 2] = this.x[i * 3 + 2] - (vz - push * h) * k; }
    // Knees give way first.
    this.o[9 * 3 + 2] -= 0.012; this.o[10 * 3 + 2] -= 0.010; this.bind = this.frames(J, i => B[POINTS[i]] * 3); this.feet = [0, 0]; this.gy = new Float64Array(N); this.tick = 0;
  }
  step(dt) {
    this.time += dt; if (this.rest > 0.7) return; const n = Math.min(6, Math.max(1, Math.round(dt * 120))), h = 1 / 120, x = this.x, o = this.o; let move = 0;
    for (let s = 0; s < n; s++) {
      if (this.tick++ % 8 === 0) for (let i = 0; i < N; i++) this.gy[i] = this.ground(x[i * 3], x[i * 3 + 2]);
      for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) { const k = i * 3 + c, v = (x[k] - o[k]) * 0.994; o[k] = x[k]; x[k] += v - (c === 1 ? 9.8 * h * h : 0); }
      for (let it = 0; it < 7; it++) {
        for (let r = 0; r < RODS.length; r++) this.join(RODS[r][0] * 3, RODS[r][1] * 3, this.len[r], false);
        for (const [a, b, d] of APART) this.join(a * 3, b * 3, d, true);
        for (let i = 0; i < N; i++) { const y = this.gy[i] + RADIUS[i], k = i * 3; if (x[k + 1] < y) { x[k + 1] = y; o[k] += (x[k] - o[k]) * 0.22; o[k + 2] += (x[k + 2] - o[k + 2]) * 0.22; if (it === 6) o[k + 1] = x[k + 1] + (x[k + 1] - o[k + 1]) * 0.12; } }
      }
    }
    for (let k = 0; k < N * 3; k++) move = Math.max(move, Math.abs(x[k] - o[k])); this.rest = move < 0.0006 ? this.rest + dt : 0; this.write();
  }
  join(a, b, len, soft) {
    const x = this.x, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], l = Math.hypot(dx, dy, dz) || 1e-6; if (soft && l > len) return; const k = (l - len) / l * (soft ? 0.25 : 0.5); x[a] += dx * k; x[a + 1] += dy * k; x[a + 2] += dz * k; x[b] -= dx * k; x[b + 1] -= dy * k; x[b + 2] -= dz * k;
  }
  /** Pelvis, chest and head axes from the point cloud. */
  frames(x, at) {
    const P = i => { const k = at(i); return [x[k], x[k + 1], x[k + 2]]; }, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q = [0, 0, 0].map(() => new Float64Array(4)), hip = mid(P(0), P(1)), top = mid(P(2), P(3)), down = sub(hip, top), hh = sub(P(0), P(1)), sh = sub(P(2), P(3));
    qFrame(q[0], 0, ...down, ...hh); qFrame(q[1], 0, ...down, ...sh); qFrame(q[2], 0, ...sub(top, P(4)), ...sh); return { q, hip };
  }
  write() {
    const { rig, bind } = this, { q, p, frame: F } = rig, now = this.frames(this.x, i => i * 3), J = F.J, x = this.x, inv = a => { T[0] = -a[0]; T[1] = -a[1]; T[2] = -a[2]; T[3] = a[3]; return T; };
    qMul(q, 0, now.q[0], 0, inv(bind.q[0]), 0); const r = qRot(q, 0, bind.hip[0] - J[0], bind.hip[1] - J[1], bind.hip[2] - J[2]); p[0] = now.hip[0] - r[0]; p[1] = now.hip[1] - r[1]; p[2] = now.hip[2] - r[2];
    const chest = new Float64Array(4), head = new Float64Array(4); qMul(chest, 0, now.q[1], 0, inv(bind.q[1]), 0); qMul(head, 0, now.q[2], 0, inv(bind.q[2]), 0);
    for (const [b, k] of [[B.spine, 0.33], [B.spine2, 0.66], [B.chest, 1]]) { rig.carry(b); lerp(q, b * 4, q, 0, chest, k); } rig.carry(B.neck); lerp(q, B.neck * 4, chest, 0, head, 0.5); rig.carry(B.head); qCopy(q, B.head * 4, head, 0);
    for (const n of ["jaw", "eyeL", "eyeR", "lidDL", "lidDR", "hair"]) rig.follow(B[n]); T[4] = Math.sin(0.28); T[5] = T[6] = 0; T[7] = Math.cos(0.28); rig.follow(B.lidUL, T, 4); rig.follow(B.lidUR, T, 4);
    for (const [s, a, e, h, k, f, hip] of [["L", 2, 5, 7, 9, 11, 0], ["R", 3, 6, 8, 10, 12, 1]]) {
      rig.follow(B["clav" + s]); this.limb(["arm" + s, "armT" + s], a, e, chest, 0); this.limb(["fore" + s, "foreT" + s], e, h, chest, 0); rig.carry(B["hand" + s]); qCopy(q, B["hand" + s] * 4, q, B["fore" + s] * 4);
      for (const n of ["thumb", "index", "mid", "ring", "pinky"]) { rig.follow(B[n + "1" + s]); rig.follow(B[n + "2" + s]); }
      this.limb(["thigh" + s, "thighT" + s], hip, k, q, 0); this.limb(["shin" + s, "shinT" + s], k, f, q, B["thigh" + s] * 4); rig.carry(B["foot" + s]); T[8] = Math.sin(0.3); T[9] = T[10] = 0; T[11] = Math.cos(0.3); qMul(q, B["foot" + s] * 4, q, B["shin" + s] * 4, T, 8); rig.follow(B["toe" + s]);
    }
    rig.carry(B.tailF); rig.carry(B.tailB); qCopy(q, B.tailF * 4, q, 0); qCopy(q, B.tailB * 4, q, 0); rig.carry(B.prop); qCopy(q, B.prop * 4, q, B.handR * 4); p[B.prop * 3 + 1] = Math.max(this.ground(p[B.prop * 3], p[B.prop * 3 + 2]) + 0.06, p[B.handR * 3 + 1] - 0.05);
  }
  /** Swing a limb from where its reference frame would carry it onto its rod. */
  limb(names, a, b, ref, o) {
    const { rig } = this, { q, frame: F } = rig, J = F.J, i = B[names[0]] * 3, e = B[POINTS[b]] * 3, x = this.x, lx = J[e] - J[i], ly = J[e + 1] - J[i + 1], lz = J[e + 2] - J[i + 2], l = 1 / Math.hypot(lx, ly, lz), r = qRot(ref, o, lx * l, ly * l, lz * l), rx = r[0], ry = r[1], rz = r[2], dx = x[b * 3] - x[a * 3], dy = x[b * 3 + 1] - x[a * 3 + 1], dz = x[b * 3 + 2] - x[a * 3 + 2], d = 1 / (Math.hypot(dx, dy, dz) || 1);
    qBetween(T, 12, rx, ry, rz, dx * d, dy * d, dz * d); for (const n of names) { const k = B[n]; rig.carry(k); qMul(q, k * 4, T, 12, ref, o); }
  }
}
function lerp(r, o, a, i, b, t) { const s = a[i] * b[0] + a[i + 1] * b[1] + a[i + 2] * b[2] + a[i + 3] * b[3] < 0 ? -t : t; let l = 0; const v = [0, 1, 2, 3].map(k => a[i + k] * (1 - t) + b[k] * s); for (const x of v) l += x * x; l = 1 / Math.sqrt(l); for (let k = 0; k < 4; k++) r[o + k] = v[k] * l; }
