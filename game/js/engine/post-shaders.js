// Shader sources for post.js.
import { NOISE_GLSL } from "./post-pass.js";

// Reads a depth texture whose used area is the bottom-left uSize pixels.
export const DEPTH_GLSL = `
uniform highp sampler2D uDepth;
uniform vec4 uCam;   // near, far, 1/proj[0], 1/proj[5]
float viewDist(float d) { return uCam.x * uCam.y / (uCam.y - d * (uCam.y - uCam.x)); }`;

/** Half-resolution ambient occlusion (r), contact shadow (g) and view distance (b). */
export const AO_FRAG = `
varying vec2 vUv;
${DEPTH_GLSL}${NOISE_GLSL}
uniform vec2 uSize; uniform vec3 uSunView; uniform float uPhase, uRadius, uContact;
vec3 texelAt(ivec2 p) {
  float z = viewDist(texelFetch(uDepth, p, 0).r);
  return vec3((((vec2(p) + 0.5) / uSize) * 2.0 - 1.0) * uCam.zw * z, -z);
}
vec3 at(vec2 uv) { return texelAt(ivec2(clamp(uv, vec2(0.0), vec2(0.99999)) * uSize)); }
void main() {
  // Whole texels here: half-pixel uvs land on texel borders and round either way.
  ivec2 c = min(ivec2(gl_FragCoord.xy) * 2, ivec2(uSize) - 1), e = ivec2(uSize) - 1;
  vec3 P = texelAt(c); float z = -P.z;
  if (z > 420.0) { gl_FragColor = vec4(1.0, 1.0, z, 1.0); return; }
  vec3 l = P - texelAt(max(c - ivec2(1, 0), ivec2(0))), r = texelAt(min(c + ivec2(1, 0), e)) - P, d = P - texelAt(max(c - ivec2(0, 1), ivec2(0))), u = texelAt(min(c + ivec2(0, 1), e)) - P;
  vec3 N = normalize(cross(c.x > 0 && (abs(l.z) < abs(r.z) || c.x == e.x) ? l : r, c.y > 0 && (abs(d.z) < abs(u.z) || c.y == e.y) ? d : u));
  P += N * z * 0.0012;
  float seed = fract(ign(gl_FragCoord.xy) + uPhase), ao = 0.0;
  float reach = uRadius * (1.0 + z * 0.02), pix = min(reach / (z * uCam.w * 2.0), 0.16);
  for (int i = 0; i < AO_SAMPLES; i++) {
    float f = (float(i) + seed) / float(AO_SAMPLES), a = 6.2831853 * (seed + float(i) * 0.38196601);
    vec3 v = at(vUv + vec2(cos(a) * uCam.w / uCam.z, sin(a)) * pix * (0.06 + 0.94 * f * f)) - P;
    float vv = dot(v, v), vn = max(dot(v, N) - 0.018 * (1.0 + z * 0.05), 0.0), k = max(reach * reach - vv, 0.0) / (reach * reach);
    ao += k * vn / sqrt(vv + 1e-4) * (0.55 + 0.45 * f) * 1.55;
  }
  ao = clamp(1.0 - 1.8 * ao / float(AO_SAMPLES), 0.0, 1.0);
  ao = mix(ao * ao * 0.35 + ao * 0.65, 1.0, smoothstep(140.0, 400.0, z));
  float shade = 1.0;
  if (uContact > 0.0 && z < 45.0 && dot(N, uSunView) > 0.05) {
    float len = min(0.10 + z * 0.028, 0.9);
    for (int i = 0; i < 7; i++) {
      vec3 q = P + uSunView * len * (float(i) + 0.35 + 0.65 * seed) / 7.0;
      vec2 n = q.xy / (-q.z * uCam.zw) * 0.5 + 0.5;
      if (n.x < 0.0 || n.x > 1.0 || n.y < 0.0 || n.y > 1.0) break;
      float gap = -q.z - -at(n).z;
      if (gap > 0.012 + z * 0.0016 && gap < 0.16 + len * 0.45) { shade = 1.0 - (1.0 - float(i) / 7.0) * uContact; break; }
    }
    shade = mix(shade, 1.0, smoothstep(25.0, 45.0, z));
  }
  gl_FragColor = vec4(ao, shade, z, 1.0);
}`;

