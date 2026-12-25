// Progress lives in this browser: small records in localStorage under
// "swaraj-*", the poster image in IndexedDB. This module adds the running
// session (where you were, what you flew) and a portable save file.
import { clearPoster, loadPoster, savePoster } from "../keepsakes.js";

const PREFIX = "swaraj-";
const SESSION = "swaraj-session-v1";
const BACKUP = "swaraj-backup";
const FORMAT = "world-of-swaraj-save";
const VERSION = 1;
const MAX_FILE = 6 * 1024 * 1024;
const LOCAL_ONLY = new Set([BACKUP, "swaraj-quality-v1", "swaraj-poster-v1", "swaraj-poster-backup"]); // the preset belongs to the device; posters travel on their own

let frozen = false;
let storageFull = false;

export function readRecord(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}
export function writeRecord(key, value) {
  if (frozen) return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    storageFull = false;
    return true;
  } catch {
    storageFull = true;
    return false;
  }
}

function records() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith(PREFIX) && !LOCAL_ONLY.has(key)) out[key] = localStorage.getItem(key);
    }
  } catch { /* private mode */ }
  return out;
}

// A save file can come from a stranger. Some stored lines are shown as HTML,
// so markup is refused, along with anything that is not plain JSON data.
export function safeValue(value, depth = 0) {
  if (depth > 12) return false;
  if (typeof value === "string") return value.length < 20000 && !/[<>]/.test(value);
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.length < 20000 && value.every(v => safeValue(v, depth + 1));
  if (typeof value === "object") {
    return Object.entries(value).every(([k, v]) => k !== "__proto__" && k !== "constructor" && safeValue(k, depth + 1) && safeValue(v, depth + 1));
  }
  return false;
}

export function parseSave(text) {
  if (text.length > MAX_FILE) throw new Error("That file is too large to be a save from this game.");
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("That file is not a World of Swaraj save."); }
  if (data?.format !== FORMAT || typeof data.records !== "object" || !data.records) throw new Error("That file is not a World of Swaraj save.");
  if (data.version > VERSION) throw new Error("That save was made by a newer version of the game. Reload the page and try again.");
  const clean = {};
  for (const [key, raw] of Object.entries(data.records)) {
    if (!/^swaraj-[a-z0-9-]{1,40}$/.test(key) || LOCAL_ONLY.has(key) || typeof raw !== "string") continue;
    let value;
    try { value = JSON.parse(raw); } catch { value = raw; }
    if (!safeValue(value)) throw new Error("That save contains something this game would never write, so it was not loaded.");
    clean[key] = raw;
  }
  const poster = data.poster;
  const posterOk = poster && typeof poster.dataUrl === "string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(poster.dataUrl)
    && safeValue({ ...poster, dataUrl: "" });
  return { savedAt: Number(data.savedAt) || 0, summary: safeValue(data.summary) ? data.summary : null, records: clean, poster: posterOk ? poster : null };
}

export function createSave({ capture, summary }) {
  let timer = 0;
  const flush = () => {
    if (frozen) return;
    const session = capture();
    if (session) writeRecord(SESSION, { ...session, at: Date.now() });
  };
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  // Ask the browser not to evict progress when the disk runs low.
  navigator.storage?.persist?.().catch(() => {});

  const setPoster = (poster, slot) => (poster ? savePoster(poster, slot) : clearPoster(slot));
  async function replace(next, poster) {
    flush();
    frozen = true; // from here on nothing may write the old session over the new one
    const before = records(), wall = await loadPoster();
    let touched = false;
    try {
      localStorage.setItem(BACKUP, JSON.stringify({ format: FORMAT, version: VERSION, savedAt: Date.now(), summary: summary(), records: before }));
      touched = true;
      Object.keys(before).forEach(key => localStorage.removeItem(key));
      for (const [key, value] of Object.entries(next)) localStorage.setItem(key, value);
      await setPoster(wall, "backup");
      await setPoster(poster, "current");
    } catch {
      if (touched) {
        Object.keys(records()).forEach(key => localStorage.removeItem(key));
        localStorage.removeItem(BACKUP); // makes room: what fitted before fits again
        for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
        await setPoster(wall, "current").catch(() => {});
      }
      frozen = false;
      throw new Error("This browser could not store the change, so your progress was left as it was.");
    }
    location.reload();
  }

  return {
    session() { const s = readRecord(SESSION, null); return s && typeof s === "object" && !Array.isArray(s) ? s : null; },
    flush,
    update(dt) {
      timer += dt;
      if (timer < 10) return;
      timer = 0;
      flush();
    },
    get full() { return storageFull; },
    async exportFile() {
      flush();
      const body = JSON.stringify({ format: FORMAT, version: VERSION, savedAt: Date.now(), summary: summary(), records: records(), poster: await loadPoster() });
      const name = `world-of-swaraj-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File([body], name, { type: "application/json" });
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "World of Swaraj save" }); return "shared"; }
        catch (err) { if (err.name === "AbortError") return "cancelled"; }
      }
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return "downloaded";
    },
    async readFile(file) {
      if (file.size > MAX_FILE) throw new Error("That file is too large to be a save from this game.");
      const save = parseSave(await file.text());
      if (!Object.keys(save.records).length && !save.poster) throw new Error("That save is empty, so there is nothing to load.");
      return save;
    },
    /** Replace current progress. The previous state stays restorable until the next import. */
    apply: next => replace(next.records, next.poster),
    async backup() {
      try { const raw = localStorage.getItem(BACKUP); return raw ? { ...parseSave(raw), poster: await loadPoster("backup") } : null; } catch { return null; }
    },
    hasBackup() { try { return !!localStorage.getItem(BACKUP); } catch { return false; } },
    reset: () => replace({}, null),
  };
}
