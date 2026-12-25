// Clouds: a raymarched slab of cumulus, paid for in two ways. High and Ultra march
// the view at reduced resolution every frame and accumulate it over time. Low and
// Medium march a panorama around the camera a thin strip per frame and cross-fade
// finished ones, corrected for travel and wind since they were taken. The shadows
// that clouds drop on the ground read the same cover map.
import * as THREE from "three";
import { U } from "./env.js";
import { pass, hdrTarget, fullscreenGeometry, NOISE_GLSL } from "./post-pass.js";

export const CLOUD_BASE = 250, CLOUD_TOP = 520, CLOUD_TILE = 5200, CLOUD_FAR = 9000;

const TILE_NOISE = `
uvec3 h3(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 rnd(ivec3 c, int n, int seed) { c = ((c % n) + n) % n; return vec3(h3(uvec3(c + seed * 97))& 0xffffu) / 65535.0; }
float grad(vec3 x, int n, int seed) {
  ivec3 i = ivec3(floor(x)); vec3 f = fract(x), w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float r[8];
  for (int k = 0; k < 8; k++) { ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2); r[k] = dot(rnd(i + o, n, seed) * 2.0 - 1.0, f - vec3(o)); }
  return mix(mix(mix(r[0], r[1], w.x), mix(r[2], r[3], w.x), w.y), mix(mix(r[4], r[5], w.x), mix(r[6], r[7], w.x), w.y), w.z);
}
float worley(vec3 x, int n, int seed) {
  ivec3 i = ivec3(floor(x)); vec3 f = fract(x); float d = 1.0;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    ivec3 o = ivec3(a, b, c); vec3 q = vec3(o) + rnd(i + o, n, seed) - f; d = min(d, dot(q, q));
  }
  return 1.0 - sqrt(d);
}
float gfbm(vec3 p, int n, int oct, int seed) { float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { if (i >= oct) break; v += a * grad(p * float(n), n, seed + i); n *= 2; a *= 0.5; } return v; }
float wfbm(vec3 p, int n, int seed) { return worley(p * float(n), n, seed) * 0.625 + worley(p * float(n * 2), n * 2, seed + 1) * 0.25 + worley(p * float(n * 4), n * 4, seed + 2) * 0.125; }
`;
const MAP_FRAG = `${TILE_NOISE}
varying vec2 vUv;
void main() {
  vec3 p = vec3(vUv, 0.0);
  float w = wfbm(p + 0.03 * gfbm(p, 4, 3, 40), 6, 3), g = gfbm(p + 0.5, 5, 5, 11) * 0.5 + 0.5;
  float cumulus = clamp((w * 0.62 + g * 0.62 - 0.455) * 3.36, 0.0, 1.0);
  float billow = clamp(wfbm(p, 12, 21) * 1.35 - 0.22, 0.0, 1.0);
  vec3 q = vec3(vUv * vec2(1.0, 1.0), 0.0) + vec3(gfbm(p, 2, 4, 60), gfbm(p, 3, 4, 61), 0.0) * 0.16;
  float streak = gfbm(q, 5, 5, 71) * 0.9 + 0.32 * grad(vec3(q.x * 4.0, q.y * 24.0, 0.0), 24, 72) + 0.18 * grad(vec3(q.x * 8.0, q.y * 56.0, 0.0), 56, 73);
  gl_FragColor = vec4(cumulus, billow, clamp(streak * 0.9 + 0.5, 0.0, 1.0), clamp(gfbm(p, 9, 5, 90) * 1.1 + 0.5, 0.0, 1.0));
}`;
const VOLUME_FRAG = `${TILE_NOISE}
varying vec2 vUv; uniform float uSlice;
void main() {
  vec3 p = vec3(vUv, uSlice);
  float w = wfbm(p, 4, 5), g = gfbm(p, 4, 4, 17) * 0.5 + 0.5;
  gl_FragColor = vec4(clamp(mix(w, 1.0, g * 0.62) * 1.25 - 0.32, 0.0, 1.0), clamp(wfbm(p, 6, 31) * 1.3 - 0.2, 0.0, 1.0), 0.0, 1.0);
}`;

