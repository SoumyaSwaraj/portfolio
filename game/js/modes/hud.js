// Heads-up display for every mode. Text lives in the DOM, anything that follows
// the world is drawn on one canvas.
//
// createHud({camera, input?, quality?, root?}) -> {
//   banner(title, sub, ms), objective(text, detail), bar(id, label, 0..1, tone), hide(id)
//   marker(id, {x, y, z} | null, label, kind)   kinds: goal ally enemy boss danger supply
//   message(speaker, text, ms), popup(text, points, combo), score(n | null), stats([[label, value], ...] | null)
//   crosshair({kind: "none" | "gun" | "plane" | "bomb", x, y, spread, heat}), hitmark(kill), pip(vec3 | null, close)
//   locks: Float32Array rows of [x, y, z, progress 0..1, distance]; lockCount
//   radar({x, z, yaw, range}, count) with blips: rows of [x, z, kind, high]
//   damage(angle, strength), vitals({hp, extra, extraLabel}), meter(value, ready, onCall), letterbox(on)
//   results({title, sub, medal, rows, actions: [{label, primary, run}]}), board(list, onPick, onClose), closePanel()
//   show(on), update(dt), dispose() }
const TONE = { goal: "#f2c46d", ally: "#a9cfe6", enemy: "#ff7a59", boss: "#ff5a3c", danger: "#ff5a3c", supply: "#bfe3a2" };
const MEDAL = { gold: "Gold", silver: "Silver", bronze: "Bronze" };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function createHud({ camera, input = null, quality = null, root = document.body } = {}) {
  const el = document.createElement("div"); el.className = "ops"; el.hidden = true;
  el.innerHTML = `
    <canvas class="ops-canvas" aria-hidden="true"></canvas><div class="ops-hurt" aria-hidden="true"></div>
    <div class="ops-bars-film" aria-hidden="true"><i></i><i></i></div>
    <div class="ops-tl"><p class="ops-goal" role="status"></p><p class="ops-goal-sub"></p><div class="ops-list"></div></div>
    <div class="ops-tr"><canvas class="ops-radar" width="216" height="216" aria-hidden="true"></canvas><p class="ops-score" hidden></p></div>
    <div class="ops-banner" role="status"><h2></h2><p></p></div><div class="ops-pops" aria-hidden="true"></div>
    <div class="ops-radio" role="log" aria-live="polite"></div>
    <div class="ops-vitals"><div class="ops-stats"></div><div class="ops-hp"><i></i></div><div class="ops-extra"><i></i><span></span></div></div>
    <div class="ops-call"><div class="ops-call-meter"><i></i><span>Reinforcements</span></div><button type="button" data-team="cloud"><b>AWS Defense Force</b><kbd>1</kbd></button><button type="button" data-team="claude"><b>Claude Super Team</b><kbd>2</kbd></button></div>`;
  root.append(el);
  const $ = s => el.querySelector(s), view = $(".ops-canvas"), g = view.getContext("2d"), radar = $(".ops-radar"), rg = radar.getContext("2d");
  const goal = $(".ops-goal"), goalSub = $(".ops-goal-sub"), list = $(".ops-list"), banner = $(".ops-banner"), pops = $(".ops-pops"), radio = $(".ops-radio"), hp = $(".ops-hp i"), extra = $(".ops-extra"), stats = $(".ops-stats"), scoreEl = $(".ops-score"), hurt = $(".ops-hurt"), call = $(".ops-call"), callBar = $(".ops-call-meter i"), callText = $(".ops-call-meter span");
  const bars = new Map(), marks = new Map(), cross = { kind: "none", x: 0, y: 0, spread: 0, heat: 0 }, hits = [], text = new Map();
  let w = 0, h = 0, dpr = 1, bannerT = 0, hit = 0, hitKill = 0, hurtLevel = 0, dirty = false, panel = null, onCall = null, pip = null, pipClose = 0, radarT = 0, focus = null;
  const set = (node, key, value) => { if (text.get(node)?.[key] !== value) { text.set(node, { ...text.get(node), [key]: value }); if (key === "text") node.textContent = value; else node.style.setProperty(key, value); } };
  const m = new Float64Array(16), out = { x: 0, y: 0, front: false, d: 0 };
  function matrix() { const p = camera.projectionMatrix.elements, v = camera.matrixWorldInverse.elements; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = p[r] * v[c * 4] + p[4 + r] * v[c * 4 + 1] + p[8 + r] * v[c * 4 + 2] + p[12 + r] * v[c * 4 + 3]; }
  function project(x, y, z) {
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15], cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    out.front = cw > 0.1; const k = 1 / Math.max(Math.abs(cw), 1e-3); out.x = (cx * k * 0.5 + 0.5) * w; out.y = (0.5 - cy * k * 0.5) * h;
    if (!out.front) { out.x = w - out.x; out.y = h - out.y; }
    out.d = Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z); return out;
  }
  function resize() { w = el.clientWidth || innerWidth; h = el.clientHeight || innerHeight; dpr = Math.min(devicePixelRatio || 1, quality?.tier === "low" ? 1.5 : 2); view.width = Math.round(w * dpr); view.height = Math.round(h * dpr); }
  const ro = new ResizeObserver(resize); ro.observe(el);
  call.addEventListener("click", e => { const t = e.target.closest("button")?.dataset.team; if (t) onCall?.(t); });

  function closePanel() { panel?.remove(); panel = null; focus?.focus?.(); focus = null; }
  function openPanel(html, cls) {
    closePanel(); focus = document.activeElement;
    panel = document.createElement("div"); panel.className = `ops-panel ${cls}`; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.innerHTML = html; root.append(panel);
    panel.querySelector("[data-first]")?.focus({ preventScroll: true });
    return panel;
  }
  const line = (x0, y0, x1, y1) => { g.moveTo(x0, y0); g.lineTo(x1, y1); };
  // Everything on the canvas gets a soft dark edge so it reads on snow and sky.
  function ink(color, width) { g.strokeStyle = "rgba(10,14,18,.5)"; g.lineWidth = width + 1.8; g.stroke(); g.strokeStyle = color; g.lineWidth = width; g.stroke(); }
  function label(s, x, y, color, align = "center", size = 11) { g.font = `600 ${size}px Geist, system-ui, sans-serif`; g.textAlign = align; g.lineWidth = 3; g.strokeStyle = "rgba(10,14,18,.55)"; g.strokeText(s, x, y); g.fillStyle = color; g.fillText(s, x, y); }

  const api = {
    el, locks: new Float32Array(5 * 12), lockCount: 0, blips: new Float32Array(4 * 120),
    show(on) { el.hidden = !on; if (on) resize(); else closePanel(); document.body.classList.toggle("ops-on", !!on); },
    reset() { for (const id of [...bars.keys()]) api.hide(id); marks.clear(); pops.replaceChildren(); radio.replaceChildren(); api.lockCount = 0; pip = null; cross.kind = "none"; api.objective(""); api.stats(null); api.score(null); api.letterbox(false); banner.classList.remove("is-on"); hits.length = 0; hurtLevel = 0; },
    banner(title, sub = "", ms = 3200) { banner.children[0].textContent = title; banner.children[1].textContent = sub; banner.classList.remove("is-on"); void banner.offsetWidth; banner.classList.add("is-on"); bannerT = ms / 1000; },
    objective(t, detail = "") { set(goal, "text", t || ""); set(goalSub, "text", detail || ""); },
    bar(id, name, value, tone = "") {
      let b = bars.get(id);
      if (!b) { const n = document.createElement("div"); n.className = "ops-bar"; n.innerHTML = "<span></span><u><i></i></u>"; list.append(n); b = { n, v: -1 }; bars.set(id, b); }
      if (b.name !== name) { b.name = name; b.n.firstChild.textContent = name; }
      if (b.tone !== tone) { b.tone = tone; b.n.dataset.tone = tone; }
      const v = Math.max(0, Math.min(1, value)); if (Math.abs(v - b.v) > 0.004) { b.v = v; b.n.style.setProperty("--v", v.toFixed(3)); b.n.classList.toggle("is-low", v < 0.35); }
    },
    hide(id) { bars.get(id)?.n.remove(); bars.delete(id); marks.delete(id); },
    marker(id, at, name = "", kind = "goal") { if (!at) return void marks.delete(id); let k = marks.get(id); if (!k) marks.set(id, k = {}); k.x = at.x; k.y = at.y; k.z = at.z; k.name = name; k.kind = kind; },
    message(speaker, words, ms = 4200) {
      const n = document.createElement("p"); n.innerHTML = `<b>${esc(speaker)}</b><span>${esc(words)}</span>`; radio.append(n);
      while (radio.children.length > 2) radio.firstChild.remove();
      setTimeout(() => { n.classList.add("is-out"); setTimeout(() => n.remove(), 400); }, ms);
    },
    popup(name, points = 0, combo = 1) { const n = document.createElement("p"); n.innerHTML = `${esc(name)}${points ? ` <b>+${points}</b>` : ""}${combo > 1 ? ` <i>x${combo}</i>` : ""}`; pops.prepend(n); while (pops.children.length > 4) pops.lastChild.remove(); setTimeout(() => n.remove(), 1700); },
    score(n) { scoreEl.hidden = n === null; if (n !== null) set(scoreEl, "text", Math.round(n).toLocaleString("en-GB")); },
    stats(rows) { const s = rows ? rows.map(([a, b]) => `<span><em>${esc(a)}</em>${esc(b)}</span>`).join("") : ""; if (stats._s !== s) { stats._s = s; stats.innerHTML = s; } },
    crosshair(o) { Object.assign(cross, o); },
    hitmark(kill = false) { hit = 0.18; if (kill) hitKill = 0.32; },
    pip(at, close = 0) { pip = at; pipClose = close; },
    damage(angle, strength = 0.5) { if (hits.length > 7) hits.shift(); hits.push({ a: angle, t: 1.1, s: strength }); hurtLevel = Math.min(1, hurtLevel + strength * 0.8); },
    vitals({ hp: v = 1, extra: e = null, extraLabel = "" } = {}) { set(hp, "--v", Math.max(0, v).toFixed(2)); hp.parentNode.classList.toggle("is-low", v < 0.35); extra.hidden = e === null; if (e !== null) { set(extra.firstChild, "--v", Math.max(0, Math.min(1, e)).toFixed(2)); set(extra.lastChild, "text", extraLabel); } },
    meter(value, ready, fn) { onCall = fn; call.classList.toggle("is-ready", !!ready); call.hidden = value === null; if (value !== null) { set(callBar, "--v", Math.max(0, Math.min(1, value)).toFixed(2)); set(callText, "text", ready ? "Call reinforcements" : "Reinforcements"); } },
    letterbox(on) { el.classList.toggle("is-film", !!on); },
    /** centre {x, z, yaw}, range in metres, count rows used in api.blips: [x, z, kind 0 air 1 ground 2 boss 3 ally 4 goal, height difference]. */
    radar(centre, range, count) {
      if ((radarT += 1) % 3) return;
      const S = 216, c = S / 2, R = 100, k = R / range, cs = Math.cos(centre.yaw), sn = Math.sin(centre.yaw);
      rg.clearRect(0, 0, S, S); rg.beginPath(); rg.arc(c, c, R, 0, 7); rg.fillStyle = "rgba(14,20,26,.46)"; rg.fill(); rg.strokeStyle = "rgba(255,255,255,.32)"; rg.lineWidth = 2; rg.stroke();
      rg.beginPath(); rg.arc(c, c, R * 0.5, 0, 7); rg.strokeStyle = "rgba(255,255,255,.12)"; rg.stroke();
      rg.beginPath(); rg.moveTo(c, c); rg.arc(c, c, R, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); rg.fillStyle = "rgba(255,255,255,.07)"; rg.fill();
      for (let i = 0; i < count; i++) {
        const o = i * 4, dx = api.blips[o] - centre.x, dz = api.blips[o + 1] - centre.z, kind = api.blips[o + 2], up = api.blips[o + 3];
        // Up on the dial is where the player faces; the pilot's right is -x at yaw 0.
        let x = -(dx * cs - dz * sn) * k, y = -(dx * sn + dz * cs) * k; const l = Math.hypot(x, y), far = l > R - 9; if (far) { x *= (R - 9) / l; y *= (R - 9) / l; }
        rg.fillStyle = kind === 3 ? TONE.ally : kind === 4 ? TONE.goal : TONE.enemy; rg.globalAlpha = far ? 0.55 : 1; rg.beginPath();
        if (kind === 0) { const d = up > 25 ? -1 : 1; rg.moveTo(c + x, c + y + 6 * d); rg.lineTo(c + x - 6, c + y - 5 * d); rg.lineTo(c + x + 6, c + y - 5 * d); } else if (kind === 1) rg.rect(c + x - 4.5, c + y - 4.5, 9, 9); else rg.arc(c + x, c + y, kind === 2 ? 11 : 5, 0, 7);
        rg.fill();
      }
      rg.globalAlpha = 1; rg.fillStyle = "#fff"; rg.beginPath(); rg.moveTo(c, c - 10); rg.lineTo(c - 7, c + 7); rg.lineTo(c, c + 3); rg.lineTo(c + 7, c + 7); rg.fill();
    },
    results({ title, sub = "", medal = "", rows = [], actions = [], best = "" }) {
      const p = openPanel(`<article><p class="ops-eyebrow">${esc(sub)}</p><h2>${esc(title)}</h2>${medal ? `<div class="ops-medal" data-medal="${medal}"><i></i><span>${MEDAL[medal]} medal</span></div>` : ""}<dl>${rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>${best ? `<p class="ops-best">${esc(best)}</p>` : ""}<footer>${actions.map((a, i) => `<button type="button" data-i="${i}" ${a.primary ? "data-first" : ""} class="${a.primary ? "is-primary" : ""}">${esc(a.label)}</button>`).join("")}</footer></article>`, "ops-results");
      p.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) { closePanel(); actions[+b.dataset.i].run?.(); } });
    },
    /** list: [{id, title, place, text, medal, best, locked, time}] */
    board(rows, onPick, onClose, { progress = "" } = {}) {
      const p = openPanel(`<article><header><div><p class="ops-eyebrow">${esc(progress)}</p><h2>Operations</h2></div><button type="button" class="ops-close" aria-label="Close operations">Close</button></header><ul>${rows.map((r, i) => `<li><button type="button" data-i="${i}" ${r.locked ? "disabled" : ""} ${i === 0 ? "data-first" : ""}><span class="ops-medal" data-medal="${r.medal || "none"}"><i></i></span><span><b>${esc(r.title)}</b><em>${esc(r.place)}</em><small>${esc(r.locked ? r.locked : r.text)}</small></span><span class="ops-meta">${r.best ? `Best ${Number(r.best).toLocaleString("en-GB")}` : esc(r.time || "")}</span></button></li>`).join("")}</ul></article>`, "ops-board");
      p.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b && !b.disabled) { closePanel(); onPick(rows[+b.dataset.i].id); } else if (e.target.closest(".ops-close") || e.target === p) { closePanel(); onClose?.(); } });
      p.addEventListener("keydown", e => { if (e.code === "Escape") { closePanel(); onClose?.(); } });
    },
    /** A call the player may ignore: small card, no focus grab, goes away by itself. */
    offer({ title, text: words, accept = "Answer", decline = "Not now", ms = 16000, onAccept, onDecline }) {
      const n = document.createElement("aside"); n.className = "ops-offer"; n.setAttribute("role", "status");
      n.innerHTML = `<div><b>${esc(title)}</b><p>${esc(words)}</p></div><footer><button type="button" class="is-primary">${esc(accept)}</button><button type="button">${esc(decline)}</button></footer>`; root.append(n);
      const done = fn => { if (!n.isConnected) return; clearTimeout(timer); n.remove(); fn?.(); }, timer = setTimeout(() => done(onDecline), ms), [yes, no] = n.querySelectorAll("button");
      yes.addEventListener("click", () => done(onAccept)); no.addEventListener("click", () => done(onDecline));
      return { close: () => done() };
    },
    closePanel, get panelOpen() { return !!panel; },
    update(dt) {
      if (el.hidden) return;
      if (bannerT > 0 && (bannerT -= dt) <= 0) banner.classList.remove("is-on");
      hurtLevel = Math.max(0, hurtLevel - dt * 0.9); const o = (Math.round(hurtLevel * 20) / 20).toFixed(2); if (hurt._o !== o) { hurt._o = o; hurt.style.opacity = o; }
      hit = Math.max(0, hit - dt); hitKill = Math.max(0, hitKill - dt);
      if (dirty) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, view.width, view.height); dirty = false; }
      const any = marks.size || api.lockCount || cross.kind !== "none" || hits.length || pip;
      if (!any || el.classList.contains("is-film")) return;
      dirty = true; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineCap = "round"; matrix();
      const cx = w / 2 + cross.x, cy = h / 2 + cross.y;
      for (const k of marks.values()) {
        const p = project(k.x, k.y, k.z), color = TONE[k.kind] || TONE.goal, pad = 34; let x = p.x, y = p.y;
        const inside = p.front && x > pad && x < w - pad && y > pad + 20 && y < h - pad;
        if (!inside) { const dx = x - w / 2, dy = y - h / 2, s = Math.min((w / 2 - pad) / Math.max(1e-3, Math.abs(dx)), (h / 2 - pad - 30) / Math.max(1e-3, Math.abs(dy))); if (p.front ? s < 1 : true) { x = w / 2 + dx * s; y = h / 2 + dy * s; } }
        g.beginPath();
        if (inside) { g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.closePath(); } else { const a = Math.atan2(y - h / 2, x - w / 2), c = Math.cos(a), s = Math.sin(a); g.moveTo(x + c * 9, y + s * 9); g.lineTo(x - s * 7 - c * 4, y + c * 7 - s * 4); g.lineTo(x + s * 7 - c * 4, y - c * 7 - s * 4); g.closePath(); }
        g.fillStyle = color; g.strokeStyle = "rgba(10,14,18,.55)"; g.lineWidth = 2.5; g.stroke(); g.fill();
        const far = p.d > 995 ? `${(p.d / 1000).toFixed(1)} km` : `${Math.round(p.d / 5) * 5} m`;
        if (inside) { if (k.name) label(k.name, x, y - 13, "#fff"); label(far, x, y + 20, "rgba(255,255,255,.8)", "center", 10); }
      }
      for (let i = 0; i < api.lockCount; i++) {
        const q = i * 5, L = api.locks, p = project(L[q], L[q + 1], L[q + 2]); if (!p.front) continue;
        const t = L[q + 3], s = Math.max(11, Math.min(46, 1500 / p.d)) * (1 + (1 - t) * 0.7), c = s * 0.42, done = t >= 1;
        g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(p.x + a * s, p.y + b * (s - c)); g.lineTo(p.x + a * s, p.y + b * s); g.lineTo(p.x + a * (s - c), p.y + b * s); }
        ink(done ? TONE.boss : "rgba(255,255,255,.86)", done ? 2.2 : 1.4);
        if (done) label("LOCK", p.x, p.y - s - 7, "#ffd9cf", "center", 10);
        label(`${Math.round(L[q + 4])}`, p.x + s + 5, p.y + s, "rgba(255,255,255,.8)", "left", 10);
      }
      if (pip) { const p = project(pip.x, pip.y, pip.z); if (p.front) { g.beginPath(); g.arc(p.x, p.y, 5.5, 0, 7); ink(pipClose ? TONE.goal : "rgba(255,255,255,.75)", 1.8); if (Math.hypot(p.x - cx, p.y - cy) < 260) { g.beginPath(); line(p.x, p.y, cx, cy); g.strokeStyle = "rgba(255,255,255,.14)"; g.lineWidth = 1; g.stroke(); } } }
      if (cross.kind !== "none") {
        g.beginPath();
        if (cross.kind === "gun") { const s = 5 + cross.spread * 26; line(cx - s - 8, cy, cx - s, cy); line(cx + s, cy, cx + s + 8, cy); line(cx, cy - s - 8, cx, cy - s); line(cx, cy + s, cx, cy + s + 8); g.moveTo(cx + 1, cy); g.arc(cx, cy, 1, 0, 7); }
        else if (cross.kind === "bomb") { g.arc(cx, cy, 15, 0, 7); line(cx - 22, cy, cx - 10, cy); line(cx + 10, cy, cx + 22, cy); line(cx, cy - 22, cx, cy - 10); line(cx, cy + 10, cx, cy + 22); }
        else { g.arc(cx, cy, 17, 0, 7); g.moveTo(cx + 1.2, cy); g.arc(cx, cy, 1.2, 0, 7); line(cx - 27, cy, cx - 17, cy); line(cx + 17, cy, cx + 27, cy); }
        ink("rgba(255,255,255,.92)", 1.7);
        if (cross.heat > 0.05) { g.beginPath(); g.arc(cx, cy, 24, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * Math.min(1, cross.heat))); ink(cross.heat > 0.85 ? TONE.boss : TONE.goal, 2); }
      }
      if (hit > 0) { const s = hitKill > 0 ? 12 : 9; g.globalAlpha = Math.min(1, hit * 8); g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) line(cx + a * 6, cy + b * 6, cx + a * s, cy + b * s); ink(hitKill > 0 ? TONE.boss : "#fff", hitKill > 0 ? 2.6 : 2); g.globalAlpha = 1; }
      for (let i = hits.length - 1; i >= 0; i--) { const d = hits[i]; if ((d.t -= dt) <= 0) { hits.splice(i, 1); continue; } const r = Math.min(w, h) * 0.24, a = d.a - Math.PI / 2; g.globalAlpha = Math.min(1, d.t) * 0.85; g.beginPath(); g.arc(w / 2, h / 2, r, a - 0.24, a + 0.24); g.strokeStyle = TONE.boss; g.lineWidth = 5; g.stroke(); g.globalAlpha = 1; }
    },
    dispose() { ro.disconnect(); closePanel(); el.remove(); document.body.classList.remove("ops-on"); },
  };
  api.score(null); api.meter(null);
  return api;
}
