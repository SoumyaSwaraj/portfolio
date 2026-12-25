// Shared environment state. One set of uniform objects is bound by reference
// into every material, so the sun, wind, haze and wetness always agree.
import * as THREE from "three";

export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.45, 0.5, 0.35).normalize() }, // towards the key light (sun, or moon at night)
  uSunColor: { value: new THREE.Color(1, 0.93, 0.82) },               // linear, already scaled by intensity
  uSkyColor: { value: new THREE.Color(0.35, 0.52, 0.85) },            // zenith ambient, linear
  uHorizonColor: { value: new THREE.Color(0.72, 0.8, 0.9) },          // haze in-scatter away from the sun, linear
  uSunGlow: { value: new THREE.Color(1, 0.8, 0.55) },                 // haze in-scatter towards the sun, linear
  uHaze: { value: new THREE.Vector4(0.00042, 0.011, -3, 1) },         // density, height falloff, base y, max opacity
  uWind: { value: new THREE.Vector4(0.8, 0.6, 0.45, 0) },             // dir.x, dir.z, strength 0..1, gust phase
  uWet: { value: 0 },                                                 // 0 dry .. 1 soaked
  uNight: { value: 0 },                                               // 0 day .. 1 night
  uPlayer: { value: new THREE.Vector3() },                            // grass bends away from here
};

/** Plain (non-GPU) state. Owned by sky.js; everyone else reads. */
export const env = { hour: 16.6, dayLength: 1500, paused: false, weather: "clear", cloud: 0.35, rain: 0, exposure: 1, medium: "air" };

// Every fogged material gets height haze tinted by the sun instead of flat fog.
THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vHazePos;
#endif`;
THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vHazePos = (inverse(viewMatrix) * vec4(mvPosition.xyz, 1.0)).xyz;
#endif`;
export const HAZE_GLSL = `
vec3 hazeColor(vec3 dir, vec3 sunDir, vec3 horizon, vec3 glow) {
  float s = max(dot(dir, sunDir), 0.0);
  return horizon + glow * (0.18 * s * s + 0.55 * pow(s, 9.0));
}
float hazeAmount(vec3 cam, vec3 p, vec4 haze) {
  vec3 d = p - cam; float dist = length(d);
  float k = haze.y * d.y;
  float h = exp(-haze.y * max(cam.y - haze.z, 0.0)) * (abs(k) > 1e-4 ? (1.0 - exp(-k)) / k : 1.0);
  return haze.w * (1.0 - exp(-haze.x * dist * clamp(h, 0.0, 8.0) - dist * haze.x * 0.12));
}`;
THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vHazePos;
  uniform vec3 uSunDir, uHorizonColor, uSunGlow;
  uniform vec4 uHaze;
  ${HAZE_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb,
    hazeColor(normalize(vHazePos - cameraPosition), uSunDir, uHorizonColor, uSunGlow),
    hazeAmount(cameraPosition, vHazePos, uHaze));
#endif`;
// Tone mapping and fog happen in linear HDR; post.js applies ACES at the end.

/** Call first inside any custom onBeforeCompile. */
export function bindEnv(shader) { for (const key in U) shader.uniforms[key] ??= U[key]; }
/** Spread into ShaderMaterial uniforms: {...envUniforms(), mine: {value: 1}}. ShaderMaterials using fog also need fogColor/fogNear/fogFar/fogDensity, included here. */
export function envUniforms() {
  return { ...U, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, fogNear: { value: 1 }, fogFar: { value: 2000 } };
}
// Built-in materials pick up the shared uniforms without any extra call.
THREE.Material.prototype.onBeforeCompile = function (shader) { bindEnv(shader); };

/** 4x4 Bayer discard for LOD cross-fades. Define `float fade` (1 = solid, negative = complementary fade) first. */
export const DITHER_GLSL = `
float bayer4(vec2 p) {
  vec2 a = mod(floor(p), 2.0), b = mod(floor(p * 0.5), 2.0);
  float x = mod(a.x + a.y, 2.0), y = mod(b.x + b.y, 2.0);
  return (x * 8.0 + a.y * 4.0 + y * 2.0 + b.y + 0.5) / 16.0;
}
void ditherFade(float fade, vec2 frag) {
  if (fade >= 0.0 ? bayer4(frag) > fade : bayer4(frag) < 1.0 + fade) discard;
}`;
