// Physically based surface library. Every surface is one layer of two texture
// arrays, so a whole building (walls, roof, timber, glass, signs) is one
// material and one draw. Geometry picks its layer per vertex; loose meshes use
// pbr(name) and are box mapped at real-world scale.
import * as THREE from "three";
import { U, bindEnv } from "./env.js";

// span: metres one tile covers. depth: relief in metres. mean: linear average
// of the albedo; neutral layers are pale and take the caller's colour.
const LAYERS = [
  { name: "plaster", span: 3.1, depth: 0.006, rough: 0.92, vary: 0.12, mean: [0.633, 0.619, 0.587], neutral: true },
  { name: "plasterworn", span: 3.1, depth: 0.03, rough: 0.93, vary: 0.1, mean: [0.633, 0.619, 0.587], neutral: true },
  { name: "brick", span: 3, depth: 0.012, rough: 0.88, vary: 0.2, mean: [0.401, 0.2, 0.122] },
  { name: "oldbrick", span: 2, depth: 0.022, rough: 0.92, vary: 0.2, mean: [0.252, 0.15, 0.098] },
  { name: "ashlar", span: 2.8, depth: 0.018, rough: 0.86, vary: 0.2, mean: [0.424, 0.359, 0.26] },
  { name: "rubble", span: 2.7, depth: 0.04, rough: 0.92, vary: 0.2, mean: [0.276, 0.24, 0.182] },
  { name: "rooftile", span: 3.3, depth: 0.05, rough: 0.86, vary: 0.25, mean: [0.284, 0.153, 0.091] },
  { name: "slate", span: 3, depth: 0.022, rough: 0.62, vary: 0.4, mean: [0.13, 0.144, 0.163] },
  { name: "oak", span: 1.5, depth: 0.006, rough: 0.8, vary: 0.4, grain: 0.7, mean: [0.412, 0.354, 0.282], neutral: true },
  { name: "paint", span: 1.4, depth: 0.0025, rough: 0.5, vary: 0.3, mean: [0.645, 0.645, 0.642], neutral: true },
  { name: "boards", span: 1.6, depth: 0.003, rough: 0.52, vary: 0.5, mean: [0.235, 0.125, 0.055] },
  { name: "cobble", span: 3.4, depth: 0.05, rough: 0.8, vary: 0.3, mean: [0.252, 0.215, 0.159] },
  { name: "flagstone", span: 2.9, depth: 0.012, rough: 0.8, vary: 0.3, mean: [0.348, 0.325, 0.28] },
  { name: "limestone", span: 2.2, depth: 0.006, rough: 0.8, vary: 0.4, mean: [0.585, 0.543, 0.464], neutral: true },
  { name: "metal", span: 1.2, depth: 0.0012, rough: 0.46, vary: 0.4, mean: [0.557, 0.551, 0.546], neutral: true },
  { name: "canvas", span: 0.9, depth: 0.003, rough: 0.94, vary: 0.05, mean: [0.606, 0.606, 0.606], neutral: true },
];
/** Layer index by name. The ones after the photographic layers are shaded in code. */
export const L = Object.fromEntries(LAYERS.map((s, i) => [s.name, i]));
Object.assign(L, { glass: 16, lamp: 17, glow: 18, daylight: 19, water: 20, brass: 21, sign: 22, leaf: 23 });
const COUNT = LAYERS.length, SLOTS = 24;
const METAL = new Set([L.metal, L.brass]);
const ALIAS = {
  timber: "oak", wood: "oak", painted: "paint", floor: "boards", iron: "metal", steel: "metal", marble: "limestone",
  stone: "ashlar", tiles: "rooftile", awning: "canvas", cloth: "canvas", cobblestone: "cobble", flagstones: "flagstone",
};
const DEFAULT_TINT = { iron: 0x3b3d40, brass: 0xb8924a, marble: 0xe6e2da, timber: 0x7a6248, oak: 0x7a6248, awning: 0xb9ab90 };

