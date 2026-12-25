// Skeleton maths on flat arrays: every bone holds a model-space rotation
// (relative to the bind pose) and a pivot, so limbs are solved directly in
// model space. No Object3D per bone and nothing allocated per frame.
import * as THREE from "three";

export const BONES = 61;
/** Bone name → index. Filled from the asset header, checked against this order. */
export const B = {};
["pelvis", "spine", "spine2", "chest", "neck", "head", "jaw", "eyeL", "lidUL", "lidDL", "eyeR", "lidUR", "lidDR",
  ...["L", "R"].flatMap(s => ["clav", "arm", "armT", "fore", "foreT", "hand", "thumb1", "thumb2", "index1", "index2", "mid1", "mid2", "ring1", "ring2", "pinky1", "pinky2"].map(n => n + s)),
  ...["L", "R"].flatMap(s => ["thigh", "thighT", "shin", "shinT", "foot", "toe"].map(n => n + s)), "hair", "tailF", "tailB", "prop"].forEach((n, i) => { B[n] = i; });

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
/** Frame-rate independent approach factor. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

// Quaternions live at o = index * 4 in Float32Array-like storage.
export function qSet(q, o, x, y, z, w) { q[o] = x; q[o + 1] = y; q[o + 2] = z; q[o + 3] = w; }
export function qCopy(a, i, b, j) { a[i] = b[j]; a[i + 1] = b[j + 1]; a[i + 2] = b[j + 2]; a[i + 3] = b[j + 3]; }
export function qMul(r, o, a, i, b, j) {
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
  r[o] = aw * bx + ax * bw + ay * bz - az * by; r[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  r[o + 2] = aw * bz + ax * by - ay * bx + az * bw; r[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** Rotation from yaw (y), then pitch (x), then roll (z): R = Ry Rx Rz. */
export function qEuler(q, o, pitch, yaw, roll) {
  const cx = Math.cos(pitch / 2), sx = Math.sin(pitch / 2), cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cz = Math.cos(roll / 2), sz = Math.sin(roll / 2);
  q[o] = sx * cy * cz + cx * sy * sz; q[o + 1] = cx * sy * cz - sx * cy * sz; q[o + 2] = cx * cy * sz - sx * sy * cz; q[o + 3] = cx * cy * cz + sx * sy * sz;
}
export function qAxis(q, o, x, y, z, a) { const s = Math.sin(a / 2); q[o] = x * s; q[o + 1] = y * s; q[o + 2] = z * s; q[o + 3] = Math.cos(a / 2); }
export function qLerp(r, o, a, i, b, j, t) {
  const s = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3] < 0 ? -t : t, u = 1 - t;
  let x = a[i] * u + b[j] * s, y = a[i + 1] * u + b[j + 1] * s, z = a[i + 2] * u + b[j + 2] * s, w = a[i + 3] * u + b[j + 3] * s;
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); r[o] = x * l; r[o + 1] = y * l; r[o + 2] = z * l; r[o + 3] = w * l;
}
const v = new Float64Array(3);
/** Rotates (x, y, z) by a quaternion; returns a shared vector. */
export function qRot(q, o, x, y, z) {
  const qx = q[o], qy = q[o + 1], qz = q[o + 2], w = q[o + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  v[0] = x + w * tx + qy * tz - qz * ty; v[1] = y + w * ty + qz * tx - qx * tz; v[2] = z + w * tz + qx * ty - qy * tx; return v;
}
/** Shortest rotation taking unit a to unit b. */
export function qBetween(q, o, ax, ay, az, bx, by, bz) {
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.9999) { const h = Math.abs(ax) < 0.8, x = h ? 0 : -ay, y = h ? -az : ax, z = h ? ay : 0, l = Math.hypot(x, y, z); return qSet(q, o, x / l, y / l, z / l, 0); }
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, w = 1 + d, l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); qSet(q, o, x * l, y * l, z * l, w * l);
}
/** Rotation whose local -y points along d and whose local x is as close as possible to h. */
export function qFrame(q, o, dx, dy, dz, hx, hy, hz) {
  const l = 1 / (Math.hypot(dx, dy, dz) || 1), yx = -dx * l, yy = -dy * l, yz = -dz * l; let k = hx * yx + hy * yy + hz * yz;
  let xx = hx - yx * k, xy = hy - yy * k, xz = hz - yz * k; k = Math.hypot(xx, xy, xz); if (k < 1e-5) { xx = yy; xy = -yx; xz = 0; k = Math.hypot(xx, xy) || 1; } k = 1 / k; xx *= k; xy *= k; xz *= k;
  const zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx, t = xx + yy + zz; let s;
  if (t > 0) { s = Math.sqrt(t + 1) * 2; qSet(q, o, (yz - zy) / s, (zx - xz) / s, (xy - yx) / s, s / 4); }
  else if (xx > yy && xx > zz) { s = Math.sqrt(1 + xx - yy - zz) * 2; qSet(q, o, s / 4, (yx + xy) / s, (zx + xz) / s, (yz - zy) / s); }
  else if (yy > zz) { s = Math.sqrt(1 + yy - xx - zz) * 2; qSet(q, o, (yx + xy) / s, s / 4, (zy + yz) / s, (zx - xz) / s); }
  else { s = Math.sqrt(1 + zz - xx - yy) * 2; qSet(q, o, (zx + xz) / s, (zy + yz) / s, s / 4, (xy - yx) / s); }
}

