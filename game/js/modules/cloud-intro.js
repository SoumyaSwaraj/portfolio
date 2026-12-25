/**
 * Hand-painted anime sky loading overlay for World of Swaraj.
 *
 * Main owns opaque first paint, readiness, and starting the drone shot.
 * This module only paints #boot, reports progress, parts the clouds, and cleans up.
 *
 *   import { createCloudIntro } from "./modules/cloud-intro.js";
 *   const clouds = createCloudIntro(document.querySelector("#boot"));
 *   clouds.progress(0.42);
 *   // when main has finished loading and posed the drone camera:
 *   await clouds.reveal();
 *   // main starts the drone shot
 *   clouds.destroy();
 *
 * progress(fraction) takes 0..1.
 * reveal() returns a Promise that resolves when the clouds have parted.
 * error(message) keeps the overlay opaque.
 * destroy() removes listeners and hides the overlay. It does not start the drone.
 *
 * Stay fully opaque until main calls reveal(). No unready skip.
 * reveal() first fades the title into full cloud cover, then parts the banks.
 */

const TITLE = "Welcome to the World of Swaraj";
const KICKER = "A playable portfolio";
const DEFAULT_LABEL = "Loading the town";
const CSS_HREF = "css/modules/cloud-intro.css";
const CLEAR_MS = 820;
const HOLD_MS = 280;
const PART_MS = 1760;
const PART_MS_MOBILE = 1480;
const FADE_MS = 280;
const STYLE_ID = "sci-cloud-intro-css";
const ASSET_DIR = "../../assets/modules/cloud-intro/";

const instances = new WeakMap();

const BANK_SPECS = [
  { key: "farLeft", file: "far-left.webp", side: "left", depth: 0.22, drift: 5, scale: 0.78, ox: -0.08, oy: -0.16 },
  { key: "farRight", file: "far-right.webp", side: "right", depth: 0.24, drift: 5, scale: 0.7, ox: 0.16, oy: -0.18 },
  { key: "midLeft", file: "mid-left.webp", side: "left", depth: 0.48, drift: 8, scale: 0.96, ox: -0.2, oy: -0.02 },
  { key: "midRight", file: "mid-right.webp", side: "right", depth: 0.5, drift: 9, scale: 0.96, ox: 0.2, oy: 0 },
  { key: "lower", file: "lower.webp", side: "center", depth: 0.66, drift: 6, scale: 1.12, ox: 0, oy: 0.46 },
  { key: "nearLeft", file: "near-left.webp", side: "left", depth: 0.86, drift: 13, scale: 1.0, ox: -0.24, oy: 0.12 },
  { key: "nearRight", file: "near-right.webp", side: "right", depth: 0.88, drift: 14, scale: 1.0, ox: 0.24, oy: 0.14 },
];

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isMobileView() {
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  return coarse || Math.min(innerWidth, innerHeight) < 720;
}

function resolveRoot(root) {
  if (!root) return document.body;
  if (typeof root === "string") return document.querySelector(root) || document.body;
  return root;
}

function assetUrl(file) {
  return new URL(`${ASSET_DIR}${file}`, import.meta.url).href;
}

function loadImage(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = assetUrl(file);
  });
}

function ensureStylesheet() {
  if (document.getElementById(STYLE_ID)) return;
  if (document.querySelector('link[href*="cloud-intro.css"]')) return;
  const link = document.createElement("link");
  link.id = STYLE_ID;
  link.rel = "stylesheet";
  const scripts = document.querySelectorAll("script[src]");
  let href = CSS_HREF;
  for (const script of scripts) {
    const src = script.getAttribute("src") || "";
    if (src.includes("cloud-intro.js")) {
      href = src.replace(/js\/modules\/cloud-intro\.js.*$/, CSS_HREF);
      break;
    }
  }
  link.href = href;
  document.head.appendChild(link);
}

function ensureLayer(overlay, className, tag = "div") {
  let node = overlay.querySelector(`.${className}`);
  if (node) return node;
  node = document.createElement(tag);
  node.className = className;
  node.setAttribute("aria-hidden", "true");
  overlay.insertBefore(node, overlay.firstChild);
  return node;
}

