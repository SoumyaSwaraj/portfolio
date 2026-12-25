// Effects: everything that burns, smokes, sparks or splashes.
//
// createFx({scene, quality, ocean?, camera?, heightAt?}) -> {
//   explosion(x, y, z, {size = 8, surface = "auto" | "air" | "ground" | "water", debris = true, dark = 1})
//   smoke(x, y, z, {size, life, tint: [r, g, b], alpha, vx, vy, vz, rise, count})   puffs(…) is the same thing
//   fire(x, y, z, size)            short licking flame, call at intervals for a burning wreck
//   dust(x, y, z, {size, tint, vx, vy, vz})        sparks(x, y, z, {count, speed, nx, ny, nz, color})
//   muzzle(x, y, z, dx, dy, dz, size)              splash(x, y, z, size)  bubbles(x, y, z, {count, size})  debris(x, y, z, {count, speed})
//   scorch(x, z, radius)           glow(x, y, z, size, r, g, b)   (glow and streak last one frame)
//   streak(x, y, z, dx, dy, dz, length, width, r, g, b)           tracer = streak
//   trail(kind) -> {push(x, y, z), end()}          kinds: missile, damage, vapour, contrail, dust
//   dome(id, x, y, z, radius, on)  ripple(id, x, y, z)
//   setDepth(texture | null, near, far, width, height)  softens smoke against the scene when available
//   update(dt), prewarm(renderer, camera), dispose(), state() }
//
// Smoke and fire come from a simulated blast baked to a flipbook with light from
// six sides, so clouds pick up the real sun, sky and haze. Motion is closed-form
// in the vertex shader: a particle costs the CPU one write when it is born.
import * as THREE from "three";
import { U, HAZE_GLSL, envUniforms } from "./env.js";
import { heightAt as mapHeight, SEA_Y } from "./world-map.js";

const FRAMES = { blast: [0, 32], puff: [32, 13], soil: [48, 8], water: [56, 8] };
const rnd = Math.random, spread = v => (rnd() - 0.5) * 2 * v;

const COMMON = `
uniform float uFx;
uniform vec4 uHaze, uWind;
uniform vec3 uSunDir, uSunColor, uSkyColor, uHorizonColor, uSunGlow;
${HAZE_GLSL}
vec3 travel(vec3 p0, vec3 v0, float t, float drag, float rise, float windy) {
  vec3 w = vec3(uWind.x, 0.0, uWind.y) * uWind.z * 7.0 * windy;
  float k = max(drag, 0.001), e = (1.0 - exp(-k * t)) / k;
  // Buoyancy or gravity meets the same air resistance as the throw.
  return p0 + (v0 - w) * e + w * t + vec3(0.0, rise, 0.0) * (t - e) / k;
}`;