/** `cloudCover(xz, lod)` → 0..1; needs uCloudMap and uCloudWind (both live in U). */
export const CLOUD_GLSL = `
uniform sampler2D uCloudMap;
uniform vec4 uCloudWind;
float cloudCover(vec2 xz, float lod) {
  vec2 p = (xz + uCloudWind.xy) * ${(1 / CLOUD_TILE).toExponential(6)};
  float n = textureLod(uCloudMap, p, lod).r * 0.74 + textureLod(uCloudMap, p * 2.7 + 0.37, lod).a * 0.3;
  return smoothstep(1.0 - uCloudWind.z, 1.32 - uCloudWind.z * 0.92, n);
}`;
U.uCloudMap = { value: null };
U.uCloudWind = { value: new THREE.Vector4(0, 0, 0.42, 0.6) };   // drift x, drift z (m), cover 0..1, ground shadow strength

// Panorama mapping: u is azimuth, v elevation with most rows near the horizon.
// span 0 covers the upper half only (camera under the clouds), 1 the full sphere.
const PANO = `
vec3 panoDir(vec2 uv, float span) {
  float s = uv.y * 2.0 - 1.0, e = span < 0.5 ? pow(uv.y, 1.5) : sign(s) * pow(abs(s), 1.25);
  float a = uv.x * 6.2831853; e *= 1.5707963;
  return vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
}
vec2 panoUv(vec3 d, float span) {
  float e = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
  return vec2(atan(d.z, d.x) / 6.2831853, clamp(span < 0.5 ? pow(max(e, 0.0), 0.6666667) : sign(e) * pow(abs(e), 0.8) * 0.5 + 0.5, 0.002, 0.998));
}`;
const RAY = `
varying vec2 vUv;
uniform vec3 uEye, uForward, uRight, uUp;
vec3 ray() { vec2 n = vUv * 2.0 - 1.0; return normalize(uForward + uRight * n.x + uUp * n.y); }`;

