// All sound is synthesised: no files. One-shots and loops are rendered once in an
// OfflineAudioContext (off the main thread) and played back as cheap buffer voices.
//
// createAudio() -> {
//   unlock()                      called on the first tap or key by itself; safe to call again
//   play(name, {x, y, z, gain = 1, rate = 1, delay = 0})     positional when x is given
//   loop(name) -> {set({gain, rate, x, y, z, ...}), stop(fade)}
//     "car":     set({rpm, load 0..1, speed m/s, skid 0..1})  rpm in rev/min, or leave it out and the gearbox is simulated
//     "biplane", "jet": set({rpm 0..1.2, load 0..1, boost 0..1, speed})
//     "wind" "fire" "rotor" "drone" "tone" "skid": set({gain, rate})
//   music("off" | "calm" | "tense" | "triumph"), listener(camera), step(surface, speed, x, y, z)
//   update(dt, {night, rain, wind, indoors, shore, forest})  ambience bed; shore is measured from the map when omitted
//   setMedium("air" | "water" | "cave")     muffles and echoes the whole world; music and radio stay clear
//   mute(on?), muted, volume(v), prepare([names]), state() }
import { heightAt, surfaceAt, SEA_Y } from "./world-map.js";

const RATE = 32000, KEY = "swaraj-sound", clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// ---- building blocks -----------------------------------------------------
function noise(c, dur, brown = 0) {
  const b = c.createBuffer(1, Math.ceil(dur * c.sampleRate), c.sampleRate), d = b.getChannelData(0); let last = 0;
  for (let i = 0; i < d.length; i++) { const w = rnd() * 2 - 1; if (brown) { last = (last + brown * w) / (1 + brown); d[i] = last * (3.2 - brown * 2); } else d[i] = w; }
  const s = c.createBufferSource(); s.buffer = b; return s;
}
const osc = (c, type, f) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; return o; };
const filt = (c, type, f, q = 0.7, g = 0) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.gain.value = g; return n; };
const amp = (c, points) => { const g = c.createGain(); shape(g.gain, points); return g; };
/** points: [t, v, t, v, ...]; exponential between non-zero values. */
function shape(param, p) { param.setValueAtTime(Math.max(p[1], 1e-4), p[0]); for (let i = 2; i < p.length; i += 2) param.exponentialRampToValueAtTime(Math.max(p[i + 1], 1e-4), p[i]); return param; }
function drive(c, k) { const w = c.createWaveShaper(), n = 512, a = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; a[i] = Math.tanh(x * k) / Math.tanh(k); } w.curve = a; return w; }
function chain(...n) { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); return n[n.length - 1]; }
const go = (n, t = 0, stop) => { n.start(t); if (stop) n.stop(stop); return n; };

const step = (f, q, len, low = 0) => [0.24, (c, o) => {
  chain(go(noise(c, 0.24)), filt(c, "bandpass", f, q), amp(c, [0, 0.001, 0.006, 0.8, len, 0.001]), o);
  chain(go(noise(c, 0.24)), filt(c, "bandpass", f * 0.7, q), amp(c, [0, 0.0001, 0.07, 0.0001, 0.085, 0.4, 0.085 + len, 0.001]), o);
  if (low) { const b = osc(c, "sine", low); shape(b.frequency, [0, low * 1.6, 0.05, low]); chain(go(b), amp(c, [0, 0.7, 0.07, 0.001]), o); }
}];
const tone = (freqs, dur, type = "sine", gap = 0.07) => [dur, (c, o) => freqs.forEach((f, i) => { const t = i * gap; chain(go(osc(c, type, f), t), amp(c, [0, 0.0001, t + 0.0005, 0.0001, t + 0.012, 0.34, Math.min(dur, t + dur * 0.8), 0.0005]), o); })];

// Bubbles ring at a pitch set by their size and rise as they shrink.
const plops = (c, o, n, from, to, gain) => { for (let i = 0; i < n; i++) { const t = from + rnd() ** 1.4 * (to - from), f = 260 + rnd() * rnd() * 1500, d = 0.04 + 22 / f, s = osc(c, "sine", f); shape(s.frequency, [t, f, t + d, f * 1.7]); chain(go(s, t, t + d + 0.02), amp(c, [0, 0.0001, t + 0.001, 0.0001, t + 0.005, gain * (0.4 + rnd()), t + d, 0.0005]), o); } };
const CLEAR = new Set(["bubbles", "whale", "cave-drip", "crystal-chime"]);

