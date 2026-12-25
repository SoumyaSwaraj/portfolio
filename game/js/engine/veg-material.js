// Textures and shaders shared by everything that grows. One vertex path places
// and bends plants in both the colour and the shadow pass, so they never part.
import * as THREE from "three";
import { bindEnv, DITHER_GLSL } from "./env.js";
import { IMPOSTOR, TREES } from "./veg-species.js";

/** Uniforms owned by vegetation, bound by reference like the ones in env.js. */
export const V = {
  uEye: { value: new THREE.Vector3() },   // main camera, also while shadows render
  uNearTo: { value: 40 },                 // full mesh hands over to the reduced mesh here
  uMeshTo: { value: 120 },                // reduced mesh hands over to the impostor here
  uFarTo: { value: 1100 },                // impostors dissolve here
  uPropTo: { value: new THREE.Vector2(16, 60) }, // the same for props: detail hand-over and reach
  uCast: { value: 0 },                    // impostors nearer than this leave their shadow to the mesh
  uFlora: { value: null }, uFloraN: { value: null }, uBark: { value: null }, uBarkN: { value: null },
  uImp: { value: null }, uImpN: { value: null },
  uTree: { value: TREES.map(() => new THREE.Vector4(1, 1, 1, 1)) }, // impostor half width, half height, centre
};
export const BAND = 7; // metres over which two levels of detail dissolve into each other

// ---- Texture container ----------------------------------------------------
async function unpack(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const data = await res.arrayBuffer(), size = new DataView(data).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, size)));
  const images = { trees: head.trees };
  await Promise.all(head.images.map(async ([name, level, , , offset, length]) => {
    const blob = new Blob([new Uint8Array(data, 8 + size + offset, length)], { type: "image/webp" });
    (images[name] ??= [])[level] = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  }));
  return images;
}
function mipped(levels, colour, anisotropy) {
  const list = levels.filter(Boolean), t = new THREE.Texture(list[0]);
  t.mipmaps = list; t.generateMipmaps = false; t.flipY = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = anisotropy;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
function layered(image, colour, anisotropy, size) {
  const canvas = document.createElement("canvas"), layers = image.height / image.width;
  canvas.width = size; canvas.height = size * layers;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(image, 0, 0, size, size * layers);
  const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, size, size * layers).data.buffer), size, size, layers);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = anisotropy;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  image.close();
  return t;
}
/** Low keeps the half-size levels only and never downloads the rest; `small` drops just the large impostor level. */
export async function loadFloraTextures(settings, base = "assets/nature/", small = false) {
  const lean = !settings.triplanar;
  const [low, high] = await Promise.all([unpack(`${base}nature.bin`), lean ? {} : unpack(`${base}nature-hi.bin`)]);
  const a = Math.min(4, settings.anisotropy), join = name => { const l = low[name] || []; if (high[name] && !(small && name === "imp")) l[0] = high[name][0]; return l; };
  low.trees?.forEach((b, i) => V.uTree.value[i].set(b[0], b[1], b[2], 0));
  V.uFlora.value = mipped(join("flora"), true, a);
  V.uFloraN.value = mipped(join("floran"), false, 1);
  V.uImp.value = mipped(join("imp"), true, 1);
  V.uImpN.value = mipped(join("impn"), false, 1);
  V.uBark.value = layered(low.bark[0], true, a, lean ? 256 : 512);
  V.uBarkN.value = layered(low.barkn[0], false, a, lean ? 256 : 512);
}
export function floraTextureBytes() {
  let n = 0;
  for (const k of ["uFlora", "uFloraN", "uImp", "uImpN", "uBark", "uBarkN"]) { const i = V[k].value?.image; if (i) n += i.width * i.height * (i.depth || 1) * 4 * 1.333; }
  return Math.round(n);
}

// ---- Shader library -------------------------------------------------------
export const WIND_GLSL = `
float gust(vec2 p, float t, vec4 wind) {
  float a = dot(p, wind.xy);
  float b = dot(p, vec2(-wind.y, wind.x));
  float w = sin(a * 0.055 - t * 1.15 - wind.w + 1.7 * sin(b * 0.021 + t * 0.13)) * 0.5 + 0.5;
  return w * w * (0.7 + 0.3 * sin(a * 0.19 - t * 2.3 + b * 0.07));
}`;

