// One lit material draws a whole dressed person. Vertices carry a slot number;
// the slot table holds colours, weave, print and gloss, so recolouring is free.
import * as THREE from "three";
import { bindEnv } from "./env.js";

export const SLOTS = 14;
const VERTEX_PARS = `
attribute vec4 aux;
uniform vec4 uSlot[${SLOTS * 4}];
varying vec4 vColA, vColB, vColC, vWeave;
varying vec4 vPart;
varying vec2 vMapUv;`;
const VERTEX = `
  int slotAt = int(aux.x + 0.5) * 4;
  vColA = uSlot[slotAt]; vColB = uSlot[slotAt + 1]; vColC = uSlot[slotAt + 2]; vWeave = uSlot[slotAt + 3];
  vPart = vec4(aux.x, aux.y / 255.0, aux.z / 255.0, aux.w);
  vMapUv = uv;`;

// vColA: rgb, roughness. vColB: rgb (print and trim), metalness. vColC: rgb, weave depth. vWeave: layer, repeats per metre, print layer (-1 none), print repeats per metre.
const FRAGMENT_PARS = `
varying vec4 vColA, vColB, vColC, vWeave;
varying vec4 vPart;
varying vec2 vMapUv;
uniform sampler2D uSkinColor, uSkinMaps, uOutfit;
uniform highp sampler2DArray uFabric;
uniform float uSide, uFade;
uniform vec4 uSkinTone, uHairTone, uIris, uFace;
float gAo, gRough, gMetal, gSkin, gEye, gFuzz;
vec2 gBump;`;
const MAP = `
  float part = floor(vPart.x + 0.5);
  gSkin = part < 0.5 ? 1.0 : 0.0; gEye = part > 0.5 && part < 1.5 ? 1.0 : 0.0; gFuzz = 0.0;
  vec4 skinC = texture2D(uSkinColor, vMapUv), skinM = texture2D(uSkinMaps, vMapUv), outfit = texture2D(uOutfit, vMapUv);
  vec2 metres = vMapUv * uSide;
  vec4 weave = texture(uFabric, vec3(metres * vWeave.y, floor(vWeave.x + 0.5)));
  vec4 print = texture(uFabric, vec3(metres * vWeave.w, max(floor(vWeave.z + 0.5), 0.0)));
  if (gSkin > 0.5) {
    vec3 c = uSkinTone.rgb * skinC.rgb * 2.0;
    float region = vPart.y, beard = 1.0 - smoothstep(0.2, 0.3, region), scalp = smoothstep(0.7, 0.8, region);
    float amount = beard > 0.5 ? uFace.x : scalp > 0.5 ? uFace.y : uFace.z;
    float hair = smoothstep(1.0 - amount * 0.9, 1.45 - amount * 0.9, skinM.b) * min(amount * 1.5, 1.0);
    c = mix(c, c * vec3(0.62, 0.66, 0.74), beard * skinM.b * uFace.w);
    c = mix(c, uHairTone.rgb * 1.15, hair * 0.94);
    gBump = (skinM.rg * 2.0 - 1.0) + (weave.rg * 2.0 - 1.0) * 0.22;
    gAo = vPart.z; gRough = clamp(skinM.a + uSkinTone.a, 0.2, 0.95); gRough = mix(gRough, 0.72, hair); gMetal = 0.0;
    diffuseColor.rgb = c;
  } else if (gEye > 0.5) {
    vec2 d = (vMapUv - 0.5) * 2.0; float r = length(d), a = atan(d.y, d.x);
    float fibre = 0.5 + 0.5 * sin(a * 37.0 + sin(a * 11.0) * 2.0 + r * 60.0), ring = smoothstep(0.150, 0.166, r);
    vec3 iris = uIris.rgb * mix(0.55, 1.35, fibre * smoothstep(0.05, 0.13, r)) * mix(1.5, 0.75, smoothstep(0.06, 0.13, r)) * (1.0 - 0.8 * smoothstep(0.128, 0.156, r));
    vec3 white = vec3(0.62, 0.56, 0.52) * mix(vec3(1.0), vec3(0.86, 0.62, 0.55), smoothstep(0.24, 0.48, r));
    diffuseColor.rgb = mix(mix(iris, white, ring), vec3(0.006), 1.0 - smoothstep(0.052, 0.062, r));
    gBump = vec2(0.0); gAo = 0.72; gRough = mix(0.05, 0.16, ring); gMetal = 0.0;
  } else {
    float p = vWeave.z < -0.5 ? 0.0 : print.b, trim = outfit.a;
    vec3 c = p < 0.5 ? mix(vColA.rgb, vColC.rgb, p * 2.0) : mix(vColC.rgb, vColB.rgb, p * 2.0 - 1.0);
    c = mix(c, vWeave.z < -0.5 ? vColB.rgb : vColC.rgb, trim);
    diffuseColor.rgb = c * (0.42 + weave.b * 1.16) * mix(1.0, outfit.b, 0.35);
    gBump = (outfit.rg * 2.0 - 1.0) * 1.15 + (weave.rg * 2.0 - 1.0) * vColC.a;
    gAo = outfit.b; gRough = clamp(vColA.a - (weave.a - 0.5) * 0.18, 0.08, 1.0); gMetal = vColB.a; gFuzz = smoothstep(0.62, 0.9, vColA.a) * (1.0 - gMetal);
  }`;