// ---- Shared uniforms -----------------------------------------------------
function placeholder(rgba) {
  const t = new THREE.DataArrayTexture(new Uint8Array(rgba.length * COUNT * 1).map((_, i) => rgba[i % 4]), 1, 1, COUNT);
  t.needsUpdate = true;
  return t;
}
const blank = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
blank.needsUpdate = true;
export const SURFACE_UNIFORMS = {
  uSurfA: { value: placeholder([190, 186, 178, 255]) },
  uSurfD: { value: placeholder([128, 128, 220, 160]) },
  uSignMap: { value: blank },
  uLampMap: { value: blank },                               // direction xz, strength, building occlusion
  uLampRect: { value: new THREE.Vector4(0, 0, 0, 3.3) },    // min x, min z, 1 / size, lamp height
};

let ready = false, watched = false, loadedSize = 0, workers = null, anisotropy = 4;
const live = new Set();

function packed(data, n, srgb) {
  const t = new THREE.DataArrayTexture(data, n, n, COUNT);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  // The driver owns the pixels after upload; keep a stub for the context.
  t.onUpdate = () => { t.image.data = null; t.onUpdate = null; };
  return t;
}

async function decodeAll(n, onProgress) {
  const url = i => new URL(`../../assets/textures/surfaces/${LAYERS[i].name}${n === 512 ? "-s" : ""}.webp`, import.meta.url).href;
  const albedo = new Uint8Array(n * n * 4 * COUNT), detail = new Uint8Array(n * n * 4 * COUNT);
  let done = 0;
  const store = (i, r) => { albedo.set(r.albedo, i * n * n * 4); detail.set(r.detail, i * n * n * 4); onProgress?.(++done / COUNT); };
  const spec = i => { const { span, depth, rough, vary, grain } = LAYERS[i]; return { span, depth, rough, vary, grain }; };
  let useWorker = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
  if (useWorker) {
    try {
      workers = Array.from({ length: Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) }, () => new Worker(new URL("./surface-worker.js", import.meta.url), { type: "module" }));
      await new Promise((resolve, reject) => {
        let next = 0, left = COUNT;
        const feed = w => { if (next < COUNT) { const id = next++; w.postMessage({ id, url: url(id), n, spec: spec(id) }); } };
        workers.forEach(w => {
          w.onmessage = ({ data }) => { if (data.error) return reject(new Error(data.error)); store(data.id, data); if (--left) feed(w); else resolve(); };
          w.onerror = reject;
          feed(w);
        });
      });
    } catch { useWorker = false; done = 0; }
    workers?.forEach(w => w.terminate());
    workers = null;
  }
  if (!useWorker) {
    const { decode } = await import("./surface-worker.js");
    for (let i = 0; i < COUNT; i++) store(i, await decode(url(i), n, spec(i)));
  }
  return { albedo, detail };
}

/** Load the texture arrays for the current tier. Materials made earlier pick them up. */
export async function loadMaterials({ renderer, quality, onProgress } = {}) {
  if (ready && !quality) return;
  const s = quality?.settings, tier = quality?.tier || "medium";
  const n = tier === "high" || tier === "ultra" ? 1024 : 512;
  anisotropy = Math.min(s?.anisotropy || 4, renderer?.capabilities.getMaxAnisotropy() || 4);
  setFeatures(s);
  if (loadedSize !== n) {
    const { albedo, detail } = await decodeAll(n, onProgress);
    const old = ready && [SURFACE_UNIFORMS.uSurfA.value, SURFACE_UNIFORMS.uSurfD.value];
    SURFACE_UNIFORMS.uSurfA.value = packed(albedo, n, true);
    SURFACE_UNIFORMS.uSurfD.value = packed(detail, n, false);
    if (old) old.forEach(t => t.dispose());
    loadedSize = n;
  }
  if (!watched && quality) { watched = true; quality.onChange(() => loadMaterials({ renderer, quality })); }
  ready = true;
}

const features = { parallax: false, macro: true };
function setFeatures(s) {
  if (!s || (features.parallax === !!s.parallax && features.macro === !!s.triplanar)) return;
  features.parallax = !!s.parallax;
  features.macro = !!s.triplanar;
  live.forEach(m => { m.needsUpdate = true; });
}

