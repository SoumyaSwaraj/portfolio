/**
 * Return-home wormhole for World of Swaraj.
 *
 * Isolated module. The integrator owns player pose, flight, plane, and camera.
 *
 *   import { createWormholeReturn } from "./modules/wormhole.js";
 *   const wormhole = createWormholeReturn({
 *     onTeleport() { ... reset onto the main island ... },
 *     isAway() { return playerIsOffMainIsland; },
 *     container: document.body,
 *     reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
 *   });
 *   wormhole.trigger();
 *   wormhole.isActive();
 *   wormhole.dispose();
 *
 * onTeleport() runs once, at the warm peak flash, while the overlay is opaque.
 * The overlay always releases pointer-events when the transition ends.
 */

const STYLE_MARK = "data-swh-css";
const FULL_MS = 1800;
const REDUCED_MS = 420;
const PEAK_AT = 0.52;
const CAPTION = "Returning to the island";

const HOME_MARK = `
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9.2" fill="none" stroke="#24183a" stroke-width="1.4"/>
    <circle cx="12" cy="12" r="6.1" fill="none" stroke="#fff6ea" stroke-width="1.1" opacity="0.9"/>
    <path d="M7.4 13.2 12 8.6l4.6 4.6v4.1H7.4z" fill="#fff6ea"/>
    <path d="M10.4 17.3v-2.5h3.2v2.5" fill="#c9843a"/>
  </svg>
`;

let live = null;

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

