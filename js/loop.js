/* One frame loop for the whole page. Canvases join while they are on
   screen and leave when they are not, or when the tab is hidden. */
const jobs = new Set();
let last = 0, raf = 0;

const frame = (now) => {
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  jobs.forEach((fn) => fn(dt));
};
const own = (now) => { raf = 0; frame(now); wake(); };
const wake = () => {
  if (window.gsap || raf || !jobs.size) return;
  raf = requestAnimationFrame(own);
};
if (window.gsap) window.gsap.ticker.add((t) => { if (jobs.size) frame(t * 1000); else last = 0; });

export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Run fn(dt) each frame while el is visible. */
export const whileVisible = (el, fn, onChange) => {
  let seen = false;
  const sync = () => {
    const on = seen && !document.hidden;
    if (on) { jobs.add(fn); wake(); } else jobs.delete(fn);
    if (onChange) onChange(on);
  };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }).observe(el);
  document.addEventListener("visibilitychange", sync);
};

/* Size a canvas to its box. Calls back with CSS pixels and the ratio. */
export const fit = (canvas, cb) => {
  const measure = (w, h) => {
    const r = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(w * r));
    canvas.height = Math.max(1, Math.round(h * r));
    cb(w, h, r);
  };
  new ResizeObserver(([e]) => { const b = e.contentRect; if (b.width && b.height) measure(b.width, b.height); }).observe(canvas);
};

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