// ---- Shader --------------------------------------------------------------
const f = v => v.toFixed(5);
const slot = (fn, rest) => Array.from({ length: SLOTS }, (_, i) => (i < COUNT ? fn(LAYERS[i], i) : rest(i)));
const PROPS = `const vec4 SURF[${SLOTS}] = vec4[${SLOTS}](${slot(
  (s, i) => `vec4(${f(s.span)}, ${f(s.depth)}, ${METAL.has(i) ? "1.0" : "0.0"}, ${f(s.rough)})`,
  i => (i === L.brass ? `vec4(1.2, 0.001, 1.0, 0.3)` : i === L.leaf ? `vec4(0.5, 0.0, 0.0, 0.7)` : "vec4(1.0, 0.0, 0.0, 0.5)"),
).join(",")});`;

const VERT_PARS = `
${PROPS}
#ifdef SURF_ATTR
  attribute vec4 aTint;
  attribute vec4 aSurf;
#else
  uniform vec4 uSurf;
  uniform vec3 uTint;
  varying vec3 vBoxP;
  varying vec3 vBoxN;
  flat varying float vTall;
#endif
flat varying vec4 vProps;
flat varying vec3 vKind;
varying vec4 vTint;
varying vec2 vMetres;
varying vec3 vSurfP;
varying vec3 vSurfN;
uniform vec4 uWind;
uniform float uTime;
`;
const VERT_MAIN = `
mat4 surfM = modelMatrix;
#ifdef USE_INSTANCING
  surfM = modelMatrix * instanceMatrix;
#endif
#ifdef SURF_ATTR
  float surfL = aSurf.x;
  vKind = vec3(aSurf.x, aSurf.z, aSurf.y);
  vTint = vec4(aTint.rgb * aTint.rgb * 2.0, aTint.a);
  vMetres = uv;
  if (surfL == 16.0) {
    // The dark hallway behind an open door folds away once the real room is on show.
    if (aSurf.z > 254.0 && distance(cameraPosition, (surfM * vec4(transformed, 1.0)).xyz) < 11.0) transformed = vec3(0.0);
  } else if (aSurf.y > 0.0 && surfL != 22.0) {
    vec3 sp = (surfM * vec4(transformed, 1.0)).xyz;
    float gust = 0.55 + 0.45 * sin(uTime * 0.7 + dot(sp.xz, uWind.xy) * 0.13);
    float wave = sin(uTime * 3.1 + dot(sp, vec3(1.7, 2.3, 1.3))) + 0.5 * sin(uTime * 5.3 + dot(sp, vec3(3.1, 1.1, 2.7)));
    transformed.xz += (uWind.xy * (0.5 + 0.5 * wave) + vec2(wave, -wave) * 0.25) * uWind.z * gust * aSurf.y * 0.0016;
  }
#else
  float surfL = uSurf.x;
  vKind = vec3(uSurf.x, uSurf.z, 0.0);
  vTint = vec4(uTint, uSurf.y);
  vec3 surfS = vec3(length(surfM[0].xyz), length(surfM[1].xyz), length(surfM[2].xyz));
  #ifdef SURF_WORLD
    vBoxP = (surfM * vec4(transformed, 1.0)).xyz;
    vBoxN = mat3(surfM) * objectNormal;
    vTall = 0.0;
  #else
    vBoxP = transformed * surfS;
    vBoxN = objectNormal;
    vTall = step(max(surfS.x, surfS.z) * 1.3, surfS.y);
  #endif
  vMetres = vec2(0.0);
#endif
vProps = SURF[int(surfL + 0.5)];
#ifndef SURF_ATTR
  vProps.x *= uSurf.w;
#endif
vSurfP = (surfM * vec4(transformed, 1.0)).xyz;
vSurfN = mat3(surfM) * objectNormal;
`;
const FRAG_PARS = `
precision highp sampler2DArray;
uniform sampler2DArray uSurfA, uSurfD;
#ifdef SURF_ATTR
  uniform sampler2D uSignMap;
#else
  varying vec3 vBoxP;
  varying vec3 vBoxN;
  flat varying float vTall;
#endif
#ifndef SURF_INDOOR
  uniform sampler2D uLampMap;
  uniform vec4 uLampRect;
#endif
flat varying vec4 vProps;
flat varying vec3 vKind;
varying vec4 vTint;
varying vec2 vMetres;
varying vec3 vSurfP;
varying vec3 vSurfN;
uniform float uTime, uWet, uNight;
uniform vec3 uSkyColor, uSunColor;
#ifndef USE_FOG
  uniform vec3 uHorizonColor;
#endif
float sHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
mat3 surfFrame(vec3 eye, vec3 n, vec2 st) {
  vec3 q0 = dFdx(eye), q1 = dFdy(eye);
  vec2 s0 = dFdx(st), s1 = dFdy(st);
  vec3 a = cross(q1, n), b = cross(n, q0);
  vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B));
  float k = d == 0.0 ? 0.0 : inversesqrt(d);
  return mat3(T * k, B * k, n);
}
// A furnished room behind each pane: ray against a box, lit by the sky at day
// and by a lamp at night. One pane costs less than a single extra light.
vec3 roomBehind(vec2 p, vec3 v, float seed, float halfW) {
  vec3 d = vec3(v.xy, max(v.z, 0.06));
  float r1 = sHash(seed), r2 = sHash(seed + 7.3), r3 = sHash(seed + 3.1);
  vec3 lo = vec3(-1.5 - r1, -1.0, 0.0), hi = vec3(1.4 + r2, 1.75, 2.6 + r3 * 1.6);
  vec3 o = vec3(p, 0.0), t3 = (mix(lo, hi, step(0.0, d)) - o) / (d + vec3(1e-4));
  float t = min(min(t3.x, t3.y), t3.z);
  vec3 h = o + d * t;
  vec3 wall = mix(vec3(0.50, 0.40, 0.28), mix(vec3(0.24, 0.32, 0.30), vec3(0.46, 0.27, 0.20), r2), r1);
  vec3 c = wall;
  if (t == t3.y) c = d.y < 0.0 ? vec3(0.17, 0.10, 0.06) : vec3(0.55, 0.52, 0.46);
  else if (t == t3.z) {
    vec2 q = abs(h.xy - vec2(r3 * 1.6 - 0.8, 0.55)) - vec2(0.36, 0.26 + 0.1 * r1);
    c = max(q.x, q.y) < 0.0 ? vec3(0.13, 0.12, 0.09) + 0.1 * r2 : c;
    if (h.y < -0.15 + 0.5 * r2 && abs(h.x - 0.7 + r1 * 1.4) < 0.62) c = vec3(0.10, 0.055, 0.03) * (0.7 + 0.6 * step(0.5, fract(h.y * 3.0)));
  } else if (h.y < -0.32) c *= 0.55;
  float lit = step(0.34, r3);
  vec3 lamp = vec3((r1 - 0.5) * 1.4, 0.9, 1.5);
  float fall = 1.0 / (0.35 + dot(h - lamp, h - lamp));
  vec3 day = (uSkyColor * 0.55 + uHorizonColor * 0.45) * (0.16 * exp(-h.z * 0.75) + 0.018) * (1.0 - 0.85 * uNight);
  vec3 glow = vec3(1.0, 0.60, 0.27) * lit * (0.05 + 0.75 * fall) * (0.05 + 1.75 * uNight);
  vec3 col = c * (day + glow);
  col += vec3(1.0, 0.72, 0.42) * smoothstep(0.16, 0.08, length(cross(lamp - o, normalize(d)))) * lit * uNight * 3.0;
  // Curtains hang just inside the glass, drawn back a different amount each time.
  float edge = abs(p.x) - halfW * mix(0.45, 0.95, r2), fold = 0.6 + 0.4 * sin(p.x * 46.0 + sin(p.y * 2.0) * 1.5);
  vec3 cloth = mix(vec3(0.62, 0.56, 0.46), mix(vec3(0.38, 0.13, 0.10), vec3(0.20, 0.27, 0.30), r3), step(0.55, r1));
  float drawn = smoothstep(0.0, 0.03, edge) * step(0.25, r2);
  return mix(col, cloth * fold * ((uSkyColor + uHorizonColor) * 0.12 * (1.0 - uNight) + vec3(1.0, 0.62, 0.32) * lit * uNight * 0.55 + 0.004), drawn);
}
vec3 sNormal; float sRough, sMetal, sAO; vec3 sEmit; mat3 sFrame;
`;
const FRAG_MAP = `
{
  float layer = vKind.x;
  vec3 eye = -vViewPosition;
  vec3 N0 = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 wn = normalize(vSurfN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec2 m = vMetres;
  #ifndef SURF_ATTR
    vec3 an = abs(vBoxN);
    m = an.y > max(an.x, an.z) ? vBoxP.xz : an.x > an.z ? vBoxP.zy : vBoxP.xy;
    if (vTall > 0.5 && an.y <= max(an.x, an.z)) m = m.yx;
  #endif
  sFrame = surfFrame(eye, N0, m);
  vec3 vt = normalize(vViewPosition) * sFrame;
  float dist = length(vViewPosition);
  sNormal = vec3(0.0, 0.0, 1.0); sEmit = vec3(0.0); sAO = 1.0; sMetal = vProps.z; sRough = vProps.w;
  vec3 c = vTint.rgb;
  float dirt = vTint.a, porous = 0.0;
  float tl = min(layer, ${f(COUNT - 1)});
  if (layer == ${f(L.brass)}) tl = ${f(L.metal)};
  if (layer < 15.5 || layer == ${f(L.brass)}) {
    vec2 k = vec2(1.0, -1.0) / vProps.x;
    vec2 gx = dFdx(m) * k, gy = dFdy(m) * k, st = m * k;
    #ifndef SURF_ATTR
      vec3 bx = dFdx(vBoxP), by = dFdy(vBoxP);
      bool flat_ = an.y > max(an.x, an.z), side = an.x > an.z;
      gx = flat_ ? bx.xz : side ? bx.zy : bx.xy; gy = flat_ ? by.xz : side ? by.zy : by.xy;
      if (vTall > 0.5 && !flat_) { gx = gx.yx; gy = gy.yx; }
      gx *= k; gy *= k;
    #endif
    float shade = 1.0;
    #ifdef SURF_PARALLAX
      if (vProps.y > 0.0105 && dist < 17.0 && vt.z > 0.05) {
        float depth = vProps.y * (1.0 - smoothstep(9.0, 17.0, dist));
        vec2 step2 = -(vt.xy / max(vt.z, 0.22)) * depth * k / 10.0;
        float level = 1.0, h = textureGrad(uSurfD, vec3(st, tl), gx, gy).a, was = h;
        for (int i = 0; i < 10; i++) {
          if (h >= level) break;
          level -= 0.1; st += step2; was = h;
          h = textureGrad(uSurfD, vec3(st, tl), gx, gy).a;
        }
        float over = h - level, under = level + 0.1 - was;
        st -= step2 * clamp(over / max(over + under, 1e-3), 0.0, 1.0);
      }
    #endif
    vec4 a = textureGrad(uSurfA, vec3(st, tl), gx, gy);
    vec4 d = textureGrad(uSurfD, vec3(st, tl), gx, gy);
    sNormal = vec3(d.xy * 2.0 - 1.0, 0.0);
    sNormal.z = sqrt(max(1.0 - dot(sNormal.xy, sNormal.xy), 0.05));
    sRough = clamp(d.z * (layer == ${f(L.brass)} ? 0.7 : 1.0), 0.05, 1.0);
    sAO = a.a;
    c *= a.rgb;
    porous = 1.0 - sMetal;
    float macro = 0.5;
    bool ground = wn.y > 0.75;
    #ifdef SURF_MACRO
      vec2 mc = ground ? vSurfP.xz * 0.021 : vec2((vSurfP.x + vSurfP.z) * 0.17, vSurfP.y * 0.037);
      macro = texture(uSurfD, vec3(mc, 0.0)).a;
      float broad = ground ? texture(uSurfD, vec3(vSurfP.zx * 0.11, 0.0)).a : macro;
      c *= mix(vec3(0.84, 0.85, 0.87), vec3(1.15, 1.13, 1.08), smoothstep(0.32, 0.72, broad));
    #endif
    float grime = smoothstep(0.0, 0.62, dirt * 1.35 - 0.62 + macro * 0.75 - (d.a - 0.5) * 0.35) * min(1.0, dirt * 3.0);
    c = mix(c, c * vec3(0.44, 0.39, 0.32) + vec3(0.010, 0.010, 0.006), grime * 0.8);
    sRough = mix(sRough, 0.95, grime * 0.5);
    #ifndef SURF_INDOOR
      float open = 0.35 + 0.65 * max(wn.y, 0.0);
      float wet = uWet * porous * open;
      c *= 1.0 - 0.42 * wet;
      sRough = mix(sRough, 0.34, wet * 0.8);
      if (ground && (tl == ${f(L.cobble)} || tl == ${f(L.flagstone)})) {
        float level = uWet * smoothstep(0.42, 0.68, macro) * 1.15;
        float pool = smoothstep(0.0, 0.16, level - d.a);
        c *= 1.0 - 0.45 * pool;
        sRough = mix(sRough, 0.03, pool);
        float t = uTime * 1.4;
        vec2 rip = vec2(sin(vSurfP.x * 9.0 + t) + sin(vSurfP.z * 13.0 - t * 1.3), cos(vSurfP.z * 11.0 + t) + cos(vSurfP.x * 7.0 - t)) * 0.004;
        sNormal = normalize(mix(sNormal, vec3(rip, 1.0), pool));
        sAO = mix(sAO, 1.0, pool);
      }
    #endif
  }
  #ifdef SURF_ATTR
  else if (layer == ${f(L.glass)}) {
    float seed = vKind.y * 1.37 + 0.5;
    sEmit = roomBehind(m, vec3(-vt.xy, vt.z), seed, vKind.z * 0.02) * vTint.rgb;
    // Old panes are never flat: a slight bow per pane bends the reflected sky.
    vec2 pane = m * vec2(2.3, 1.9) + seed;
    sNormal = normalize(vec3((sHash(floor(pane.x) + floor(pane.y) * 7.0 + seed) - 0.5) * 0.045 + sin(m.y * 7.0 + seed) * 0.008, sin(m.x * 9.0 + seed) * 0.010, 1.0));
    c = vec3(0.012); sRough = 0.06 + 0.25 * dirt;
    sEmit *= 1.0 - 0.4 * dirt;
  } else if (layer == ${f(L.lamp)}) {
    float flick = 0.93 + 0.07 * sin(uTime * 7.0 + vKind.y) * sin(uTime * 3.7 + vKind.y * 2.0);
    sEmit = vec3(1.0, 0.62, 0.28) * (0.02 + 7.0 * smoothstep(0.12, 0.7, uNight) * flick);
    c = vec3(0.5, 0.48, 0.42); sRough = 0.12;
  } else if (layer == ${f(L.glow)}) {
    sEmit = vTint.rgb * (1.6 + 0.12 * sin(uTime * 9.0 + vKind.y)); c = vec3(0.4); sRough = 0.6;
  } else if (layer == ${f(L.daylight)}) {
    float up = clamp(m.y * 0.6 + 0.5, 0.0, 1.0);
    sEmit = mix(uHorizonColor * 1.1, uSkyColor * 1.4 + uHorizonColor * 0.5, up) * mix(1.0, 0.25, uNight) * vTint.rgb; c = vec3(0.05); sRough = 0.1;
  } else if (layer == ${f(L.water)}) {
    vec2 w = m * 7.0; float t = uTime * 2.2;
    sNormal = normalize(vec3(sin(w.x + t) + sin(w.y * 1.7 - t * 1.2) + sin((w.x + w.y) * 2.3 + t * 1.7), cos(w.y - t) + cos(w.x * 1.9 + t * 1.1) + sin((w.x - w.y) * 2.1 - t), 9.0));
    c = vTint.rgb * vec3(0.05, 0.10, 0.10); sRough = 0.04; sMetal = 0.03;
    sEmit = uSkyColor * vec3(0.015, 0.03, 0.03) * (1.0 - uNight);
  } else if (layer == ${f(L.sign)}) {
    vec4 s = texture(uSignMap, m);
    c = s.rgb * vTint.rgb; sRough = 0.55;
    sEmit = s.rgb * vKind.z * 0.0045 * uNight * vec3(1.0, 0.82, 0.62);
  } else {
    // Leaves: darker towards the stem, light bleeding through against the sun.
    c *= 0.65 + 0.5 * sHash(vKind.y);
    sRough = 0.62;
  }
  #endif
  #if !defined(SURF_INDOOR) && defined(SURF_ATTR)
    if (layer == ${f(L.leaf)}) sEmit += c * uSunColor * 0.035;
  #endif
  diffuseColor.rgb *= max(c, vec3(0.0));
}
`;
const LAMPS = `
#ifndef SURF_INDOOR
{
  // Lamplight for the whole town in one fetch: direction and strength of the
  // nearest street lamps, baked once into a top-down map.
  vec2 lu = (vSurfP.xz - uLampRect.xy) * uLampRect.z;
  if (uLampRect.z > 0.0 && lu.x > 0.0 && lu.y > 0.0 && lu.x < 1.0 && lu.y < 1.0) {
    vec4 lf = texture(uLampMap, lu);
    vec3 wn = normalize(vSurfN);
    float dy = uLampRect.w - vSurfP.y, near = lf.b * lf.b;
    vec3 to = normalize(vec3((lf.r * 2.0 - 1.0) * 5.5, dy, (lf.g * 2.0 - 1.0) * 5.5) + vec3(0.0, 1e-3, 0.0));
    float reach = near / (1.0 + max(-dy, 0.0) * max(-dy, 0.0) * 0.5);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * RECIPROCAL_PI * vec3(1.0, 0.58, 0.26) * uNight * 5.2 * reach * (0.12 + 0.88 * max(dot(wn, to), 0.0));
    if (wn.y > 0.7 && vSurfP.y < 0.4) reflectedLight.indirectDiffuse *= lf.a;
  }
}
#endif
`;
const FRAG_AO = `
reflectedLight.indirectDiffuse *= sAO;
reflectedLight.indirectSpecular *= sAO * mix(1.0, sAO, sRough);
reflectedLight.directDiffuse *= 0.45 + 0.55 * sAO;
#ifdef SURF_INDOOR
  // Closed rooms: the sky only arrives through windows, the lamps add warmth.
  reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * 0.22 + diffuseColor.rgb * RECIPROCAL_PI * (vec3(1.0, 0.66, 0.40) * 0.62 + uHorizonColor * 0.30 * (1.0 - uNight)) * sAO * (0.72 + 0.28 * normalize(vSurfN).y);
  reflectedLight.indirectSpecular *= 0.22;
#endif
${LAMPS}
`;

