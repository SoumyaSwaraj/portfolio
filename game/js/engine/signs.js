// All lettering in town shares one atlas, so signs cost no extra draws.
import * as THREE from "three";
import { SURFACE_UNIFORMS } from "./materials.js";

const W = 2048, H = 2048;
const speckle = (g, x, y, w, h, n, color) => { g.fillStyle = color; for (let i = 0; i < n; i++) g.fillRect(x + ((i * 7919) % 997) / 997 * w, y + ((i * 6131) % 991) / 991 * h, 1 + (i % 3), 1 + (i % 2)); };
function fit(g, text, w, size, font) {
  do { g.font = `${font.replace("$", size)}`; size -= 2; } while (g.measureText(text).width > w && size > 10);
}
const KINDS = {
  fascia: { w: 680, h: 52, draw(g, t, x, y, w, h) {
    g.fillStyle = "#1f2a26"; g.fillRect(x, y, w, h); g.strokeStyle = "#a98b4f"; g.lineWidth = 2; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
    fit(g, t.toUpperCase(), w - 60, 34, "600 $px Georgia, 'Times New Roman', serif"); g.fillStyle = "#d9bd80"; g.fillText(t.toUpperCase(), x + w / 2, y + h / 2 + 2); speckle(g, x, y, w, h, 260, "rgba(10,14,12,.5)");
  } },
  plate: { w: 256, h: 128, draw(g, t, x, y, w, h) {
    g.fillStyle = "#24445e"; g.fillRect(x, y, w, h); g.strokeStyle = "#ece7da"; g.lineWidth = 5; g.strokeRect(x + 9, y + 9, w - 18, h - 18); g.fillStyle = "#ece7da";
    const words = t.split(" "), lines = words.length > 1 ? [words.slice(0, -1).join(" "), words.at(-1)] : [t];
    lines.forEach((l, i) => { fit(g, l, w - 50, 42, "600 $px Georgia, serif"); g.fillText(l, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * 44 + 2); }); speckle(g, x, y, w, h, 120, "rgba(70,45,25,.6)");
  } },
  carved: { w: 720, h: 48, draw(g, t, x, y, w, h) {
    g.fillStyle = "#c9bda4"; g.fillRect(x, y, w, h); fit(g, t, w - 20, 40, "600 $px Georgia, 'Times New Roman', serif"); g.letterSpacing = "6px";
    fit(g, t, w - 20, 40, "600 $px Georgia, 'Times New Roman', serif"); g.fillStyle = "#efe6d2"; g.fillText(t, x + w / 2 + 1, y + h / 2 + 4); g.fillStyle = "#4e4434"; g.fillText(t, x + w / 2, y + h / 2 + 2); g.letterSpacing = "0px"; speckle(g, x, y, w, h, 500, "rgba(120,105,80,.35)");
  } },
  painted: { w: 700, h: 76, draw(g, t, x, y, w, h) {
    g.fillStyle = "#4f625f"; g.fillRect(x, y, w, h); fit(g, t, w - 30, 62, "700 $px 'Arial Narrow', Arial, sans-serif"); g.fillStyle = "#ddd6c4"; g.fillText(t, x + w / 2, y + h / 2 + 3); speckle(g, x, y, w, h, 900, "rgba(79,98,95,.9)");
  } },
  inn: { w: 256, h: 218, draw(g, t, x, y, w, h) {
    g.fillStyle = "#1d2b33"; g.fillRect(x, y, w, h); g.strokeStyle = "#b99552"; g.lineWidth = 6; g.strokeRect(x + 8, y + 8, w - 16, h - 16);
    const c = x + w / 2; g.fillStyle = "#e7b45c"; g.beginPath(); g.moveTo(c - 26, y + 60); g.lineTo(c + 26, y + 60); g.lineTo(c + 18, y + 118); g.lineTo(c - 18, y + 118); g.fill();
    g.strokeStyle = "#b99552"; g.lineWidth = 5; g.beginPath(); g.arc(c, y + 46, 14, Math.PI, 0); g.stroke(); g.fillStyle = "#b99552"; g.fillRect(c - 32, y + 52, 64, 9); g.fillRect(c - 26, y + 118, 52, 8);
    fit(g, t, w - 40, 34, "600 $px Georgia, serif"); g.fillStyle = "#ead9b0"; g.fillText(t, c, y + 168);
  } },
  clock: { w: 256, h: 256, draw(g, _t, x, y, w) {
    const c = x + w / 2, m = y + w / 2; g.fillStyle = "#3a3328"; g.fillRect(x, y, w, w); g.fillStyle = "#ece4d0"; g.beginPath(); g.arc(c, m, 124, 0, 7); g.fill(); g.strokeStyle = "#7a6238"; g.lineWidth = 8; g.stroke();
    g.fillStyle = "#26221c"; g.font = "800 34px Georgia, serif";
    ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => { const a = i / 12 * Math.PI * 2; g.save(); g.translate(c + Math.sin(a) * 86, m - Math.cos(a) * 86); g.rotate(a); g.fillText(n, 0, 1); g.restore(); });
    for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2; g.fillRect(c + Math.sin(a) * 113 - 1, m - Math.cos(a) * 113 - 1, i % 5 ? 2 : 5, i % 5 ? 2 : 5); }
  } },
  notice: { w: 300, h: 220, draw(g, t, x, y, w, h) {
    g.fillStyle = "#6d5034"; g.fillRect(x, y, w, h); speckle(g, x, y, w, h, 600, "rgba(40,26,14,.5)");
    [[16, 14, 92, 122, "#efe6cf"], [120, 20, 84, 74, "#e6dcc0"], [216, 12, 70, 100, "#dfe3dc"], [30, 146, 110, 60, "#ead9b6"], [160, 108, 116, 96, "#f0e9d8"]].forEach(([a, b, c, d, k], i) => {
      g.save(); g.translate(x + a + c / 2, y + b + d / 2); g.rotate(((i * 37) % 7 - 3) * 0.018); g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(-c / 2 + 2, -d / 2 + 3, c, d); g.fillStyle = k; g.fillRect(-c / 2, -d / 2, c, d);
      g.fillStyle = "#3a322a"; if (!i) { g.font = "600 15px Georgia, serif"; g.fillText(t, 0, -d / 2 + 18, c - 8); }
      g.fillStyle = "rgba(50,42,34,.6)"; for (let l = 0; l < d / 9 - 4; l++) g.fillRect(-c / 2 + 8, -d / 2 + 30 + l * 9, (c - 16) * (0.6 + ((l * 31) % 10) / 25), 2); g.fillStyle = "#8c2f22"; g.beginPath(); g.arc(0, -d / 2 + 5, 3, 0, 7); g.fill(); g.restore();
    });
  } },
  art: { w: 128, h: 96, draw(g, t, x, y, w, h) {
    const [seed, tint] = t.split("|"), n = +seed, hz = h * (0.42 + (n % 3) * 0.08), sky = g.createLinearGradient(0, y, 0, y + hz);
    sky.addColorStop(0, ["#8fa9b8", "#c9b089", "#a9b7b0", "#d2a98a"][n % 4]); sky.addColorStop(1, "#e6dcc2"); g.fillStyle = sky; g.fillRect(x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (let l = 0; l < 4; l++) { g.fillStyle = l === 3 ? tint : `rgba(${70 + l * 6}, ${86 - l * 4}, ${84 - l * 16}, ${0.45 + l * 0.15})`; g.beginPath(); g.moveTo(x, y + h); for (let i = 0; i <= 16; i++) g.lineTo(x + i * w / 16, y + hz + l * 9 + Math.sin(i * 0.7 + n * 1.7 + l * 2.1) * (9 - l * 1.6) + Math.sin(i * 1.9 + n) * 2.5); g.lineTo(x + w, y + h); g.fill(); }
    for (let i = 0; i < 420; i++) { g.fillStyle = i % 2 ? "rgba(255,244,214,.10)" : "rgba(40,30,20,.12)"; g.fillRect(x + ((i * 7919) % 991) / 991 * w, y + ((i * 6131) % 983) / 983 * h, 5, 1.5); }
    g.restore();
  } },
  rug: { w: 160, h: 112, draw(g, t, x, y, w, h) {
    const [a, b] = t.split("|"); g.fillStyle = a; g.fillRect(x, y, w, h); g.strokeStyle = b; g.globalAlpha = 0.85;
    for (const [i, k] of [[6, 3], [13, 1.5], [18, 5]]) { g.lineWidth = k; g.strokeRect(x + i, y + i, w - i * 2, h - i * 2); }
    for (let i = 0; i < 11; i++) for (let j = 0; j < 6; j++) { const cx = x + 30 + i * 10, cy = y + 30 + j * 10.4; g.fillStyle = (i + j) % 2 ? b : "#2c2320"; g.globalAlpha = (i + j) % 2 ? 0.55 : 0.4; g.beginPath(); g.moveTo(cx, cy - 4); g.lineTo(cx + 4, cy); g.lineTo(cx, cy + 4); g.lineTo(cx - 4, cy); g.fill(); }
    g.globalAlpha = 0.7; g.fillStyle = b; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, 26, 17, 0, 0, 7); g.fill(); g.fillStyle = a; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, 17, 10, 0, 0, 7); g.fill();
    g.globalAlpha = 0.14; for (let i = 0; i < h; i += 2) { g.fillStyle = i % 4 ? "#000" : "#fff"; g.fillRect(x, y + i, w, 1); } g.globalAlpha = 1; speckle(g, x, y, w, h, 300, "rgba(20,14,10,.22)");
  } },
  quilt: { w: 96, h: 96, draw(g, t, x, y, w, h) {
    const [a, b] = t.split("|"); for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { g.fillStyle = [a, b, "#d9ceb8", a][(i * 2 + j * 3) % 4]; g.fillRect(x + i * 16, y + j * 16, 16, 16); g.fillStyle = "rgba(0,0,0,.14)"; g.fillRect(x + i * 16, y + j * 16, 16, 1.5); g.fillRect(x + i * 16, y + j * 16, 1.5, 16); } speckle(g, x, y, w, h, 200, "rgba(255,255,255,.12)");
  } },
  plaque: { w: 420, h: 200, draw(g, t, x, y, w, h) {
    const [title, body] = t.split("|"); g.fillStyle = "#d9cfb9"; g.fillRect(x, y, w, h); g.strokeStyle = "#7b6440"; g.lineWidth = 6; g.strokeRect(x + 7, y + 7, w - 14, h - 14); g.fillStyle = "#2b241b"; g.textAlign = "left";
    fit(g, title, w - 48, 30, "600 $px Georgia, serif"); g.fillText(title, x + 24, y + 38); g.font = "19px Georgia, serif"; let line = "", yy = y + 74;
    for (const word of (body || "").split(" ")) { const next = line ? `${line} ${word}` : word; if (g.measureText(next).width > w - 48) { g.fillText(line, x + 24, yy); line = word; yy += 25; } else line = next; } g.fillText(line, x + 24, yy); g.textAlign = "center"; speckle(g, x, y, w, h, 260, "rgba(110,90,60,.25)");
  } },
  word: { w: 176, h: 42, draw(g, t, x, y, w, h) {
    g.fillStyle = "#6e5a42"; g.fillRect(x, y, w, h); speckle(g, x, y, w, h, 200, "rgba(40,28,18,.4)"); fit(g, t.toUpperCase(), w - 16, 32, "700 $px Georgia, serif"); g.fillStyle = "#efe6cf"; g.fillText(t.toUpperCase(), x + w / 2, y + h / 2 + 2); speckle(g, x, y, w, h, 200, "rgba(110,90,66,.7)");
  } },
  finger: { w: 340, h: 48, draw(g, t, x, y, w, h) {
    g.fillStyle = "#e4dcc8"; g.fillRect(x, y, w, h); g.strokeStyle = "#2b2a26"; g.lineWidth = 3; g.strokeRect(x + 4, y + 4, w - 8, h - 8); fit(g, t, w - 30, 30, "600 $px Georgia, serif"); g.fillStyle = "#24231f"; g.fillText(t, x + w / 2, y + h / 2 + 2); speckle(g, x, y, w, h, 260, "rgba(110,85,50,.4)");
  } },
};