const SHOTS = {
  boom: [3.6, (c, o) => {
    const d = drive(c, 2.6); d.connect(o);
    const f = filt(c, "lowpass", 2400, 0.4); shape(f.frequency, [0, 5200, 0.12, 900, 0.8, 260, 3.4, 70]);
    chain(go(noise(c, 3.6, 0.35)), f, amp(c, [0, 0.02, 0.006, 1.5, 0.22, 0.75, 1.1, 0.2, 3.5, 0.001]), d);
    const s = osc(c, "sine", 60); shape(s.frequency, [0, 120, 0.09, 52, 0.9, 27]); chain(go(s), amp(c, [0, 0.9, 0.3, 0.7, 1.4, 0.001]), d);
    chain(go(noise(c, 0.09)), filt(c, "highpass", 1400), amp(c, [0, 0.8, 0.07, 0.001]), d);
    for (let i = 0; i < 22; i++) { const t = 0.25 + rnd() * rnd() * 2.4; chain(go(noise(c, 0.05), t), filt(c, "bandpass", 500 + rnd() * 2600, 2), amp(c, [t, 0.12 * rnd() + 0.02, t + 0.045, 0.001]), o); }
  }],
  thunder: [5.5, (c, o) => { for (let i = 0; i < 7; i++) { const t = i ? rnd() * 2.6 : 0, f = filt(c, "lowpass", 300); shape(f.frequency, [t, i ? 260 : 1800, t + 0.4, 160, 5.4, 60]); chain(go(noise(c, 5.4 - t, 0.12), t), f, amp(c, [0, 0.0001, t + 0.001, 0.0001, t + 0.04 + rnd() * 0.2, 0.8 * (i ? 0.6 : 1), 5.3, 0.001]), o); } }],
  cannon: [0.3, (c, o) => { const d = drive(c, 3); d.connect(o); chain(go(noise(c, 0.3)), filt(c, "bandpass", 1150, 0.6), amp(c, [0, 1, 0.03, 0.35, 0.22, 0.001]), d); const s = osc(c, "triangle", 90); shape(s.frequency, [0, 260, 0.05, 62]); chain(go(s), amp(c, [0, 1, 0.1, 0.001]), d); }],
  rifle: [0.45, (c, o) => { const d = drive(c, 3.4); d.connect(o); chain(go(noise(c, 0.45)), filt(c, "highpass", 700), filt(c, "peaking", 2400, 1, 8), amp(c, [0, 1, 0.018, 0.4, 0.09, 0.07, 0.42, 0.001]), d); const s = osc(c, "sine", 120); shape(s.frequency, [0, 380, 0.04, 80]); chain(go(s), amp(c, [0, 0.9, 0.07, 0.001]), d); }],
  bolt: [0.4, (c, o) => { const s = osc(c, "sawtooth", 700), f = filt(c, "bandpass", 900, 1.4); shape(s.frequency, [0, 980, 0.3, 170]); shape(f.frequency, [0, 2200, 0.32, 380]); chain(go(s), f, amp(c, [0, 0.001, 0.008, 0.7, 0.36, 0.001]), o); chain(go(noise(c, 0.12)), filt(c, "highpass", 2500), amp(c, [0, 0.25, 0.1, 0.001]), o); }],
  missile: [2.2, (c, o) => { const f = filt(c, "bandpass", 700, 0.6); shape(f.frequency, [0, 350, 0.15, 1900, 0.8, 900, 2.1, 300]); chain(go(noise(c, 2.2, 0.5)), f, drive(c, 2.4), amp(c, [0, 0.02, 0.06, 1, 0.5, 0.6, 2.1, 0.001]), o); chain(go(noise(c, 0.1)), filt(c, "lowpass", 500), amp(c, [0, 1, 0.09, 0.001]), o); }],
  whistle: [2.4, (c, o) => { const s = osc(c, "sine", 1300); shape(s.frequency, [0, 1650, 2.3, 480]); chain(go(s), amp(c, [0, 0.001, 0.4, 0.18, 2.2, 0.3, 2.35, 0.001]), o); chain(go(noise(c, 2.4)), filt(c, "bandpass", 1100, 3), amp(c, [0, 0.001, 1.2, 0.12, 2.3, 0.001]), o); }],
  "swim-stroke": [1, (c, o) => { const f = filt(c, "bandpass", 700, 0.7); shape(f.frequency, [0, 480, 0.25, 1500, 0.9, 520]); chain(go(noise(c, 1)), f, amp(c, [0, 0.001, 0.16, 0.42, 0.34, 0.2, 0.95, 0.001]), o); plops(c, o, 6, 0.25, 0.85, 0.09); }],
  dive: [2.2, (c, o) => { const f = filt(c, "lowpass", 3000, 0.6); shape(f.frequency, [0, 4200, 0.18, 2600, 0.5, 420, 2.1, 160]); chain(go(noise(c, 2.2)), f, amp(c, [0, 0.01, 0.03, 0.85, 0.3, 0.5, 2.1, 0.001]), o); const s = osc(c, "sine", 80); shape(s.frequency, [0, 170, 0.25, 48]); chain(go(s), amp(c, [0, 0.8, 0.4, 0.001]), o); plops(c, o, 26, 0.35, 2, 0.13); }],
  "surface-gasp": [1.5, (c, o) => { const f = filt(c, "bandpass", 1500, 1.6), g = filt(c, "bandpass", 2700, 2.4); shape(f.frequency, [0, 1050, 0.12, 1500, 0.7, 1900]); const n = go(noise(c, 0.9), 0.12), e = amp(c, [0, 0.0001, 0.13, 0.001, 0.3, 0.5, 0.62, 0.34, 0.8, 0.001]); n.connect(f); n.connect(g); f.connect(e); g.connect(e); e.connect(o); chain(go(noise(c, 0.5)), filt(c, "highpass", 1200), amp(c, [0, 0.4, 0.45, 0.001]), o); plops(c, o, 7, 0.3, 1.4, 0.05); }],
  bubbles: [1.6, (c, o) => plops(c, o, 24, 0, 1.45, 0.2)],
  whale: [6.5, (c, o) => {
    for (const [k, g] of [[1, 0.42], [2, 0.16], [3.01, 0.07]]) { const s = osc(c, "sine", 200 * k), v = osc(c, "sine", 4.6), d = amp(c, [0, 1, 6.4, 7 * k]); v.connect(d).connect(s.frequency); go(v); shape(s.frequency, [0, 150 * k, 1.1, 262 * k, 2.6, 214 * k, 3.3, 330 * k, 4.4, 186 * k, 6.3, 118 * k]); chain(go(s), amp(c, [0, 0.001, 0.7, g, 2.5, g * 0.6, 3.3, g, 4.6, g * 0.7, 6.3, 0.001]), o); }
    chain(go(noise(c, 6.4, 0.3)), filt(c, "bandpass", 240, 2), amp(c, [0, 0.001, 1.5, 0.05, 6.2, 0.001]), o);
  }],
  "cave-drip": [0.5, (c, o) => { const s = osc(c, "sine", 1100); shape(s.frequency, [0, 900, 0.035, 2300]); chain(go(s), amp(c, [0, 0.001, 0.003, 0.5, 0.05, 0.001]), o); const t = osc(c, "sine", 640); shape(t.frequency, [0, 640, 0.12, 610, 0.18, 980]); chain(go(t, 0.09), amp(c, [0, 0.0001, 0.09, 0.0001, 0.1, 0.22, 0.2, 0.001]), o); }],
  "crystal-chime": [3.4, (c, o) => { for (const [f, g, t] of [[1046.5, 0.3, 3.2], [1052, 0.16, 2.8], [2217, 0.2, 2.2], [3520, 0.12, 1.5], [5274, 0.07, 0.8]]) chain(go(osc(c, "sine", f)), amp(c, [0, 0.0001, 0.006, g, t, 0.0005]), o); }],
  splash: [2, (c, o) => { const f = filt(c, "bandpass", 1600, 0.5); shape(f.frequency, [0, 700, 0.12, 2600, 1.8, 900]); chain(go(noise(c, 2)), f, amp(c, [0, 0.01, 0.05, 0.9, 0.4, 0.4, 1.9, 0.001]), o); const s = osc(c, "sine", 90); shape(s.frequency, [0, 150, 0.2, 45]); chain(go(s), amp(c, [0, 0.8, 0.25, 0.001]), o); }],
  clang: [0.5, (c, o) => { for (const [f, g, t] of [[1840, 0.4, 0.3], [2790, 0.3, 0.2], [4310, 0.2, 0.12], [930, 0.3, 0.16]]) chain(go(osc(c, "sine", f * (0.98 + rnd() * 0.04))), amp(c, [0, g, t, 0.001]), o); chain(go(noise(c, 0.05)), filt(c, "highpass", 3000), amp(c, [0, 0.5, 0.03, 0.001]), o); }],
  crunch: [1.1, (c, o) => { const d = drive(c, 4); d.connect(o); for (let i = 0; i < 8; i++) { const t = rnd() * 0.3; chain(go(noise(c, 0.3), t), filt(c, "bandpass", 250 + rnd() * 1800, 3), amp(c, [0, 0.0001, t + 0.001, 0.0001, t + 0.004, 0.5, t + 0.1 + rnd() * 0.5, 0.001]), d); } chain(go(osc(c, "sine", 58)), amp(c, [0, 1, 0.3, 0.001]), d); }],
  thud: [0.35, (c, o) => { const s = osc(c, "sine", 80); shape(s.frequency, [0, 150, 0.1, 46]); chain(go(s), amp(c, [0, 1, 0.3, 0.001]), o); chain(go(noise(c, 0.1)), filt(c, "lowpass", 900), amp(c, [0, 0.5, 0.08, 0.001]), o); }],
  bell: [3.2, (c, o) => { for (const [r, g, t] of [[0.5, 0.35, 3.1], [1, 0.5, 2.6], [1.19, 0.3, 2], [1.5, 0.24, 1.6], [2, 0.3, 1.3], [2.74, 0.16, 0.8], [3.76, 0.1, 0.5]]) chain(go(osc(c, "sine", 587 * r)), amp(c, [0, 0.001, 0.004, g, t, 0.001]), o); chain(go(noise(c, 0.03)), filt(c, "bandpass", 3200, 1), amp(c, [0, 0.4, 0.025, 0.001]), o); }],
  dash: [0.45, (c, o) => { const f = filt(c, "bandpass", 1500, 1.2); shape(f.frequency, [0, 400, 0.1, 4200, 0.4, 700]); chain(go(noise(c, 0.45)), f, amp(c, [0, 0.01, 0.07, 0.8, 0.42, 0.001]), o); }],
  lance: [0.9, (c, o) => { const s = osc(c, "sawtooth", 140), f = filt(c, "lowpass", 3000, 4); shape(s.frequency, [0, 1900, 0.08, 220, 0.8, 70]); shape(f.frequency, [0, 7000, 0.7, 240]); chain(go(s), f, amp(c, [0, 0.8, 0.12, 0.4, 0.85, 0.001]), o); chain(go(noise(c, 0.5)), filt(c, "highpass", 2200), amp(c, [0, 0.6, 0.3, 0.001]), o); }],
  power: [1.6, (c, o) => { [146.8, 220, 293.7, 440].forEach((f, i) => { const s = osc(c, "triangle", f); shape(s.frequency, [0, f * 0.5, 0.5, f]); chain(go(s), amp(c, [0, 0.001, 0.4, 0.22, 1.5, 0.001]), o); if (i > 1) chain(go(osc(c, "sine", f * 2.005)), amp(c, [0, 0.001, 0.5, 0.1, 1.5, 0.001]), o); }); }],
  zap: [0.3, (c, o) => { const s = osc(c, "square", 1200); shape(s.frequency, [0, 2600, 0.2, 260]); chain(go(s), filt(c, "bandpass", 1500, 1.5), amp(c, [0, 0.5, 0.26, 0.001]), o); }],
  fanfare: [2.8, (c, o) => { const f = filt(c, "lowpass", 2200); f.connect(o); [[293.7, 0], [370, 0.16], [440, 0.32], [587.3, 0.5]].forEach(([n, t]) => { for (const d of [-0.6, 0.6]) chain(go(osc(c, "sawtooth", n + d), t), amp(c, [0, 0.0001, t + 0.001, 0.0001, t + 0.05, 0.14, t + 0.4, 0.1, Math.min(2.7, t + 2.1), 0.001]), f); }); }],
  shutter: [0.22, (c, o) => { for (const t of [0, 0.1]) chain(go(noise(c, 0.05), t), filt(c, "bandpass", 2600, 2), amp(c, [0, 0.0001, t + 0.001, 0.7, t + 0.04, 0.001]), o); }],
  tick: tone([1250], 0.09), confirm: tone([660, 990], 0.32), deny: tone([220, 185], 0.3, "triangle"), ring: tone([880, 1320, 1760], 0.75, "sine", 0.05), award: tone([587, 740, 880], 0.6, "triangle", 0.08),
  lock: tone([1480], 0.1, "square"), locked: tone([1480, 1480, 1480], 0.34, "square", 0.09), warn: tone([720, 540], 0.36, "square", 0.17), radio: [0.16, (c, o) => { chain(go(noise(c, 0.16)), filt(c, "bandpass", 1900, 1.4), amp(c, [0, 0.4, 0.05, 0.14, 0.15, 0.001]), o); }],
  "step-sand": step(900, 0.6, 0.1), "step-grass": step(1900, 0.8, 0.08), "step-stone": step(1500, 1.2, 0.04, 110), "step-wood": step(520, 1.6, 0.06, 150), "step-snow": step(2600, 1, 0.11), "step-water": step(1100, 0.5, 0.17), "step-dirt": step(1100, 0.8, 0.07, 80),
};
const SURFACE = { sand: "sand", grass: "grass", cobble: "stone", asphalt: "stone", rock: "stone", wood: "wood", snow: "snow", water: "water", dirt: "dirt", ash: "dirt" };