export const AO_BLUR_FRAG = `
varying vec2 vUv; uniform sampler2D uAo; uniform vec2 uTexel, uMax;
void main() {
  vec3 c = textureLod(uAo, min(vUv * uMax, uMax), 0.0).rgb; vec2 sum = c.rg; float w = 1.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.39996; vec2 o = vec2(cos(a), sin(a)) * sqrt(float(i) + 1.0) * 0.95;
    vec3 s = textureLod(uAo, clamp(vUv * uMax + o * uTexel, vec2(0.0), uMax), 0.0).rgb;
    float k = max(0.0, 1.0 - abs(s.z - c.z) / (0.06 * c.z + 0.05)); sum += s.rg * k; w += k;
  }
  gl_FragColor = vec4(sum / w, c.z, 1.0);
}`;

/** Temporal resolve. Input may be smaller than the output: jitter plus history rebuilds the detail. */
export const TAA_FRAG = `
varying vec2 vUv;
${DEPTH_GLSL}${NOISE_GLSL}
uniform sampler2D uColor, uHistory, uAo;
uniform vec2 uSize, uJitter, uOut, uAoMax; uniform vec4 uHaze; uniform mat4 uReproject; uniform float uFeedback, uAoOn;
vec3 toY(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * (c.r - c.b), -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 toRgb(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
vec3 squash(vec3 c) { c = min(max(c, 0.0), vec3(400.0)); return c / (1.0 + lum(c)); }
vec3 expand(vec3 c) { return c / max(1.0 - lum(c), 0.0025); }
vec3 history(vec2 uv) {
  vec2 p = uv * uOut, tc = floor(p - 0.5) + 0.5, f = p - tc, f2 = f * f, f3 = f2 * f;
  vec2 w0 = f2 - 0.5 * (f3 + f), w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w3 = 0.5 * (f3 - f2), w2 = 1.0 - w0 - w1 - w3, w12 = w1 + w2;
  vec2 a = (tc - 1.0) / uOut, b = (tc + w2 / w12) / uOut, c = (tc + 2.0) / uOut;
  vec4 s = vec4(textureLod(uHistory, vec2(b.x, a.y), 0.0).rgb, 1.0) * w12.x * w0.y + vec4(textureLod(uHistory, vec2(a.x, b.y), 0.0).rgb, 1.0) * w0.x * w12.y
    + vec4(textureLod(uHistory, b, 0.0).rgb, 1.0) * w12.x * w12.y + vec4(textureLod(uHistory, vec2(c.x, b.y), 0.0).rgb, 1.0) * w3.x * w12.y + vec4(textureLod(uHistory, vec2(b.x, c.y), 0.0).rgb, 1.0) * w12.x * w3.y;
  return max(s.rgb / s.a, 0.0);
}
vec3 clipTo(vec3 h, vec3 mid, vec3 ext) { vec3 v = h - mid, a = abs(v / max(ext, vec3(1e-5))); float m = max(a.x, max(a.y, a.z)); return m > 1.0 ? mid + v / m : h; }
void main() {
  vec2 p = vUv * uSize + uJitter; ivec2 base = ivec2(floor(p)), top = ivec2(uSize) - 1;
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), cur = vec3(0.0); float ws = 0.0, best = 1.0, near = 0.0; ivec2 pick = clamp(base, ivec2(0), top);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(base + ivec2(x, y), ivec2(0), top);
    vec3 c = toY(squash(texelFetch(uColor, q, 0).rgb)); m1 += c; m2 += c * c;
    vec2 d = vec2(base + ivec2(x, y)) + 0.5 - p; float w = exp(-2.4 * dot(d, d)); cur += c * w; ws += w; near = max(near, w);
    float z = texelFetch(uDepth, q, 0).r; if (z < best) { best = z; pick = q; }
  }
  cur /= ws; m1 /= 9.0; vec3 dev = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
  if (uAoOn > 0.5) {
    float z = viewDist(texelFetch(uDepth, clamp(base, ivec2(0), top), 0).r);
    vec3 a = textureLod(uAo, vUv * uAoMax, 0.0).rgb;
    float k = max(0.0, 1.0 - abs(a.z - z) / (0.12 * z + 0.1)), bright = smoothstep(0.35, 0.8, cur.x);
    k *= exp(-uHaze.x * z * 1.4);   // haze in front of a corner is not darkened by it
    float ao = mix(1.0, mix(a.r, 1.0, bright * 0.45) * a.g, k);
    vec3 full = toY(squash(expand(toRgb(cur)) * ao)); float gain = full.x / max(cur.x, 1e-4);
    cur = full; m1 *= gain; dev *= gain;
  }
  vec4 clip = vec4(vUv * 2.0 - 1.0, best * 2.0 - 1.0, 1.0), prev = uReproject * clip;
  vec2 huv = prev.xy / prev.w * 0.5 + 0.5;
  vec3 col = cur;
  if (uFeedback > 0.0 && huv.x > 0.0 && huv.y > 0.0 && huv.x < 1.0 && huv.y < 1.0) {
    vec3 h = toY(squash(history(huv)));
    // The player's own body, car or plane rides with the camera, so its true
    // history sits at the same screen position, not where the still world went.
    vec2 move = (huv - vUv) * uOut; float speed = length(move);
    if (speed > 1.0) { vec3 still = toY(squash(textureLod(uHistory, vUv, 0.0).rgb)); if (dot(abs(still - m1), vec3(1.0, 2.0, 2.0)) < 0.6 * dot(abs(h - m1), vec3(1.0, 2.0, 2.0))) h = still; }
    h = clipTo(h, m1, dev * mix(1.5, 1.05, clamp(speed * 0.08, 0.0, 1.0)) + 0.002);
    float a = mix(1.0 - uFeedback, 0.18, clamp(speed * 0.015, 0.0, 1.0)) * mix(0.55, 1.35, near);
    col = mix(h, cur, clamp(a, 0.03, 1.0));
  }
  gl_FragColor = vec4(max(expand(toRgb(col)), 0.0), 1.0);
}`;

