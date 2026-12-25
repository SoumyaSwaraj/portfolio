const PASSPORT = "swaraj-passport-v1";
const POSTER_DB = "swaraj-poster-v1";
// Slots: "current" is the poster on the wall, "backup" the one before the last import.
const fallbackKey = slot => (slot === "current" ? POSTER_DB : "swaraj-poster-backup");
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_EDGE = 2048;
const STORE_EDGE = 1280;

export const STAMPS = [
  { id: "mira", name: "Mira", game: "draughts", icon: "croissant", label: "Bakery draughts" },
  { id: "tomas", name: "Tomas", game: "chess", icon: "chess", label: "Inn chess" },
  { id: "lea", name: "Lea", game: "cards", icon: "gamepad", label: "Inn cards" },
  { id: "nia", name: "Nia", game: "four", icon: "sparkles", label: "Market four-in-a-row" },
];

export function loadPassport() {
  try {
    const data = JSON.parse(localStorage.getItem(PASSPORT) || "{}") || {};
    return { stamps: data.stamps || {} };
  } catch {
    return { stamps: {} };
  }
}

export function savePassport(passport) {
  try {
    localStorage.setItem(PASSPORT, JSON.stringify(passport));
  } catch {
    /* private mode */
  }
}

export function awardStamp(passport, residentId, game) {
  const stamp = STAMPS.find((item) => item.id === residentId && item.game === game);
  if (!stamp) return false;
  if (passport.stamps[residentId]) return false;
  passport.stamps[residentId] = { game, at: Date.now(), icon: stamp.icon };
  savePassport(passport);
  return true;
}

function openPosterDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(POSTER_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("poster");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadPoster(slot = "current") {
  try {
    const db = await openPosterDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("poster", "readonly");
      const req = tx.objectStore("poster").get(slot);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      return JSON.parse(localStorage.getItem(fallbackKey(slot)) || "null");
    } catch {
      return null;
    }
  }
}

export async function savePoster(record, slot = "current") {
  try {
    const db = await openPosterDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("poster", "readwrite");
      tx.objectStore("poster").put(record, slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.setItem(fallbackKey(slot), JSON.stringify(record));
  }
}

export async function clearPoster(slot = "current") {
  try {
    const db = await openPosterDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("poster", "readwrite");
      tx.objectStore("poster").delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.removeItem(fallbackKey(slot));
  }
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    img.src = url;
  });
}

export async function importPosterFile(file) {
  if (!file) return { ok: false, error: "Choose an exported image first." };
  const type = file.type || "";
  if (!["image/png", "image/jpeg", "image/webp"].includes(type)) {
    return { ok: false, error: "Import a PNG, JPG, or WebP exported from JustEdit." };
  }
  if (file.size > MAX_BYTES) {
    return { ok: false, error: "That image is over 2 MB. Export a smaller file from JustEdit." };
  }
  try {
    const buffer = await readFile(file);
    const blob = new Blob([buffer], { type });
    const img = await loadImage(blob);
    if (img.width > MAX_EDGE || img.height > MAX_EDGE) {
      return { ok: false, error: "That image is larger than 2048 pixels on a side. Export a smaller poster." };
    }
    const scale = Math.min(1, STORE_EDGE / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff6ea";
    g.fillRect(0, 0, width, height);
    g.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
    const record = { dataUrl, width, height, bytes: file.size, name: file.name || "poster", at: Date.now() };
    await savePoster(record);
    return { ok: true, record };
  } catch {
    return { ok: false, error: "The image could not be read on this device." };
  }
}