const MARCH_FRAG = haze => `
precision highp sampler3D;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDist;
uniform vec3 uEye, uForward, uRight, uUp;
uniform mat4 uPrevVP;
uniform sampler3D uVolume;
uniform sampler2D uHistory;
uniform vec3 uSunDir, uSunColor, uSkyColor, uHorizonColor, uSunGlow, uGround;
uniform vec4 uHaze, uBolt;
uniform float uFrame, uKeep, uTime, uDense;
#ifdef PANORAMA
uniform vec3 uShift; uniform float uSpan, uOldSpan;
${PANO}
#endif
${CLOUD_GLSL}${NOISE_GLSL}${haze}
const float B = ${CLOUD_BASE}.0, H = ${CLOUD_TOP - CLOUD_BASE}.0;
float shape(vec3 p, float h, out float soft) {
  float c = cloudCover(p.xz, 0.0); soft = 0.0;
  if (c < 0.02 || h <= 0.0 || h >= 1.0) return 0.0;
  float top = mix(0.22, 1.0, c * c), m = c * smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(top * 0.45, top, h));
  float s = texture(uVolume, vec3(p.x + uCloudWind.x, p.y, p.z + uCloudWind.y) * 0.0027).r;
  soft = m;
  return clamp((s - 1.0 + m) / max(m, 0.05), 0.0, 1.0) * m;
}
float erode(vec3 p, float d, float h) {
  float w = texture(uVolume, (vec3(p.x + uCloudWind.x * 1.15, p.y - uTime * 1.2, p.z + uCloudWind.y * 1.15)) * 0.0113).g * 0.72 + texture(uVolume, p * 0.031).g * 0.28;
  float k = mix(w, 1.0 - w, clamp(h * 6.0, 0.0, 1.0)) * 0.5;
  return clamp((d - k) / (1.0 - k), 0.0, 1.0);
}
float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
void main() {
#ifdef PANORAMA
  vec3 dir = panoDir(vUv, uSpan);
#else
  vec3 dir = normalize(uForward + uRight * (vUv.x * 2.0 - 1.0) + uUp * (vUv.y * 2.0 - 1.0));
#endif
  float iy = 1.0 / (abs(dir.y) < 1e-4 ? 1e-4 : dir.y);
  float a = (B - uEye.y) * iy, b = (B + H - uEye.y) * iy;
  float t0 = max(0.0, min(a, b)), t1 = min(max(a, b), ${CLOUD_FAR}.0);
  vec4 acc = vec4(0.0, 0.0, 0.0, 1.0); float distSum = 0.0, wSum = 0.0;
  if (t1 > t0) {
    float mu = dot(dir, uSunDir);
    float ph = min(mix(hg(mu, 0.62), hg(mu, -0.18), 0.55), 3.2), ph2 = mix(1.0, ph, 0.3);
    float jitter = fract(ign(gl_FragCoord.xy) + uFrame * 0.61803399);
#ifdef PANORAMA
    jitter = 0.3 + 0.4 * jitter;
#endif
    float t = t0, step0 = clamp(t0 * STRIDE, 11.0, 150.0); t += step0 * jitter;
    float sigma = 0.062 * uDense; int empty = 0;
    for (int i = 0; i < STEPS; i++) {
      if (t > t1 || acc.a < 0.02) break;
      float dt = clamp(t * STRIDE, 11.0, 150.0);
      vec3 p = uEye + dir * t; float h = (p.y - B) / H, soft;
      float d = shape(p, h, soft);
      if (d > 0.0) d = erode(p, d, h);
      if (d <= 0.003) { empty++; t += soft > 0.05 ? dt : dt * (empty > 2 ? 2.0 : 1.4); continue; }
      if (empty > 2) t -= dt * 0.5;
      empty = 0;
      float tau = 0.0, s = 14.0, o;
      for (int j = 0; j < 4; j++) { vec3 q = p + uSunDir * s; tau += shape(q, (q.y - B) / H, o) * s * 1.05; s *= 2.1; }
      tau *= sigma * 0.8;
      float beer = exp(-tau) * ph * 1.15 + 0.42 * exp(-tau * 0.3) * ph2 + 0.12 * exp(-tau * 0.07);
      beer *= 1.0 - 0.45 * exp(-d * sigma * 90.0);
      vec3 light = uSunColor * beer * 0.86 + uSkyColor * (0.30 + 0.85 * h) * (0.55 + 0.6 * exp(-soft * 2.2 * uDense * (1.0 - h))) + uGround * (1.0 - h) * 0.55;
      light += vec3(0.75, 0.85, 1.0) * uBolt.w * exp(-length(p - uBolt.xyz) / 260.0);
      float tr = exp(-d * sigma * dt), w = acc.a * (1.0 - tr);
      acc.rgb += light * w; acc.a *= tr;
      distSum += t * w; wSum += w; t += dt;
    }
  }
  #ifdef PANORAMA
  float dist = mix(max(t0, 700.0), distSum / max(wSum, 1e-3), smoothstep(0.0, 0.25, wSum));
#else
  float dist = wSum > 0.001 ? distSum / wSum : min(max(t0, 60.0), ${CLOUD_FAR}.0);
#endif
  float cover = 1.0 - acc.a;
  if (cover > 0.001) {
    float hz = hazeAmount(uEye, uEye + dir * dist, uHaze);
    hz = max(hz, smoothstep(${CLOUD_FAR}.0 * 0.45, ${CLOUD_FAR}.0 * 0.95, dist));
    acc.rgb = mix(acc.rgb, hazeColor(dir, uSunDir, uHorizonColor, uSunGlow) * cover, hz);
    float fade = smoothstep(${CLOUD_FAR}.0 * 0.7, ${CLOUD_FAR}.0, dist); acc.rgb *= 1.0 - fade; acc.a = mix(acc.a, 1.0, fade);
  }
#ifdef PANORAMA
  if (uKeep > 0.0) { vec2 old = panoUv(normalize(dir * dist + uShift), uOldSpan); acc = mix(acc, textureLod(uHistory, old, 0.0), uKeep); }
#else
  vec4 prev = uPrevVP * vec4(uEye + dir * dist, 1.0);
  vec2 puv = prev.xy / prev.w * 0.5 + 0.5;
  bool ok = prev.w > 0.0 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)));
  if (ok) { vec4 old = textureLod(uHistory, puv, 0.0); acc = mix(acc, old, uKeep); }
#endif
  outColor = acc; outDist = vec4(dist, 0.0, 0.0, 1.0);
}`;