/** Bloom chain. The first step also stores a sky mask in alpha for the god rays. */
export const DOWN_FRAG = `
varying vec2 vUv;
uniform sampler2D uSrc; uniform vec2 uTexel, uMax;
#ifdef FIRST
uniform highp sampler2D uDepth; uniform vec2 uDepthMax; uniform float uThreshold;
#endif
vec4 s(vec2 o) { return textureLod(uSrc, clamp(vUv * uMax + o * uTexel, uTexel * 0.5, uMax - uTexel * 0.5), 0.0); }
void main() {
#ifdef FIRST
  vec3 a = s(vec2(-1.0, -1.0)).rgb, b = s(vec2(1.0, -1.0)).rgb, c = s(vec2(-1.0, 1.0)).rgb, d = s(vec2(1.0, 1.0)).rgb;
  // Weighting by brightness stops one hot pixel from flickering across the screen.
  vec4 l = 1.0 / (1.0 + vec4(max(a.r, max(a.g, a.b)), max(b.r, max(b.g, b.b)), max(c.r, max(c.g, c.b)), max(d.r, max(d.g, d.b))) / uThreshold);
  vec3 v = min((a * l.x + b * l.y + c * l.z + d * l.w) / dot(l, vec4(1.0)), vec3(120.0));
  float far = step(0.99999, textureLod(uDepth, vUv * uDepthMax, 0.0).r);
  gl_FragColor = vec4(v, far);
#else
  vec4 v = s(vec2(0.0)) * 0.125 + (s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) * 0.125
    + (s(vec2(-2.0, 0.0)) + s(vec2(2.0, 0.0)) + s(vec2(0.0, -2.0)) + s(vec2(0.0, 2.0))) * 0.0625 + (s(vec2(-2.0, -2.0)) + s(vec2(2.0, -2.0)) + s(vec2(-2.0, 2.0)) + s(vec2(2.0, 2.0))) * 0.03125;
  gl_FragColor = v;
#endif
}`;
export const UP_FRAG = `
varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uMix;
void main() {
  vec2 t = uTexel;
  vec3 c = textureLod(uSrc, vUv, 0.0).rgb * 4.0;
  c += (textureLod(uSrc, vUv + vec2(t.x, 0.0), 0.0).rgb + textureLod(uSrc, vUv - vec2(t.x, 0.0), 0.0).rgb + textureLod(uSrc, vUv + vec2(0.0, t.y), 0.0).rgb + textureLod(uSrc, vUv - vec2(0.0, t.y), 0.0).rgb) * 2.0;
  c += textureLod(uSrc, vUv + t, 0.0).rgb + textureLod(uSrc, vUv - t, 0.0).rgb + textureLod(uSrc, vUv + vec2(t.x, -t.y), 0.0).rgb + textureLod(uSrc, vUv + vec2(-t.x, t.y), 0.0).rgb;
  gl_FragColor = vec4(c / 16.0, uMix);
}`;