let shared = null;
/** The atlas every building, prop and room draws from. Null outside a browser. */
export function townSigns(options) {
  if (typeof document === "undefined") return null;
  return (shared ||= createSigns(options));
}
/** scale shrinks the bitmap for small GPUs; layout stays the same. */
export function createSigns({ width = W, height = H, scale = 1, bind = true } = {}) {
  const canvas = Object.assign(document.createElement("canvas"), { width: width * scale, height: height * scale }), g = canvas.getContext("2d");
  g.scale(scale, scale);
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#8a7c66"; g.fillRect(0, 0, width, height);
  const map = new THREE.CanvasTexture(canvas), seen = new Map();
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  if (bind) SURFACE_UNIFORMS.uSignMap.value = map;
  const shelves = [];
  let bottom = 4, stale = false;
  return {
    map, get used() { return bottom; },
    /** Atlas rectangle [u0, v0, u1, v1] for a piece of lettering. */
    rect(text, kind) {
      const key = `${kind}:${text}`, k = KINDS[kind];
      if (seen.has(key)) return seen.get(key);
      // Shelf packing: like heights share a row.
      let shelf = shelves.find(r => k.h <= r.h && k.h > r.h * 0.7 && r.x + k.w + 4 <= width);
      if (!shelf) {
        if (bottom + k.h > height) return null;
        shelves.push(shelf = { x: 4, y: bottom, h: k.h }); bottom += k.h + 6;
      }
      const { x, y } = shelf;
      k.draw(g, text, x, y, k.w, k.h);
      const r = [(x + 1) / width, 1 - (y + k.h - 1) / height, (x + k.w - 1) / width, 1 - (y + 1) / height];
      shelf.x += k.w + 6; seen.set(key, r); stale = true;
      return r;
    },
    flush() { if (stale) map.needsUpdate = true; stale = false; },
  };
}