// Loops: rendered long, then the tail is folded over the head for a seamless join.
const LOOPS = {
  deep: [7, (c, o) => { chain(go(noise(c, 8.2, 0.05)), filt(c, "lowpass", 170, 0.8), amp(c, [0, 1.3, 8.2, 1.3]), o); const f = filt(c, "bandpass", 420, 5); shape(f.frequency, [0, 360, 2, 520, 4, 330, 6, 470, 8.2, 360]); chain(go(noise(c, 8.2)), f, amp(c, [0, 0.07, 8.2, 0.07]), o); }],
  cave: [7, (c, o) => { const f = filt(c, "bandpass", 210, 3.5); shape(f.frequency, [0, 190, 3, 250, 5.5, 175, 8.2, 190]); chain(go(noise(c, 8.2, 0.08)), f, amp(c, [0, 1.1, 8.2, 1.1]), o); chain(go(noise(c, 8.2, 0.03)), filt(c, "lowpass", 90), amp(c, [0, 0.7, 8.2, 0.7]), o); }],
  wind: [6, (c, o) => { const f = filt(c, "bandpass", 420, 0.5), l = osc(c, "sine", 0.21), g = c.createGain(); g.gain.value = 170; chain(go(l), g, f.frequency); chain(go(noise(c, 8, 0.3)), f, amp(c, [0, 0.9]), o); }],
  surf: [12, (c, o) => { for (const [t0, len, g] of [[0, 6, 1], [4.3, 5.5, 0.7], [8.4, 5.4, 0.9]]) { const f = filt(c, "lowpass", 900); shape(f.frequency, [t0, 260, t0 + len * 0.35, 2400, t0 + len, 420]); chain(go(noise(c, len, 0.6), t0), f, amp(c, [0, 0.0001, t0 + 0.001, 0.02, t0 + len * 0.34, 0.7 * g, t0 + len * 0.98, 0.012]), o); } chain(go(noise(c, 14, 0.08)), filt(c, "lowpass", 240), amp(c, [0, 0.5]), o); }],
  birds: [14, (c, o) => { for (let i = 0; i < 17; i++) { const t0 = rnd() * 12.5, base = 2200 + rnd() * 2600, n = 2 + Math.floor(rnd() * 5), loud = 0.03 + rnd() * 0.12; for (let k = 0; k < n; k++) { const t = t0 + k * (0.09 + rnd() * 0.05), s = osc(c, "sine", base); shape(s.frequency, [t, base * (0.9 + rnd() * 0.3), t + 0.035, base * (1.1 + rnd() * 0.25), t + 0.07, base * 0.92]); chain(go(s, t, t + 0.09), amp(c, [0, 0.0001, t + 0.0005, 0.0001, t + 0.015, loud, t + 0.075, 0.0002]), o); } } }],
  insects: [5, (c, o) => { for (const [f, r, g] of [[4300, 27, 0.05], [5100, 19, 0.035], [3650, 33, 0.03]]) { const a = c.createGain(), l = osc(c, "square", r), m = c.createGain(); a.gain.value = g; m.gain.value = g; chain(go(l), m, a.gain); chain(go(osc(c, "sine", f)), a, o); } }],
  rain: [5, (c, o) => { chain(go(noise(c, 7)), filt(c, "highpass", 1800), filt(c, "lowpass", 7500), amp(c, [0, 0.16]), o); chain(go(noise(c, 7, 0.3)), filt(c, "bandpass", 480, 0.6), amp(c, [0, 0.4]), o); for (let i = 0; i < 150; i++) { const t = rnd() * 6.8; chain(go(noise(c, 0.02), t), filt(c, "bandpass", 1800 + rnd() * 4000, 4), amp(c, [t, 0.12 + rnd() * 0.2, t + 0.016, 0.001]), o); } }],
  fire: [4, (c, o) => { chain(go(noise(c, 6, 0.12)), filt(c, "lowpass", 520), amp(c, [0, 0.8]), o); for (let i = 0; i < 90; i++) { const t = rnd() * 5.8; chain(go(noise(c, 0.02), t), filt(c, "highpass", 1300), amp(c, [t, rnd() * 0.5, t + 0.012, 0.001]), o); } }],
  jet: [3, (c, o) => { chain(go(noise(c, 5, 0.4)), filt(c, "bandpass", 520, 0.4), amp(c, [0, 0.7]), o); chain(go(noise(c, 5)), filt(c, "bandpass", 3100, 5), amp(c, [0, 0.14]), o); for (const f of [2380, 2410, 3570]) chain(go(osc(c, "sine", f)), amp(c, [0, 0.03]), o); }],
  burner: [3, (c, o) => { const a = c.createGain(), l = osc(c, "sine", 23); a.gain.value = 0.8; const m = c.createGain(); m.gain.value = 0.3; chain(go(l), m, a.gain); chain(go(noise(c, 5, 0.1)), filt(c, "lowpass", 380), drive(c, 3.5), a, o); }],
  rotor: [2, (c, o) => { for (let i = 0; i < 40; i++) { const t = i * 0.1; chain(go(noise(c, 0.08, 0.3), t), filt(c, "lowpass", 340), amp(c, [t, 0.9, t + 0.075, 0.001]), o); } chain(go(noise(c, 4)), filt(c, "bandpass", 1500, 2), amp(c, [0, 0.08]), o); }],
  drone: [2, (c, o) => { const f = filt(c, "lowpass", 1700); f.connect(o); for (const n of [187, 191, 233.5, 238]) chain(go(osc(c, "sawtooth", n)), amp(c, [0, 0.12]), f); }],
  tone: [0.5, (c, o) => { chain(go(osc(c, "square", 1480)), amp(c, [0, 0.12]), o); }],
  skid: [2, (c, o) => { const f = filt(c, "bandpass", 920, 5), l = osc(c, "sine", 9), g = c.createGain(); g.gain.value = 60; chain(go(l), g, f.frequency); chain(go(noise(c, 4)), f, drive(c, 3), amp(c, [0, 0.5]), o); chain(go(noise(c, 4)), filt(c, "bandpass", 1850, 7), amp(c, [0, 0.6]), o); }],
  tyres: [3, (c, o) => { chain(go(noise(c, 5, 0.25)), filt(c, "bandpass", 260, 0.5), amp(c, [0, 0.9]), o); }],
};
// Piston engines: every firing pulse of a few engine cycles, wrapped so the loop is exact.
const ENGINES = {
  //         cylinders, revs per minute, body Hz, bark Hz, unevenness, noise, decay
  "prop-low": [9, 1100, 92, 240, 0.16, 0.25, 26], "prop-high": [9, 1900, 118, 420, 0.12, 0.5, 34],
  "car-low": [6, 2000, 82, 210, 0.05, 0.1, 34], "car-high": [6, 5200, 128, 560, 0.03, 0.42, 58],
};
function engine(ctx, [cyl, rpm, body, bark, uneven, hiss, decay]) {
  const cycles = Math.max(8, Math.ceil(rpm / 150)), n = Math.round(cycles * 120 / rpm * RATE), b = ctx.createBuffer(1, n, RATE), d = b.getChannelData(0), gain = Array.from({ length: cyl }, () => 1 - uneven + rnd() * uneven * 2), shift = Array.from({ length: cyl }, () => (rnd() - 0.5) * uneven * 0.5);
  for (let k = 0; k < cycles * cyl; k++) {
    const at = Math.round((k + shift[k % cyl]) / cyl / cycles * n), g = gain[k % cyl] * (0.94 + rnd() * 0.12), len = Math.min(n, Math.round(RATE * 5 / decay)); let low = 0;
    for (let i = 0; i < len; i++) { const t = i / RATE, e = Math.exp(-t * decay) * Math.min(1, t * 900); low += (rnd() * 2 - 1 - low) * 0.32; d[(at + i + n) % n] += g * e * (Math.sin(6.2832 * body * t) + 0.55 * Math.sin(6.2832 * bark * t + 0.6) * Math.exp(-t * decay * 1.4) + low * hiss * 2.2); }
  }
  let peak = 0; for (const v of d) peak = Math.max(peak, Math.abs(v)); for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] / peak * 1.8) * 0.8;
  return b;
}