function adoptBoot(overlay) {
  overlay.classList.add("sci-root");
  overlay.removeAttribute("hidden");
  overlay.classList.remove("hidden", "is-gone", "is-revealed", "is-revealing", "is-clearing", "is-error", "is-ready");
  overlay.style.display = "";
  overlay.style.opacity = "";
  overlay.setAttribute("role", overlay.getAttribute("role") || "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-busy", "true");

  let copy = overlay.querySelector(".sci-copy, .intro-card");
  if (!copy) {
    copy = document.createElement("div");
    copy.className = "sci-copy intro-card";
    overlay.appendChild(copy);
  } else {
    copy.classList.add("sci-copy");
  }

  let titleEl = copy.querySelector("h1, .sci-title");
  if (!titleEl) {
    titleEl = document.createElement("h1");
    copy.prepend(titleEl);
  }
  titleEl.classList.add("sci-title");
  if (!titleEl.id) titleEl.id = "cloud-intro-title";
  titleEl.textContent = TITLE;
  overlay.setAttribute("aria-labelledby", titleEl.id);

  if (!copy.querySelector(".sci-kicker")) {
    const kicker = document.createElement("p");
    kicker.className = "sci-kicker";
    kicker.textContent = KICKER;
    copy.insertBefore(kicker, titleEl);
  }
  if (!copy.querySelector(".sci-rule")) {
    const rule = document.createElement("span");
    rule.className = "sci-rule";
    rule.setAttribute("aria-hidden", "true");
    titleEl.after(rule);
  }

  let track = overlay.querySelector(".sci-track, .intro-track, #boot-progress");
  if (!track) {
    track = document.createElement("div");
    copy.appendChild(track);
  }
  track.classList.add("sci-track", "intro-track");
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  if (!track.id) track.id = "boot-progress";

  let bar = track.querySelector(".sci-bar, #boot-bar, span");
  if (!bar) {
    bar = document.createElement("span");
    track.appendChild(bar);
  }
  bar.classList.add("sci-bar");
  if (!bar.id) bar.id = "boot-bar";

  let labelEl = overlay.querySelector(".sci-label, #boot-label");
  if (!labelEl) {
    labelEl = document.createElement("p");
    labelEl.id = "boot-label";
    copy.appendChild(labelEl);
  }
  labelEl.classList.add("sci-label");
  if (!labelEl.textContent) labelEl.textContent = DEFAULT_LABEL;

  overlay.querySelectorAll(".title-actions, #btn-skip, #btn-plain-intro").forEach((node) => {
    node.setAttribute("hidden", "");
    node.setAttribute("aria-hidden", "true");
    if (node.tagName === "BUTTON" || node.tagName === "A") node.tabIndex = -1;
  });

  const sky = ensureLayer(overlay, "sci-sky");
  const canvas = ensureLayer(overlay, "sci-paint", "canvas");
  const grain = ensureLayer(overlay, "sci-grain");
  const veil = ensureLayer(overlay, "sci-veil");
  overlay.appendChild(sky);
  overlay.appendChild(canvas);
  overlay.appendChild(grain);
  overlay.appendChild(veil);
  overlay.appendChild(copy);

  return { canvas, bar, track, labelEl, titleEl };
}

function coverSize(img, cssW, cssH, scale) {
  const ir = img.width / Math.max(1, img.height);
  const vr = cssW / Math.max(1, cssH);
  let dw;
  let dh;
  if (vr > ir) {
    dw = cssW * scale;
    dh = dw / ir;
  } else {
    dh = cssH * scale;
    dw = dh * ir;
  }
  return { dw, dh };
}

