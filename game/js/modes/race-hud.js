// Heads-up display and panels for the racing modes (car and boat).
//
// createRaceHud({track?, input, root}) -> { race(type, laps), update(state), call(title, sub, ms), pop(text, points), hint(text),
//   drift(seconds, amount), lights(n), wrong(on), film(on, title), intro(on), flash(), fade(), menu(options), results(view), table(rows),
//   closePanel(), panelOpen, show(on), dispose() }
import { formatTime } from "./race-core.js";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const SPAN = 0.72;

export function createRaceHud({ track = null, input = null, root = document.body } = {}) {
  const el = document.createElement("div"); el.className = "race"; el.hidden = true;
  const ring = (cls, r) => `<circle class="${cls}" cx="80" cy="80" r="${r}" pathLength="1000"/>`;
  el.innerHTML = `
    <div class="race-hurt" aria-hidden="true"></div><div class="race-film" aria-hidden="true"><i></i><i></i></div>
    <div class="race-pos"><p class="race-rank"><b>1</b><span></span></p><p class="race-lap"></p></div>
    <div class="race-time"><p class="race-now">0:00.00</p><p class="race-best"></p><ol class="race-order"></ol></div>
    <canvas class="race-map" width="300" height="300" aria-hidden="true"></canvas>
    <div class="race-dial"><svg viewBox="0 0 160 160" aria-hidden="true">${ring("race-ring", 66)}${ring("race-red", 66)}${ring("race-rpm", 66)}${ring("race-ring race-thin", 55)}${ring("race-nitro", 55)}</svg><p class="race-speed"><b>0</b><span>km/h</span></p><p class="race-gear">1</p></div>
    <div class="race-armour" hidden><span>Armour</span><u><i></i></u><em></em></div>
    <div class="race-lamps" hidden><i></i><i></i><i></i><i></i><i></i></div>
    <div class="race-call" role="status"><h2></h2><p></p></div><p class="race-wrong" role="alert" hidden>Wrong way</p>
    <div class="race-drift" hidden><b></b><u><i></i></u></div><div class="race-pops" aria-live="polite"></div><p class="race-hint" role="status"></p><h2 class="race-finish"></h2><div class="race-white" aria-hidden="true"></div>`;
  root.append(el);
  const $ = s => el.querySelector(s), map = $(".race-map"), g = map.getContext("2d"), base = document.createElement("canvas"); base.width = base.height = 300;
  const N = { rank: $(".race-rank b"), of: $(".race-rank span"), lap: $(".race-lap"), now: $(".race-now"), best: $(".race-best"), order: $(".race-order"), speed: $(".race-speed b"), gear: $(".race-gear"), rpm: $(".race-rpm"), nitro: $(".race-nitro"), dial: $(".race-dial"), armour: $(".race-armour"), lamps: $(".race-lamps"), call: $(".race-call"), drift: $(".race-drift"), pops: $(".race-pops"), hint: $(".race-hint"), hurt: $(".race-hurt"), white: $(".race-white") };
  let frame = 0, panel = null, callT = 0, hintT = 0, type = null, view = null;
  const set = (n, text) => { if (n._t !== text) { n._t = text; n.textContent = text; } }, arc = (n, v) => { const q = Math.round(v * SPAN * 1000); if (n._q !== q) { n._q = q; n.style.strokeDasharray = `${q} 1000`; } };
  const chart = points => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const k = 262 / Math.max(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; view = { X: x => 150 + (x - cx) * k, Y: z => 150 + (z - cz) * k };
    const b = base.getContext("2d"); b.clearRect(0, 0, 300, 300); b.lineJoin = b.lineCap = "round"; b.beginPath(); points.forEach((p, i) => (i ? b.lineTo(view.X(p.x), view.Y(p.z)) : b.moveTo(view.X(p.x), view.Y(p.z)))); b.closePath();
    b.strokeStyle = "rgba(10,16,22,.6)"; b.lineWidth = 13; b.stroke(); b.strokeStyle = "rgba(255,255,255,.94)"; b.lineWidth = 5.5; b.stroke();
    const p = points[0]; b.fillStyle = "#e2572b"; b.fillRect(view.X(p.x) - 3, view.Y(p.z) - 9, 6, 18);
  };
  if (track) chart(track.points);
  const dot = (x, z, r, c) => { g.beginPath(); g.arc(view.X(x), view.Y(z), r, 0, 7); g.fillStyle = "rgba(8,12,16,.85)"; g.fill(); g.beginPath(); g.arc(view.X(x), view.Y(z), r - 2.5, 0, 7); g.fillStyle = c; g.fill(); };

  function open(html, cls) { api.closePanel(); panel = document.createElement("div"); panel.className = `race-panel ${cls}`; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.innerHTML = html; root.append(panel); document.exitPointerLock?.(); panel.querySelector("[data-first]")?.focus({ preventScroll: true }); panel.addEventListener("keydown", e => e.stopPropagation()); return panel; }
  const api = {
    get panelOpen() { return !!panel; }, chart,
    show(on) { el.hidden = !on; if (!on) api.race(null); },
    race(next, laps) { type = next; el.dataset.type = next || "none"; N.armour.hidden = next !== "drones"; N.lamps.hidden = true; N.order._t = null; N.order.textContent = ""; N.pops.textContent = ""; N.call.classList.remove("is-on"); N.hint.classList.remove("is-on"); api.wrong(false); api.drift(0, 0); api.intro(false); el.classList.toggle("is-touch", !!input?.touch); },
    call(title, sub = "", ms = 2600) { N.call.children[0].textContent = title; N.call.children[1].textContent = sub; N.call.classList.add("is-on"); callT = ms / 1000; },
    pop(text, points = "") { const p = document.createElement("p"); p.append(text); if (points) { const b = document.createElement("b"); b.textContent = points; p.append(" ", b); } N.pops.append(p); while (N.pops.children.length > 3) N.pops.firstChild.remove(); setTimeout(() => p.remove(), 1600); },
    hint(text) { N.hint.textContent = text; N.hint.classList.add("is-on"); hintT = 6; },
    drift(t, amount) { const on = t > 0.45; if (N.drift.hidden === on) N.drift.hidden = !on; if (on) { set(N.drift.firstChild, `Drift ${t.toFixed(1)} s`); N.drift.querySelector("i").style.transform = `scaleX(${Math.min(1, amount * 1.8).toFixed(2)})`; } },
    /** 0 hides the row, 1 to 5 red lamps, 6 go. */
    lights(n) { N.lamps.hidden = n === 0; N.lamps.classList.toggle("is-go", n === 6); [...N.lamps.children].forEach((c, i) => c.classList.toggle("is-on", n > i)); if (n === 6) { api.call("Go", "", 900); setTimeout(() => { N.lamps.hidden = true; }, 1100); } },
    wrong(on) { $(".race-wrong").hidden = !on; },
    /** Opening shot: only the event title, set low so the picture stays clear. */
    intro(on) { el.classList.toggle("is-intro", on); },
    film(on, title = "") { el.classList.toggle("is-film", on); $(".race-finish").textContent = title; },
    flash() { N.white.className = "race-white is-flash"; setTimeout(() => { N.white.className = "race-white"; }, 500); },
    fade() { N.white.className = "race-white is-fade"; setTimeout(() => { N.white.className = "race-white"; }, 420); },
    update(s) {
      if (!s || el.hidden) return;
      frame++;
      if (callT > 0 && (callT -= s.dt) <= 0) N.call.classList.remove("is-on"); if (hintT > 0 && (hintT -= s.dt) <= 0) N.hint.classList.remove("is-on");
      set(N.speed, String(Math.round(Math.abs(s.speed) * 3.6))); set(N.gear, String(s.gear)); arc(N.rpm, Math.min(1, s.rpm)); arc(N.nitro, s.nitro);
      const hot = s.rpm > 0.9; if (N.dial._h !== hot) { N.dial._h = hot; N.dial.classList.toggle("is-hot", hot); } const burn = s.active ? "on" : s.from ? "gain" : ""; if (N.dial.dataset.nitro !== burn) N.dial.dataset.nitro = burn;
      if (N.hurt._h !== !!s.hurt) { N.hurt._h = !!s.hurt; N.hurt.classList.toggle("is-on", !!s.hurt); }
      if (frame % 3 === 0) {
        set(N.now, formatTime(s.lapTime)); set(N.best, isFinite(s.best) ? `Best ${formatTime(s.best)}` : ""); set(N.lap, s.lapText || `Lap ${s.lap}/${s.laps}`); set(N.rank, s.count > 1 ? String(s.rank) : ""); set(N.of, s.count > 1 ? `/${s.count}` : "");
        if (s.armour >= 0) { N.armour.querySelector("i").style.transform = `scaleX(${s.armour.toFixed(2)})`; N.armour.classList.toggle("is-low", s.armour < 0.35); set(N.armour.querySelector("em"), `${s.drones} downed`); }
        g.clearRect(0, 0, 300, 300); g.drawImage(base, 0, 0); s.marks?.(dot);
        if (s.cars) { for (const e of s.cars) if (e !== s.me) dot(e.car.x, e.car.z, 9, "#a9cfe6"); if (s.list) for (const d of s.list) if (d.state !== "wait") dot(d.x, d.z, 6, "#ff5a3c"); dot(s.me.car.x, s.me.car.z, 12, "#ffc24a"); }
      }
      if (frame % 20 === 0 && s.order && s.count > 1) {
        const at = s.order.indexOf(s.me), from = Math.max(0, Math.min(at - 1, s.order.length - 4)), rows = s.order.slice(from, from + 4).map((e, i) => { const gap = (e.progress.dist - s.me.progress.dist) / Math.max(12, Math.abs(s.me.car.speed)); return `<li${e === s.me ? ' class="is-me"' : ""}><b>${from + i + 1}</b><span>${esc(e.name)}</span><em>${e === s.me ? "" : `${gap > 0 ? "−" : "+"}${Math.abs(gap).toFixed(1)}`}</em></li>`; }).join("");
        if (N.order._t !== rows) { N.order._t = rows; N.order.innerHTML = rows; }
      }
    },
    menu({ title = "Island racing", events, cars = null, levels, tuning, choice, records, unit = "car", onChange, onStart, onClose }) {
      const c = { ...choice }, chips = (name, list, label) => `<fieldset><legend>${label}</legend><div class="race-chips" data-name="${name}">${Object.entries(list).map(([id, v]) => `<button type="button" data-id="${id}">${esc(v.name || v.label)}</button>`).join("")}</div></fieldset>`;
      const p = open(`<article><header><h2>${esc(title)}</h2><button type="button" class="race-close">Close</button></header>
        <div class="race-events" data-name="type">${Object.entries(events).map(([id, e]) => `<button type="button" data-id="${id}"><b>${esc(e.title)}</b><span>${esc(e.text)}</span></button>`).join("")}</div>
        ${cars ? `${chips(unit, cars, "Vehicle")}<div class="race-spec"><p></p><dl></dl></div>` : ""}${chips("level", levels, "Rivals")}<p class="race-record"></p><footer><button type="button" class="is-primary" data-first>Start</button></footer></article>`, "race-menu");
      const sync = () => {
        for (const group of p.querySelectorAll("[data-name]")) for (const b of group.querySelectorAll("[data-id]")) b.setAttribute("aria-pressed", String(b.dataset.id === c[group.dataset.name]));
        if (cars) { const t = tuning[c[unit]], bar = (n, v, text) => `<div><dt>${n}</dt><dd><u><i style="transform:scaleX(${Math.min(1, v).toFixed(2)})"></i></u><span>${text}</span></dd></div>`; p.querySelector(".race-spec p").textContent = cars[c[unit]].text; p.querySelector(".race-spec dl").innerHTML = t.grip ? bar("Top speed", t.top / 86, `${Math.round(t.top * 3.6)} km/h`) + bar("Power", t.power / t.mass / 420, `${Math.round(t.power / 745.7)} hp`) + bar("Grip", (t.grip + t.down * 0.3) / 1.9, `${t.grip.toFixed(2)} g`) : bar("Top speed", t.top / 34, `${Math.round(t.top * 3.6)} km/h`) + bar("Handling", t.turn / 2.2, t.turn > 1.4 ? "Agile" : "Steady"); }
        const r = records[`${c.type}:${c[unit]}`]; p.querySelector(".race-record").textContent = r ? `Your best lap ${formatTime(r.lap)}${r.place ? `, best finish ${r.place}` : ""}` : "";
      };
      p.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const group = b.closest("[data-name]"); if (group) { c[group.dataset.name] = b.dataset.id; sync(); onChange?.({ ...c }); } else if (b.classList.contains("race-close")) onClose(); else onStart(); });
      p.addEventListener("keydown", e => { if (e.code === "Escape") onClose(); });
      sync();
    },
    results({ title, sub, medal, rows, record, table, onAgain, onMenu, onExit }) {
      const p = open(`<article><header><div><h2>${esc(title)}</h2><p>${esc(sub)}</p></div>${medal ? `<span class="race-medal" data-medal="${medal}">${medal[0].toUpperCase()}${medal.slice(1)}</span>` : ""}</header><dl>${rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>${record ? '<p class="race-record">New personal best, saved on this device</p>' : ""}<ol class="race-table"></ol><footer><button type="button" class="is-primary" data-first data-do="again">Race again</button><button type="button" data-do="menu">Change event</button><button type="button" data-do="exit">Leave</button></footer></article>`, "race-results");
      api.table(table); p.addEventListener("click", e => { const d = e.target.closest("[data-do]")?.dataset.do; if (!d) return; api.closePanel(); ({ again: onAgain, menu: onMenu, exit: onExit })[d](); }); p.addEventListener("keydown", e => { if (e.code === "Escape") { api.closePanel(); onExit(); } });
    },
    table(rows) { const t = panel?.querySelector(".race-table"); if (t && rows) t.innerHTML = rows.map(r => `<li${r.me ? ' class="is-me"' : ""}><b>${r.place}</b><span>${esc(r.name)}</span><em>${esc(r.time)}</em></li>`).join(""); },
    closePanel() { panel?.remove(); panel = null; },
    dispose() { api.closePanel(); el.remove(); },
  };
  return api;
}