/** Bone palette with the interface three's renderer expects of a skeleton. */
class Palette {
  constructor() {
    this.boneMatrices = new Float32Array(16 * 16 * 4); this.boneTexture = new THREE.DataTexture(this.boneMatrices, 16, 16, THREE.RGBAFormat, THREE.FloatType); this.boneTexture.needsUpdate = true;
  }
  update() {}
  dispose() { this.boneTexture.dispose(); }
}

/** What is constant for one body: pivots, limb lengths, and the rotation that takes each bind limb to a straight-down one. */
export class Frame {
  constructor(joints, parent) {
    const J = this.J = joints; this.parent = parent; this.canon = new Float32Array(BONES * 4); const j = n => B[n] * 3, d = (a, b, c) => J[j(b) + c] - J[j(a) + c], c = this.canon, len = (a, b) => Math.hypot(d(a, b, 0), d(a, b, 1), d(a, b, 2));
    this.len = {}; this.grip = {}; this.hip = J[j("pelvis") + 1];
    for (const s of ["L", "R"]) {
      const u = [0, 1, 2].map(k => d("arm" + s, "fore" + s, k)), f = [0, 1, 2].map(k => d("fore" + s, "hand" + s, k)), hx = 1, hy = 0, hz = s === "L" ? 0.25 : -0.25;
      const put = (names, dir, h) => { for (const n of names) { qFrame(c, B[n + s] * 4, ...dir, ...h); const o = B[n + s] * 4; c[o] *= -1; c[o + 1] *= -1; c[o + 2] *= -1; } };  // inverse: bind → canonical
      put(["arm", "armT"], u, [hx, hy, hz]); put(["fore", "foreT", "hand"], f, [hx, hy, hz]);
      const m = [0, 1, 2].map(k => d("hand" + s, "mid1" + s, k)), g = this.grip[s] = new Float32Array(4); qFrame(g, 0, ...m, s === "L" ? -1 : 1, 0, 0); for (let k = 0; k < 3; k++) g[k] *= -1;
      const t = [0, 1, 2].map(k => d("thigh" + s, "shin" + s, k)), h = [0, 1, 2].map(k => d("shin" + s, "foot" + s, k)), toe = [0, 1, 2].map(k => d("foot" + s, "toe" + s, k)), side = [toe[2], 0, -toe[0]];
      put(["thigh", "thighT"], t, side); put(["shin", "shinT"], h, side);
      this.len[s] = { arm: len("arm" + s, "fore" + s), fore: len("fore" + s, "hand" + s), thigh: len("thigh" + s, "shin" + s), shin: len("shin" + s, "foot" + s), toeYaw: Math.atan2(toe[0], toe[2]), ball: Math.hypot(toe[0], toe[2]), ankle: J[j("foot" + s) + 1], ballY: J[j("toe" + s) + 1], hand: Math.hypot(...m) };
    }
  }
}

/** Live pose of one person. */
export class Rig {
  constructor(frame) {
    this.frame = frame; this.q = new Float32Array(BONES * 4); this.p = new Float32Array(BONES * 3); this.scale = new Float32Array(BONES).fill(1); this.palette = new Palette();
    for (let i = 0; i < BONES; i++) this.q[i * 4 + 3] = 1;
    this.p.set(frame.J);
  }
  /** Pivot of bone i carried by its parent. */
  carry(i, par = this.frame.parent[i]) {
    const J = this.frame.J, r = qRot(this.q, par * 4, J[i * 3] - J[par * 3], J[i * 3 + 1] - J[par * 3 + 1], J[i * 3 + 2] - J[par * 3 + 2]), p = this.p, s = this.scale[par];
    p[i * 3] = p[par * 3] + r[0] * s; p[i * 3 + 1] = p[par * 3 + 1] + r[1] * s; p[i * 3 + 2] = p[par * 3 + 2] + r[2] * s;
  }
  /** Follow the parent, optionally with a model-space turn (quaternion at t, o) applied in the parent's frame. */
  follow(i, t, o) { const par = this.frame.parent[i]; this.carry(i, par); if (t) qMul(this.q, i * 4, this.q, par * 4, t, o); else qCopy(this.q, i * 4, this.q, par * 4); }
  /** Skinning palette: T(p) R S T(-J). */
  flush() {
    const { q, p, scale } = this, J = this.frame.J, m = this.palette.boneMatrices;
    for (let i = 0; i < BONES; i++) {
      const a = i * 4, b = i * 3, o = i * 16, x = q[a], y = q[a + 1], z = q[a + 2], w = q[a + 3], s = scale[i], x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2, jx = J[b], jy = J[b + 1], jz = J[b + 2];
      const a0 = (1 - yy - zz) * s, a1 = (xy + wz) * s, a2 = (xz - wy) * s, b0 = (xy - wz) * s, b1 = (1 - xx - zz) * s, b2 = (yz + wx) * s, c0 = (xz + wy) * s, c1 = (yz - wx) * s, c2 = (1 - xx - yy) * s;
      m[o] = a0; m[o + 1] = a1; m[o + 2] = a2; m[o + 4] = b0; m[o + 5] = b1; m[o + 6] = b2; m[o + 8] = c0; m[o + 9] = c1; m[o + 10] = c2;
      m[o + 12] = p[b] - a0 * jx - b0 * jy - c0 * jz; m[o + 13] = p[b + 1] - a1 * jx - b1 * jy - c1 * jz; m[o + 14] = p[b + 2] - a2 * jx - b2 * jy - c2 * jz; m[o + 15] = 1;
    }
    this.palette.boneTexture.needsUpdate = true;
  }
}