// ---- music: three layers with the same tempo and length, crossfaded -------
const BEAT = 60 / 84, SONG = BEAT * 32, midi = n => 440 * 2 ** ((n - 69) / 12);
const MUSIC = {
  calm(c, o) {
    const chords = [[50, 57, 62, 66, 69], [47, 54, 62, 66, 69], [43, 55, 59, 62, 69], [45, 52, 61, 64, 69]], f = filt(c, "lowpass", 1100); f.connect(o);
    chords.forEach((ch, i) => { const t = i * 8 * BEAT; ch.forEach(n => { for (const d of [-3, 3]) { const s = osc(c, "triangle", midi(n)); s.detune.value = d; chain(go(s, t, t + 8.6 * BEAT), amp(c, [0, 0.0001, t + 0.001, 0.0002, t + 1.6, 0.05, t + 7 * BEAT, 0.04, t + 8.5 * BEAT, 0.0002]), f); } }); });
    [[0, 78], [1.5, 76], [2, 74], [4, 69], [6, 74], [8, 73], [9.5, 74], [10, 69], [14, 66], [16, 67], [17.5, 69], [18, 74], [20, 71], [22, 69], [24, 69], [25.5, 71], [26, 73], [28, 76], [30, 73]].forEach(([b, n]) => pluck(c, o, b * BEAT, midi(n), 0.11));
  },
  tense(c, o) {
    const roots = [38, 34, 31, 33], f = filt(c, "lowpass", 700, 2); f.connect(o);
    for (let i = 0; i < 64; i++) { const t = i * BEAT / 2, r = roots[Math.floor(i / 16)] + (i % 8 === 6 ? 12 : i % 8 === 3 ? 7 : 0), s = osc(c, "sawtooth", midi(r)); chain(go(s, t, t + 0.34), amp(c, [0, 0.0001, t + 0.001, 0.0002, t + 0.02, 0.26, t + 0.3, 0.0005]), f); }
    for (let i = 0; i < 32; i++) { drum(c, o, i * BEAT, i % 4 === 0 ? 1 : i % 4 === 2 ? 0.7 : 0.3); if (i % 8 === 7) { drum(c, o, (i + 0.5) * BEAT, 0.6); drum(c, o, (i + 0.75) * BEAT, 0.75); } }
    [[62, 65, 69], [62, 65, 70], [58, 62, 67], [57, 61, 64]].forEach((ch, i) => ch.forEach(n => { const t = i * 8 * BEAT, s = osc(c, "sawtooth", midi(n)), q = filt(c, "lowpass", 900); shape(q.frequency, [t, 380, t + 7 * BEAT, 1700, t + 8 * BEAT, 500]); chain(go(s, t, t + 8.2 * BEAT), q, amp(c, [0, 0.0001, t + 0.001, 0.0002, t + 1, 0.035, t + 7 * BEAT, 0.05, t + 8.2 * BEAT, 0.0002]), o); }));
  },
  triumph(c, o) {
    const chords = [[50, 57, 62, 66], [49, 57, 61, 64], [47, 54, 62, 66], [43, 55, 59, 62]], f = filt(c, "lowpass", 1900); f.connect(o);
    chords.forEach((ch, i) => ch.forEach(n => { for (const d of [-5, 5]) { const t = i * 8 * BEAT, s = osc(c, "sawtooth", midi(n)); s.detune.value = d; chain(go(s, t, t + 8.2 * BEAT), amp(c, [0, 0.0001, t + 0.001, 0.0002, t + 0.12, 0.045, t + 7.4 * BEAT, 0.035, t + 8.2 * BEAT, 0.0002]), f); } }));
    [[0, 69, 3], [3, 74, 1], [4, 78, 3], [7, 76, 1], [8, 76, 2], [10, 73, 2], [12, 69, 4], [16, 71, 3], [19, 74, 1], [20, 78, 3], [23, 81, 1], [24, 79, 2], [26, 78, 2], [28, 76, 4]].forEach(([b, n, l]) => { const t = b * BEAT, e = t + l * BEAT; for (const d of [-4, 4]) { const s = osc(c, "sawtooth", midi(n)), q = filt(c, "lowpass", 2600); s.detune.value = d; shape(q.frequency, [t, 700, t + 0.09, 2800, e, 1300]); chain(go(s, t, e + 0.05), q, amp(c, [0, 0.0001, t + 0.001, 0.0002, t + 0.05, 0.085, e - 0.05, 0.06, e + 0.04, 0.0002]), o); } });
    for (let i = 0; i < 32; i++) { drum(c, o, i * BEAT, i % 4 === 0 ? 0.9 : 0.35); if (i % 2) chain(go(noise(c, 0.2), i * BEAT), filt(c, "bandpass", 1800, 0.7), amp(c, [0, 0.0001, i * BEAT + 0.001, 0.14, i * BEAT + 0.16, 0.0005]), o); }
  },
};
function pluck(c, o, t, f, g) { for (const [r, a, d] of [[1, 1, 1.9], [2, 0.4, 1.1], [3.01, 0.16, 0.5]]) chain(go(osc(c, "sine", f * r), t, t + d + 0.1), amp(c, [0, 0.0001, t + 0.0005, 0.0002, t + 0.008, g * a, t + d, 0.0003]), o); }
function drum(c, o, t, g) { const s = osc(c, "sine", 70); shape(s.frequency, [t, 150, t + 0.09, 58]); chain(go(s, t, t + 0.6), amp(c, [0, 0.0001, t + 0.001, 0.55 * g, t + 0.5, 0.0005]), o); chain(go(noise(c, 0.1), t), filt(c, "lowpass", 700), amp(c, [0, 0.0001, t + 0.001, 0.35 * g, t + 0.08, 0.0005]), o); }

