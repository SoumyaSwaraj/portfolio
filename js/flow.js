/* The platform, drawn in plan with small axonometric solids. The page's
   line enters at the top as ingress, splits across three zones, merges
   into a stream, lands in storage and leaves at the bottom.
   Two scenarios run on it: a traffic spike and the loss of a zone. */
import { whileVisible, fit, still, clamp } from "./loop.js";

const GOLD = [203, 170, 108], CREAM = [242, 236, 220], RED = [224, 121, 90], AMBER = [232, 176, 74], GREEN = [106, 203, 143];
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const X = [-190, 0, 190];             // zone centres
const Y = { gate: 118, lb: 226, zone: 336, rows: [382, 446, 510], end: 560, stream: 648, drain: 746, store: 838, out: 960 };
const SIDE = 34;                      // the two instance columns inside a zone

const SCENES = {
  spike: ["Traffic surges to 5× normal", "Every zone scales out", "The stream buffers the burst", "Capacity scales back in"],
  outage: ["Zone B goes offline", "Traffic reroutes to zones A and C", "A and C scale out to cover", "Zone B is replaced and rejoins"],
};

/* Lane paths, resampled to even steps */
const STEPS = 260;
const lanes = X.map((x) => {
  const raw = [];
  const curve = (y0, y1, x0, x1) => { for (let i = 0; i <= 40; i++) { const t = i / 40, e = t * t * (3 - 2 * t); raw.push([x0 + (x1 - x0) * e, y0 + (y1 - y0) * t]); } };
  raw.push([0, 0], [0, Y.lb]); curve(Y.lb + 14, Y.zone, 0, x); raw.push([x, Y.end]); curve(Y.end, Y.stream, x, 0); raw.push([0, Y.store]);
  const len = [0];
  for (let i = 1; i < raw.length; i++) len.push(len[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = len[len.length - 1], pts = new Float32Array(STEPS * 2);
  for (let i = 0, j = 0; i < STEPS; i++) {
    const d = (i / (STEPS - 1)) * total;
    while (j < len.length - 2 && len[j + 1] < d) j++;
    const t = clamp((d - len[j]) / (len[j + 1] - len[j] || 1));
    pts[i * 2] = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * t; pts[i * 2 + 1] = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * t;
  }
  return { raw, pts, total };
});

export const flow = (section) => {
  const canvas = section.querySelector("canvas"), ctx = canvas.getContext("2d");
  const buttons = [...section.querySelectorAll("[data-sim]")], bars = [...section.querySelectorAll(".sim-bar i")], say = section.querySelector(".sim-text");
  const idle = say.textContent;
  let W = 1, H = 1, ratio = 1, busy = false, clock = 0, owed = 0;

  const P = { load: 1, drain: 1, extra: 0 };
  const zones = X.map((x) => ({ x, up: true, state: "ok", scale: 0, alive: 1, tone: GOLD, aim: GOLD, heat: [0, 0, 0, 0, 0, 0] }));
  const MAX = innerWidth < 900 ? 150 : 260;
  const reqs = Array.from({ length: MAX }, () => ({ on: false }));
  const upLanes = () => [0, 1, 2].filter((i) => zones[i].up);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  const spawn = (d = 0) => {
    const r = reqs.find((q) => !q.on), open = upLanes();
    if (!r || !open.length) return;
    Object.assign(r, { on: true, lane: pick(open), from: -1, blend: 1, d, v: 105 + Math.random() * 45, hot: clamp((P.load - 1) / 4) });
    r.col = zones[r.lane].scale > 0.5 && Math.random() < 0.5 ? 1 : 0;
  };

  let held = 0;
  const step = (dt) => {
    clock += dt;
    owed += 13 * P.load * dt;
    while (owed >= 1) { spawn(); owed -= 1; }
    zones.forEach((z) => {
      z.tone = mix(z.tone, z.aim, 1 - Math.exp(-dt * 6));
      for (let i = 0; i < 6; i++) z.heat[i] *= Math.exp(-dt * 3);
    });
    held = 0;
    reqs.forEach((r) => {
      if (!r.on) return;
      const L = lanes[r.lane];
      const y0 = r.y || 0, inStream = y0 > Y.stream && y0 < Y.drain;
      if (inStream) held++;
      r.d += r.v * dt * (inStream ? P.drain : 1);
      if (r.d >= L.total) { r.on = false; r.y = 0; return; }
      const at = (lane) => { const M = lanes[lane], f = (r.d / M.total) * (STEPS - 1), i = Math.min(STEPS - 2, f | 0), t = f - i; return [M.pts[i * 2] + (M.pts[i * 2 + 2] - M.pts[i * 2]) * t, M.pts[i * 2 + 1] + (M.pts[i * 2 + 3] - M.pts[i * 2 + 1]) * t]; };
      let [x, y] = at(r.lane);
      if (r.from >= 0) {
        r.blend = Math.min(1, r.blend + dt / 0.6);
        const e = r.blend * r.blend * (3 - 2 * r.blend), [fx, fy] = at(r.from);
        x = fx + (x - fx) * e; y = fy + (y - fy) * e;
        if (r.blend === 1) r.from = -1;
      }
      const inside = clamp((y - Y.zone - 8) / 24) * clamp((Y.end - 6 - y) / 24);
      r.x = x + inside * (r.col ? SIDE : -SIDE); r.py = y0; r.y = y;
      Y.rows.forEach((ry, i) => { if (y0 < ry - 14 && y >= ry - 14) zones[r.lane].heat[i + r.col * 3] = Math.min(1, zones[r.lane].heat[i + r.col * 3] + 0.5); });
    });
  };

  /* A small solid seen from above: top face, two sides, ink edges */
  const solid = (x, y, w, d, h, line, fill) => {
    if (h < 0.5) return;
    const a = w * 0.5, b = d * 0.5;
    ctx.fillStyle = "#0f1814"; ctx.strokeStyle = line; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(x - a, y - h); ctx.lineTo(x, y - b - h); ctx.lineTo(x + a, y - h); ctx.lineTo(x + a, y); ctx.lineTo(x, y + b); ctx.lineTo(x - a, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - a, y - h); ctx.lineTo(x, y + b - h); ctx.lineTo(x + a, y - h); ctx.lineTo(x, y - b - h); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.moveTo(x, y + b - h); ctx.lineTo(x, y + b); ctx.stroke();
  };
  const disc = (y, rx, ry, h, line) => {
    ctx.fillStyle = "#0f1814"; ctx.strokeStyle = line;
    ctx.beginPath(); ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI); ctx.lineTo(-rx, y - h); ctx.ellipse(0, y - h, rx, ry, 0, Math.PI, Math.PI * 2, false); ctx.lineTo(rx, y); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, y - h, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
  };
  const label = (t, x, y, tone = CREAM, a = 0.75) => { ctx.fillStyle = rgba(tone, a); ctx.fillText(t, x, y); };

  const render = () => {
    const s = Math.min(W / 610, H / 930), oy = (H - 960 * s) / 2;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, W, H);
    /* The line itself runs edge to edge, whatever the drawing's scale */
    ctx.strokeStyle = rgba(GOLD, 1); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, oy + (Y.gate - 30) * s); ctx.moveTo(W / 2, oy + Y.store * s); ctx.lineTo(W / 2, H); ctx.stroke();
    ctx.setTransform(ratio * s, 0, 0, ratio * s, (W / 2) * ratio, oy * ratio);
    ctx.lineJoin = "round"; ctx.font = `400 ${12.5 / s}px "JetBrains Mono", monospace`; ctx.textAlign = "left"; ctx.textBaseline = "middle";

    lanes.forEach((L, i) => {
      ctx.strokeStyle = rgba(zones[i].tone, zones[i].up ? 0.42 : 0.16); ctx.lineWidth = 1;
      ctx.beginPath(); L.raw.forEach(([x, y], j) => { if (y >= Y.lb && y <= Y.stream) j ? ctx.lineTo(x, y) : 0; if (y === Y.lb) ctx.moveTo(x, y); }); ctx.stroke();
    });
    /* Ingress */
    const surge = clamp((P.load - 1) / 4), hot = mix(GOLD, AMBER, surge);
    ctx.strokeStyle = rgba(hot, 1); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, Y.gate, 34, 12, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = rgba(hot, 0.35);
    ctx.beginPath(); ctx.ellipse(0, Y.gate, 46 + surge * 14, 17 + surge * 5, 0, 0, Math.PI * 2); ctx.moveTo(0, Y.gate + 12); ctx.lineTo(0, Y.lb - 30); ctx.stroke();
    label("Ingress", 74, Y.gate);

    const requests = (from, to) => {
      ctx.lineWidth = 2.6; ctx.lineCap = "round";
      for (let h = 0; h < 2; h++) {
        ctx.strokeStyle = rgba(h ? AMBER : [244, 218, 160], 0.95); ctx.beginPath();
        reqs.forEach((r) => { if (r.on && r.y >= from && r.y < to && (r.hot > 0.4 ? 1 : 0) === h) { ctx.moveTo(r.x, r.y - 5); ctx.lineTo(r.x, r.y); } });
        ctx.stroke();
      }
      ctx.lineCap = "butt";
    };
    requests(0, Y.lb - 26);
    solid(0, Y.lb, 78, 30, 20, rgba(GOLD, 0.95), rgba(GOLD, 0.16));
    label("Load balancer", 74, Y.lb - 8);
    requests(Y.lb + 16, Y.zone);

    zones.forEach((z, i) => {
      const w = 74, tone = z.tone;
      ctx.setLineDash([5, 5]); ctx.strokeStyle = rgba(tone, 0.55); ctx.lineWidth = 1;
      ctx.strokeRect(z.x - w, Y.zone, w * 2, Y.end - Y.zone); ctx.setLineDash([]);
      label({ fail: "Offline", replace: "Replacing", healed: "Healthy" }[z.state] || `Zone ${"ABC"[i]}`, z.x + 14, Y.zone - 14, z.state === "ok" ? CREAM : tone, 0.8);
      const flick = z.state === "fail" ? 0.12 + 0.1 * Math.sin(clock * 11) : 0;
      Y.rows.forEach((y, r) => [0, 1].forEach((c) => {
        const k = 1 - Math.pow(1 - clamp((c ? z.scale : 1) * z.alive), 3), x = z.x + (c ? SIDE : -SIDE);
        if (k < 0.05) { ctx.strokeStyle = rgba(tone, 0.22); ctx.beginPath(); ctx.moveTo(x - 24, y); ctx.lineTo(x, y - 9); ctx.lineTo(x + 24, y); ctx.lineTo(x, y + 9); ctx.closePath(); ctx.stroke(); return; }
        const fresh = c && z.scale > 0.02 && z.scale < 0.98 ? 0.6 : 0;
        solid(x, y, 48, 18, 22 * k, rgba(mix(tone, CREAM, fresh), 0.92), rgba(tone, 0.1 + z.heat[r + c * 3] * 0.6 + flick));
      }));
    });
    requests(Y.end, Y.stream);

    /* Stream: rungs fill as it holds a backlog */
    const full = clamp(held / 60), rungs = 10;
    ctx.strokeStyle = rgba(mix(GOLD, CREAM, full), 0.75); ctx.lineWidth = 1.1;
    const sw = 26 + full * 16;
    ctx.beginPath();
    for (let i = 0; i <= rungs; i++) { const y = Y.stream + ((Y.drain - Y.stream) * i) / rungs; ctx.moveTo(-sw, y); ctx.lineTo(sw, y); }
    ctx.moveTo(-sw, Y.stream); ctx.lineTo(-sw, Y.drain); ctx.moveTo(sw, Y.stream); ctx.lineTo(sw, Y.drain); ctx.stroke();
    label(held > 26 ? "Stream, buffering" : "Stream", 74, (Y.stream + Y.drain) / 2, held > 26 ? AMBER : CREAM);
    requests(Y.stream, Y.store - 40);
    const line = rgba(GOLD, 0.95);
    for (let i = 0; i < 5; i++) { const k = i < 3 ? 1 : 1 - Math.pow(1 - P.extra, 3); if (k > 0.03) disc(Y.store + 16 - i * 13, 52, 14, 10 * k, line); }
    label("Storage", 74, Y.store - 8);
  };

  fit(canvas, (w, h, r) => { W = w; H = h; ratio = r; render(); });
  for (let i = 0; i < 260; i++) step(1 / 30);       // open mid-flow, never empty
  if (!still) whileVisible(canvas, (dt) => { step(dt); render(); });

  /* Scenarios */
  const settle = () => { for (let i = 0; i < 90; i++) step(1 / 30); render(); };
  const fail = () => {
    const z = zones[1]; z.up = false; z.state = "fail"; z.aim = RED;
    reqs.forEach((r) => { if (r.on && r.lane === 1 && r.y < Y.end) { r.from = 1; r.lane = pick(upLanes()); r.blend = 0; } });
  };
  const play = {
    spike: (tl) => tl
      .to(P, { load: 5, duration: 0.6 }, 0).to(zones, { scale: 1, duration: 1, stagger: 0.15 }, 0.9)
      .to(P, { drain: 0.35, extra: 1, duration: 0.8 }, 1.9).to(P, { load: 1, duration: 1.3 }, 3.7)
      .to(P, { drain: 1, duration: 1.1 }, 4.3).to(zones, { scale: 0, duration: 1, stagger: 0.12 }, 5).to(P, { extra: 0, duration: 1 }, 5.2),
    outage: (tl) => tl
      .call(fail, null, 0).to(zones[1], { alive: 0.3, duration: 0.5 }, 0)
      .to([zones[0], zones[2]], { scale: 1, duration: 1, stagger: 0.12 }, 1.3)
      .call(() => { zones[1].state = "replace"; zones[1].aim = AMBER; }, null, 3).to(zones[1], { alive: 0, duration: 0.4 }, 3)
      .to(zones[1], { alive: 1, duration: 1 }, 3.5).call(() => Object.assign(zones[1], { up: true, state: "healed", aim: GREEN }), null, 4.4)
      .to([zones[0], zones[2]], { scale: 0, duration: 1, stagger: 0.1 }, 4.9).call(() => { zones[1].state = "ok"; zones[1].aim = GOLD; }, null, 6),
  };
  const cues = { spike: [0, 0.9, 1.9, 5], outage: [0, 0.5, 1.3, 3] };
  const show = (key, i) => { bars.forEach((b, j) => b.classList.toggle("is-on", j <= i)); say.textContent = i < 0 ? idle : SCENES[key][i]; };
  const done = () => {
    busy = false; buttons.forEach((b) => (b.disabled = false)); say.textContent = "Handled — 0 requests dropped"; bars.forEach((b) => b.classList.add("is-on"));
    setTimeout(() => { if (!busy) show("", -1); }, 3600);
  };
  buttons.forEach((b) => b.addEventListener("click", () => {
    if (busy) return;
    const key = b.dataset.sim;
    busy = true; buttons.forEach((o) => (o.disabled = o !== b));
    if (!window.gsap || still) { SCENES[key].forEach((_, i) => setTimeout(() => { show(key, i); settle(); if (i === 3) setTimeout(done, 1400); }, i * 1400)); return; }
    const tl = window.gsap.timeline({ defaults: { ease: "power2.inOut" }, onComplete: done });
    cues[key].forEach((t, i) => tl.call(show, [key, i], t));
    play[key](tl).to({}, { duration: 0.6 });
  }));
};