const COMPOSITE_FRAG = `
uniform sampler2D uClouds, uDist; uniform mat4 projectionMatrix; uniform float uFarDepth;
${RAY}
void main() {
  vec4 c = textureLod(uClouds, vUv, 0.0);
  if (c.a > 0.995) discard;
  float z = textureLod(uDist, vUv, 0.0).r * dot(ray(), uForward);
  vec4 clip = projectionMatrix * vec4(0.0, 0.0, -max(z, 0.5), 1.0);
  gl_FragDepth = min(clip.z / clip.w * 0.5 + 0.5, 0.9999999);
  gl_FragColor = c;
}`;

const PANO_COMPOSITE_FRAG = `
uniform sampler2D uNew, uOld, uNewDist, uOldDist;
uniform vec3 uNewShift, uOldShift, uFlash; uniform vec2 uSpans; uniform float uMix;
#ifdef SURROUND
uniform mat4 projectionMatrix;
#endif
${RAY}${PANO}
vec4 look(sampler2D img, sampler2D far, vec3 dir, vec3 shift, float span, out float dist) {
  vec2 uv = panoUv(dir, span); dist = textureLod(far, uv, 0.0).r;
  // Travel since the panorama was taken, with the distance softened so silhouettes do not tear.
  float d = (dist + textureLod(far, uv + vec2(0.012, 0.004), 0.0).r + textureLod(far, uv + vec2(-0.012, -0.004), 0.0).r + textureLod(far, uv + vec2(0.005, -0.03), 0.0).r + textureLod(far, uv + vec2(-0.005, 0.03), 0.0).r) * 0.2;
  return textureLod(img, panoUv(normalize(dir * clamp(d, 160.0, 2500.0) + shift), span), 0.0);
}
void main() {
  vec3 dir = ray(); float da, db;
  vec4 c = look(uNew, uNewDist, dir, uNewShift, uSpans.x, da), o = look(uOld, uOldDist, dir, uOldShift, uSpans.y, db);
  if (uSpans.y < 0.5 && dir.y < 0.0) o = c;
  c = mix(o, c, uMix);
  if (c.a > 0.995) discard;
#ifdef SURROUND
  vec4 clip = projectionMatrix * vec4(0.0, 0.0, -max(da * dot(dir, uForward), 0.5), 1.0);
  gl_FragDepth = min(clip.z / clip.w * 0.5 + 0.5, 0.9999999);
#else
  if (dir.y < 0.0) discard;
#endif
  gl_FragColor = vec4(c.rgb + uFlash * (1.0 - c.a), c.a);
}`;

