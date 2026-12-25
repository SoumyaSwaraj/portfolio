/* The scale tower: a twisting lattice in ink with three gold levels
   (data, platform, agents) and a knot for a crown. Lines only, drawn
   with bare WebGL in a true axonometric. */
import { whileVisible, fit, still, clamp } from "./loop.js";

const FLOORS = 30, FLOOR = 2.55, SEG = 48, TAU = Math.PI * 2;
const LEVELS = [3, 14, 25];
const TOP = (FLOORS - 1) * FLOOR, CROWN = 10.5, CROWN_Y = TOP + CROWN + 5.5;
const GAP = 9, EL = 0.4, MID = TOP / 2 + 6;
const INK = [0.078, 0.11, 0.102], GOLD = [0.49, 0.36, 0.137];

const VERT = `
attribute vec3 p; attribute float u; attribute float a;
uniform float build, twist, burst, tower, turn, el, size;
uniform vec4 view;
varying float v;
void main() {
  float g = u * twist * tower, c = cos(g), s = sin(g);
  vec3 q = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  float on = smoothstep(u * 0.9, u * 0.9 + 0.1, build);
  float band = u < 0.3 ? 0.0 : (u < 0.66 ? 1.0 : 2.0);
  q.y += (1.0 - on) * -5.0 + band * burst * ${GAP.toFixed(1)} * tower;
  c = cos(turn); s = sin(turn);
  float x = c * q.x + s * q.z, z = c * q.z - s * q.x, y = q.y - ${MID.toFixed(2)};
  float d = z * cos(el) + y * sin(el);
  v = a * on * mix(0.26, 1.0, clamp((d + 18.0) / 36.0, 0.0, 1.0));
  gl_Position = vec4(x * view.x + view.z, (y * cos(el) - z * sin(el)) * view.y + view.w, 0.0, 1.0);
  gl_PointSize = size;
}`;
const FRAG = `
precision mediump float;
uniform vec3 color; varying float v;
void main() { gl_FragColor = vec4(color * v, v); }`;

const plate = (k) => {
  const u = k / (FLOORS - 1);
  const r = 15.5 - 5 * u - 4.4 * Math.pow(Math.sin(Math.PI * u), 1.2);
  const ring = [];
  for (let i = 0; i < SEG; i++) {
    const c = Math.cos((i / SEG) * TAU), s = Math.sin((i / SEG) * TAU);
    ring.push([r * Math.sign(c) * Math.abs(c) ** 0.4, r * Math.sign(s) * Math.abs(s) ** 0.4]);
  }
  return { u, r, y: k * FLOOR, ring };
};