const PLACE = `
attribute vec4 iPos, iVar, misc;
attribute float aAo;
uniform vec3 uEye;
uniform float uTime, uNearTo, uMeshTo;
uniform vec2 uPropTo;
uniform vec4 uWind;
varying vec4 vKind;   // surface, sky visibility, shade, fade
varying vec4 vLook;   // tint, dryness, snow or moss, height above ground
varying vec2 vTex;
${WIND_GLSL}
vec3 turn(vec3 p) { float c = cos(iVar.x), s = sin(iVar.x); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
float lodFade() {
  float d = distance(iPos.xyz, uEye);
  #ifdef PROP
    float near = uPropTo.x * max(iPos.w, 0.6), far = uPropTo.y * (0.55 + STONE * iPos.w), band = near * 0.25;
  #else
    float near = uNearTo, far = uMeshTo, band = ${BAND}.0;
  #endif
  #if LEVEL == 0
    return 1.0 - smoothstep(near - band, near, d);
  #else
    float a = smoothstep(near - band, near, d);
    return a < 1.0 ? -a : 1.0 - smoothstep(far - max(band, far * 0.1), far, d);
  #endif
}
// Leaf sprays come and go one by one between levels of detail, and trunks swap
// when half have gone: no screen-door pattern, nothing pops.
float dissolve() {
  float f = lodFade();
  #ifdef PROP
    return f;
  #else
    float seed = misc.x > 0.0 ? 0.5 : 0.04 + 0.92 * misc.z;
    return (f >= 0.0 ? seed < f : seed > 1.0 + f) ? 1.0 : 0.0;
  #endif
}
vec3 plant(vec3 p) {
  float flutter = misc.y, ph = misc.z * 6.283 + iVar.x * 3.0;
  float s = iPos.w, g = uWind.z * (0.35 + 1.1 * gust(iPos.xz, uTime, uWind));
  vec3 q = turn(p) * s;
  #ifdef ROCK
    return q + iPos.xyz;
  #endif
  float up = max(q.y, 0.0);
  float sway = up * up * 0.0021 * g * (1.0 + 0.35 * sin(uTime * 1.35 + iPos.x * 0.7 + iPos.z * 0.3));
  q.xz += uWind.xy * sway;
  q.y -= sway * sway / max(up * 2.0, 1.0);
  float bough = flutter * s * (0.012 + 0.085 * g);
  q += bough * vec3(sin(uTime * 1.9 + ph), 0.7 * sin(uTime * 2.6 + ph * 1.7), cos(uTime * 1.6 + ph));
  q += flutter * (0.006 + 0.028 * g) * vec3(sin(uTime * 8.7 + ph * 3.1 + p.y * 4.0), sin(uTime * 11.3 + ph * 5.0 + p.x * 4.0), cos(uTime * 9.9 + ph * 2.3));
  return q + iPos.xyz;
}`;

export const TINT_GLSL = `
float seedAt(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** Smooth noise about zero, with its slope: leaves a hand wide. */
vec3 clumps(vec2 p) {
  vec2 i = floor(p), f = p - i, w = f * f * (3.0 - 2.0 * f);
  float a = seedAt(i), b = seedAt(i + vec2(1.0, 0.0)), c = seedAt(i + vec2(0.0, 1.0)), d = seedAt(i + 1.0);
  return vec3(mix(mix(a, b, w.x), mix(c, d, w.x), w.y) - 0.5, mix(b - a, d - c, w.y) * 0.5, mix(c - a, d - b, w.x) * 0.5);
}
vec3 dressLeaf(vec3 c, float tint, float dry) {
  float green = clamp((c.g - max(c.r, c.b)) * 6.0 / (c.g + 0.02), 0.0, 1.0), l = dot(c, vec3(0.3, 0.6, 0.1));
  vec3 t = c * mix(vec3(0.80, 0.93, 0.86), vec3(1.25, 1.06, 0.74), tint);
  t = mix(t, l * vec3(1.52, 1.14, 0.52), dry);
  return mix(c, t, green);
}`;

// Light that passes through a leaf, added per light so shadows apply to it.
export const LEAF_LIGHT_GLSL = `
float gThin = 0.0;
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float behind = clamp(0.5 - 0.5 * dot(geometryNormal, directLight.direction), 0.0, 1.0);
  float through = pow(clamp(dot(-geometryViewDir, directLight.direction), 0.0, 1.0), 4.0);
  reflectedLight.directDiffuse += gThin * (0.30 * behind + 0.55 * through) * RECIPROCAL_PI * directLight.color * material.diffuseColor * vec3(1.25, 1.35, 0.55);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf`;