const NO_SUN = () => THREE.ShaderChunk.lights_fragment_begin.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight ); directLight.color = vec3(0.0);");

function patch(material, own) {
  material.onBeforeCompile = shader => {
    bindEnv(shader);
    Object.assign(shader.uniforms, SURFACE_UNIFORMS, own);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${VERT_PARS}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <map_fragment>", FRAG_MAP)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness * sRough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = sMetal;")
      .replace("#include <normal_fragment_maps>", "normal = normalize(sFrame * sNormal);")
      // Two panes reflect about twice what one dielectric surface does.
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef SURF_ATTR\nif (vKind.x == 16.0) material.specularColor = vec3(0.11);\n#endif")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += sEmit;")
      .replace("#include <aomap_fragment>", FRAG_AO)
      // Closed rooms get no direct sun: shadow maps are too coarse to keep it out.
      .replace("#include <lights_fragment_begin>", material.userData.indoor ? NO_SUN() : "#include <lights_fragment_begin>")
      .replace("#include <fog_pars_fragment>", `#include <fog_pars_fragment>\n${FRAG_PARS}`);
  };
  material.customProgramCacheKey = () => {
    const d = material.defines;
    d.SURF_PARALLAX = features.parallax && !material.userData.indoor ? "" : undefined;
    d.SURF_MACRO = features.macro ? "" : undefined;
    for (const k of ["SURF_PARALLAX", "SURF_MACRO"]) if (d[k] === undefined) delete d[k];
    return `surface:${Object.keys(d).sort().join()}`;
  };
  live.add(material);
  material.addEventListener("dispose", () => live.delete(material));
  return material;
}