export const tower = (box) => {
  const canvas = box.querySelector("canvas");
  const gl = canvas.getContext("webgl", { antialias: true, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) return null;

  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const U = {}, at = {};
  ["build", "twist", "burst", "tower", "turn", "el", "size", "view", "color"].forEach((n) => (U[n] = gl.getUniformLocation(prog, n)));
  ["p", "u", "a"].forEach((n) => { at[n] = gl.getAttribLocation(prog, n); gl.enableVertexAttribArray(at[n]); });

  /* Every batch is one interleaved buffer: x y z, u, alpha */
  const batch = (data, color, twisting, usage = gl.STATIC_DRAW) => {
    const buf = gl.createBuffer(), arr = data instanceof Float32Array ? data : new Float32Array(data);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, usage);
    return { buf, arr, color, twisting, n: arr.length / 5 };
  };
  const seg = (d, a, x0, y0, z0, u0, x1, y1, z1, u1) => d.push(x0, y0, z0, u0, a, x1, y1, z1, u1, a);

  const plates = Array.from({ length: FLOORS }, (_, k) => plate(k));
  const ink = [], gold = [], fixed = [];
  plates.forEach((pl, k) => {
    const level = LEVELS.includes(k);
    pl.ring.forEach(([x, z], i) => {
      const [x1, z1] = pl.ring[(i + 1) % SEG];
      if (!level) return seg(ink, 0.42, x, pl.y, z, pl.u, x1, pl.y, z1, pl.u);
      seg(gold, 1, x, pl.y, z, pl.u, x1, pl.y, z1, pl.u);
      seg(gold, 1, x, pl.y - 0.8, z, pl.u, x1, pl.y - 0.8, z1, pl.u);
    });
    const up = plates[k + 1];
    if (!up) return;
    for (let i = 0; i < SEG; i += 4) {
      const [x, z] = pl.ring[i], [xa, za] = up.ring[i], [xb, zb] = up.ring[(i + 2) % SEG];
      seg(ink, 0.8, x, pl.y, z, pl.u, xa, up.y, za, up.u);
      seg(ink, 0.3, x, pl.y, z, pl.u, xb, up.y, zb, up.u);
    }
  });
  for (let y = -8; y < TOP + 16; y += 4.4) { const u = clamp(y / TOP); seg(fixed, 0.75, 0, y, 0, u, 0, y + 2.2, 0, u); }
  for (let i = 0; i < 72; i += 2) {
    const a = (i / 72) * TAU, b = ((i + 1) / 72) * TAU;
    seg(fixed, 0.8, 24 * Math.cos(a), 0, 24 * Math.sin(a), 0, 24 * Math.cos(b), 0, 24 * Math.sin(b), 0);
  }

  /* Crown: one closed wire that eases between three knots */
  const KN = 200, WIRES = 5, R = 0.85;
  const torus = (p, q, r) => (t) => [(2 + r * Math.cos(q * t)) * Math.cos(p * t), (2 + r * Math.cos(q * t)) * Math.sin(p * t), r * Math.sin(q * t)];
  const knots = [torus(2, 3, 0.95), torus(2, 5, 0.8), torus(2, 7, 0.75)].map((f) => {
    const pts = Array.from({ length: KN }, (_, i) => f((i / KN) * TAU));
    const m = CROWN / Math.max(...pts.map((p) => Math.hypot(...p)));
    return Float32Array.from(pts.flat(), (n) => n * m);
  });
  const crown = batch(new Float32Array(KN * WIRES * 2 * 2 * 5), GOLD, 0, gl.DYNAMIC_DRAW);
  const wire = new Float32Array(KN * 3), tube = new Float32Array(KN * WIRES * 3);
  const drawCrown = (time, turn, scale, lift) => {
    const hold = 5, morph = 2.4, k = Math.floor(time / (hold + morph)), into = clamp((time % (hold + morph) - hold) / morph);
    const m = into * into * (3 - 2 * into), A = knots[k % 3], B = knots[(k + 1) % 3];
    /* It faces the viewer and sways, whatever the tower does below */
    const ry = -turn + Math.sin(time * 0.35) * 0.45, rz = time * 0.14, cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    for (let i = 0; i < KN * 3; i += 3) {
      const x = A[i] + (B[i] - A[i]) * m, y = A[i + 1] + (B[i + 1] - A[i + 1]) * m, z = A[i + 2] + (B[i + 2] - A[i + 2]) * m;
      const x1 = cz * x - sz * y, y1 = sz * x + cz * y;
      wire[i] = (cy * x1 - sy * z) * scale; wire[i + 1] = y1 * scale; wire[i + 2] = (sy * x1 + cy * z) * scale;
    }
    let nx = 0, ny = 0, nz = 1;
    for (let i = 0; i < KN; i++) {
      const a = ((i + KN - 1) % KN) * 3, b = ((i + 1) % KN) * 3;
      let tx = wire[b] - wire[a], ty = wire[b + 1] - wire[a + 1], tz = wire[b + 2] - wire[a + 2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const d = nx * tx + ny * ty + nz * tz; nx -= d * tx; ny -= d * ty; nz -= d * tz;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      for (let w = 0; w < WIRES; w++) {
        const c = Math.cos((w / WIRES) * TAU) * R * scale, s = Math.sin((w / WIRES) * TAU) * R * scale, o = (i * WIRES + w) * 3;
        tube[o] = wire[i * 3] + c * nx + s * bx; tube[o + 1] = wire[i * 3 + 1] + c * ny + s * by; tube[o + 2] = wire[i * 3 + 2] + c * nz + s * bz;
      }
    }
    let o = 0;
    const put = (j) => { const q = j * 3; crown.arr[o] = tube[q]; crown.arr[o + 1] = tube[q + 1] + CROWN_Y + lift; crown.arr[o + 2] = tube[q + 2]; crown.arr[o + 3] = 1; crown.arr[o + 4] = 0.85; o += 5; };
    for (let i = 0; i < KN; i++) for (let w = 0; w < WIRES; w++) {
      const j = i * WIRES + w;
      put(j); put(((i + 1) % KN) * WIRES + w);
      put(j); put(i * WIRES + (i % 4 ? w : (w + 1) % WIRES));
    }
  };

  /* Requests climbing the mullions */
  const N = innerWidth < 900 ? 16 : 30, TRAIL = 5;
  const reqs = Array.from({ length: N }, () => ({ m: 4 * Math.floor(Math.random() * 12), t: Math.random(), v: 0.045 + Math.random() * 0.05 }));
  const dots = batch(new Float32Array(N * TRAIL * 5), GOLD, 1, gl.DYNAMIC_DRAW);
  const drawDots = (dt) => {
    let o = 0;
    reqs.forEach((r) => {
      r.t += r.v * dt;
      if (r.t > 1) { r.t = 0; r.m = 4 * Math.floor(Math.random() * 12); }
      for (let j = 0; j < TRAIL; j++) {
        const t = clamp(r.t - j * 0.011, 0, 0.9999) * (FLOORS - 1), k = Math.floor(t), f = t - k;
        const [x0, z0] = plates[k].ring[r.m], [x1, z1] = plates[k + 1].ring[r.m];
        dots.arr[o] = x0 + (x1 - x0) * f; dots.arr[o + 1] = t * FLOOR; dots.arr[o + 2] = z0 + (z1 - z0) * f;
        dots.arr[o + 3] = t / (FLOORS - 1);
        dots.arr[o + 4] = Math.min(1, r.t * 14, (1 - r.t) * 10) * (1 - j / TRAIL);
        o += 5;
      }
    });
  };

  const parts = [batch(ink, INK, 1), batch(gold, GOLD, 1), batch(fixed, GOLD, 0)];
  const state = { build: 0, exit: 0 };
  const tags = [...box.querySelectorAll(".tower-tag")].map((el) => ({ el, pl: plates[LEVELS[+el.dataset.level]] }));
  const aim = { x: 0, y: 0, tx: 0, ty: 0 };
  let W = 1, H = 1, ratio = 1, time = 0;

  const paint = (b, mode) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
    if (b === crown || b === dots) gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.arr);
    gl.vertexAttribPointer(at.p, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(at.u, 1, gl.FLOAT, false, 20, 12);
    gl.vertexAttribPointer(at.a, 1, gl.FLOAT, false, 20, 16);
    gl.uniform3fv(U.color, b.color);
    gl.uniform1f(U.tower, b.twisting);
    gl.drawArrays(mode, 0, b.n);
  };
  const render = (dt = 0) => {
    time += dt;
    const k = 1 - Math.exp(-dt * 3.2);
    aim.x += (aim.tx - aim.x) * k; aim.y += (aim.ty - aim.y) * k;
    const turn = 0.45 + time * 0.07 + aim.x * 0.3 + state.exit * 0.9 - (1 - state.build) * 1.2;
    const twist = 1.5 + Math.sin(time * 0.35) * 0.14 + aim.x * 0.4 + state.exit * 1.2;
    const el = EL - aim.y * 0.08 + state.exit * 0.12;
    const narrow = W < 560, span = 118;
    const ppu = Math.min((H * (narrow ? 0.94 : 0.86)) / span, W / 56);
    const cx = narrow ? 0.5 : 0.44, cy = 0.5;
    const top = (CROWN_Y + CROWN - MID) * Math.cos(EL), bottom = -MID * Math.cos(EL) - 24 * Math.sin(EL), off = (top + bottom) / 2;
    const view = [(2 * ppu) / W, (2 * ppu) / H, cx * 2 - 1, 1 - cy * 2 - (off * 2 * ppu) / H];

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(U.build, state.build); gl.uniform1f(U.twist, twist); gl.uniform1f(U.burst, state.exit);
    gl.uniform1f(U.turn, turn); gl.uniform1f(U.el, el); gl.uniform4fv(U.view, view); gl.uniform1f(U.size, 3.4 * ratio);
    drawCrown(time, turn, clamp((state.build - 0.8) * 5), 2 * state.exit * GAP);
    drawDots(dt);
    parts.forEach((b) => paint(b, gl.LINES));
    paint(crown, gl.LINES);
    if (state.build > 0.98) paint(dots, gl.POINTS);

    if (narrow) return;
    tags.forEach(({ el: tag, pl }, i) => {
      const lift = (2 - i) * state.exit * GAP;
      const y = H * cy - ((pl.y + lift - MID) * Math.cos(el) - off) * ppu;
      tag.style.transform = `translate3d(${(W * cx + (pl.r * 1.22 + 1.5) * ppu).toFixed(1)}px,${(y - 12).toFixed(1)}px,0)`;
      tag.style.opacity = (clamp((state.build - pl.u * 0.9 - 0.1) * 8) * (1 - clamp(state.exit * 1.8))).toFixed(2);
    });
  };

  fit(canvas, (w, h, r) => { W = w; H = h; ratio = r; render(); });
  if (still) state.build = 1;
  else {
    whileVisible(box, render);
    addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      aim.tx = (e.clientX / innerWidth) * 2 - 1; aim.ty = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
  }
  canvas.addEventListener("webglcontextlost", () => { canvas.hidden = true; });
  return state;
};