const share = shader => { bindEnv(shader); for (const k in V) shader.uniforms[k] = V[k]; };
const FRAG_HEAD = `
precision mediump sampler2DArray;
uniform sampler2D uFlora, uFloraN;
uniform sampler2DArray uBark, uBarkN;
uniform float uWet;
varying vec4 vKind, vLook;
varying vec2 vTex;
float gAo = 1.0;
vec3 gBump = vec3(0.0, 0.0, 1.0);
${DITHER_GLSL}
${TINT_GLSL}`;

/**
 * Material for grown meshes. `level` is 0 for the detailed mesh, 1 for the reduced
 * one; `prop` uses the shorter prop ranges and `rock` world-aligned stone with moss.
 */
export function floraMaterial({ level = 1, prop = false, rock = false, lean = false }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, side: rock ? THREE.FrontSide : THREE.DoubleSide });
  m.defines = { ...m.defines, LEVEL: level, STONE: rock ? "1.9" : "0.45" };
  if (prop || rock) m.defines.PROP = 1;
  if (rock) m.defines.ROCK = 1;
  if (lean) m.defines.LEAN = 1;
  m.onBeforeCompile = shader => {
    share(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${PLACE}\nvarying vec3 vRest;`)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = turn(normal);")
      .replace("#include <begin_vertex>", `
        vec3 transformed = plant(position);
        vKind = vec4(floor(misc.x * 255.0 + 0.5), aAo, misc.w, dissolve());
        vLook = vec4(iVar.yzw, position.y * iPos.w);
        vTex = uv; vRest = position * iPos.w + vec3(iVar.x * 3.7, 0.0, iVar.y * 5.0);`)
      .replace("#include <project_vertex>", "#include <project_vertex>\nif (vKind.w == 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_HEAD}\nvarying vec3 vRest;`)
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT_GLSL}`)
      .replace("#include <map_fragment>", rock ? `
        ditherFade(vKind.w, gl_FragCoord.xy);
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix), aw = pow(abs(wn), vec3(5.0));
        aw /= aw.x + aw.y + aw.z;
        vec3 rp = vRest * 0.42;
        vec3 rx = vec3(0.0), nx = vec3(0.5, 0.5, 1.0), ny = nx, nz = nx, ry = rx, rz = rx;
        vec2 gxu = dFdx(rp.zy), gxv = dFdy(rp.zy), gyu = dFdx(rp.xz), gyv = dFdy(rp.xz), gzu = dFdx(rp.xy), gzv = dFdy(rp.xy);
        if (aw.x > 0.05) { rx = textureGrad(uBark, vec3(rp.zy, 5.0), gxu, gxv).rgb; nx = textureGrad(uBarkN, vec3(rp.zy, 5.0), gxu, gxv).rgb; }
        if (aw.y > 0.05) { ry = textureGrad(uBark, vec3(rp.xz, 5.0), gyu, gyv).rgb; ny = textureGrad(uBarkN, vec3(rp.xz, 5.0), gyu, gyv).rgb; }
        if (aw.z > 0.05) { rz = textureGrad(uBark, vec3(rp.xy, 5.0), gzu, gzv).rgb; nz = textureGrad(uBarkN, vec3(rp.xy, 5.0), gzu, gzv).rgb; }
        float keep = dot(aw, vec3(greaterThan(aw, vec3(0.05))));
        diffuseColor.rgb = (rx * aw.x + ry * aw.y + rz * aw.z) / keep * mix(vec3(0.82, 0.80, 0.80), vec3(1.16, 1.08, 0.98), vLook.x);
        float cav = (nx.b * aw.x + ny.b * aw.y + nz.b * aw.z) / keep;
        gAo = vKind.y * cav * (0.45 + 0.55 * smoothstep(-0.05, 0.5, vLook.w));
        vec3 bend = vec3(0.0, nx.g - 0.5, nx.r - 0.5) * aw.x + vec3(ny.r - 0.5, 0.0, ny.g - 0.5) * aw.y + vec3(nz.r - 0.5, nz.g - 0.5, 0.0) * aw.z;
        float blot = texture(uBark, vec3(vRest.xz * 0.13 + vRest.y * 0.07, 5.0)).r;
        float moss = vLook.z * smoothstep(0.35, 0.8, wn.y + (blot - 0.45) * 1.3 + (cav - 0.8) * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.050, 0.075, 0.018) * (0.65 + blot * 1.5), moss * 0.92);
        wn = normalize(wn + bend * mix(1.9, 0.7, moss));
        diffuseColor.rgb *= mix(vec3(0.62, 0.56, 0.48), vec3(1.0), smoothstep(-0.02, 0.24, vLook.w)); // soil line
        diffuseColor.rgb *= 1.0 - 0.42 * uWet;` : `
        #ifdef PROP
          ditherFade(vKind.w, gl_FragCoord.xy);
        #endif
        vec2 dx = dFdx(vTex), dy = dFdy(vTex);
        gAo = vKind.y;
        if (vKind.x < 0.5) {
          vec4 t = textureGrad(uFlora, vTex, dx, dy);
          #if LEVEL == 1 && !defined(PROP)
            // Small mips melt needles into blobs: tear them at about two pixels, whatever the distance.
            float texel = max(length(dx), length(dy)) * 2048.0, grain = exp2(ceil(log2(max(texel, 1.0))));
            vec3 torn = clumps(vTex * vec2(2048.0, 2560.0) / (grain * 1.6)) * smoothstep(2.0, 7.0, texel);
            if (t.a < 0.5 + torn.x * 1.5) discard;
            t.rgb *= 1.0 + 0.9 * torn.x;
          #else
            if (t.a < 0.5) discard;
          #endif
          diffuseColor.rgb = dressLeaf(t.rgb, vLook.x, clamp(vLook.y + smoothstep(0.16, 0.06, vKind.z), 0.0, 1.0)) * (0.62 + 0.76 * vKind.z);
          #ifndef LEAN
            gBump = textureGrad(uFloraN, vTex, dx, dy).xyz * 2.0 - 1.0; gBump.xy *= 0.9;
          #endif
          gThin = 0.25 + 0.45 * vKind.y;
        } else {
          vec3 at = vec3(vTex, vKind.x - 1.0);
          diffuseColor.rgb = textureGrad(uBark, at, dx, dy).rgb * (0.4 + 1.2 * vKind.z);
          vec3 n = textureGrad(uBarkN, at, dx, dy).xyz;
          gBump = vec3((n.xy * 2.0 - 1.0) * 1.25, 1.0); gAo *= n.z;
          #ifdef PROP
            gAo *= 0.55 + 0.45 * smoothstep(0.0, 0.22, vLook.w);
          #else // damp, mossy feet where a trunk leaves the soil
          float foot = smoothstep(1.3, 0.0, vLook.w + n.z * 0.7 - 0.4) * vKind.y;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.52, 0.60, 0.34), foot * 0.75);
          gAo *= 0.45 + 0.55 * smoothstep(0.0, 0.7, vLook.w);
          #endif
        }
        diffuseColor.rgb *= 1.0 - 0.3 * uWet;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.42, uWet * 0.8);")
      .replace("#include <normal_fragment_begin>", rock ? "vec3 normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); vec3 nonPerturbedNormal = normal;" : `
        vec3 normal = normalize(vNormal);
        vec3 nonPerturbedNormal = normal;
        #ifndef LEAN
        {
          vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), q1p = cross(q1, normal), q0p = cross(normal, q0);
          vec3 T = q1p * dx.x + q0p * dy.x, B = q1p * dx.y + q0p * dy.y;
          float det = max(dot(T, T), dot(B, B)), k = det == 0.0 ? 0.0 : inversesqrt(det);
          normal = normalize(T * k * gBump.x - B * k * gBump.y + normal * max(gBump.z, 0.25));
        }
        #endif
        #ifdef PROP
          float moss = vLook.z * step(0.5, vKind.x) * smoothstep(0.2, 0.75, inverseTransformDirection(normal, viewMatrix).y + (diffuseColor.g - 0.12) * 1.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.080, 0.020) * (0.6 + 4.0 * diffuseColor.g), moss * 0.85);
        #else
          float cold = vLook.z * smoothstep(0.15, 0.6, inverseTransformDirection(normal, viewMatrix).y + vKind.z * 0.5 - 0.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.76, 0.82), cold);
        #endif`)
      .replace("#include <normal_fragment_maps>", "")
      .replace("#include <aomap_fragment>", `
        reflectedLight.indirectDiffuse *= gAo * (1.0 + 0.35 * gThin); reflectedLight.indirectSpecular *= gAo * gAo;
        reflectedLight.directDiffuse *= 0.45 + 0.55 * gAo; reflectedLight.directSpecular *= 0.3 + 0.7 * gAo;`);
  };
  m.customProgramCacheKey = () => `flora-${level}-${prop}-${rock}-${lean}`;
  return m;
}