export function createClouds({ renderer, scene, quality, haze }) {
  const map = new THREE.WebGLRenderTarget(512, 512, {
    depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
  });
  map.texture.name = "cloud-map";
  U.uCloudMap.value = map.texture;
  const mapPass = pass("cloud-map", MAP_FRAG);

  const view = {
    uEye: { value: new THREE.Vector3() }, uForward: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() },
    uGround: { value: new THREE.Color() }, uBolt: { value: new THREE.Vector4() }, uDense: { value: 1 },
  };
  const quad = new THREE.Mesh(fullscreenGeometry());
  quad.frustumCulled = false; quad.matrixAutoUpdate = false; quad.renderOrder = -5; quad.name = "clouds";
  scene.add(quad);
  const blend = {
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
  const vert = z => `varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, ${z}, 1.0); }`;
  const head = "precision highp float;\nprecision highp int;\n";
  let march = null, composite = null, near = null, a = null, b = null, mode = "", frame = 0, fresh = true, ready = false, panos = [], strip = 0;
  const STRIPS = 48, flash = { value: new THREE.Vector3() };
  const volume = new THREE.WebGL3DRenderTarget(64, 64, 64, { depthBuffer: false, format: THREE.RGFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  volume.texture.wrapS = volume.texture.wrapT = volume.texture.wrapR = THREE.RepeatWrapping;
  const prevVP = new THREE.Matrix4(), prevEye = new THREE.Vector3(), size = new THREE.Vector2(), wind = U.uCloudWind.value;

  function bake() {
    mapPass.render(renderer, map);
    const slice = pass("cloud-volume", VOLUME_FRAG, { uSlice: { value: 0 } });
    for (let i = 0; i < 64; i++) { slice.uniforms.uSlice.value = (i + 0.5) / 64; slice.render(renderer, volume, true, i); }
    slice.dispose();
    ready = true; fresh = true;
  }
  function target(w, h, options) {
    const t = hdrTarget(renderer, w, h, { count: 2, ...options });
    t.textures[1].format = THREE.RedFormat;
    return t;
  }
  function release() {
    march?.dispose(); composite?.dispose(); near?.dispose(); a?.dispose(); b?.dispose();
    for (const p of panos) p.target.dispose();
    march = composite = near = a = b = null; panos = [];
  }
  function setup() {
    const next = quality.settings.clouds === "volume" ? "volume" : quality.tier === "low" ? "panorama-low" : "panorama";
    if (next === mode) return;
    release();
    mode = next; fresh = true;
    const vertex = "out vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
    const common = { ...U, ...view, uVolume: { value: volume.texture }, uHistory: { value: null }, uFrame: { value: 0 }, uKeep: { value: 0 } };
    if (mode === "volume") {
      march = pass("cloud-march", MARCH_FRAG(haze), { ...common, uPrevVP: { value: prevVP } }, { glslVersion: THREE.GLSL3, defines: { STEPS: 44, STRIDE: "0.034" }, vertexShader: vertex });
      composite = new THREE.ShaderMaterial({ name: "cloud-composite", uniforms: { ...view, uClouds: { value: null }, uDist: { value: null } }, vertexShader: vert("0.0"), fragmentShader: head + COMPOSITE_FRAG, ...blend });
      return;
    }
    const w = mode === "panorama" ? 1536 : 1024, h = mode === "panorama" ? 512 : 384;
    panos = [0, 1, 2].map(() => {
      const t = target(w, h, { wrapS: THREE.RepeatWrapping });
      t.scissorTest = true;
      return { target: t, eye: new THREE.Vector3(), wind: new THREE.Vector4(), span: 0 };
    });
    march = pass("cloud-panorama", MARCH_FRAG(haze), {
      ...common, uEye: { value: null }, uCloudWind: { value: null }, uShift: { value: new THREE.Vector3() }, uSpan: { value: 0 }, uOldSpan: { value: 0 },
    }, { glslVersion: THREE.GLSL3, defines: { STEPS: mode === "panorama" ? 64 : 48, STRIDE: "0.019", PANORAMA: 1 }, vertexShader: vertex });
    const uniforms = {
      ...view, uNew: { value: null }, uOld: { value: null }, uNewDist: { value: null }, uOldDist: { value: null }, uFlash: flash,
      uNewShift: { value: new THREE.Vector3() }, uOldShift: { value: new THREE.Vector3() }, uSpans: { value: new THREE.Vector2() }, uMix: { value: 1 },
    };
    composite = new THREE.ShaderMaterial({ name: "cloud-panorama-far", uniforms, vertexShader: vert("0.9999999"), fragmentShader: head + PANO_COMPOSITE_FRAG, ...blend });
    near = new THREE.ShaderMaterial({ name: "cloud-panorama-near", defines: { SURROUND: 1 }, uniforms, vertexShader: vert("0.0"), fragmentShader: head + PANO_COMPOSITE_FRAG, ...blend });
  }
  // Clouds sit still in (world + wind) space, so both travel and drift are one offset.
  const shift = (from, to, out) => out.set(to.eye.x + to.wind.x - from.eye.x - from.wind.x, to.eye.y - from.eye.y, to.eye.z + to.wind.y - from.eye.z - from.wind.y);
  const here = { eye: view.uEye.value, wind };
  /** panos: [being drawn, newest finished, the one before]. */
  function begin() {
    const p = panos[0], u = march.uniforms;
    p.eye.copy(here.eye); p.wind.copy(wind); p.span = here.eye.y > CLOUD_BASE - 70 ? 1 : 0;
    strip = 0;
    u.uEye.value = p.eye; u.uCloudWind.value = p.wind; u.uSpan.value = p.span; u.uFrame.value = frame++ % 64;
    u.uHistory.value = panos[1].target.textures[0]; u.uOldSpan.value = panos[1].span; shift(panos[1], p, u.uShift.value);
    u.uKeep.value = fresh || panos[1].span < p.span ? 0 : 0.65;
  }
  function draw(count) {
    const t = panos[0].target, x0 = Math.round(strip * t.width / STRIPS), x1 = Math.round(Math.min(STRIPS, strip + count) * t.width / STRIPS);
    t.scissor.set(x0, 0, x1 - x0, t.height);
    march.render(renderer, t);
    strip += count;
  }
  function panorama() {
    if (fresh) { begin(); draw(STRIPS); panos.unshift(panos.pop()); begin(); draw(STRIPS); panos.unshift(panos.pop()); fresh = false; begin(); }
    else {
      const p = panos[1], far = p.eye.distanceTo(here.eye);
      draw(far > 25 || (here.eye.y > CLOUD_BASE - 70) !== (p.span === 1) ? 4 : far > 8 ? 2 : 1);
      if (strip >= STRIPS) { panos.unshift(panos.pop()); begin(); }
    }
    const u = composite.uniforms, c = panos[1], o = panos[2];
    u.uNew.value = c.target.textures[0]; u.uNewDist.value = c.target.textures[1]; u.uOld.value = o.target.textures[0]; u.uOldDist.value = o.target.textures[1];
    u.uSpans.value.set(c.span, o.span); u.uMix.value = Math.min(1, strip / (STRIPS - 4));
    shift(c, here, u.uNewShift.value); shift(o, here, u.uOldShift.value);
    const glow = view.uBolt.value.w * 0.12; flash.value.set(glow * 0.75, glow * 0.85, glow);
    quad.material = c.span ? near : composite;
    quad.visible = wind.z > 0.02;
  }
  return {
    view,
    /** Call after the camera is final for the frame. `hidden` skips all cloud work (under water, deep in a cave). */
    update(camera, hidden = false) {
      setup();
      if (hidden) { quad.visible = false; fresh = true; return; }
      if (!ready) bake();
      const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, tx = 1 / p[0], ty = 1 / p[5];
      view.uEye.value.setFromMatrixPosition(camera.matrixWorld);
      view.uRight.value.set(e[0] * tx, e[1] * tx, e[2] * tx);
      view.uUp.value.set(e[4] * ty, e[5] * ty, e[6] * ty);
      view.uForward.value.set(-e[8], -e[9], -e[10]);
      if (mode !== "volume") { panorama(); return; }
      renderer.getDrawingBufferSize(size);
      const div = quality.tier === "ultra" ? 2 : 3, w = Math.ceil(size.x / div), h = Math.ceil(size.y / div);
      if (!a || a.width !== w || a.height !== h) { a?.dispose(); b?.dispose(); a = target(w, h); b = target(w, h); fresh = true; }
      const u = march.uniforms;
      u.uFrame.value = frame++ % 64;
      u.uHistory.value = b.textures[0];
      u.uKeep.value = fresh ? 0 : Math.max(0.6, 0.9 - prevEye.distanceTo(view.uEye.value) * 0.03);
      march.render(renderer, a);
      prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); prevEye.copy(view.uEye.value);
      composite.uniforms.uClouds.value = a.textures[0];
      composite.uniforms.uDist.value = a.textures[1];
      quad.material = composite; quad.visible = true;
      [a, b] = [b, a]; fresh = false;
    },
    cut() { fresh = true; },
    restore() { ready = false; },
    state() { const t = b || panos[0]?.target; return { mode, size: t ? [t.width, t.height] : null }; },
    dispose() { release(); volume.dispose(); map.dispose(); quad.removeFromParent(); },
  };
}