// Two passes of the same radial walk: 16 long steps, then 8 short ones inside the
// gaps, which is 128 effective samples and no dither pattern.
export const RAYS_FRAG = `
varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uSun; uniform float uBase;
void main() {
  vec2 d = uSun - vUv; float len = length(d); d *= min(1.0, 0.75 / max(len, 1e-3)) / 16.0;
#ifdef FINE
  vec3 sum = vec3(0.0); vec2 p = vUv; d /= 8.0;
  for (int i = 0; i < 8; i++) { sum += textureLod(uSrc, p, 0.0).rgb; p += d; }
  gl_FragColor = vec4(sum / 8.0, 1.0);
#else
  vec2 p = vUv; vec3 sum = vec3(0.0); float w = 1.0, ws = 0.0;
  for (int i = 0; i < 16; i++) { vec4 c = textureLod(uSrc, p, 0.0); sum += clamp(c.rgb - uBase, vec3(0.0), vec3(6.0)) * c.a * w; ws += w; w *= 0.93; p += d; }
  gl_FragColor = vec4(sum / ws * exp(-len * 2.2), 1.0);
#endif
}`;

/** One texel: scene log-luminance, eased over time. */
export const METER_FRAG = `
varying vec2 vUv; uniform sampler2D uSrc, uOld; uniform vec2 uRate;   // towards brighter, towards darker
${NOISE_GLSL}
void main() {
  float sum = 0.0, ws = 0.0;
  for (int y = 0; y < 5; y++) for (int x = 0; x < 5; x++) {
    vec2 p = (vec2(float(x), float(y)) + 0.5) / 5.0; float w = 1.2 - length(p - vec2(0.5, 0.42));
    sum += w * log2(max(lum(textureLod(uSrc, p, 0.0).rgb), 1e-5)); ws += w;
  }
  float v = sum / ws, old = textureLod(uOld, vec2(0.5), 0.0).r;
  gl_FragColor = vec4(uRate.x >= 1.0 ? v : mix(old, v, v > old ? uRate.x : uRate.y), 0.0, 0.0, 1.0);
}`;