const depthBase = side => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
/** Shadow caster for the meshes above: same bending, no dissolve. */
export function floraDepth({ rock = false }) {
  const m = depthBase(rock ? THREE.FrontSide : THREE.DoubleSide);
  m.defines = { ...m.defines, LEVEL: 1, STONE: "1.0" };
  if (rock) m.defines.ROCK = 1;
  m.onBeforeCompile = shader => {
    share(shader);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${PLACE}`)
      .replace("#include <begin_vertex>", "vec3 transformed = plant(position); vKind = vec4(floor(misc.x * 255.0 + 0.5), 0.0, 0.0, 0.0); vLook = vec4(0.0); vTex = uv;");
    if (!rock) shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uFlora; varying vec4 vKind; varying vec2 vTex;")
      .replace("#include <map_fragment>", "vec2 dx = dFdx(vTex), dy = dFdy(vTex); if (vKind.x < 0.5 && textureGrad(uFlora, vTex, dx, dy).a < 0.45) discard;");
  };
  m.customProgramCacheKey = () => `flora-depth-${rock}`;
  return m;
}

// ---- Impostors ------------------------------------------------------------
// Each tree is photographed from a hemi-octahedral grid of directions. A quad
// facing the viewer shows the nearest photographs, dithered between neighbours.
const N = IMPOSTOR.frames, INSET = 1 - 2 * IMPOSTOR.pad / IMPOSTOR.frame;
const HEMI_GLSL = `
vec2 hemiEncode(vec3 d) { vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z)); return vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5; }
vec3 hemiDecode(vec2 e) { e = e * 2.0 - 1.0; vec2 p = vec2(e.x + e.y, e.x - e.y) * 0.5; return normalize(vec3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y)); }
void frameAxes(vec3 d, out vec3 r, out vec3 u) { r = normalize(vec3(d.z, 0.0, -d.x) + vec3(1e-5, 0.0, 0.0)); u = cross(d, r); }`;
const IMP_VERT = `
attribute vec4 iPos, iVar;
attribute float iKind;
uniform vec3 uEye, uSunDir;
uniform vec4 uTree[${TREES.length}];
uniform float uMeshTo, uFarTo, uCast;
flat varying vec2 vFrame;
flat varying vec4 vTurn;   // cos, sin of yaw, tint, dryness
flat varying vec2 vSpan;   // size in leaf clumps
varying vec3 vQuad;        // fade, snow
varying vec4 vUvA, vUvB;
varying float vMixW;
${HEMI_GLSL}
vec2 onFrame(vec2 cellId, vec3 v, vec4 t) {
  vec3 r, u; frameAxes(hemiDecode(cellId / ${N - 1}.0), r, u);
  return vec2(dot(v, r) / t.x, dot(v, u) / t.y) * ${(INSET / 2).toFixed(5)} + 0.5;
}
vec3 impostor(vec2 corner, out vec3 facing) {
  vec4 t = uTree[int(iKind + 0.5)];
  vec3 c = iPos.xyz + vec3(0.0, t.z * iPos.w, 0.0);
  #ifdef CASTER
    vec3 d = normalize(uSunDir + vec3(0.0, 0.001, 0.0));
  #else
    vec3 d = normalize(uEye - c);
  #endif
  facing = d;
  vec3 r, u; frameAxes(d, r, u);
  vec3 v = r * corner.x * t.x + u * corner.y * t.y;
  float cs = cos(iVar.x), sn = sin(iVar.x);
  vec3 ld = vec3(d.x * cs - d.z * sn, max(d.y, 0.02), d.z * cs + d.x * sn), lv = vec3(v.x * cs - v.z * sn, v.y, v.z * cs + v.x * sn);
  vec2 g = clamp(hemiEncode(normalize(ld)), 0.0, 1.0) * ${N - 1}.0, f0 = min(floor(g), ${N - 2}.0), f = g - f0;
  // Two best corners of the cell: enough, and one texture fetch per pixel.
  vec2 a = f0 + step(0.5, f);
  vec2 away = abs(f - 0.5) , b = a;
  if (away.x < away.y) b.x = 2.0 * f0.x + 1.0 - a.x; else b.y = 2.0 * f0.y + 1.0 - a.y;
  vMixW = min(away.x, away.y) * MIXBAND;
  vUvA = vec4(onFrame(a, lv, t), a); vUvB = vec4(onFrame(b, lv, t), b);
  float k = iKind + 0.5;
  vFrame = vec2(mod(floor(k), ${IMPOSTOR.grid}.0), floor(k / ${IMPOSTOR.grid}.0));
  vTurn = vec4(cs, sn, iVar.yz); vSpan = t.xy * 5.0;
  float dist = distance(iPos.xyz, uEye);
  float a0 = smoothstep(uMeshTo - ${BAND}.0, uMeshTo, dist);
  #ifdef CASTER
    if (dist < uCast || dist > 420.0) v = vec3(0.0);
  #endif
  vQuad = vec3(a0 < 1.0 ? -a0 : 1.0 - smoothstep(uFarTo * 0.86, uFarTo, dist), iVar.w, 0.0);
  return c + v * iPos.w;
}`;
const IMP_FRAG = `
uniform sampler2D uImp, uImpN;
flat varying vec2 vFrame;
flat varying vec4 vTurn;
flat varying vec2 vSpan;
varying vec3 vQuad;
varying vec4 vUvA, vUvB;
varying float vMixW;
vec2 atlas(vec4 q) { return (vFrame + (q.zw + vec2(q.x, 1.0 - q.y)) / ${N}.0) / ${IMPOSTOR.grid}.0; }`;
/** `smoothViews` dithers widely between photographs: only worth it under temporal AA. */
export function impostorMaterial({ smoothViews = false }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  m.defines = { ...m.defines, MIXBAND: smoothViews ? "1.0" : "12.0" };
  m.onBeforeCompile = shader => {
    share(shader);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${IMP_VERT}`)
      .replace("#include <beginnormal_vertex>", "vec3 facing; vec3 placed = impostor(position.xy, facing); vec3 objectNormal = facing;")
      .replace("#include <begin_vertex>", "vec3 transformed = placed;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nif (vQuad.x == 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uWet;\n${DITHER_GLSL}\n${TINT_GLSL}\n${IMP_FRAG}`)
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT_GLSL}`)
      .replace("#include <map_fragment>", `
        vec4 pick = bayer4(gl_FragCoord.yx + 1.0) < 0.5 + vMixW ? vUvA : vUvB;
        if (abs(vQuad.x) < 1.0) { // dissolve in leafy clumps, matching the mesh it replaces
          vec2 cl = floor(pick.xy * 26.0); float clump = fract(52.98 * fract(dot(cl, vec2(0.0671, 0.00584)) + dot(vFrame, vec2(0.37, 0.71))));
          if (vQuad.x >= 0.0 ? clump > vQuad.x : clump < 1.0 + vQuad.x) discard;
        }
        if (max(abs(pick.x - 0.5), abs(pick.y - 0.5)) > 0.5) discard;
        vec2 q = atlas(pick), dx = dFdx(atlas(vUvA)), dy = dFdy(atlas(vUvA));
        vec4 t = textureGrad(uImp, q, dx, dy);
        // The photographs average single leaves away; clump noise frays the outline and breaks up the light again.
        vec2 leaf = vUvA.xy * vSpan + vUvA.zw * 7.0, wide = fwidth(vUvA.xy * vSpan);
        vec3 crown = clumps(leaf) * (1.0 - smoothstep(0.45, 1.1, max(wide.x, wide.y)));
        if (t.a < 0.5 + crown.x * 0.75) discard;
        diffuseColor.rgb = dressLeaf(t.rgb, vTurn.z, vTurn.w) * (1.0 + 0.95 * crown.x) * (1.0 - 0.3 * uWet);
        vec3 ln = textureGrad(uImpN, q, dx, dy).xyz * 2.0 - 1.0; ln.xz += crown.yz * 1.3;
        ln = vec3(ln.x * vTurn.x + ln.z * vTurn.y, ln.y, ln.z * vTurn.x - ln.x * vTurn.y);
        gThin = clamp((t.g - t.r) * 18.0, 0.0, 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.76, 0.82), vQuad.y * smoothstep(0.1, 0.65, ln.y));`)
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize((viewMatrix * vec4(ln, 0.0)).xyz); vec3 nonPerturbedNormal = normal;")
      .replace("#include <normal_fragment_maps>", "");
  };
  m.customProgramCacheKey = () => `flora-imp-${smoothViews}`;
  return m;
}
export function impostorDepth() {
  const m = depthBase(THREE.DoubleSide);
  m.defines = { ...m.defines, CASTER: 1, MIXBAND: "1.0" };
  m.onBeforeCompile = shader => {
    share(shader);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${IMP_VERT}`)
      .replace("#include <begin_vertex>", "vec3 facing; vec3 transformed = impostor(position.xy, facing);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${IMP_FRAG}`)
      .replace("#include <map_fragment>", "if (texture(uImp, atlas(vUvA)).a < 0.45) discard;");
  };
  m.customProgramCacheKey = () => "flora-imp-depth";
  return m;
}