// Tangents come from screen derivatives of the shared unwrap.
const NORMAL = `
  {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vMapUv), s1 = dFdy(vMapUv);
    vec3 q1p = cross(q1, normal), q0p = cross(normal, q0), T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
    float d = max(dot(T, T), dot(B, B)), k = d == 0.0 ? 0.0 : inversesqrt(d);
    vec2 b = gBump * faceDirection;
    normal = normalize(normal + (T * b.x + B * b.y) * k);
    if (gEye > 0.5) normal = normalize(mix(normal, normalize(vNormal), 1.0));
  }`;
// Light bleeds through skin around the terminator, red furthest; cloth keeps a soft fuzz at grazing angles.
const DIRECT = `
  vec3 bleed = vec3(0.42, 0.16, 0.09) * gSkin + vec3(0.10) * gFuzz;
  float rawNL = dot(geometryNormal, directLight.direction);
  vec3 wrapped = max((vec3(rawNL) + bleed) / (1.0 + bleed), 0.0) / (1.0 + bleed * 0.6);
  float fuzz = gFuzz * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 4.0) * 0.35;
  reflectedLight.directDiffuse += (wrapped * (1.0 + fuzz)) * directLight.color * BRDF_Lambert( material.diffuseColor );`;

const swap = (src, a, b) => { if (!src.includes(a)) throw new Error("people shader hook moved: " + a); return src.replace(a, b); };

/** Shared texture uniforms, filled in once the maps arrive. */
export const MAPS = { uSkinColor: { value: null }, uSkinMaps: { value: null }, uFabric: { value: null }, uHairMap: { value: null } };

export function bodyMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.onBeforeCompile = shader => {
    bindEnv(shader); Object.assign(shader.uniforms, MAPS, uniforms);
    shader.vertexShader = swap(swap(shader.vertexShader, "#include <common>", "#include <common>" + VERTEX_PARS), "#include <begin_vertex>", "#include <begin_vertex>" + VERTEX);
    let f = swap(shader.fragmentShader, "#include <common>", "#include <common>" + FRAGMENT_PARS);
    f = swap(f, "#include <map_fragment>", MAP);
    f = swap(f, "#include <roughnessmap_fragment>", "float roughnessFactor = gRough;");
    f = swap(f, "#include <metalnessmap_fragment>", "float metalnessFactor = gMetal;");
    f = swap(f, "#include <normal_fragment_maps>", NORMAL);
    f = swap(f, "#include <lights_physical_pars_fragment>", swap(THREE.ShaderChunk.lights_physical_pars_fragment, "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );", DIRECT));
    f = swap(f, "#include <aomap_fragment>", `
      reflectedLight.indirectDiffuse *= mix(vec3(gAo), vec3(1.0, gAo, gAo) * mix(gAo, 1.0, 0.35), gSkin * 0.5);
      reflectedLight.indirectSpecular *= gAo * mix(1.0, 0.75, gSkin); reflectedLight.directDiffuse *= mix(1.0, gAo, 0.4); reflectedLight.directSpecular *= gAo;`);
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => "person";
  return m;
}