export const FINAL_VERT = `
varying vec2 vUv; varying float vGain, vSun;
uniform float uExposure;
#ifdef LENS
uniform sampler2D uColor; uniform vec4 uSunScreen; uniform vec2 uMax;
#endif
#ifdef METER
uniform sampler2D uMeter; uniform vec3 uMeterRange;   // least, most, strength
#endif
void main() {
  vUv = position.xy * 0.5 + 0.5; vGain = uExposure;
#ifdef METER
  float l = exp2(textureLod(uMeter, vec2(0.5), 0.0).r) * uExposure;
  vGain *= clamp(pow(0.26 / max(l, 1e-4), uMeterRange.z), uMeterRange.x, uMeterRange.y);
#endif
  vSun = 0.0;
#ifdef LENS
  if (uSunScreen.z > 0.0) {   // how much of the disc is really visible, clouds and leaves included
    for (int i = 0; i < 9; i++) { float a = float(i) * 2.39996, r = sqrt(float(i)) * 0.0022; vSun += smoothstep(8.0, 40.0, textureLod(uColor, (uSunScreen.xy + vec2(cos(a) * r * uSunScreen.w, sin(a) * r)) * uMax, 0.0).g); }
    vSun *= uSunScreen.z / 9.0;
  }
#endif
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
// Fitted ACES (RRT + ODT), then a light grade, all in one pass.
export const FINAL_FRAG = `
varying vec2 vUv; varying float vGain, vSun;
uniform sampler2D uColor; uniform vec2 uTexel, uMax; uniform float uTime, uFlash, uSpeed, uAspect, uSharp;
uniform vec4 uSunScreen; uniform vec3 uFlashColor;
#ifdef BLOOM
uniform sampler2D uBloom;
#endif
#ifdef RAYS
uniform sampler2D uRays; uniform vec3 uRayTint;
#endif
#ifdef WATER
uniform highp sampler2D uDepth; uniform vec4 uCam; uniform vec2 uDepthMax; uniform vec3 uMediumTint; uniform vec2 uMedium;   // under water 0..1, wet lens 1..0
// Returns a lens offset: slow swell while submerged, then a falling sheet and beads after surfacing.
vec2 waterLens(vec2 uv) {
  float t = uTime; vec2 o = vec2(sin(uv.y * 17.0 + t * 1.6) + 0.6 * sin(uv.y * 31.0 - t * 2.3 + uv.x * 9.0), cos(uv.x * 15.0 + t * 1.3) + 0.6 * sin(uv.x * 27.0 + t * 1.9 + uv.y * 11.0)) * 0.0017;
  o = (o - (uv - 0.5) * 0.022) * uMedium.x;
  if (uMedium.y > 0.0) {
    float sheet = smoothstep(0.55, 1.0, uMedium.y);
    o.x += sheet * 0.008 * (sin(uv.x * 38.0 + sin(uv.y * 5.0 + t * 7.0) * 1.7) + 0.5 * sin(uv.x * 83.0 + uv.y * 7.0 + t * 9.0)); o.y += sheet * 0.010 * sin(uv.x * 21.0 + uv.y * 6.0 + t * 8.0);
    for (int i = 0; i < 2; i++) {
      float k = float(i); vec2 g = uv * vec2(uAspect, 1.0) * (8.0 + 7.0 * k); float col = floor(g.x), h = fract(sin(col * 91.7 + k * 17.0) * 4375.5);
      g.y += (1.0 - uMedium.y) * (0.4 + 2.6 * h * h) + h * 7.0; vec2 id = floor(g), f = fract(g) - 0.5;
      float r = fract(sin(dot(id, vec2(127.1, 311.7)) + k) * 43758.5); f -= vec2(r - 0.5, fract(r * 57.0) - 0.5) * 0.5;
      float size = 0.10 + 0.16 * fract(r * 13.0), d = length(f * vec2(1.0, 0.72)) / size;
      o -= f * (1.0 - smoothstep(0.25, 1.0, d)) * step(r, 0.26) * smoothstep(0.0, 0.45, uMedium.y) * 0.20 / (1.0 + k);
    }
  }
  return o;
}
#endif
vec3 aces(vec3 c) {
  c *= 1.0 / 0.6;
  c = vec3(dot(c, vec3(0.59719, 0.35458, 0.04823)), dot(c, vec3(0.07600, 0.90834, 0.01566)), dot(c, vec3(0.02840, 0.13383, 0.83777)));
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(vec3(dot(c, vec3(1.60475, -0.53108, -0.07367)), dot(c, vec3(-0.10208, 1.10813, -0.00605)), dot(c, vec3(-0.00327, -0.07276, 1.07602))), 0.0, 1.0);
}
vec3 tap(vec2 uv) { return textureLod(uColor, clamp(uv, uTexel * 0.5, uMax - uTexel * 0.5), 0.0).rgb; }
float key(vec3 c) { float l = dot(c, vec3(0.3, 0.6, 0.1)) * vGain; return sqrt(l / (l + 0.6)); }
void main() {
  vec2 view = vUv;
#ifdef WATER
  view = clamp(view + waterLens(vUv), 0.0, 1.0);
#endif
  vec2 uv = view * uMax;
#ifdef FXAA
  vec3 cM = tap(uv);
  vec3 cA = tap(uv + uTexel * vec2(-0.5, -0.5)), cB = tap(uv + uTexel * vec2(0.5, -0.5)), cC = tap(uv + uTexel * vec2(-0.5, 0.5)), cD = tap(uv + uTexel * vec2(0.5, 0.5));
  float a = key(cA), b = key(cB), c = key(cC), d = key(cD), m = key(cM);
  float lo = min(m, min(min(a, b), min(c, d))), hi = max(m, max(max(a, b), max(c, d)));
  vec3 col = cM;
  if (hi - lo > max(0.035, hi * 0.11)) {
    vec2 g = vec2((c + d) - (a + b), (a + c) - (b + d));
    float soft = max((a + b + c + d) * 0.03125, 0.0078); g = clamp(g / (min(abs(g.x), abs(g.y)) + soft), -8.0, 8.0) * uTexel;
    vec3 n = 0.5 * (tap(uv + g * -0.16667) + tap(uv + g * 0.16667)), w = n * 0.5 + 0.25 * (tap(uv - g * 0.5) + tap(uv + g * 0.5));
    float k = key(w); col = k < lo || k > hi ? n : w;
  } else col = cM * (1.0 + uSharp) - 0.25 * uSharp * (cA + cB + cC + cD);
  col = max(col, 0.0);
#else
  vec3 col = tap(uv), n = tap(uv + vec2(0.0, uTexel.y)), s = tap(uv - vec2(0.0, uTexel.y)), e = tap(uv + vec2(uTexel.x, 0.0)), w = tap(uv - vec2(uTexel.x, 0.0));
  // Sharpen in a compressed range and never past the local extremes, so edges do not ring.
  vec3 k = 1.0 / (1.0 + (col + n + s + e + w) * 0.2 * vGain);
  vec3 lo = min(col, min(min(n, s), min(e, w))), hi = max(col, max(max(n, s), max(e, w)));
  col = clamp(col + (col * 4.0 - n - s - e - w) * uSharp * 0.5 * (0.4 + 0.6 * k), lo * 0.92, hi * 1.06);
  if (uSpeed > 0.01) {
    vec2 dir = (vUv - vec2(0.5, 0.46)); float edge = smoothstep(0.12, 0.55, length(dir * vec2(1.0, 0.9))); dir *= uSpeed * 0.055 * edge;
    if (edge > 0.0) { vec3 b = col; for (int i = 1; i < 6; i++) b += tap(uv - dir * uMax * float(i) * 0.2); col = b / 6.0; }
  }
#endif
#ifdef WATER
  if (uMedium.x > 0.0) {
    float dist = uCam.x * uCam.y / (uCam.y - textureLod(uDepth, view * uDepthMax, 0.0).r * (uCam.y - uCam.x));
    float soft = uMedium.x * smoothstep(4.0, 38.0, dist);
    vec2 b = uTexel * (1.0 + 1.6 * soft);
    col = mix(col, 0.25 * (tap(uv + b * vec2(1.0, 1.0)) + tap(uv + b * vec2(-1.0, 1.0)) + tap(uv + b * vec2(1.0, -1.0)) + tap(uv - b)), soft * 0.8);
    // Water swallows whatever colour the tint lacks, more of it with every metre.
    vec3 keep = uMediumTint / max(max(uMediumTint.r, uMediumTint.g), max(uMediumTint.b, 1e-3));
    col *= mix(vec3(1.0), exp(-(1.0 - keep) * min(dist, 60.0) * 0.055) * mix(vec3(1.0), keep, 0.12), uMedium.x);
  }
#endif
#ifdef BLOOM
  col = mix(col, textureLod(uBloom, view, 0.0).rgb, 0.055);
#endif
#ifdef RAYS
  col += textureLod(uRays, vUv, 0.0).rgb * uRayTint;
#endif
#ifdef LENS
  if (vSun > 0.0) {
    vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0), p = (uSunScreen.xy - 0.5) * vec2(uAspect, 1.0), r = q - p; float ghost = 0.0;
    float d1 = length(q + p * 0.55), d2 = length(q + p * 1.25), d3 = length(q - p * 0.35);
    ghost += smoothstep(0.055, 0.045, d1) * 0.5 + smoothstep(0.11, 0.09, d2) * smoothstep(0.04, 0.11, d2) * 0.5 + smoothstep(0.028, 0.02, d3) * 0.7;
    float streak = exp(-abs(r.y) * 90.0) * exp(-abs(r.x) * 3.5) * 0.35 + exp(-length(r) * 9.0) * 0.5;
    col += vSun * (vec3(0.5, 0.75, 1.0) * ghost * 0.035 + vec3(1.0, 0.82, 0.6) * streak * 0.10) / vGain;
  }
#endif
  col *= vGain;
  vec2 v = (vUv - 0.5) * vec2(0.92, 0.78); col *= 1.0 - 0.95 * dot(v, v);
  col = mix(col, uFlashColor * 1.6, uFlash);
  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // Warm highlights, faintly cool shadows, a little more colour in the mid-tones.
  col = mix(vec3(l), col, 1.13);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.14);
  col *= mix(vec3(0.975, 1.0, 1.035), vec3(1.015, 1.0, 0.98), smoothstep(0.05, 0.65, l));
  col = max(col, 0.0);
  col = mix(col * 12.92, 1.055 * pow(col, vec3(0.41666)) - 0.055, step(0.0031308, col));
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(col + grain * (0.026 * (1.0 - l) * step(0.001, uSharp) + 0.004), 1.0);
}`;
