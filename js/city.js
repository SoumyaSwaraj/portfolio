/* The massing model: one building per launch, height on a log scale of
   its audience. Painted back to front in axonometric with ink edges,
   floor lines and one flat shadow. It only redraws when something moves. */
import { fit, still, clamp } from "./loop.js";

const B = [
  { x: -8.2, z: -6.2, w: 2.8, d: 2.4, f: 12, n: "30K", u: "gamers" },
  { x: -2.4, z: -7.0, w: 3.0, d: 2.8, f: 11, fall: 4, n: "15K", u: "members" },
  { x: -9.2, z: 0.6, w: 2.5, d: 2.5, f: 3, n: "~100", u: "sites" },
  { x: -3.6, z: -0.6, w: 3.2, d: 2.8, f: 12, n: "30K", u: "students" },
  { x: 3.0, z: -6.4, w: 2.6, d: 2.6, f: 10, n: "10K+", u: "users" },
  { x: 2.8, z: 0.8, w: 3.8, d: 3.6, f: 24, n: "15M", u: "organic hits" },
  { x: 9.0, z: -4.6, w: 3.2, d: 3.0, f: 18, n: "800K+", u: "users" },
  { x: 8.6, z: 2.8, w: 2.3, d: 2.3, f: 6, twin: 3.4, n: "2", u: "universities" },
  { x: -6.0, z: 6.6, w: 2.8, d: 2.6, f: 13, n: "50K", u: "reads" },
];
const FH = 0.46, EL = 0.52;
const tiers = (f) => (f <= 7 ? [f] : f <= 14 ? [Math.ceil(f * 0.62), f - Math.ceil(f * 0.62)] : [Math.ceil(f * 0.48), Math.ceil(f * 0.3), f - Math.ceil(f * 0.48) - Math.ceil(f * 0.3)]);
const RUBBLE = [[-2.6, 0.4, 0.9], [-2.2, 1.7, 0.7], [-0.6, 2.4, 1], [0.7, 2.7, 0.7], [2.3, 1.4, 0.8], [2.2, -0.4, 0.6]];