function easeOut(t) {
  return 1 - (1 - t) ** 3;
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function cssUrl() {
  return new URL("../../css/modules/wormhole.css", import.meta.url).href;
}

function resolveContainer(container) {
  if (!container) return document.body;
  if (typeof container === "string") return document.querySelector(container) || document.body;
  return container;
}

function isTypingTarget(target) {
  if (!target || target === document.body || target === document.documentElement) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return !!target.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']");
}

function ensureStylesheet() {
  if (typeof document === "undefined") return;
  if (document.querySelector(`link[${STYLE_MARK}], link[href*="modules/wormhole.css"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = cssUrl();
  link.setAttribute(STYLE_MARK, "1");
  document.head.appendChild(link);
}

function readAway(isAway) {
  if (typeof isAway === "function") {
    try {
      return !!isAway();
    } catch {
      return false;
    }
  }
  if (typeof isAway === "boolean") return isAway;
  return true;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildMotes(count) {
  const rand = makeRng(0x51a7c0de);
  const motes = [];
  for (let i = 0; i < count; i += 1) {
    motes.push({
      arm: i % 5,
      u: rand(),
      spin: 0.55 + rand() * 0.9,
      size: 0.7 + rand() * 1.8,
      warm: rand() > 0.38,
      drift: rand() * Math.PI * 2,
    });
  }
  return motes;
}

export function createWormholeReturn(options = {}) {
  if (typeof document === "undefined") {
    return {
      trigger() { return Promise.resolve(); },
      isActive() { return false; },
      dispose() {},
    };
  }

  if (live) live.dispose();

  const onTeleport = typeof options.onTeleport === "function" ? options.onTeleport : () => {};
  const isAway = options.isAway;
  const host = resolveContainer(options.container);
  const motionMq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

  ensureStylesheet();

  const root = document.createElement("div");
  root.className = "swh-root";
  root.setAttribute("data-wormhole", "");
  if (options.preview) root.classList.add("swh-preview");

  root.innerHTML = `
    <button class="swh-btn" type="button" aria-label="Return home">
      <span class="swh-mark">${HOME_MARK}</span>
      <span class="swh-copy">
        <span class="swh-label">Return home</span>
        <span class="swh-key">H</span>
      </span>
    </button>
    <div class="swh-stage" aria-hidden="true">
      <canvas class="swh-canvas"></canvas>
      <p class="swh-caption">${CAPTION}</p>
    </div>
  `;

  const button = root.querySelector(".swh-btn");
  const stage = root.querySelector(".swh-stage");
  const canvas = root.querySelector(".swh-canvas");
  const caption = root.querySelector(".swh-caption");
  const ctx = canvas.getContext("2d", { alpha: true });
  const motes = buildMotes(86);

  host.appendChild(root);

  let disposed = false;
  let active = false;
  let away = false;
  let reduced = options.reducedMotion == null ? prefersReducedMotion() : !!options.reducedMotion;
  let raf = 0;
  let poll = 0;
  let startedAt = 0;
  let duration = FULL_MS;
  let teleported = false;
  let finishResolve = null;
  let finishPromise = null;
  let width = 0;
  let height = 0;
  let dpr = 1;

  function reducedNow() {
    if (options.reducedMotion != null) return !!options.reducedMotion;
    return !!(motionMq?.matches ?? prefersReducedMotion());
  }

  function releasePointer() {
    root.classList.remove("is-active", "is-reduced");
    root.style.pointerEvents = "none";
    stage.style.pointerEvents = "none";
    stage.setAttribute("aria-hidden", "true");
    button.style.pointerEvents = "";
    document.body.classList.remove("swh-lock");
    caption.style.opacity = "";
  }

  function syncAway() {
    if (disposed) return;
    away = readAway(isAway);
    root.classList.toggle("is-away", away);
    if (!away && !active) button.blur();
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width || innerWidth));
    height = Math.max(1, Math.round(rect.height || innerHeight));
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawReduced(progress) {
    const fade = progress < 0.45
      ? easeOut(progress / 0.45)
      : progress < 0.62
        ? 1
        : 1 - easeInOut((progress - 0.62) / 0.38);
    const glow = progress < 0.5
      ? easeOut(progress / 0.5)
      : 1 - easeInOut((progress - 0.5) / 0.5);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = `rgba(36, 24, 58, ${0.18 + fade * 0.55})`;
    ctx.fillRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * (0.18 + glow * 0.22);
    const bloom = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 2.4);
    bloom.addColorStop(0, `rgba(255, 236, 196, ${0.15 + glow * 0.72})`);
    bloom.addColorStop(0.38, `rgba(240, 177, 90, ${0.12 + glow * 0.38})`);
    bloom.addColorStop(1, "rgba(36, 24, 58, 0)");
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, width, height);
    caption.style.opacity = String(clamp(fade, 0, 1));
  }

  function drawFull(progress, time) {
    const open = progress < PEAK_AT
      ? easeOut(progress / PEAK_AT)
      : 1 - easeInOut((progress - PEAK_AT) / (1 - PEAK_AT));
    const veil = progress < 0.16
      ? easeOut(progress / 0.16)
      : progress > 0.84
        ? 1 - easeInOut((progress - 0.84) / 0.16)
        : 1;
    const flash = Math.exp(-((progress - PEAK_AT) ** 2) / 0.0048);
    const swirl = time * 0.00115;
    const cx = width / 2;
    const cy = height / 2;
    const reach = Math.hypot(width, height) * 0.62;
    const core = Math.min(width, height) * (0.035 + open * 0.16);

    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = `rgba(22, 14, 34, ${veil * 0.62})`;
    ctx.fillRect(0, 0, width, height);

    const night = ctx.createRadialGradient(cx, cy, core * 0.2, cx, cy, reach);
    night.addColorStop(0, `rgba(58, 42, 98, ${veil * 0.12})`);
    night.addColorStop(0.42, `rgba(36, 24, 58, ${veil * 0.72})`);
    night.addColorStop(1, `rgba(16, 10, 24, ${veil * 0.9})`);
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = "lighter";

    for (let i = 0; i < 8; i += 1) {
      const ringT = clamp((open - i * 0.045) / 0.72, 0, 1);
      if (ringT <= 0) continue;
      const radius = core + ringT * (Math.min(width, height) * (0.18 + i * 0.055));
      const warm = i % 2 === 0;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius, radius * (0.78 + (i % 3) * 0.04), swirl * (i % 2 ? -0.35 : 0.28) + i * 0.2, 0, Math.PI * 2);
      ctx.strokeStyle = warm
        ? `rgba(240, 177, 90, ${veil * (0.18 + ringT * 0.55)})`
        : `rgba(92, 74, 148, ${veil * (0.16 + ringT * 0.42)})`;
      ctx.lineWidth = warm ? 2.4 + ringT * 2.2 : 1.6 + ringT * 1.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.92, radius * 0.7, -swirl * 0.4 + i, 0, Math.PI * 2);
      ctx.strokeStyle = warm
        ? `rgba(255, 226, 176, ${veil * ringT * 0.28})`
        : `rgba(228, 201, 138, ${veil * ringT * 0.16})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    for (let arm = 0; arm < 5; arm += 1) {
      ctx.beginPath();
      const base = swirl * (arm % 2 ? -1.15 : 1.05) + arm * ((Math.PI * 2) / 5);
      for (let s = 0; s <= 28; s += 1) {
        const u = s / 28;
        const r = core * 0.4 + u * Math.min(width, height) * 0.42 * open;
        const a = base + u * 4.4;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r * 0.78;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = arm % 2
        ? `rgba(255, 214, 150, ${veil * open * 0.34})`
        : `rgba(240, 177, 90, ${veil * open * 0.42})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    for (const mote of motes) {
      const u = (mote.u + time * 0.00018 * mote.spin) % 1;
      const travel = progress < PEAK_AT ? u : 1 - u;
      const r = core * 0.3 + travel * Math.min(width, height) * 0.46 * open;
      const a = mote.drift + swirl * mote.spin * (mote.arm % 2 ? -1 : 1) + travel * 5.2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.8;
      ctx.beginPath();
      ctx.fillStyle = mote.warm
        ? `rgba(255, 226, 176, ${veil * open * 0.78})`
        : `rgba(196, 176, 232, ${veil * open * 0.42})`;
      ctx.arc(x, y, mote.size * (0.7 + open * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }

    const iris = ctx.createRadialGradient(0, 0, 0, 0, 0, core * 2.8);
    iris.addColorStop(0, `rgba(255, 244, 220, ${veil * (0.55 + open * 0.35)})`);
    iris.addColorStop(0.28, `rgba(240, 177, 90, ${veil * (0.42 + open * 0.28)})`);
    iris.addColorStop(0.62, `rgba(58, 42, 98, ${veil * 0.28})`);
    iris.addColorStop(1, "rgba(36, 24, 58, 0)");
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.arc(0, 0, core * 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    if (flash > 0.02) {
      const peak = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach * 0.9);
      peak.addColorStop(0, `rgba(255, 246, 226, ${flash * 0.92})`);
      peak.addColorStop(0.32, `rgba(240, 177, 90, ${flash * 0.55})`);
      peak.addColorStop(1, `rgba(255, 226, 176, 0)`);
      ctx.fillStyle = peak;
      ctx.fillRect(0, 0, width, height);
    }

    caption.style.opacity = String(clamp(veil * (progress < 0.9 ? 1 : 1 - (progress - 0.9) / 0.1), 0, 1));
  }

  function runTeleport() {
    if (teleported) return;
    teleported = true;
    try {
      onTeleport();
    } catch (error) {
      console.error("Wormhole onTeleport failed", error);
    }
  }

  function finish() {
    if (!active && !finishResolve) {
      releasePointer();
      return;
    }
    active = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    ctx.clearRect(0, 0, width, height);
    releasePointer();
    syncAway();
    const resolve = finishResolve;
    finishResolve = null;
    finishPromise = null;
    if (resolve) resolve();
  }

  function frame(now) {
    if (disposed || !active) return;
    const progress = clamp((now - startedAt) / duration, 0, 1);
    if (progress >= PEAK_AT) runTeleport();
    if (reduced) drawReduced(progress);
    else drawFull(progress, now - startedAt);
    if (progress >= 1) {
      if (!teleported) runTeleport();
      finish();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function trigger() {
    if (disposed) return Promise.resolve();
    if (active && finishPromise) return finishPromise;
    reduced = reducedNow();
    duration = reduced ? REDUCED_MS : FULL_MS;
    active = true;
    teleported = false;
    startedAt = performance.now();
    root.classList.add("is-active");
    root.classList.toggle("is-reduced", reduced);
    root.style.pointerEvents = "none";
    stage.style.pointerEvents = "auto";
    stage.setAttribute("aria-hidden", "false");
    document.body.classList.add("swh-lock");
    button.blur();
    resize();
    finishPromise = new Promise((resolve) => {
      finishResolve = resolve;
    });
    raf = requestAnimationFrame(frame);
    return finishPromise;
  }

  function onButton(event) {
    event.preventDefault();
    if (!away || active || disposed) return;
    trigger();
  }

  function onKey(event) {
    if (disposed || active || !away) return;
    if (event.code !== "KeyH" || event.repeat) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTypingTarget(event.target) || isTypingTarget(document.activeElement)) return;
    event.preventDefault();
    trigger();
  }

  function onMotionChange() {
    if (options.reducedMotion == null) reduced = prefersReducedMotion();
  }

  function tickAway() {
    if (disposed) return;
    syncAway();
    poll = requestAnimationFrame(tickAway);
  }

  button.addEventListener("click", onButton);
  addEventListener("keydown", onKey);
  addEventListener("resize", resize);
  motionMq?.addEventListener?.("change", onMotionChange);

  releasePointer();
  syncAway();
  poll = requestAnimationFrame(tickAway);

  const api = {
    trigger,
    isActive() {
      return active;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      if (poll) cancelAnimationFrame(poll);
      raf = 0;
      poll = 0;
      button.removeEventListener("click", onButton);
      removeEventListener("keydown", onKey);
      removeEventListener("resize", resize);
      motionMq?.removeEventListener?.("change", onMotionChange);
      if (active && !teleported) runTeleport();
      active = false;
      releasePointer();
      root.remove();
      const resolve = finishResolve;
      finishResolve = null;
      finishPromise = null;
      if (resolve) resolve();
      if (live === api) live = null;
    },
  };

  live = api;
  return api;
}