async function render(dur, build, rate = RATE) {
  const c = new OfflineAudioContext(1, Math.ceil(dur * rate), rate); build(c, c.destination); return c.startRendering();
}
/** Fold everything past `len` seconds back over the start with an equal-power fade. */
function seamless(ctx, b, len) {
  const r = b.sampleRate, n = Math.round(len * r), src = b.getChannelData(0), out = ctx.createBuffer(1, n, r), d = out.getChannelData(0), f = src.length - n;
  for (let i = 0; i < n; i++) { if (i < f) { const k = i / f; d[i] = src[i] * Math.sin(k * 1.5708) + src[n + i] * Math.cos(k * 1.5708); } else d[i] = src[i]; }
  return out;
}

export function createAudio({ maxVoices = 26 } = {}) {
  let ctx = null, master, sfx, bed, musicBus, clear, veil, echo = null, room = null, medium = "air", chatter = 2, muted = false, level = 1, voices = 0, musicWant = "off", musicOn = false, bedT = 0, shore = 200, stepT = 0;
  try { muted = localStorage.getItem(KEY) === "off"; } catch { /* private mode */ }
  const cache = new Map(), ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 }, last = new Map(), layers = {}, beds = {}, loops = new Set();

  function unlock() {
    if (!ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
      ctx = new AC({ latencyHint: "interactive" });
      const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 7; limit.attack.value = 0.004; limit.release.value = 0.22;
      master = ctx.createGain(); master.gain.value = muted ? 0 : level; limit.connect(master); master.connect(ctx.destination);
      const bus = g => { const n = ctx.createGain(); n.gain.value = g; n.connect(limit); return n; };
      musicBus = bus(0.42); clear = bus(0.8);
      // Everything in the world passes one filter, so a change of medium costs two ramps.
      veil = ctx.createBiquadFilter(); veil.type = "lowpass"; veil.Q.value = 0.5; veil.frequency.value = 20000; veil.connect(limit);
      sfx = ctx.createGain(); sfx.gain.value = 0.8; bed = ctx.createGain(); bed.gain.value = 0.5; sfx.connect(veil); bed.connect(veil); applyMedium(0.01);
      for (const n of ["tick", "confirm", "step-stone", "step-grass"]) bake(n);
      for (const l of loops) l.begin();
      if (musicWant !== "off") api.music(musicWant);
    }
    if (ctx.state === "suspended" && !document.hidden) ctx.resume().catch(() => {});
  }
  /** Water swallows the highs; a cave answers with its own echo, rendered the first time it is needed. */
  function applyMedium(fade = 0.35) {
    if (!ctx) return; const t = ctx.currentTime, wet = medium === "water", cave = medium === "cave";
    veil.frequency.cancelScheduledValues(t); veil.frequency.setTargetAtTime(wet ? 520 : cave ? 7500 : 20000, t, wet ? fade * 0.35 : fade);
    sfx.gain.setTargetAtTime(wet ? 1.05 : 0.8, t, fade);
    if (cave && !echo) {
      echo = ctx.createConvolver(); room = ctx.createGain(); room.gain.value = 0;
      render(2.6, (c, o) => { const f = filt(c, "lowpass", 5200, 0.3); shape(f.frequency, [0, 6000, 0.4, 2600, 2.5, 700]); chain(go(noise(c, 2.6)), f, amp(c, [0, 0.0001, 0.012, 0.9, 0.35, 0.3, 2.5, 0.0005]), o); }, ctx.sampleRate).then(b => { echo.buffer = b; }).catch(() => {});
      sfx.connect(echo); clear.connect(echo); echo.connect(room); room.connect(master);
    }
    room?.gain.setTargetAtTime(cave ? 0.34 : 0, t, fade);
  }
  function bake(name) {
    if (cache.has(name)) return cache.get(name);
    let job;
    if (SHOTS[name]) job = render(...SHOTS[name]);
    else if (LOOPS[name]) { const [len, build] = LOOPS[name], tail = name === "tone" ? 0 : name === "rotor" ? 0.0 : 1.2; job = render(len + tail, build).then(b => tail ? seamless(ctx, b, len) : b); }
    else if (ENGINES[name]) job = Promise.resolve(engine(ctx, ENGINES[name]));
    else if (MUSIC[name]) job = render(SONG + 1.4, MUSIC[name], 24000).then(b => { const n = Math.round(SONG * 24000), s = b.getChannelData(0), o = ctx.createBuffer(1, n, 24000), d = o.getChannelData(0); for (let i = 0; i < n; i++) d[i] = s[i] + (s[n + i] || 0); return o; });
    else return null;
    const slot = { buffer: null, job: job.then(b => { slot.buffer = b; return b; }).catch(() => null) };
    cache.set(name, slot); return slot;
  }
  /** Loudness, muffling, pan and delay for a point in the world. */
  function place(x, y, z, reach = 26) {
    const dx = x - ear.x, dy = y - ear.y, dz = z - ear.z, d = Math.hypot(dx, dy, dz);
    return { d, gain: reach / (reach + d) * Math.max(0, 1 - d / 1500), pan: clamp((dx * ear.rx + dz * ear.rz) / (d + 4), -1, 1) * 0.85, cut: 320 + 17000 * Math.exp(-d / 190) };
  }

  function makeLoop(name, { reach = 26, to = "sfx" } = {}) {
    const names = name === "biplane" ? ["prop-low", "prop-high", "wind"] : name === "jet" ? ["jet", "burner", "wind"] : name === "car" ? ["car-low", "car-high", "tyres", "skid", "wind"] : [name];
    const parts = names.map(n => ({ n, gain: 0, rate: 1 }));
    let out = null, pan = null, cut = null, dead = false, gear = 1, revs = 900, pendingGain = 1;
    const ramp = (param, v, k = 0.06) => { if (Math.abs((param._v ?? 1e9) - v) > 0.004 * Math.max(1, Math.abs(v))) { param._v = v; param.setTargetAtTime(v, ctx.currentTime, k); } };
    const apply = () => { if (!out) return; ramp(out.gain, pendingGain, 0.08); for (const p of parts) if (p.src) { ramp(p.g.gain, p.gain); ramp(p.src.playbackRate, clamp(p.rate, 0.1, 6), 0.05); } };
    const h = {
      name,
      async begin() {
        if (!ctx || out || dead) return;
        out = ctx.createGain(); out.gain.value = 0; cut = ctx.createBiquadFilter(); cut.type = "lowpass"; cut.frequency.value = 18000;
        pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null; chain(out, cut, ...(pan ? [pan] : []), to === "bed" ? bed : to === "clear" ? clear : sfx);
        for (const p of parts) { const b = await bake(p.n)?.job; if (!b || dead) continue; p.src = ctx.createBufferSource(); p.src.buffer = b; p.src.loop = true; p.g = ctx.createGain(); p.g.gain.value = 0; chain(p.src, p.g, out); p.src.start(0, rnd() * b.duration); }
        apply();
      },
      set(o) {
        if (dead) return h;
        if (o.gain !== undefined) pendingGain = o.gain;
        let doppler = 1;
        if (o.x !== undefined) { const p = place(o.x, o.y ?? ear.y, o.z, reach); if (h._d !== undefined && o.dt) doppler = clamp(1 - (p.d - h._d) / o.dt / 343 * 0.8, 0.7, 1.4); h._d = p.d; pendingGain = (o.gain ?? 1) * p.gain; if (out) { ramp(cut.frequency, p.cut); if (pan) ramp(pan.pan, p.pan); } }
        const [a, b, c, d, e] = parts;
        if (name === "biplane") {
          const r = o.rpm ?? 0.5, l = o.load ?? r, mix = clamp((r - 0.35) / 0.5, 0, 1), turn = 480 + r * 1750;
          a.rate = turn / 1100 * doppler; b.rate = turn / 1900 * doppler; a.gain = (1 - mix) * 0.75; b.gain = mix * (0.55 + 0.4 * l) + (o.boost || 0) * 0.12; c.gain = clamp((o.speed || 0) / 70, 0, 1) ** 2 * 0.8; c.rate = 0.8 + (o.speed || 0) / 90;
        } else if (name === "jet") { const r = o.rpm ?? 0.5; a.rate = (0.55 + r * 0.55) * doppler; a.gain = 0.25 + r * 0.5; b.gain = (o.boost || 0) * 0.95 + r * 0.16; b.rate = 0.8 + r * 0.3; c.gain = clamp((o.speed || 0) / 170, 0, 1) ** 2 * 0.8; c.rate = 0.9 + (o.speed || 0) / 170; }
        else if (name === "car") {
          const v = Math.abs(o.speed || 0), load = o.load ?? 0.5; let rpm = o.rpm;
          if (rpm === undefined) { // six ratios, changing up at 6400 and down at 2900
            const ratio = [0, 420, 250, 178, 135, 108, 90]; let want = v * ratio[gear];
            if (want > 6400 && gear < 6) want = v * ratio[++gear]; else if (want < 2900 && gear > 1) want = v * ratio[--gear];
            revs += (Math.max(900 + load * 500, want) - revs) * 0.18; rpm = revs;
          } else if (rpm <= 1.5) rpm = 900 + rpm * 6100;
          const mix = clamp((rpm - 1800) / 3000, 0, 1);
          a.rate = rpm / 2000 * doppler; b.rate = rpm / 5200 * doppler; a.gain = (1 - mix) * (0.4 + 0.3 * load); b.gain = mix * (0.3 + 0.5 * load);
          c.gain = clamp(v / 45, 0, 1) * 0.45; c.rate = 0.7 + v / 50; d.gain = clamp(o.skid || 0, 0, 1) * 0.42; d.rate = 0.86 + clamp(v / 60, 0, 0.4); e.gain = clamp(v / 75, 0, 1) ** 2 * 0.6;
        } else { a.gain = 1; a.rate = (o.rate ?? 1) * doppler; }
        if (o.pan !== undefined && pan) ramp(pan.pan, o.pan);
        apply(); return h;
      },
      get gear() { return gear; },
      stop(fade = 0.25) { if (dead) return; dead = true; loops.delete(h); if (!out) return; out.gain.setTargetAtTime(0, ctx.currentTime, fade / 3); setTimeout(() => { for (const p of parts) try { p.src?.stop(); } catch { /* never started */ } out.disconnect(); cut.disconnect(); pan?.disconnect(); }, fade * 1000 + 120); },
    };
    loops.add(h); h.begin(); return h;
  }

  const api = {
    unlock,
    play(name, { x, y = 0, z = 0, gain = 1, rate = 1, delay = 0, reach } = {}) {
      if (!ctx || muted || ctx.state !== "running" || !SHOTS[name]) return;
      const now = ctx.currentTime, p = x === undefined ? null : place(x, y, z, reach ?? (name === "boom" || name === "thunder" ? 95 : 24)), loud = gain * (p ? p.gain : 1);
      // Skip what nobody would hear, and thin out identical sounds in the same instant.
      if (loud < 0.012 || (voices >= maxVoices && loud < 0.35) || now - (last.get(name) ?? -1) < (name === "boom" ? 0.05 : 0.028)) return;
      last.set(name, now);
      const slot = bake(name); if (!slot.buffer) { if (now > 1) slot.job.then(b => b && delay < 0.3 && api.play(name, { x, y, z, gain, rate, delay: 0.31 })); return; }
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = slot.buffer; s.playbackRate.value = rate * (0.95 + Math.random() * 0.1); g.gain.value = loud; let tail = chain(s, g);
      if (p) { if (p.cut < 15000) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = p.cut; tail = chain(tail, f); } if (ctx.createStereoPanner) { const q = ctx.createStereoPanner(); q.pan.value = p.pan; tail = chain(tail, q); } }
      tail.connect(CLEAR.has(name) ? clear : sfx); voices++; s.onended = () => { voices--; tail.disconnect(); };
      s.start(now + delay + (p && p.d > 60 ? Math.min(1.4, p.d / 343) : 0));
    },
    loop: makeLoop,
    setMedium(name) { if (medium === name) return; medium = name; chatter = 0.6; if (ctx) { if (name !== "air") for (const n of name === "water" ? ["bubbles", "swim-stroke", "surface-gasp"] : ["cave-drip"]) bake(n); applyMedium(); } },
    get medium() { return medium; },
    prepare(names) { if (ctx) for (const n of names) bake(n); },
    /** Footstep for a surface name from the map; call it once per foot plant. */
    step(surface, speed = 2, x, y, z) { api.play(`step-${SURFACE[surface] || "stone"}`, { x, y, z, gain: 0.16 + Math.min(0.3, speed * 0.04), rate: 0.9 + Math.random() * 0.2 }); },
    music(name) {
      musicWant = name; if (!ctx) return;
      if (name !== "off" && !musicOn) {
        musicOn = true;
        // Layers start on one clock, so a change of mood never loses the beat.
        const t0 = ctx.currentTime + 0.1;
        for (const n of Object.keys(MUSIC)) { const g = layers[n] = ctx.createGain(); g.gain.value = 0; g.connect(musicBus); bake(n).job.then(b => { if (!b) return; const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(g); const t = Math.max(ctx.currentTime + 0.02, t0); s.start(t, (t - t0) % SONG); }); }
      }
      for (const n in layers) layers[n].gain.setTargetAtTime(n === name ? 1 : 0, ctx.currentTime, n === name ? 0.9 : 0.6);
    },
    listener(camera) { const e = camera.matrixWorld.elements; ear.x = e[12]; ear.y = e[13]; ear.z = e[14]; const l = Math.hypot(e[0], e[2]) || 1; ear.rx = e[0] / l; ear.rz = e[2] / l; },
    update(dt, { night = 0, rain = 0, wind = 0.4, indoors = false, forest = 0.6, ...o } = {}) {
      if (!ctx || (bedT += dt) < 0.2) return; bedT = 0;
      if (o.shore !== undefined) shore = o.shore;
      else { // nearest water in eight directions, one ring per tick
        stepT = (stepT + 1) % 5; const r = [10, 30, 70, 130, 220][stepT]; if (!stepT) shore = Math.min(400, shore + 60);
        for (let i = 0; i < 8; i++) if (heightAt(ear.x + Math.cos(i * 0.785) * r, ear.z + Math.sin(i * 0.785) * r) < SEA_Y) { shore = Math.min(shore, r); break; }
      }
      const high = clamp((ear.y - 40) / 160, 0, 1), hush = medium === "water" ? 0.12 : medium === "cave" ? 0.1 : indoors ? 0.18 : 1, set = (n, g, r = 1) => { if (g > 0.01) beds[n] ??= makeLoop(n, { to: "bed" }); beds[n]?.set({ gain: g * hush, rate: r }); };
      set("surf", 60 / (60 + Math.hypot(shore, Math.max(0, ear.y - 6))) * 0.9); set("wind", 0.12 + wind * 0.4 + high * 0.6, 0.85 + wind * 0.4);
      set("birds", clamp(1 - night * 1.6, 0, 1) * (1 - rain) * (1 - high) * forest * 0.8); set("insects", clamp(night * 1.5 - 0.4, 0, 1) * (1 - rain) * (1 - high) * 0.8); set("rain", rain * 1.1);
      const own = (n, on) => { if (on) beds[n] ??= makeLoop(n, { to: "clear" }); beds[n]?.set({ gain: on ? 0.55 : 0 }); }; own("deep", medium === "water"); own("cave", medium === "cave");
      if (medium !== "air" && (chatter -= 0.2) <= 0) { // stray bubbles, distant drips
        const a = Math.random() * 6.28, r = 3 + Math.random() * 9, drip = medium === "cave"; chatter = drip ? 0.7 + Math.random() * 2.6 : 2.5 + Math.random() * 5;
        api.play(drip ? "cave-drip" : "bubbles", { x: ear.x + Math.cos(a) * r, y: ear.y, z: ear.z + Math.sin(a) * r, gain: drip ? 0.4 : 0.22, rate: 0.75 + Math.random() * 0.6 });
      }
    },
    mute(on = !muted) { muted = !!on; try { localStorage.setItem(KEY, muted ? "off" : "on"); } catch { /* private mode */ } if (ctx) master.gain.setTargetAtTime(muted ? 0 : level, ctx.currentTime, 0.04); return muted; },
    get muted() { return muted; },
    volume(v) { level = clamp(v, 0, 1); if (ctx && !muted) master.gain.setTargetAtTime(level, ctx.currentTime, 0.05); },
    surfaceAt,
    state: () => ({ on: !!ctx, running: ctx?.state || "locked", muted, voices, loops: loops.size, medium, baked: cache.size, music: musicWant, shore, memoryMB: +([...cache.values()].reduce((n, s) => n + (s.buffer ? s.buffer.length * 4 : 0), 0) / 1048576).toFixed(1) }),
    async debug(name) { unlock(); return bake(name).job; },
  };
  const gestures = ["pointerdown", "keydown", "touchend"], first = () => { unlock(); if (ctx?.state === "running") gestures.forEach(g => removeEventListener(g, first, true)); };
  gestures.forEach(g => addEventListener(g, first, true));
  document.addEventListener("visibilitychange", () => { if (!ctx) return; if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {}); });
  return api;
}