const HAIR_VERTEX_PARS = `
attribute vec4 aux;
varying vec4 vStrand;
varying vec2 vMapUv;
varying vec3 vAlong;`;
const HAIR_FRAGMENT_PARS = `
uniform sampler2D uHairMap;
uniform vec4 uHairTone;
varying vec4 vStrand;
varying vec2 vMapUv;`;
/** Strand cards: cut-out edges sharpened to a pixel, and two shifted highlights along the strand. */
export function hairMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 });
  m.onBeforeCompile = shader => {
    bindEnv(shader); Object.assign(shader.uniforms, MAPS, uniforms);
    shader.vertexShader = swap(swap(shader.vertexShader, "#include <common>", "#include <common>" + HAIR_VERTEX_PARS), "#include <begin_vertex>", "#include <begin_vertex>\n vStrand = aux / 255.0; vMapUv = uv;");
    let f = swap(shader.fragmentShader, "#include <common>", "#include <common>" + HAIR_FRAGMENT_PARS);
    f = swap(f, "#include <map_fragment>", `
      vec4 strand = texture2D(uHairMap, vMapUv);
      float lid = step(0.5, vStrand.w);
      diffuseColor.a = (strand.r - 0.42) / max(fwidth(strand.r), 0.08) + 0.5;
      diffuseColor.rgb = mix(uHairTone.rgb * (0.45 + strand.g * 1.1) * mix(0.8, 1.25, vStrand.y) * mix(1.0, 1.0 + uHairTone.a, vStrand.x), vec3(0.008, 0.006, 0.005), lid);`);
    f = swap(f, "#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.5 + (strand.g - 0.5) * 0.3, 0.8, lid);");
    // Cards are lit by the smooth head-shaped normal on both faces.
    f = swap(f, "#include <normal_fragment_maps>", "normal *= faceDirection;");
    f = swap(f, "#include <lights_physical_pars_fragment>", swap(THREE.ShaderChunk.lights_physical_pars_fragment, "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );", `
      vec3 dp1 = dFdx(geometryPosition), dp2 = dFdy(geometryPosition); vec2 du1 = dFdx(vMapUv), du2 = dFdy(vMapUv);
      vec3 T = normalize(dp1 * du2.x - dp2 * du1.x + vec3(1e-6)); vec3 H = normalize(directLight.direction + geometryViewDir);
      float lit = saturate(dot(geometryNormal, directLight.direction) * 0.65 + 0.35);
      float th = dot(T, H) + (vStrand.y - 0.5) * 0.12, s1 = pow(sqrt(max(1.0 - (th - 0.08) * (th - 0.08), 0.0)), 90.0), s2 = pow(sqrt(max(1.0 - (th + 0.12) * (th + 0.12), 0.0)), 26.0);
      reflectedLight.directDiffuse += lit * directLight.color * BRDF_Lambert(material.diffuseColor);
      reflectedLight.directSpecular += lit * directLight.color * (vec3(0.012) * s1 + material.diffuseColor * 0.30 * s2) * (1.0 - step(0.5, vStrand.w));`));
    f = swap(f, "#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vStrand.z; reflectedLight.indirectSpecular *= vStrand.z * vStrand.z * 0.6; reflectedLight.directDiffuse *= 0.35 + 0.65 * vStrand.z; reflectedLight.directSpecular *= 0.3 * vStrand.z;");
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => "person-hair";
  return m;
}
