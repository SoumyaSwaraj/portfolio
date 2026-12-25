// Display settings: quality preset, time of day, weather and a live frame readout.
import { env } from "./env.js";
import { TIERS } from "./quality.js";

const HOURS = [["Dawn", 6.4], ["Noon", 12.5], ["Golden hour", 17.4], ["Dusk", 19.2], ["Night", 23]];
const WEATHER = [["Clear", "clear"], ["Cloudy", "cloudy"], ["Storm", "storm"], ["Mist", "mist"]];

export function createSettings({ quality, sky, audio, meter, save, onBench }) {
  const root = document.createElement("section");
  root.className = "settings hidden";
  root.setAttribute("aria-label", "Display settings");
  const group = (title, key, items) => `<fieldset><legend>${title}</legend><div class="seg" data-group="${key}">${items.map(([label, v]) => `<button type="button" data-value="${v}">${label}</button>`).join("")}</div></fieldset>`;
  root.innerHTML = `<header><h2>Settings</h2><button type="button" class="settings-close" aria-label="Close settings">×</button></header>
    ${group("Quality", "quality", [["Auto", "auto"], ...TIERS.map(t => [t[0].toUpperCase() + t.slice(1), t])])}
    ${group("Time of day", "hour", HOURS)}${group("Weather", "weather", WEATHER)}
    ${group("Sound", "sound", [["On", "on"], ["Off", "off"]])}
    <fieldset><legend>Your progress</legend>
      <p class="settings-note">Everything is saved in this browser as you play. Export a file to keep a copy or move to another device.</p>
      <div class="seg"><button type="button" data-save="export">Export progress</button><button type="button" data-save="import">Import progress</button>
      <button type="button" data-save="restore">Undo last import</button><button type="button" data-save="reset">Start over</button></div>
      <input type="file" accept="application/json,.json" hidden>
      <p class="settings-message" role="status"></p>
      <div class="settings-confirm" hidden><p></p><div class="seg"><button type="button" data-save="yes"></button><button type="button" data-save="no">Cancel</button></div></div>
    </fieldset>
    <p class="settings-stats" aria-live="off"></p>
    <button type="button" class="btn" data-bench>Run benchmark</button>`;
  document.body.append(root);
  const stats = root.querySelector(".settings-stats");
  const actions = {
    quality: v => quality.set(v),
    hour: v => sky.setHour(+v),
    weather: v => sky.setWeather(v),
    sound: v => audio?.mute?.(v === "off"),
  };
  const message = root.querySelector(".settings-message"), confirm = root.querySelector(".settings-confirm"), picker = root.querySelector("input[type=file]");
  let pending = null;
  const describe = p => p?.summary ? `${p.summary.minutes || 0} minutes played, ${p.summary.stamps || 0} of 4 stamps, ${p.summary.medals || 0} medals, ${p.summary.islands || 0} islands visited` : "an earlier save";
  function ask(text, label, run) {
    pending = run; confirm.hidden = false; message.textContent = "";
    confirm.querySelector("p").textContent = text;
    confirm.querySelector("[data-save=yes]").textContent = label;
    confirm.querySelector("[data-save=no]").focus();
  }
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    try {
      const incoming = await save.readFile(file);
      ask(`This file holds ${describe(incoming)}. Loading it replaces the progress in this browser.`, "Load this file", () => save.apply(incoming));
    } catch (err) { message.textContent = err.message; }
  });
  const progress = {
    async export() {
      const how = await save.exportFile();
      message.textContent = how === "downloaded" ? "Saved to your downloads." : how === "shared" ? "Exported." : "";
    },
    import: () => picker.click(),
    async restore() {
      const old = await save.backup();
      if (old) ask(`Go back to ${describe(old)}?`, "Go back", () => save.apply(old));
    },
    reset: () => ask("This clears stamps, medals, records and your place in the world. Export first if you want a copy.", "Start over", () => save.reset()),
    async yes() { confirm.hidden = true; try { await pending?.(); } catch (err) { message.textContent = err.message; } pending = null; },
    no() { confirm.hidden = true; pending = null; },
  };
  let sound = audio?.muted ? "off" : "on";
  function sync() {
    const now = { quality: quality.auto ? "auto" : quality.tier, weather: env.weather, sound };
    root.querySelectorAll("[data-group]").forEach(g => g.querySelectorAll("button").forEach(b => {
      b.setAttribute("aria-pressed", String(b.dataset.value === now[g.dataset.group]));
    }));
  }
  root.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("settings-close")) return api.close();
    if (b.dataset.save) { progress[b.dataset.save](); return; }
    if ("bench" in b.dataset) { api.close(); onBench?.(); return; }
    const key = b.parentElement.dataset.group;
    if (key === "sound") sound = b.dataset.value;
    actions[key]?.(b.dataset.value);
    sync();
  });
  let timer = 0;
  const api = {
    isOpen: () => !root.classList.contains("hidden"),
    open() {
      sync(); root.classList.remove("hidden"); meter.reset();
      root.querySelector("[data-save=restore]").hidden = !save.hasBackup();
      message.textContent = save.full ? "This browser is out of storage, so recent progress may not be kept. Export a copy." : "";
      root.querySelector(".settings-close").focus();
      timer = setInterval(() => {
        const r = meter.report();
        if (r) stats.textContent = `${r.avgFps} FPS · 1% low ${r.low1Fps} · ${r.draws} draws · ${(r.triangles / 1e6).toFixed(2)}M triangles · ${quality.tier} at ${Math.round(quality.scale * 100)}%`;
        meter.reset();
      }, 1000);
    },
    close() { if (root.contains(document.activeElement)) document.activeElement.blur(); confirm.hidden = true; root.classList.add("hidden"); clearInterval(timer); },
    toggle() { api.isOpen() ? api.close() : api.open(); },
  };
  return api;
}
