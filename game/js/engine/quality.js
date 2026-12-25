// Four presets, a hardware guess, and a frame-time governor.
export const PRESETS = {
  low: {
    pixelRatio: 1, minScale: 0.55, msaa: 0, taa: false, fxaa: true, ssao: 0, bloom: false, godRays: false,
    shadow: { cascades: 1, size: 1024, far: 60, every: 2 }, clouds: "layer", envSize: 64,
    viewDistance: 1100, terrainDetail: 0.55, triplanar: false, normalMaps: true, parallax: false, anisotropy: 2,
    grass: 0.22, grassDistance: 28, trees: 0.45, treeMesh: 45, impostor: 420, scatter: 0.35,
    water: { segments: 72, reflection: "sky", refraction: false, caustics: false }, particles: 0.4, crowd: 6, lights: 2,
  },
  medium: {
    pixelRatio: 1.25, minScale: 0.6, msaa: 0, taa: false, fxaa: true, ssao: 0, bloom: true, godRays: false,
    shadow: { cascades: 2, size: 1024, far: 120, every: 1 }, clouds: "layer", envSize: 128,
    viewDistance: 1700, terrainDetail: 0.8, triplanar: true, normalMaps: true, parallax: false, anisotropy: 4,
    grass: 0.5, grassDistance: 48, trees: 0.7, treeMesh: 75, impostor: 700, scatter: 0.65,
    water: { segments: 128, reflection: "sky", refraction: false, caustics: true }, particles: 0.7, crowd: 10, lights: 4,
  },
  high: {
    pixelRatio: 1.5, minScale: 0.62, msaa: 0, taa: true, fxaa: false, ssao: 8, bloom: true, godRays: true,
    shadow: { cascades: 3, size: 1536, far: 220, every: 1 }, clouds: "volume", envSize: 128,
    viewDistance: 2400, terrainDetail: 1, triplanar: true, normalMaps: true, parallax: true, anisotropy: 8,
    grass: 0.8, grassDistance: 75, trees: 1, treeMesh: 120, impostor: 1100, scatter: 1,
    water: { segments: 192, reflection: "ssr", refraction: true, caustics: true }, particles: 1, crowd: 14, lights: 6,
  },
  ultra: {
    pixelRatio: 2, minScale: 0.7, msaa: 0, taa: true, fxaa: false, ssao: 14, bloom: true, godRays: true,
    shadow: { cascades: 3, size: 2048, far: 320, every: 1 }, clouds: "volume", envSize: 256,
    viewDistance: 3200, terrainDetail: 1.35, triplanar: true, normalMaps: true, parallax: true, anisotropy: 16,
    grass: 1, grassDistance: 110, trees: 1.25, treeMesh: 180, impostor: 1800, scatter: 1.3,
    water: { segments: 256, reflection: "ssr", refraction: true, caustics: true }, particles: 1.4, crowd: 18, lights: 10,
  },
};
export const TIERS = Object.keys(PRESETS);

export function detect(gl) {
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  const touch = matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints > 0;
  const cores = navigator.hardwareConcurrency || 4, memory = navigator.deviceMemory || 4;
  let tier = "medium";
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) tier = "low";
  else if (touch) tier = /Apple (GPU|M\d)|Adreno \(TM\) (7[3-9]|8)\d|Mali-G7[1-9]\d|Immortalis|Xclipse 9/i.test(gpu) && cores >= 6 ? "medium" : "low";
  else if (/RTX\s?(40[6-9]|50|30[789])|RX\s?(7[7-9]|9\d|6[89])\d\d|Apple M\d+ (Max|Ultra|Pro)/i.test(gpu)) tier = "ultra";
  else if (/RTX|RX\s?[567]\d\d\d|GTX\s?1[06]|Arc.*[AB]\d{3}|Apple M\d/i.test(gpu)) tier = "high";
  else if (/Intel|UHD|Iris|Vega|Radeon\(TM\) Graphics/i.test(gpu)) tier = /Iris|Xe|Arc|7\d0M|8\d0M/i.test(gpu) ? "medium" : "low";
  if (memory <= 2) tier = "low";
  return { tier, gpu, touch, cores, memory };
}

const KEY = "swaraj-quality-v1";
export function createQuality(gl) {
  const hardware = detect(gl);
  const asked = new URLSearchParams(location.search).get("q");
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  const listeners = new Set();
  const q = {
    hardware, auto: true, tier: hardware.tier, settings: PRESETS[hardware.tier], scale: 1, target: hardware.touch ? 33.3 : 16.7,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(tier, persist = true) {
      if (tier === "auto") { q.auto = true; tier = hardware.tier; if (persist) try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
      else if (persist) { q.auto = false; try { localStorage.setItem(KEY, tier); } catch { /* private mode */ } }
      if (!PRESETS[tier] || tier === q.tier) return;
      q.tier = tier; q.settings = PRESETS[tier]; q.scale = 1; slow = fast = 0;
      listeners.forEach(fn => fn(q.settings, tier));
    },
    // Resolution reacts in under a second. A tier only drops when resolution has
    // hit its floor for several seconds, and never climbs back by itself, so the
    // picture cannot oscillate.
    sample(ms) {
      if (ms > 250 || document.hidden) return;
      ema += (ms - ema) * 0.06;
      if (++frames % 20) return;
      const floor = q.settings.minScale;
      if (ema > q.target * 1.12) { q.scale = Math.max(floor, q.scale - 0.06); fast = 0; }
      else if (ema < q.target * 1.03 && ++fast > 6) { q.scale = Math.min(1, q.scale + 0.03); fast = 4; }
      if (q.auto && q.scale <= floor && ema > q.target * 1.35) {
        if (++slow > 12) { const i = TIERS.indexOf(q.tier); slow = 0; if (i) q.set(TIERS[i - 1], false); }
      } else slow = 0;
    },
    get ema() { return ema; },
  };
  let ema = 16, frames = 0, slow = 0, fast = 0;
  if (PRESETS[asked]) { q.auto = false; q.tier = asked; q.settings = PRESETS[asked]; }
  else if (PRESETS[saved]) { q.auto = false; q.tier = saved; q.settings = PRESETS[saved]; }
  return q;
}