/** Wraps a grown mesh from veg-grow.js as an instanced geometry with room for `capacity` plants. */
export function floraGeometry(mesh, capacity) {
  const g = new THREE.InstancedBufferGeometry();
  const n = new THREE.InterleavedBuffer(mesh.normal, 4);
  g.setAttribute("position", new THREE.BufferAttribute(mesh.position, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(mesh.uv, 2));
  g.setAttribute("normal", new THREE.InterleavedBufferAttribute(n, 3, 0, true));
  g.setAttribute("aAo", new THREE.InterleavedBufferAttribute(n, 1, 3, true));
  g.setAttribute("misc", new THREE.BufferAttribute(mesh.misc, 4, true));
  g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  return instanced(g, capacity);
}
export function instanced(g, capacity, extra = 0) {
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * (8 + extra)), 8 + extra);
  data.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("iPos", new THREE.InterleavedBufferAttribute(data, 4, 0));
  g.setAttribute("iVar", new THREE.InterleavedBufferAttribute(data, 4, 4));
  if (extra) g.setAttribute("iKind", new THREE.InterleavedBufferAttribute(data, 1, 8));
  g.instanceCount = 0; g.userData.data = data; g.userData.capacity = capacity; g.userData.extra = extra;
  return g;
}

// ---- Ground decals: wrack, shells, leaf litter, twigs ----------------------
export function decalMaterial(cells) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.defines = { ...m.defines, CELLS: cells.length };
  const list = { value: cells.map(c => new THREE.Vector4(...c)) };
  m.onBeforeCompile = shader => {
    share(shader); shader.uniforms.uCells = list;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
        attribute vec4 iPos, iVar; attribute float iKind; uniform vec4 uCells[CELLS]; uniform vec3 uEye; uniform vec2 uPropTo; varying vec3 vTexFade; varying float vTone;`)
      .replace("#include <beginnormal_vertex>", "vec3 up = normalize(vec3(iVar.y, 1.0, iVar.z)); vec3 objectNormal = up;")
      .replace("#include <begin_vertex>", `
        float c = cos(iVar.x), s = sin(iVar.x); vec2 flat2 = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iPos.w;
        vec3 transformed = iPos.xyz + vec3(flat2.x, 0.015 - dot(up.xz, flat2) / up.y, flat2.y);
        vec4 cell = uCells[int(iKind + 0.5)];
        vTexFade = vec3(mix(cell.xy, cell.zw, position.xy * 0.98 + 0.5), smoothstep(uPropTo.y, uPropTo.y * 0.6, distance(iPos.xyz, uEye))); vTone = iVar.w;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\nuniform sampler2D uFlora, uFloraN; uniform float uWet; varying vec3 vTexFade; varying float vTone;\n${DITHER_GLSL}`)
      .replace("#include <map_fragment>", `
        ditherFade(vTexFade.z, gl_FragCoord.xy);
        vec4 t = texture2D(uFlora, vTexFade.xy); if (t.a < 0.5) discard;
        diffuseColor.rgb = t.rgb * (0.55 + 0.6 * vTone) * (1.0 - 0.3 * uWet);`);
  };
  m.customProgramCacheKey = () => "flora-decal";
  return m;
}