const shells = {};
/** The one material behind every merged building, street and prop. */
export function surfaceMaterial(kind = "outdoor") {
  if (shells[kind]) return shells[kind];
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.name = `surface-${kind}`;
  m.defines.SURF_ATTR = "";
  if (kind === "indoor") { m.defines.SURF_INDOOR = ""; m.userData.indoor = true; m.side = THREE.DoubleSide; }
  if (kind === "ground") { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4; }
  if (kind === "leafy") m.side = THREE.DoubleSide;
  m.userData.family = kind;
  return (shells[kind] = patch(m));
}

const scratch = new THREE.Color();
/** Multiplier that makes a layer average out at the wanted colour. Natural layers are only tinted. */
export function tintFor(layer, hex, out = []) {
  scratch.set(hex ?? 0xffffff);
  const s = LAYERS[layer === L.brass ? L.metal : layer];
  const mean = s?.neutral ? s.mean : [1, 1, 1];
  out[0] = Math.min(2, scratch.r / mean[0]); out[1] = Math.min(2, scratch.g / mean[1]); out[2] = Math.min(2, scratch.b / mean[2]);
  return out;
}

const cache = new Map();
/**
 * Shared material for loose meshes: box mapped in metres, no UVs needed.
 * tint is the wanted colour for plaster, paint, oak, limestone, metal and
 * canvas, and a multiplier for the photographic surfaces.
 */