const CARD_VERT = `
attribute vec4 iPos, iVel, iSize, iAnim, iTint, iMix;
varying vec2 vUv, vCellA, vCellB; varying vec3 vSun, vWorld; varying vec4 vTint, vMix, vHaze; varying float vBlend, vLate, vNear, vView;
${COMMON}
void main() {
  float age = uFx - iPos.w, life = iVel.w, k = age / life;
  if (age < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  float stand = step(0.5, iMix.w);
  vec3 c = travel(iPos.xyz, iVel.xyz, age, iAnim.z, iAnim.w, iMix.y);
  float grow = 1.0 - pow(1.0 - k, 2.4), size = mix(iSize.x, iSize.y, grow);
  vec3 toCam = normalize(cameraPosition - c);
  vec3 right = cross(vec3(0.0, 1.0, 0.0), toCam); right = normalize(right + vec3(1e-4, 0.0, 0.0));
  vec3 up = mix(cross(toCam, right), vec3(0.0, 1.0, 0.0), stand * (1.0 - smoothstep(0.55, 0.95, abs(toCam.y))));
  float a = iSize.z + iSize.w * age, cs = cos(a), sn = sin(a);
  vec3 ax = right * cs + up * sn, ay = up * cs - right * sn;
  float flip = iMix.w < 0.0 || iMix.w > 1.5 ? -1.0 : 1.0; ax *= flip;
  vec2 q = position.xy; q.y += stand * 0.94;
  vec3 p = c + (ax * q.x + ay * q.y) * size * 0.5;
  vWorld = p; vUv = position.xy * 0.5 + 0.5;
  float f = iAnim.y * (iAnim.x < 31.5 ? pow(k, 0.69) : iAnim.x < 47.5 ? pow(k, 0.8) : k); f = min(f, iAnim.y - 1.001);
  float fa = iAnim.x + floor(f), fb = fa + 1.0; vBlend = fract(f);
  vCellA = vec2(mod(fa, 8.0), 7.0 - floor(fa / 8.0)); vCellB = vec2(mod(fb, 8.0), 7.0 - floor(fb / 8.0));
  vSun = vec3(dot(uSunDir, ax), dot(uSunDir, ay), dot(uSunDir, toCam));
  vTint = iTint; vMix = iMix; vLate = k;
  vec4 mv = viewMatrix * vec4(p, 1.0); vView = -mv.z;
  vNear = smoothstep(0.6, 2.0 + size * 0.22, -mv.z);
  vHaze = vec4(hazeColor(-toCam, uSunDir, uHorizonColor, uSunGlow), hazeAmount(cameraPosition, c, uHaze));
  gl_Position = projectionMatrix * mv;
}`;
const CARD_FRAG = `
uniform sampler2D uMapA, uMapB, uDepth; uniform vec4 uDepthCfg; uniform vec2 uCell;
uniform vec3 uSunDir, uSunColor, uSkyColor, uHorizonColor;
varying vec2 vUv, vCellA, vCellB; varying vec3 vSun, vWorld; varying vec4 vTint, vMix, vHaze; varying float vBlend, vLate, vNear, vView;
vec3 heat(float t) { float e = clamp(t - 0.13, 0.0, 1.0) * 1.22; return vec3(8.0 * e * e, 3.5 * pow(e, 3.0), 1.15 * pow(e, 5.0)); }
void main() {
  vec2 uv = clamp(vUv, uCell.y, 1.0 - uCell.y);
  vec2 a0 = (vCellA + uv) * 0.125, b0 = (vCellB + uv) * 0.125;
  vec4 A = mix(texture2D(uMapA, a0), texture2D(uMapA, b0), vBlend);
  if (A.a < 0.006) discard;
  vec3 B = mix(texture2D(uMapB, a0).rgb, texture2D(uMapB, b0).rgb, vBlend);
  // Thin parts go first, so clouds fray into wisps instead of fading as a sheet.
  float cut = smoothstep(0.42, 1.0, vLate);
  float alpha = clamp((A.a - cut * 0.9) / (1.0 - cut * 0.9 + 0.02), 0.0, 1.0) * (1.0 - cut * cut) * vTint.a * vNear * (vMix.x > 0.5 ? 1.0 : smoothstep(0.0, 0.07, vLate));
  alpha *= smoothstep(0.0, 0.1, min(vUv.x, 1.0 - vUv.x)) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
  if (vMix.w > 0.5) alpha *= smoothstep(0.0, 0.09, vUv.y);
  else alpha *= smoothstep(-0.15, 1.0, (vWorld.y - vMix.z) / max(0.5, vMix.z > -90.0 ? 1.4 : 0.01)) * smoothstep(0.0, 0.1, vUv.y);
  if (uDepthCfg.x > 0.0) {
    float d = texture2D(uDepth, gl_FragCoord.xy * uDepthCfg.zw).x * 2.0 - 1.0;
    float z = 2.0 * uDepthCfg.x * uDepthCfg.y / (uDepthCfg.y + uDepthCfg.x - d * (uDepthCfg.y - uDepthCfg.x));
    alpha *= clamp((z - vView) * 0.6, 0.0, 1.0);
  }
  vec3 w = vSun * vSun;
  float side = vSun.x > 0.0 ? A.r : A.g, vert = vSun.y > 0.0 ? A.b : (A.r + A.g + B.r) * 0.24, face = vSun.z > 0.0 ? B.r : B.g;
  float lit = side * w.x + vert * w.y + face * w.z;
  float rim = pow(max(-vSun.z, 0.0), 5.0) * (1.0 - A.a) * 1.6;
  vec3 light = uSunColor * (lit * 1.05 + rim) + uSkyColor * (0.3 + 0.85 * A.b) + uHorizonColor * 0.16 * (A.r + A.g);
  vec3 color = vTint.rgb * light * 0.62;
  color = mix(color, vHaze.rgb, vHaze.a) + heat(B.b) * vMix.x * (1.0 - vHaze.a * 0.8);
  gl_FragColor = vec4(color * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Additive shapes. type: 0 streak, 1 glow, 2 star, 3 ring, 4 flat ground glow, 5 flat ring, 6 ember
const SPARK_VERT = `
attribute vec4 iPos, iVel, iColor, iShape;
varying vec2 vP; varying vec3 vColor; varying float vType, vK;
${COMMON}
void main() {
  float age = uFx - iPos.w, life = iVel.w, k = life > 90.0 ? 0.0 : age / life, type = iColor.w;
  if (age < 0.0 || k >= 1.0 || iShape.x <= 0.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 c = life > 90.0 ? iPos.xyz : travel(iPos.xyz, iVel.xyz, age, iShape.z, iShape.w, 0.3), toCam = normalize(cameraPosition - c), p;
  vec2 q = position.xy; float size = iShape.x;
  if (type < 0.5 || type > 5.5) {
    vec3 v = life > 90.0 ? iVel.xyz : iVel.xyz * exp(-iShape.z * age) + vec3(0.0, iShape.w, 0.0) * (1.0 - exp(-iShape.z * age)) / max(iShape.z, 0.001);
    float speed = length(v); vec3 dir = v / max(speed, 1e-3), side = normalize(cross(dir, toCam) + vec3(1e-5));
    float len = life > 90.0 ? iShape.y : max(size, speed * iShape.y);
    // Never thinner than about a pixel, or distant tracers flicker.
    size = max(size, distance(cameraPosition, c) * 0.0011);
    p = c + dir * (q.y * 0.5 - (life > 90.0 ? 0.5 : 0.0)) * len + side * q.x * size;
  } else if (type > 3.5) {
    size *= type > 4.5 ? 1.0 - pow(1.0 - k, 2.5) : 1.0;
    p = c + vec3(q.x, 0.0, q.y) * size;
  } else {
    if (type > 2.5) size *= 1.0 - pow(1.0 - k, 3.0);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam) + vec3(1e-4, 0.0, 0.0)), up = cross(toCam, right);
    float a = iShape.y, cs = cos(a), sn = sin(a);
    p = c + ((right * cs + up * sn) * q.x + (up * cs - right * sn) * q.y) * size;
    if (type < 1.5) p += toCam * min(size * 0.25, 3.0);
  }
  vP = q; vType = type; vK = k;
  float dim = 1.0 - hazeAmount(cameraPosition, c, uHaze) * 0.85;
  vColor = iColor.rgb * dim * (type > 5.5 ? 0.6 + 0.4 * sin(uFx * 40.0 + iPos.x * 9.0) : 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SPARK_FRAG = `
varying vec2 vP; varying vec3 vColor; varying float vType, vK;
void main() {
  float r = length(vP), m;
  if (vType < 0.5 || vType > 5.5) { float w = 1.0 - abs(vP.x), t = vP.y * 0.5 + 0.5; m = w * w * smoothstep(0.0, 0.85, t) * smoothstep(1.0, 0.93, t) * (1.0 - vK * vK); }
  else if (vType < 1.5) { m = max(0.0, exp(-r * r * 7.0) - 0.0012) * smoothstep(1.0, 0.7, r) * (1.0 - vK) * (1.0 - vK); }
  else if (vType < 2.5) {
    float a = atan(vP.y, vP.x), s = 0.5 + 0.5 * cos(a * 5.0 + 0.7); s = mix(s, 0.5 + 0.5 * cos(a * 3.0 + 2.1), 0.4);
    m = max(0.0, 1.0 - r / (0.25 + 0.75 * s * s)); m = (m * m * 1.4 + pow(max(0.0, 1.0 - r * 1.8), 2.0) * 1.5) * (1.0 - vK);
  }
  else if (vType < 3.5 || vType > 4.5) { float d = abs(r - 0.93); m = smoothstep(0.07, 0.0, d) * (1.0 - vK) * (1.0 - vK) * 0.6 ; }
  else { m = max(0.0, 1.0 - r); m = m * m * (1.0 - vK) * (1.0 - vK); }
  if (m < 0.002) discard;
  gl_FragColor = vec4(vColor * m, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const TRAIL_VERT = `
attribute vec4 iA, iB, iTa, iTb, iTint, iShape;
varying vec2 vP; varying vec4 vTint, vHaze; varying vec3 vL; varying float vAge, vK, vHot, vWide;
${COMMON}
vec3 drift(vec3 p, float t, float wide) {
  vec3 n = sin(p.yzx * 0.31 + vec3(0.0, 2.1, 4.2) + t * 0.35) + 0.6 * sin(p.zxy * 0.83 + vec3(1.0, 0.4, 2.7) - t * 0.5);
  return p + vec3(uWind.x, 0.06, uWind.y) * uWind.z * 6.0 * t * min(1.0, wide) + n * min(t, 7.0) * 0.16 * wide;
}
void main() {
  float e = position.x, birth = mix(iA.w, iB.w, e), age = uFx - birth, life = iShape.z, k = age / life;
  if (uFx - iB.w >= life || iShape.x <= 0.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  float size = iShape.x + iShape.y * (1.0 - exp(-age * 1.1)) * (0.75 + 0.25 * sqrt(max(age, 0.0)));
  vec3 a = drift(iA.xyz, uFx - iA.w, iShape.y * 0.4), b = drift(iB.xyz, uFx - iB.w, iShape.y * 0.4), c = mix(a, b, e);
  vec3 dir = normalize(mix(iTa.xyz, iTb.xyz, e)), toCam = normalize(cameraPosition - c);
  vec3 side = cross(dir, toCam); float sl = length(side); side = sl > 0.02 ? side / sl : normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
  size = max(size, distance(cameraPosition, c) * 0.0007);
  vP = vec2(position.y, mix(iTa.w, iTb.w, e)); vTint = iTint; vK = clamp(k, 0.0, 1.0); vAge = age; vHot = iShape.w; vWide = size;
  vL = vec3(dot(uSunDir, side), dot(uSunDir, toCam), uSunDir.y);
  vHaze = vec4(hazeColor(-toCam, uSunDir, uHorizonColor, uSunGlow), hazeAmount(cameraPosition, c, uHaze));
  // A ribbon seen along its length has no shape to show, so it thins out there.
  vTint.a *= smoothstep(0.5, 4.0 + size * 2.0, distance(cameraPosition, c)) * smoothstep(0.03, 0.4, sl);
  gl_Position = projectionMatrix * viewMatrix * vec4(c + side * position.y * size, 1.0);
}`;
const TRAIL_FRAG = `
varying vec2 vP; varying vec4 vTint, vHaze; varying vec3 vL; varying float vAge, vK, vHot, vWide;
uniform vec3 uSunColor, uSkyColor, uHorizonColor;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float w = max(vWide, 0.25), x = vP.x;
  vec2 q = vec2(x * 1.3 + vAge * 0.05, vP.y / w * 0.9);
  float n = vnoise(q * 1.6 + 7.0) * 0.6 + vnoise(q * 3.7) * 0.4;
  float body = sqrt(max(0.0, 1.0 - x * x));
  float d = smoothstep(0.12 + vK * 0.55, 0.75 + vK * 0.25, body * (0.62 + 0.75 * n));
  float alpha = d * vTint.a * pow(1.0 - vK, 1.4);
  if (alpha < 0.004) discard;
  // Shade as a lumpy cylinder: noise tilts the normal, sun reaches round the edge.
  float nl = vL.x * (x + (n - 0.5) * 1.1) + vL.y * body * (0.5 + n * 0.5), lit = clamp(nl * 0.55 + 0.45, 0.0, 1.0);
  float back = pow(max(-vL.y, 0.0), 4.0) * (1.0 - d) * 1.5;
  vec3 color = vTint.rgb * (uSunColor * (lit * 0.62 + back) + uSkyColor * 0.75 + uHorizonColor * 0.12);
  color = mix(color, vHaze.rgb, vHaze.a);
  color += vec3(9.0, 3.4, 0.9) * vHot * exp(-vAge * 16.0) * body;
  gl_FragColor = vec4(color * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SCORCH_VERT = `attribute vec4 aData; varying vec2 vP; varying vec3 vW; varying vec2 vS;
void main() { vP = uv * 2.0 - 1.0; vS = aData.xy; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const SCORCH_FRAG = `varying vec2 vP; varying vec3 vW; varying vec2 vS; uniform float uFx; uniform vec4 uHaze; ${HAZE_GLSL}
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float r = length(vP), a = atan(vP.y, vP.x);
  // Soot thrown outwards: rays with uneven reach over a burnt core, broken by grain.
  float rays = vnoise(vec2(a * 5.0 + vS.x * 17.0, vS.x * 5.0)) * 0.6 + vnoise(vec2(a * 13.0 + vS.x * 31.0, 1.0)) * 0.4;
  float grain = vnoise(vW.xz * 2.3) * 0.6 + vnoise(vW.xz * 7.1) * 0.4;
  float m = smoothstep(0.35 + rays * 0.62, 0.05, r) * (0.55 + 0.6 * grain) + smoothstep(0.34, 0.1, r) * 0.35;
  float fade = smoothstep(75.0, 50.0, uFx - vS.y) * smoothstep(0.0, 0.25, uFx - vS.y);
  m = clamp(m, 0.0, 0.93) * fade * (1.0 - hazeAmount(cameraPosition, vW, uHaze));
  if (m < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(1.0), vec3(0.16, 0.14, 0.125), m), 1.0);
}`;

const DOME_FRAG = `varying vec3 vN, vW; uniform vec3 uSunDir; uniform float uFx, uPower; uniform vec4 uRip0, uRip1, uRip2, uRip3;
float wave(vec4 r, vec3 p) { float t = uFx - r.w, d = distance(p, r.xyz); return exp(-t * 2.4) * exp(-abs(d - t * 26.0) * 0.55) * step(0.0, t) + exp(-t * 6.0) * exp(-d * 0.35) * step(0.0, t); }
float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN) * (dot(normalize(vN), v) < 0.0 ? -1.0 : 1.0);
  float f = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0), flow = noise(vW * 0.16 + vec3(0.0, -uFx * 0.7, uFx * 0.25));
  float film = smoothstep(0.42, 0.5, flow) * smoothstep(0.58, 0.5, flow);
  float rip = wave(uRip0, vW) + wave(uRip1, vW) + wave(uRip2, vW) + wave(uRip3, vW);
  float glint = pow(max(dot(reflect(-v, n), uSunDir), 0.0), 60.0);
  vec3 c = vec3(0.5, 0.74, 0.95) * (f * 0.75 + film * 0.1 + 0.018) + vec3(0.9, 0.96, 1.0) * (rip * 1.6 + glint * 1.2);
  gl_FragColor = vec4(c * uPower, clamp(f * 0.22 + rip * 0.2, 0.0, 0.5) * uPower);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const TRAILS = {
  //          start width, growth, life, heat, spacing, tint, alpha
  missile: [0.22, 1.5, 6.5, 1, 4, [0.92, 0.9, 0.88], 0.72],
  damage: [0.7, 2.6, 4.5, 0.55, 3.2, [0.12, 0.115, 0.11], 0.62],
  vapour: [0.09, 0.16, 0.9, 0, 3, [1, 1, 1], 0.42],
  contrail: [0.3, 1.3, 9, 0, 14, [1, 1, 1], 0.36],
  dust: [0.6, 2.4, 3.4, 0, 2.5, [0.72, 0.6, 0.45], 0.4],
};