export function createCloudIntro(root) {
  const host = resolveRoot(root);
  const existing = instances.get(host);
  if (existing) existing.destroy();

  ensureStylesheet();

  const overlay = host.id === "boot" || host.matches?.("#boot, .sci-root, [data-cloud-intro]")
    ? host
    : host.querySelector?.("#boot, .sci-root, [data-cloud-intro]") || host;

  const adopted = overlay.id === "boot" || overlay.querySelector?.(".intro-card, h1, #boot-bar");
  let canvas;
  let bar;
  let track;
  let labelEl;
  if (adopted || overlay.id === "boot") {
    ({ canvas, bar, track, labelEl } = adoptBoot(overlay));
  } else {
    overlay.classList.add("sci-root");
    overlay.setAttribute("data-cloud-intro", "");
    if (!overlay.querySelector(".sci-title")) {
      overlay.innerHTML = `
        <div class="sci-sky" aria-hidden="true"></div>
        <canvas class="sci-paint" aria-hidden="true"></canvas>
        <div class="sci-grain" aria-hidden="true"></div>
        <div class="sci-veil" aria-hidden="true"></div>
        <div class="sci-copy">
          <p class="sci-kicker">${KICKER}</p>
          <h1 class="sci-title" id="cloud-intro-title">${TITLE}</h1>
          <span class="sci-rule" aria-hidden="true"></span>
          <div class="sci-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <span class="sci-bar"></span>
          </div>
          <p class="sci-label">${DEFAULT_LABEL}</p>
        </div>
      `;
    }
    canvas = overlay.querySelector(".sci-paint");
    bar = overlay.querySelector(".sci-bar");
    track = overlay.querySelector(".sci-track");
    labelEl = overlay.querySelector(".sci-label");
  }

  const ctx = canvas.getContext("2d", { alpha: true });
  const titleEl = overlay.querySelector(".sci-title, h1");
  if (titleEl) titleEl.textContent = TITLE;

  document.documentElement.classList.add("sci-lock");
  document.body.classList.add("sci-lock");

  const images = {
    sky: null,
    cover: null,
    farLeft: null,
    farRight: null,
    midLeft: null,
    midRight: null,
    nearLeft: null,
    nearRight: null,
    lower: null,
  };

  let progressValue = 0;
  let phase = "loading";
  let reduced = prefersReducedMotion();
  let mobile = isMobileView();
  let raf = 0;
  let running = true;
  let torn = false;
  let revealStart = 0;
  let revealResolve = null;
  let revealPromise = null;
  let part = 0;
  let coverAlpha = 0;
  let cssW = 1;
  let cssH = 1;
  let assetsReady = false;

  Promise.all([
    loadImage("sky.webp").then((img) => { images.sky = img; }),
    loadImage("cover.webp").then((img) => { images.cover = img; }),
    ...BANK_SPECS.map((spec) => loadImage(spec.file).then((img) => { images[spec.key] = img; })),
  ]).then(() => {
    assetsReady = true;
    overlay.classList.add("is-painted");
    overlay.dataset.sciAssets = "ready";
  });

  function setProgressUi() {
    const pct = Math.round(progressValue * 100);
    if (bar) bar.style.width = `${pct}%`;
    if (track) track.setAttribute("aria-valuenow", String(pct));
  }

  function resize() {
    mobile = isMobileView();
    reduced = prefersReducedMotion();
    const rect = overlay.getBoundingClientRect();
    cssW = Math.max(1, Math.round(rect.width || innerWidth));
    cssH = Math.max(1, Math.round(rect.height || innerHeight));
    const dpr = Math.min(devicePixelRatio || 1, mobile ? 1.25 : 1.75);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  function drawImageCover(img, dx, dy, scale, alpha) {
    if (!img) return;
    const { dw, dh } = coverSize(img, cssW, cssH, scale);
    const x = (cssW - dw) / 2 + dx;
    const y = (cssH - dh) / 2 + dy;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x, y, dw, dh);
  }

  function drawBank(spec, time, partAmount) {
    const img = images[spec.key];
    if (!img) return;
    const drift = reduced ? 0 : Math.sin(time * 0.00016 + spec.depth * 9) * spec.drift;
    const bob = reduced ? 0 : Math.cos(time * 0.00013 + spec.depth * 5) * (spec.drift * 0.22);
    const portrait = mobile || cssH > cssW;
    const scale = spec.scale * (portrait ? 0.92 : 1);
    const { dw, dh } = coverSize(img, cssW, cssH, scale);
    let x = (cssW - dw) / 2;
    let y = (cssH - dh) / 2;
    if (portrait) {
      if (spec.side === "left") x = -dw * 0.6;
      if (spec.side === "right") x = cssW - dw * 0.54;
      if (spec.side === "center") y = cssH - dh * 0.46;
      if (spec.depth < 0.3) y -= cssH * 0.22;
      y += spec.oy * cssH * 0.16;
    } else {
      x += spec.ox * cssW;
      y += spec.oy * cssH;
    }
    const travelX = portrait ? 1.02 : 0.62;
    if (spec.side === "left") x -= partAmount * cssW * (travelX + spec.depth * 0.3);
    if (spec.side === "right") x += partAmount * cssW * (travelX + spec.depth * 0.3);
    if (spec.side === "center") y += partAmount * cssH * (portrait ? 0.78 : 0.72);
    const fade = spec.side === "center" ? 1 - partAmount * 0.18 : 1;
    ctx.globalAlpha = fade;
    ctx.drawImage(img, x + drift, y + bob, dw, dh);
  }

  function paintBloom() {
    const sunX = cssW * 0.78;
    const sunY = cssH * 0.16;
    const bloom = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, Math.max(cssW, cssH) * 0.42);
    bloom.addColorStop(0, "rgba(255, 244, 214, 0.22)");
    bloom.addColorStop(0.28, "rgba(255, 214, 164, 0.08)");
    bloom.addColorStop(1, "rgba(255, 214, 164, 0)");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1;
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.restore();
  }

  function drawScene(time, partAmount, coverAmount, skyVisible) {
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.globalAlpha = 1;
    if (skyVisible) {
      if (images.sky) drawImageCover(images.sky, 0, 0, 1.02, 1);
      else {
        const sky = ctx.createLinearGradient(0, 0, 0, cssH);
        sky.addColorStop(0, "#2a62b8");
        sky.addColorStop(0.42, "#6aa8ee");
        sky.addColorStop(0.78, "#f0c2a8");
        sky.addColorStop(1, "#e8a0b0");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      paintBloom();
    }
    const ordered = BANK_SPECS.slice().sort((a, b) => a.depth - b.depth);
    for (const spec of ordered) drawBank(spec, time, partAmount);
    if (coverAmount > 0.01 && images.cover) {
      drawImageCover(images.cover, 0, 0, 1.04, coverAmount);
    }
    ctx.globalAlpha = 1;
  }

  function beginParting() {
    phase = "parting";
    overlay.classList.remove("is-clearing");
    overlay.classList.add("is-revealing");
    overlay.style.background = "transparent";
    overlay.style.backgroundImage = "none";
    overlay.setAttribute("aria-busy", "false");
    revealStart = performance.now();
  }

  function draw(time) {
    if (torn) return;

    if (phase === "clearing") {
      const elapsed = time - revealStart;
      if (reduced) {
        const u = clamp(elapsed / FADE_MS, 0, 1);
        coverAlpha = u;
        overlay.style.opacity = "1";
        if (u >= 1) {
          phase = "revealing-fade";
          revealStart = time;
        }
      } else {
        const u = clamp(elapsed / CLEAR_MS, 0, 1);
        coverAlpha = easeInOut(u);
        if (u >= 1) {
          phase = "holding";
          revealStart = time;
          coverAlpha = 1;
        }
      }
    } else if (phase === "holding") {
      coverAlpha = 1;
      if (time - revealStart >= HOLD_MS) beginParting();
    } else if (phase === "parting") {
      const duration = mobile ? PART_MS_MOBILE : PART_MS;
      const u = clamp((time - revealStart) / duration, 0, 1);
      part = easeInOut(u);
      coverAlpha = 1 - easeInOut(clamp(u / 0.42, 0, 1));
      if (u >= 1) finishReveal();
    } else if (phase === "revealing-fade") {
      const u = clamp((time - revealStart) / FADE_MS, 0, 1);
      overlay.style.opacity = String(1 - u);
      coverAlpha = 1;
      if (u >= 1) finishReveal();
    }

    const skyVisible = phase === "loading" || phase === "clearing" || phase === "holding" || phase === "revealing-fade" || phase === "error";
    drawScene(time, part, coverAlpha, skyVisible);
  }

  function loop(time) {
    if (!running || torn) return;
    draw(time);
    raf = requestAnimationFrame(loop);
  }

  function finishReveal() {
    phase = "revealed";
    part = reduced ? 0 : 1;
    coverAlpha = 0;
    overlay.classList.remove("is-revealing", "is-clearing");
    overlay.classList.add("is-revealed");
    overlay.setAttribute("aria-busy", "false");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.background = "transparent";
    overlay.style.backgroundImage = "none";
    if (reduced) overlay.style.opacity = "0";
    const resolve = revealResolve;
    revealResolve = null;
    if (resolve) resolve();
  }

  function onKey(event) {
    if (torn || phase === "revealed") return;
    if (event.key === "Escape" || event.key === " " || event.key === "Enter" || event.code === "Space") {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function onPointer(event) {
    if (torn || phase === "revealed") return;
    event.preventDefault();
    event.stopPropagation();
  }

  function onVisibility() {
    if (document.hidden) {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else if (!torn) {
      running = true;
      raf = requestAnimationFrame(loop);
    }
  }

  function onMotionChange() {
    reduced = prefersReducedMotion();
  }

  resize();
  setProgressUi();
  raf = requestAnimationFrame(loop);

  addEventListener("resize", resize);
  addEventListener("keydown", onKey, true);
  overlay.addEventListener("pointerdown", onPointer);
  overlay.addEventListener("click", onPointer);
  document.addEventListener("visibilitychange", onVisibility);
  const motionMq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  motionMq?.addEventListener?.("change", onMotionChange);

  const api = {
    progress(fraction) {
      if (torn || phase === "error") return;
      const value = Number(fraction);
      if (Number.isFinite(value)) progressValue = Math.max(progressValue, clamp(value, 0, 1));
      setProgressUi();
    },
    reveal() {
      if (torn) return Promise.resolve();
      if (phase === "error") return Promise.resolve();
      if (revealPromise) return revealPromise;
      phase = "clearing";
      overlay.classList.add("is-ready", "is-clearing");
      overlay.setAttribute("aria-busy", "false");
      if (progressValue < 1) progressValue = 1;
      setProgressUi();
      revealStart = performance.now();
      revealPromise = new Promise((resolve) => {
        revealResolve = resolve;
      });
      return revealPromise;
    },
    error(message) {
      if (torn || phase === "clearing" || phase === "holding" || phase === "parting" || phase === "revealing-fade" || phase === "revealed") return;
      phase = "error";
      overlay.classList.add("is-error");
      overlay.setAttribute("aria-busy", "false");
      if (labelEl) {
        labelEl.textContent = typeof message === "string" && message ? message : "The town could not start.";
        labelEl.setAttribute("role", "alert");
      }
    },
    destroy() {
      if (torn) return;
      torn = true;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      removeEventListener("resize", resize);
      removeEventListener("keydown", onKey, true);
      overlay.removeEventListener("pointerdown", onPointer);
      overlay.removeEventListener("click", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      motionMq?.removeEventListener?.("change", onMotionChange);
      document.documentElement.classList.remove("sci-lock");
      document.body.classList.remove("sci-lock");
      overlay.classList.add("is-gone", "hidden");
      overlay.setAttribute("hidden", "");
      overlay.setAttribute("aria-hidden", "true");
      overlay.style.display = "none";
      if (revealResolve) {
        revealResolve();
        revealResolve = null;
      }
      instances.delete(host);
    },
  };

  overlay.dataset.sciAssets = assetsReady ? "ready" : "loading";
  instances.set(host, api);
  return api;
}