export function pbr(name, opts = {}) {
  const key = `${name}|${opts.tint ?? ""}|${opts.scale ?? 1}|${opts.world ? 1 : 0}|${opts.indoor ? 1 : 0}|${opts.side ?? 0}|${opts.dirt ?? 0}|${opts.rough ?? 1}`;
  let m = cache.get(key);
  if (!m) cache.set(key, m = makeSurface(name, opts));
  return m;
}
/** Same as pbr() but a fresh material the caller may change. `color` stays live. */
export function makeSurface(name, { tint, scale = 1, world = false, indoor = false, side = THREE.FrontSide, dirt = 0, rough = 1 } = {}) {
  const layer = L[name] ?? L[ALIAS[name]] ?? L.canvas;
  const hex = tint ?? DEFAULT_TINT[name] ?? (LAYERS[layer]?.neutral ? 0xd9d4c8 : 0xffffff);
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0, side });
  const own = { uSurf: { value: new THREE.Vector4(layer, dirt, layer * 3.7, scale) }, uTint: { value: new THREE.Vector3(1, 1, 1) } };
  // The base colour is applied by the standard `color`, so undo the layer mean here.
  const mean = LAYERS[layer === L.brass ? L.metal : layer];
  if (mean?.neutral) own.uTint.value.set(1 / mean.mean[0], 1 / mean.mean[1], 1 / mean.mean[2]);
  if (world) m.defines.SURF_WORLD = "";
  if (indoor) m.defines.SURF_INDOOR = "";
  m.userData.surface = { layer, dirt, scale };
  m.userData.indoor = indoor;
  patch(m, own);
  return m;
}

/** Megabytes held by the arrays, for reports. */
export function surfaceStats() { return { size: loadedSize, layers: COUNT, textureMB: Math.round(loadedSize * loadedSize * 4 * COUNT * 2 * 1.333 / 1048576), materials: live.size }; }
export { LAYERS, U };