function pool(count, names) {
  const stride = names.length * 4, data = new Float32Array(count * stride), buffer = new THREE.InstancedInterleavedBuffer(data, stride, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const g = new THREE.InstancedBufferGeometry();
  names.forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
  g.instanceCount = count;
  for (let i = 0; i < count; i++) data[i * stride + 3] = -1e4;
  return { count, stride, data, buffer, g, next: 0, touch(i) { buffer.addUpdateRange(i * stride, stride); buffer.needsUpdate = true; } };
}
const quad = g => {
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
};

export function createFx({ scene, quality, ocean = null, heightAt = mapHeight, assets = new URL("../../assets/fx/", import.meta.url).href } = {}) {
  let amount = quality?.settings.particles ?? 0.7, time = 0;
  const group = new THREE.Group(); group.name = "fx"; scene.add(group);
  const uFx = { value: 0 }, white = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); white.needsUpdate = true;
  const shared = () => ({ ...envUniforms(), uFx });

  // ---- pools ------------------------------------------------------------
  const nCards = Math.round(200 + 520 * Math.min(1.4, amount)), LIVE = 340, nSparks = LIVE + Math.round(240 + 700 * amount), nTrail = Math.round(320 + 900 * amount);
  const cards = pool(nCards, ["iPos", "iVel", "iSize", "iAnim", "iTint", "iMix"]); quad(cards.g);
  const sparks = pool(nSparks, ["iPos", "iVel", "iColor", "iShape"]); quad(sparks.g);
  const trails = pool(nTrail, ["iA", "iB", "iTa", "iTb", "iTint", "iShape"]);
  trails.g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); trails.g.setIndex([0, 1, 2, 0, 2, 3]);
  sparks.next = LIVE;
  let live = 0, liveBefore = 0;

  const premultiplied = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
  const cardMat = new THREE.ShaderMaterial({ vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, ...premultiplied,
    uniforms: { ...shared(), uMapA: { value: white }, uMapB: { value: white }, uDepth: { value: white }, uDepthCfg: { value: new THREE.Vector4() }, uCell: { value: new THREE.Vector2(0.125, 0.006) } } });
  const sparkMat = new THREE.ShaderMaterial({ vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, uniforms: shared(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const trailMat = new THREE.ShaderMaterial({ vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, uniforms: shared(), ...premultiplied });
  const meshes = [[trails, trailMat, 20], [cards, cardMat, 21], [sparks, sparkMat, 22]].map(([p, m, order]) => {
    const mesh = new THREE.Mesh(p.g, m); mesh.frustumCulled = false; mesh.renderOrder = order; group.add(mesh); return mesh;
  });

  let texTier = 0;
  function loadMaps() {
    const size = amount > 0.75 ? 2048 : 1024;
    if (size <= texTier) return;
    texTier = size;
    const loader = new THREE.TextureLoader();
    for (const [slot, name] of [["uMapA", "a"], ["uMapB", "b"]]) loader.load(`${assets}blast-${name}-${size}.webp`, t => {
      t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.premultiplyAlpha = false;
      const old = cardMat.uniforms[slot].value; cardMat.uniforms[slot].value = t; if (old !== white) old.dispose();
      cardMat.uniforms.uCell.value.y = size > 1024 ? 0.004 : 0.008;
    });
  }
  loadMaps();
  const off = quality?.onChange?.(s => { amount = s.particles; loadMaps(); light && (light.visible = amount >= 1); });

  function card(x, y, z, vx, vy, vz, life, frames, s0, s1, r, g, b, alpha, { rot = 0, spin = 0, drag = 1.2, rise = 0, fire = 0, wind = 1, ground = -99, stand = 0, delay = 0 } = {}) {
    const i = cards.next, d = cards.data, o = i * cards.stride;
    cards.next = (i + 1) % cards.count;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time + delay; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = rot; d[o + 11] = spin; d[o + 12] = frames[0]; d[o + 13] = frames[1]; d[o + 14] = drag; d[o + 15] = rise;
    d[o + 16] = r; d[o + 17] = g; d[o + 18] = b; d[o + 19] = alpha; d[o + 20] = fire; d[o + 21] = wind; d[o + 22] = ground;
    d[o + 23] = stand ? (rnd() < 0.5 ? 1 : 2) : rnd() < 0.5 ? 0 : -1;
    cards.touch(i);
  }
  function spark(type, x, y, z, vx, vy, vz, life, r, g, b, size, stretch, drag = 1, gravity = 0) {
    const i = sparks.next, d = sparks.data, o = i * sparks.stride;
    sparks.next = i + 1 >= sparks.count ? LIVE : i + 1;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = type; d[o + 12] = size; d[o + 13] = stretch; d[o + 14] = drag; d[o + 15] = gravity;
    sparks.touch(i);
  }
  // One-frame shapes live in a reserved block that is rewritten every frame.
  function once(type, x, y, z, dx, dy, dz, r, g, b, size, stretch) {
    if (live >= LIVE) return;
    const d = sparks.data, o = live++ * sparks.stride;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time - 1; d[o + 4] = dx; d[o + 5] = dy; d[o + 6] = dz; d[o + 7] = 99;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = type; d[o + 12] = size; d[o + 13] = stretch; d[o + 14] = 0; d[o + 15] = 0;
  }

  // ---- trails -----------------------------------------------------------
  const free = [];
  class Trail {
    begin(kind) { this.spec = TRAILS[kind] || TRAILS.missile; this.slot = -1; this.n = 0; this.t = 0; this.u = rnd() * 50; this.tx = this.ty = this.tz = 0; this.alpha = 1; return this; }
    push(x, y, z, alpha = 1) {
      this.alpha = alpha;
      if (!this.n) { this.x = x; this.y = y; this.z = z; this.t = Math.fround(time); this.n = 1; return; }
      const dx = x - this.x, dy = y - this.y, dz = z - this.z, l = Math.hypot(dx, dy, dz);
      if (l < 0.05) return;
      const nx = dx / l, ny = dy / l, nz = dz / l;
      if (this.slot < 0 || trails.data[this.slot * 24 + 3] !== this.t) {
        this.slot = trails.next; trails.next = (trails.next + 1) % trails.count;
        if (this.n < 2) { this.tx = nx; this.ty = ny; this.tz = nz; }
        const d = trails.data, o = this.slot * 24, s = this.spec, c = s[5];
        d[o] = this.x; d[o + 1] = this.y; d[o + 2] = this.z; d[o + 3] = this.t;
        d[o + 8] = this.tx; d[o + 9] = this.ty; d[o + 10] = this.tz; d[o + 11] = this.u;
        d[o + 16] = c[0]; d[o + 17] = c[1]; d[o + 18] = c[2]; d[o + 20] = s[0]; d[o + 21] = s[1]; d[o + 22] = s[2]; d[o + 23] = s[3];
      }
      const d = trails.data, o = this.slot * 24;
      d[o + 4] = x; d[o + 5] = y; d[o + 6] = z; d[o + 7] = time; d[o + 12] = nx; d[o + 13] = ny; d[o + 14] = nz; d[o + 15] = this.u + l; d[o + 19] = this.spec[6] * alpha;
      trails.touch(this.slot);
      if (l >= this.spec[4]) { this.x = x; this.y = y; this.z = z; this.t = Math.fround(time); this.u += l; this.tx = nx; this.ty = ny; this.tz = nz; this.slot = -1; this.n = 2; }
    }
    end() { if (this.n >= 0) { this.n = -1; free.push(this); } }
  }

  // ---- debris -----------------------------------------------------------
  const nDebris = Math.round(24 + 64 * Math.min(1, amount));
  const shard = new THREE.IcosahedronGeometry(1, 1), sp = shard.attributes.position;
  for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i), h = Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 0.5 + 0.5; sp.setXYZ(i, x * (0.6 + h * 0.7), y * 0.22 + x * x * 0.2, z * (0.4 + h * 0.5)); }
  shard.computeVertexNormals();
  const debrisMesh = new THREE.InstancedMesh(shard, new THREE.MeshStandardMaterial({ color: 0x3a3835, metalness: 0.4, roughness: 0.62, flatShading: true }), nDebris);
  debrisMesh.frustumCulled = false; debrisMesh.count = 0; debrisMesh.castShadow = false; debrisMesh.name = "fx-debris"; group.add(debrisMesh);
  const bits = Array.from({ length: nDebris }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, a: 0, w: 0, s: 1, t: 0, trail: null }));
  let bitCursor = 0;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3();

  // ---- scorch marks: small draped grids so they follow the slope -----------
  const nScorch = 26, R = 6, perMark = R * R;
  const sg = new THREE.BufferGeometry(), sPos = new Float32Array(nScorch * perMark * 3), sUv = new Float32Array(nScorch * perMark * 2), sData = new Float32Array(nScorch * perMark * 4), sIdx = [];
  for (let m = 0; m < nScorch; m++) for (let k = 0; k < R; k++) for (let i = 0; i < R; i++) {
    const v = m * perMark + k * R + i; sUv[v * 2] = i / (R - 1); sUv[v * 2 + 1] = k / (R - 1); sPos[v * 3 + 1] = -500; sData[v * 4 + 1] = -1e4;
    if (i < R - 1 && k < R - 1) sIdx.push(v, v + R, v + 1, v + 1, v + R, v + R + 1);
  }
  sg.setAttribute("position", new THREE.BufferAttribute(sPos, 3)); sg.setAttribute("uv", new THREE.BufferAttribute(sUv, 2)); sg.setAttribute("aData", new THREE.BufferAttribute(sData, 4)); sg.setIndex(sIdx);
  const scorchMesh = new THREE.Mesh(sg, new THREE.ShaderMaterial({ vertexShader: SCORCH_VERT, fragmentShader: SCORCH_FRAG, uniforms: shared(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
  scorchMesh.frustumCulled = false; scorchMesh.renderOrder = 2; scorchMesh.visible = false; group.add(scorchMesh);
  let scorchCursor = 0;

  // A light that exists from the start: adding one later would recompile every material.
  const light = amount >= 1 ? new THREE.PointLight(0xffa04d, 0, 130, 1.6) : null;
  if (light) group.add(light);
  let pulse = 0, pulseFade = 1;

  const domes = new Map(), domeGeo = new THREE.SphereGeometry(1, 40, 24);
  function dome(id, x, y, z, radius, on) {
    let d = domes.get(id);
    if (!d) {
      if (!on) return;
      const u = { ...shared(), uPower: { value: 0 } }; for (let i = 0; i < 4; i++) u[`uRip${i}`] = { value: new THREE.Vector4(0, 0, 0, -1e4) };
      d = { mesh: new THREE.Mesh(domeGeo, new THREE.ShaderMaterial({ uniforms: u, ...premultiplied, vertexShader: "varying vec3 vN, vW; void main() { vN = mat3(modelMatrix) * normal; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }", fragmentShader: DOME_FRAG })), rip: 0, on: false, u };
      d.mesh.renderOrder = 19; group.add(d.mesh); domes.set(id, d);
    }
    d.on = on; if (on) { d.mesh.position.set(x, y, z); if (radius.length) d.mesh.scale.set(...radius); else d.mesh.scale.setScalar(radius); if (radius.yaw !== undefined) d.mesh.rotation.y = radius.yaw; }
  }

  // ---- recipes ------------------------------------------------------------
  const api = {
    explosion(x, y, z, { size = 8, surface = "auto", debris = true, dark = 1 } = {}) {
      const h = heightAt(x, z), sea = h < SEA_Y, floor = sea ? SEA_Y : h;
      if (surface === "auto") surface = y - floor > size * 0.7 ? "air" : sea ? "water" : "ground";
      const ground = surface === "ground", water = surface === "water", few = Math.max(0.35, Math.min(1, amount));
      const life = 1.35 + size * 0.085;
      spark(1, x, y + size * 0.2, z, 0, 0, 0, 0.13 + size * 0.005, 17, 11.5, 6, size * 3.2, 0);
      spark(1, x, y + size * 0.2, z, 0, 0, 0, 0.8 + size * 0.03, 1.1, 0.4, 0.1, size * 5, 0);
      const tint = api.soil(x, z);
      // Thrown soil is written first so the fireball burns in front of it.
      if (ground) for (let i = 0; i < (few > 0.6 ? 2 : 1); i++) card(x, floor - 0.2, z, 0, 0, 0, 1.25 + size * 0.045, FRAMES.soil, size * 2.1, size * (2.7 + i * 0.6), tint[0] * 0.55, tint[1] * 0.55, tint[2] * 0.55, 0.97, { stand: 1, wind: 0.15, drag: 1 });
      if (!water) {
        const n = few > 0.6 ? 3 : 2, base = surface === "air" ? y - size * 0.35 : floor + size * 0.75;
        for (let i = 0; i < n; i++) {
          const s = size * (i ? 0.62 + rnd() * 0.4 : 1) * 2.5, o = i ? size * 0.55 : 0;
          card(x + spread(o), base + spread(o * 0.5) + (surface === "air" ? size * 0.35 : 0), z + spread(o), spread(2), surface === "air" ? 0 : 1.5, spread(2), life * (0.85 + rnd() * 0.4), FRAMES.blast, s * 0.92, s * 1.12,
            0.34 * dark, 0.315 * dark, 0.29 * dark, 0.96, { rot: surface === "air" ? rnd() * 6.3 : spread(0.25), spin: spread(0.12), drag: 1.4, rise: 1.6, fire: 1, wind: 0.6, ground: ground ? floor : -99, delay: i * 0.045 });
        }
        for (let i = 0, m = Math.round(9 * few); i < m; i++) {
          const a = rnd() * 6.28, v = size * (0.35 + rnd() * 0.55), t = 0.2 + rnd() * 0.13;
          card(x + Math.cos(a) * size * 0.35, base + rnd() * size * 0.4, z + Math.sin(a) * size * 0.35, Math.cos(a) * v, rnd() * v * 0.7, Math.sin(a) * v, 2.6 + rnd() * 2.6 + size * 0.09, FRAMES.puff, size * 0.8, size * (1.7 + rnd()),
            t * dark, t * 0.95 * dark, t * 0.9 * dark, 0.62, { rot: rnd() * 6.3, spin: spread(0.25), drag: 1.5, rise: 1.6, wind: 1, ground: floor, delay: 0.42 + rnd() * 0.5 });
        }
        for (let i = 0, m = Math.round((14 + size) * few); i < m; i++) {
          const a = rnd() * 6.28, e = rnd() * 1.35 - (surface === "air" ? 0.6 : 0), v = size * (2 + rnd() * 3.4), c = Math.cos(e) * v;
          spark(rnd() < 0.3 ? 6 : 0, x, y + 0.5, z, Math.cos(a) * c, Math.sin(e) * v, Math.sin(a) * c, 0.5 + rnd() * 1.3, 11, 4.6 + rnd() * 2.4, 1.3, 0.05 + size * 0.006, 0.03, 1.1, -9.8);
        }
        if (debris) api.debris(x, y + 0.6, z, { count: Math.round((3 + size * 0.5) * few), speed: size * 1.7 });
      }
      if (ground) {
        for (let i = 0, m = Math.round(11 * few); i < m; i++) {
          const a = (i + rnd()) / m * 6.28, v = size * (1.5 + rnd() * 0.6);
          card(x + Math.cos(a) * size * 0.3, floor + size * 0.12, z + Math.sin(a) * size * 0.3, Math.cos(a) * v, 0.3, Math.sin(a) * v, 1.7 + rnd() * 1.8, FRAMES.puff, size * 0.5, size * (1.15 + rnd() * 0.5), tint[0], tint[1], tint[2], 0.36, { rot: rnd() * 6.3, spin: spread(0.4), drag: 2.4, rise: 0.4, ground: floor, delay: 0.05 });
        }
        spark(4, x, floor + 0.25, z, 0, 0, 0, 0.55 + size * 0.02, 7, 2.9, 0.8, size * 2.6, 0);
        spark(5, x, floor + 0.4, z, 0, 0, 0, 0.3 + size * 0.008, 0.5, 0.44, 0.36, size * 3, 0);
        api.scorch(x, z, size * 0.85);
      } else if (water) api.splash(x, floor, z, size * 0.95);
      else spark(3, x, y, z, 0, 0, 0, 0.34 + size * 0.008, 0.4, 0.36, 0.3, size * 3, 0);
      const power = size * size * 26 * (water ? 0.4 : 1);
      if (light && power > light.intensity) { light.position.set(x, y + size * 0.5, z); pulse = power; pulseFade = 2.6 / (0.25 + size * 0.03); }
    },
    /** Ground tint used for thrown soil; the host can replace it with something smarter. */
    soil(x, z) { const h = heightAt(x, z); return h < SEA_Y + 3.4 ? [0.78, 0.66, 0.48] : [0.42, 0.34, 0.24]; },
    smoke(x, y, z, { size = 2, life = 3, tint = [0.5, 0.5, 0.5], alpha = 0.5, vx = 0, vy = 0.6, vz = 0, rise = 0.8, count = 1, grow = 2.4, fire = 0 } = {}) {
      for (let i = 0; i < count; i++) card(x + spread(size * 0.25), y + spread(size * 0.2), z + spread(size * 0.25), vx + spread(0.5), vy + spread(0.3), vz + spread(0.5), life * (0.8 + rnd() * 0.5), FRAMES.puff, size, size * grow, tint[0], tint[1], tint[2], alpha, { rot: rnd() * 6.3, spin: spread(0.3), drag: 1.1, rise, fire, ground: heightAt(x, z) });
    },
    fire(x, y, z, size = 1.6, vx = 0, vy = 0, vz = 0) {
      card(x + spread(size * 0.2), y + size * 0.3, z + spread(size * 0.2), vx, vy + 1.2, vz, 0.75 + rnd() * 0.4, FRAMES.blast, size * 1.4, size * 2.3, 0.1, 0.095, 0.09, 0.85, { rot: spread(0.6), drag: 0.8, rise: 3.5, fire: 0.75 });
      once(1, x, y + size * 0.4, z, 0, 0, 0, 1.5, 0.6, 0.16, size * 3, 0);
    },
    dust(x, y, z, { size = 1, tint = null, vx = 0, vy = 0.4, vz = 0, alpha = 0.34, life = 1.6 } = {}) {
      const t = tint || api.soil(x, z);
      card(x, y, z, vx, vy, vz, life * (0.8 + rnd() * 0.5), FRAMES.puff, size, size * 2.8, t[0], t[1], t[2], alpha, { rot: rnd() * 6.3, spin: spread(0.5), drag: 1.8, rise: 0.3, ground: heightAt(x, z) });
    },
    sparks(x, y, z, { count = 6, speed = 9, nx = 0, ny = 0.4, nz = 0, color = [12, 6, 1.8], size = 0.035, life = 0.5 } = {}) {
      for (let i = 0, m = Math.max(2, Math.round(count * Math.min(1, amount + 0.2))); i < m; i++) spark(0, x, y, z, (nx + spread(0.8)) * speed * (0.4 + rnd()), (ny + spread(0.8)) * speed * (0.4 + rnd()), (nz + spread(0.8)) * speed * (0.4 + rnd()), life * (0.5 + rnd() * 0.8), color[0], color[1], color[2], size, 0.03, 1.6, -9.8);
      spark(1, x, y, z, 0, 0, 0, 0.09, color[0] * 0.7, color[1] * 0.7, color[2] * 0.7, size * 22, 0);
    },
    muzzle(x, y, z, dx, dy, dz, size = 0.6) {
      spark(2, x + dx * size * 0.4, y + dy * size * 0.4, z + dz * size * 0.4, 0, 0, 0, 0.045, 15, 8.5, 2.8, size * (0.8 + rnd() * 0.5), rnd() * 6.3);
      spark(0, x, y, z, dx * 30, dy * 30, dz * 30, 0.05, 14, 8, 2.6, size * 0.22, size * 0.09, 1, 0);
      if (amount > 0.6 && rnd() < 0.35) card(x + dx, y + dy, z + dz, dx * 5, dy * 5 + 0.3, dz * 5, 0.8, FRAMES.puff, size * 0.6, size * 2, 0.6, 0.6, 0.6, 0.16, { rot: rnd() * 6.3, drag: 3 });
    },
    splash(x, y, z, size = 3) {
      const n = amount > 0.6 ? 2 : 1;
      for (let i = 0; i < n; i++) card(x + spread(size * 0.1), y - 0.25, z + spread(size * 0.1), 0, 0, 0, 1.05 + Math.sqrt(size) * 0.34 + i * 0.2, FRAMES.water, size * 1.9, size * (2.5 + i * 0.5), 1.05, 1.1, 1.14, 0.94, { stand: 1, wind: 0.12, drag: 1 });
      for (let i = 0, m = Math.round((3 + size) * Math.min(1, amount)); i < m; i++) { const a = rnd() * 6.28; card(x, y + size * 0.15, z, Math.cos(a) * size * 0.9, size * 0.25, Math.sin(a) * size * 0.9, 1 + rnd() * 1.4, FRAMES.puff, size * 0.4, size * 1.3, 0.95, 1, 1.03, 0.3, { rot: rnd() * 6.3, drag: 2, rise: -0.6, ground: y }); }
      ocean?.splash?.(x, z, size); ocean?.ripple?.(x, z, size);
    },
    /** Air leaving something under water: strings of bubbles, and a boil of foam where they break. */
    bubbles(x, y, z, { count = 4, size = 0.5, surface = SEA_Y } = {}) {
      const deep = surface - y; if (deep < 0) return;
      for (let i = 0, m = Math.max(1, Math.round(count * Math.min(1, amount))); i < m; i++) {
        const up = 2.2 + rnd() * 1.6, px = x + spread(size), pz = z + spread(size), life = Math.min(3, Math.max(0.25, deep / up));
        if (deep > 0.4) card(px, y, pz, spread(0.3), up, spread(0.3), life, FRAMES.puff, size * 0.35, size * 1.1, 0.8, 0.95, 1, 0.34, { rot: rnd() * 6.3, spin: spread(1), drag: 0.05, wind: 0 });
        if (deep < 9) card(px, surface + 0.12, pz, spread(0.5), 0.35, spread(0.5), 1 + rnd() * 0.8, FRAMES.puff, size * 0.5, size * 1.9, 0.98, 1.03, 1.05, 0.42, { rot: rnd() * 6.3, drag: 2, ground: surface, wind: 0.1, delay: life });
      }
      if (deep < 9 && rnd() < 0.3) ocean?.ripple?.(x, z, size * 0.5);
    },
    debris(x, y, z, { count = 6, speed = 12 } = {}) {
      for (let k = 0; k < count; k++) {
        const b = bits[bitCursor]; bitCursor = (bitCursor + 1) % nDebris;
        const a = rnd() * 6.28, e = rnd() * 1.3 + 0.15, v = speed * (0.4 + rnd() * 0.9), c = Math.cos(e) * v, l = Math.hypot(1, rnd(), rnd());
        b.trail?.end(); b.trail = k < 3 && amount > 0.5 ? api.trail("damage") : null;
        b.on = true; b.x = x; b.y = y; b.z = z; b.vx = Math.cos(a) * c; b.vy = Math.sin(e) * v; b.vz = Math.sin(a) * c; b.ax = 1 / l; b.ay = rnd() / l; b.az = rnd() / l; b.a = rnd() * 6; b.w = spread(16); b.s = 0.09 + rnd() * rnd() * 0.42; b.t = 0;
      }
    },
    scorch(x, z, radius) {
      if (heightAt(x, z) < SEA_Y + 0.2) return;
      const m = scorchCursor; scorchCursor = (m + 1) % nScorch;
      const a = rnd() * 6.28, cs = Math.cos(a) * radius, sn = Math.sin(a) * radius, seed = rnd() * 9 + 1;
      for (let k = 0; k < R; k++) for (let i = 0; i < R; i++) {
        const v = m * perMark + k * R + i, u = i / (R - 1) * 2 - 1, w = k / (R - 1) * 2 - 1, px = x + u * cs - w * sn, pz = z + u * sn + w * cs;
        sPos[v * 3] = px; sPos[v * 3 + 1] = heightAt(px, pz) + 0.07; sPos[v * 3 + 2] = pz; sData[v * 4] = seed; sData[v * 4 + 1] = time;
      }
      for (const n of ["position", "aData"]) sg.attributes[n].needsUpdate = true;
      scorchMesh.visible = true;
    },
    glow: (x, y, z, size, r, g, b) => once(1, x, y, z, 0, 0, 0, r, g, b, size, 0),
    streak: (x, y, z, dx, dy, dz, length, width, r, g, b) => once(0, x, y, z, dx, dy, dz, r, g, b, width, length),
    trail: kind => (free.pop() || new Trail()).begin(kind),
    dome,
    ripple(id, x, y, z) { const d = domes.get(id); if (d) { d.u[`uRip${d.rip}`].value.set(x, y, z, time); d.rip = (d.rip + 1) % 4; } },
    setDepth(texture, near = 0.1, far = 4000, width = 1, height = 1) { cardMat.uniforms.uDepth.value = texture || white; cardMat.uniforms.uDepthCfg.value.set(texture ? near : 0, far, 1 / width, 1 / height); },
    update(dt) {
      time += dt; uFx.value = time;
      if (live || liveBefore) {
        const d = sparks.data;
        for (let i = live; i < liveBefore; i++) d[i * sparks.stride + 12] = 0;
        sparks.buffer.addUpdateRange(0, Math.max(live, liveBefore) * sparks.stride); sparks.buffer.needsUpdate = true;
      }
      liveBefore = live; live = 0;
      let n = 0;
      for (const b of bits) if (b.on) {
        b.t += dt; b.vy -= 9.8 * dt; const k = Math.exp(-0.35 * dt); b.vx *= k; b.vz *= k;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.a += b.w * dt;
        const h = heightAt(b.x, b.z);
        if (h < SEA_Y && b.y < SEA_Y) { b.on = false; b.trail?.end(); b.trail = null; if (b.s > 0.35) spark(1, b.x, SEA_Y + 0.2, b.z, 0, 0, 0, 0.3, 0.5, 0.55, 0.6, 1.2, 0); continue; }
        if (b.y < h + b.s * 0.2) { b.y = h + b.s * 0.2; b.vy = Math.abs(b.vy) * 0.32; b.vx *= 0.55; b.vz *= 0.55; b.w *= 0.5; if (b.trail && b.t > 0.6) { b.trail.end(); b.trail = null; } }
        if (b.t > 9) { b.on = false; continue; }
        b.trail?.push(b.x, b.y, b.z, Math.max(0, 0.7 - b.t * 0.45));
        const s = b.s * Math.min(1, (9 - b.t) * 0.8);
        M.compose(V.set(b.x, b.y, b.z), Q.setFromAxisAngle(S.set(b.ax, b.ay, b.az), b.a), S.setScalar(s)); debrisMesh.setMatrixAt(n++, M);
      }
      debrisMesh.count = n; if (n) debrisMesh.instanceMatrix.needsUpdate = true;
      if (light) { pulse *= Math.exp(-pulseFade * dt); light.intensity = pulse < 1 ? 0 : pulse * (0.85 + 0.15 * Math.sin(time * 47)); }
      for (const d of domes.values()) { const p = d.u.uPower; p.value += ((d.on ? 1 : 0) - p.value) * (1 - Math.exp(-2.6 * dt)); d.mesh.visible = p.value > 0.01; }
    },
    /** Compile shaders and upload the flipbook before the first shot is fired. */
    async prewarm(renderer, camera) {
      debrisMesh.count = 1; scorchMesh.visible = true;
      await renderer.compileAsync(group, camera, scene); debrisMesh.count = 0;
      for (const s of ["uMapA", "uMapB"]) if (cardMat.uniforms[s].value !== white) renderer.initTexture(cardMat.uniforms[s].value);
    },
    get ready() { return cardMat.uniforms.uMapA.value !== white && cardMat.uniforms.uMapB.value !== white; },
    dispose() { off?.(); group.removeFromParent(); group.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); for (const s of ["uMapA", "uMapB"]) cardMat.uniforms[s].value.dispose(); },
    state: () => ({ cards: nCards, sparks: nSparks, trail: nTrail, live: liveBefore, debris: debrisMesh.count, texture: texTier }),
  };
  api.tracer = api.streak; api.puffs = api.smoke;
  return api;
}