export const city = (box) => {
  const canvas = box.querySelector("canvas"), ctx = canvas.getContext("2d");
  const tag = box.querySelector(".city-tag"), num = tag.querySelector("b"), unit = tag.querySelector("small");
  const S = B.map((b) => ({ ...b, plan: b.fall ? [b.f - b.fall, b.fall] : tiers(b.f), grow: 0, heat: 0, drop: 0, asked: false }));
  const view = { az: -0.72 };
  let W = 1, H = 1, ratio = 1, active = -1, queued = false, ca = 1, sa = 0, k = 1, ox = 0, oy = 0;
  const SE = Math.sin(EL), CE = Math.cos(EL);
  const px = (x, z) => ox + (ca * x - sa * z) * k;
  const py = (x, y, z) => oy + ((sa * x + ca * z) * SE - y * CE) * k;

  const poly = (pts) => { pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); };
  const tone = (light, warm, t) => `rgb(${light.map((c, i) => Math.round(c + (warm[i] - c) * t)).join()})`;

  /* An upright box from y0 to y1; only the faces that can be seen */
  const block = (x, z, w, d, y0, y1, heat, floors) => {
    if (y1 - y0 < 0.02) return;
    const a = w / 2, c = d / 2, P = [[x - a, z - c], [x + a, z - c], [x + a, z + c], [x - a, z + c]];
    ctx.lineWidth = 1;
    P.forEach((p, i) => {
      const q = P[(i + 1) % 4], nx = q[1] - p[1], nz = p[0] - q[0];
      if (sa * nx + ca * nz <= 0) return;
      const lit = ca * nx - sa * nz > 0;
      ctx.fillStyle = lit ? tone([226, 216, 194], [216, 180, 112], heat) : tone([244, 238, 224], [240, 212, 152], heat);
      ctx.strokeStyle = heat > 0.5 ? "rgba(92,66,22,.95)" : "rgba(20,28,26,.72)";
      ctx.beginPath(); poly([[px(...p), py(p[0], y0, p[1])], [px(...q), py(q[0], y0, q[1])], [px(...q), py(q[0], y1, q[1])], [px(...p), py(p[0], y1, p[1])]]); ctx.fill(); ctx.stroke();
      if (!floors) return;
      ctx.strokeStyle = heat > 0.5 ? "rgba(92,66,22,.4)" : "rgba(20,28,26,.2)"; ctx.beginPath();
      for (let y = y0 + FH; y < y1 - 0.05; y += FH) { ctx.moveTo(px(...p), py(p[0], y, p[1])); ctx.lineTo(px(...q), py(q[0], y, q[1])); }
      ctx.stroke();
    });
    ctx.fillStyle = tone([253, 250, 242], [250, 228, 178], heat); ctx.strokeStyle = heat > 0.5 ? "rgba(92,66,22,.95)" : "rgba(20,28,26,.72)";
    ctx.beginPath(); poly(P.map((p) => [px(...p), py(p[0], y1, p[1])])); ctx.fill(); ctx.stroke();
  };
  const height = (b) => (b.f - (b.fall && b.drop ? b.fall : 0)) * FH * b.grow;
  const bodies = (b) => (b.twin ? [[b.x, b.z], [b.x + b.twin, b.z + 1.2]] : [[b.x, b.z]]);

  const draw = () => {
    queued = false;
    ca = Math.cos(view.az); sa = Math.sin(view.az);
    k = Math.min(W / 29, H / 21); ox = W / 2 - 0.4 * k; oy = H * 0.6;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, W, H);

    /* Site grid and plots */
    ctx.strokeStyle = "rgba(20,28,26,.09)"; ctx.lineWidth = 1; ctx.beginPath();
    for (let v = -12; v <= 12; v += 2) { ctx.moveTo(px(-12, v), py(-12, 0, v)); ctx.lineTo(px(12, v), py(12, 0, v)); ctx.moveTo(px(v, -12), py(v, 0, -12)); ctx.lineTo(px(v, 12), py(v, 0, 12)); }
    ctx.stroke();
    ctx.setLineDash([4, 4]); ctx.strokeStyle = "rgba(125,92,35,.6)"; ctx.beginPath();
    S.forEach((b) => bodies(b).forEach(([x, z]) => { const a = b.w / 2 + 0.4, c = b.d / 2 + 0.4; poly([[-a, -c], [a, -c], [a, c], [-a, c]].map(([i, j]) => [px(x + i, z + j), py(x + i, 0, z + j)])); }));
    ctx.stroke(); ctx.setLineDash([]);

    /* One shadow for the whole model: each box swept along the ground */
    ctx.fillStyle = "rgba(20,28,26,.13)"; ctx.beginPath();
    S.forEach((b) => {
      if (b.grow < 0.01) return;
      bodies(b).forEach(([x, z]) => {
        let y = 0, w = b.w, d = b.d;
        const top = height(b);
        b.plan.forEach((n, i) => {
          if (i) { w *= b.fall ? 0.94 : 0.78; d *= b.fall ? 0.94 : 0.78; }
          const y1 = Math.min(top, y + n * FH); if (y1 <= y) return;
          const a = w / 2, c = d / 2, s0 = y * 0.62, s1 = y1 * 0.62, sx = 0.92, sz = -0.4;
          const at = (i2, j2, s) => { const gx = x + i2 + s * sx, gz = z + j2 + s * sz; return [px(gx, gz), py(gx, 0, gz)]; };
          poly([at(-a, -c, s0), at(-a, -c, s1), at(a, -c, s1), at(a, c, s1), at(a, c, s0), at(-a, c, s0)]);
          y = y1;
        });
      });
    });
    ctx.fill("nonzero");

    S.map((b, i) => ({ b, i, q: sa * b.x + ca * b.z })).sort((m, n) => m.q - n.q).forEach(({ b }) => {
      if (b.grow < 0.01) return;
      bodies(b).forEach(([x, z]) => {
        const top = b.f * FH * b.grow;
        let y = 0, w = b.w, d = b.d;
        b.plan.forEach((n, i) => {
          if (i) { w *= b.fall ? 0.94 : 0.78; d *= b.fall ? 0.94 : 0.78; }
          const y1 = Math.min(top, y + n * FH);
          if (b.fall && i && b.drop) {
            RUBBLE.forEach(([rx, rz, s], j) => {
              const t = clamp(b.drop * 1.35 - j * 0.06), h = (y + 0.4 + (j % 3) * 0.5) * (1 - t * t), g = Math.sqrt(t);
              block(x + (rx * 0.25) + rx * 0.85 * g, z + (rz * 0.25) + rz * 0.85 * g, s, s, h, h + s * 0.75, b.heat, false);
            });
          } else if (y1 > y) block(x, z, w, d, y, y1, b.heat, true);
          y += n * FH;
        });
      });
    });

    const b = S[active];
    tag.classList.toggle("is-on", !!b && b.grow > 0.5);
    if (!b) return;
    const tx = clamp(px(b.x, b.z) + 0.75 * b.w * k, 0, W - 150), ty = clamp(py(b.x, height(b), b.z) - 20, 6, H - 60);
    tag.style.transform = `translate3d(${tx.toFixed(1)}px,${ty.toFixed(1)}px,0)`;
  };
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

  const select = (i) => {
    if (i === active) return;
    active = i;
    const g = !still && window.gsap;
    if (i >= 0) { num.textContent = S[i].n; unit.textContent = S[i].u; }
    let wait = 0;
    S.forEach((b, j) => {
      const heat = j === i ? 1 : 0;
      if (g) { if (b.heat !== heat) g.to(b, { heat, duration: 0.45, onUpdate: redraw, overwrite: "auto" }); } else b.heat = heat;
      if (j > i || b.asked) return;
      b.asked = true;
      if (!g) { b.grow = 1; if (b.fall) b.drop = 1; return; }
      const tl = g.timeline({ onUpdate: redraw, delay: wait });
      tl.to(b, { grow: 1, duration: 0.7 + b.f * 0.03, ease: "power3.out" });
      if (b.fall) tl.to(b, { drop: 1, duration: 1.1, ease: "power1.in" }, "+=0.5");
      wait += 0.1;
    });
    redraw();
  };
  fit(canvas, (w, h, r) => { W = w; H = h; ratio = r; draw(); });
  return { select, turn: (t) => { view.az = -0.95 + t * 0.5; redraw(); } };
};
