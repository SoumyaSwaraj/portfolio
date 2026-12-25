// Sun, moon, stars, atmosphere, weather and image-based light. Every light value
// in `U` is derived from the same scattering model that is drawn on screen, which
// is what lets distant ground, sea and sky meet without a seam.
//
// Units: U.uSunColor is the radiance of a white surface facing the light (sun.color
// * sun.intensity / PI); U.uSkyColor is the radiance of a white surface facing the
// open sky. Shade custom materials as albedo * (uSunColor * NdotL * shadow + uSkyColor * ao).
import * as THREE from "three";
import { U, env, HAZE_GLSL } from "./env.js";
import { SEA_Y } from "./world-map.js";
import { SKY_LUT_GLSL, createAtmosphere, addRadiance, sunTransmittance } from "./sky-atmosphere.js";
import { createClouds, CLOUD_BASE, CLOUD_GLSL } from "./sky-clouds.js";
import { createIbl } from "./sky-ibl.js";
import { createRain } from "./sky-rain.js";

export const WEATHER = {
  //        cover     density    direct   grey     brightness  aerosol  haze per m      haze falloff     rain     wind       cirrus
  clear:    { cover: 0.40, dense: 1.0, sun: 1.00, grey: 0.00, dark: 1.00, mie: 1.0, haze: 0.00025, fall: 0.0055, rain: 0, wind: 0.42, cirrus: 0.55 },
  cloudy:   { cover: 0.62, dense: 1.2, sun: 0.92, grey: 0.14, dark: 1.00, mie: 1.5, haze: 0.00042, fall: 0.0050, rain: 0, wind: 0.55, cirrus: 0.8 },
  overcast: { cover: 0.78, dense: 1.6, sun: 0.20, grey: 0.88, dark: 0.80, mie: 2.0, haze: 0.00055, fall: 0.0050, rain: 0, wind: 0.50, cirrus: 0 },
  storm:    { cover: 0.80, dense: 2.4, sun: 0.05, grey: 1.00, dark: 0.34, mie: 2.0, haze: 0.00085, fall: 0.0050, rain: 1, wind: 1.00, cirrus: 0 },
  mist:     { cover: 0.48, dense: 1.0, sun: 0.55, grey: 0.55, dark: 0.95, mie: 3.0, haze: 0.00700, fall: 0.0240, rain: 0, wind: 0.18, cirrus: 0.3 },
};
const DRIFT = [["clear", 0.5], ["cloudy", 0.76], ["mist", 0.83], ["overcast", 0.92], ["storm", 1]];
const SUN_POWER = 1.42, SKY_GAIN = 1.75, MOON_POWER = 0.115;

/** `skyRadiance(dir)`: what the sky looks like without clouds, sun disc or stars. For reflections use skyUniforms. */
export const SKY_GLSL = `
${SKY_LUT_GLSL}
uniform vec3 uSunDir, uHorizonColor, uSunGlow, uTrueSun, uOvercast;
uniform vec3 uAir; uniform vec4 uHaze; uniform float uGrey;
${HAZE_GLSL}
vec3 skyRadiance(vec3 dir, float eyeY) {
  vec3 c = skyScatter(dir, uTrueSun) + uAir;
  c = mix(c, uOvercast * (0.72 + 0.5 * max(dir.y, 0.0)), uGrey);
  float tau = uHaze.x * exp(-uHaze.y * max(eyeY - uHaze.z, 0.0)) / (max(uHaze.y, 1e-5) * max(dir.y, 1e-4));
  // A fixed low band on top of the measured haze closes the seam seen from high up.
  return mix(c, hazeColor(dir, uSunDir, uHorizonColor, uSunGlow), max(1.0 - exp(-tau), exp(-max(dir.y, 0.0) * 34.0)));
}`;
export const skyUniforms = {
  uSkyLut: { value: null }, uTrueSun: { value: new THREE.Vector3(0, 1, 0) }, uOvercast: { value: new THREE.Color() }, uGrey: { value: 0 }, uAir: { value: new THREE.Color() },
};

const DOME_VERT = `
varying vec3 vDir;
void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = vec4(p.xy, p.w * 0.9999999, p.w); }`;
const DOME_FRAG = `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunColor, uSkyColor, uDisc, uMoonDir, uGround, uFlash;
uniform float uNight, uCirrus, uTime, uMoonGlow; uniform mat3 uStarTurn; uniform vec3 uEyePos;
${SKY_GLSL}${CLOUD_GLSL}
vec3 farSea(vec3 dir) {
  float t = (uEyePos.y - ${SEA_Y.toFixed(1)}) / max(-dir.y, 1e-5);
  float f = 0.02 + 0.98 * pow(1.0 - clamp(-dir.y * 1.25 + 0.05, 0.0, 1.0), 5.0);
  vec3 deep = vec3(0.004, 0.022, 0.032) * (uSunColor * max(uSunDir.y, 0.0) + uSkyColor) * 1.6;
  vec3 r = normalize(vec3(dir.x, max(-dir.y, 0.0) + 0.16, dir.z));
  vec3 c = mix(deep, skyRadiance(r, uEyePos.y), f * 0.8);
  c += uSunColor * pow(max(dot(r, uSunDir), 0.0), 90.0) * 0.15;
  float hz = max(hazeAmount(uEyePos, uEyePos + dir * min(t, 60000.0), uHaze), smoothstep(5000.0, 26000.0, t));
  return mix(c, hazeColor(dir, uSunDir, uHorizonColor, uSunGlow), hz);
}
void main() {
  vec3 dir = normalize(vDir);
#ifdef LIGHT_PROBE
  vec3 c = skyRadiance(vec3(dir.x, abs(dir.y), dir.z), 0.0);
  float up = smoothstep(-0.03, 0.03, dir.y);
  if (dir.y > 0.02) {
    vec2 xz = dir.xz / dir.y * ${CLOUD_BASE}.0; float k = cloudCover(xz, 3.0) * smoothstep(0.02, 0.2, dir.y) * 0.8;
    c = mix(c, uSunColor * (0.35 + 0.5 * pow(max(dot(dir, uSunDir), 0.0), 6.0)) + uSkyColor * 0.75, k * (1.0 - uGrey));
  }
  c = mix(uGround, c, up) + uFlash;
#else
  if (dir.y < 0.0) { gl_FragColor = vec4(farSea(dir) + uFlash * 0.4, 1.0); return; }
  vec3 c = skyRadiance(dir, uEyePos.y);
  float air = smoothstep(0.0, 0.12, dir.y);
  if (uNight > 0.01) {
    vec3 s = uStarTurn * dir; float band = s.y * 2.6 + 0.22 * sin(s.x * 3.0);
    if (abs(band) < 1.3) {
      vec2 g = vec2(atan(s.z, s.x) * 0.159155, s.y);
      vec4 n = textureLod(uCloudMap, g * vec2(6.0, 0.95), 0.0), m = textureLod(uCloudMap, g * vec2(19.0, 3.0) + 0.3, 0.0);
      float core = exp(-band * band * 4.5), rift = smoothstep(0.35, 0.8, n.a * 0.7 + m.g * 0.4) * exp(-band * band * 18.0);
      float glow = core * (0.35 + 0.9 * n.r * n.r + 0.35 * m.a) * (1.0 - 0.75 * rift);
      c += vec3(0.020, 0.0205, 0.0245) * mix(vec3(1.0), vec3(1.2, 1.0, 0.85), core) * glow * uNight * air * (1.0 - uGrey);
    }
  }
  if (uGrey > 0.05) {
    vec2 p = dir.xz / (dir.y + 0.14) * 0.11 + uCloudWind.xy * 0.00006;
    float deck = textureLod(uCloudMap, p, 0.0).a * 0.6 + textureLod(uCloudMap, p * 2.3 + 0.4, 0.0).r * 0.4;
    c *= mix(1.0, 0.62 + 0.76 * deck, uGrey * smoothstep(0.02, 0.22, dir.y));
  }
  if (uCirrus > 0.01) {
    vec2 p = dir.xz / (dir.y + 0.09) * 0.36 + uCloudWind.xy * 0.000018;
    float ci = textureLod(uCloudMap, p.yx, 0.0).b * 0.75 + textureLod(uCloudMap, p.yx * 2.3 + 0.4, 0.0).b * 0.25, mass = textureLod(uCloudMap, p * 0.6, 0.0).a;
    ci = smoothstep(0.46, 0.95, ci * 0.5 + mass * 0.6) * uCirrus * smoothstep(0.02, 0.3, dir.y);
    float mu = max(dot(dir, uSunDir), 0.0);
    c = mix(c, uSunColor * (0.42 + 0.8 * pow(mu, 12.0)) + uSkyColor * 0.55, ci * 0.42);
  }
  float md = dot(dir, uMoonDir);
  if (md > 0.99985) {
    vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir)), my = cross(uMoonDir, mx);
    vec2 q = vec2(dot(dir, mx), dot(dir, my)) / 0.0165; float r2 = dot(q, q);
    if (r2 < 1.0) {
      vec3 n = normalize(mx * q.x + my * q.y - uMoonDir * sqrt(1.0 - r2));
      float lit = smoothstep(-0.05, 0.35, dot(n, uTrueSun)), sea = textureLod(uCloudMap, q * 0.055 + 0.21, 1.0).a, crater = textureLod(uCloudMap, q * 0.16 + 0.7, 0.0).g;
      vec3 face = vec3(1.0, 0.97, 0.9) * (0.45 + 0.6 * smoothstep(0.62, 0.36, sea)) * (0.82 + 0.28 * crater);
      c += face * lit * uMoonGlow * smoothstep(1.0, 0.93, r2) * smoothstep(-0.01, 0.05, dir.y);
    }
  }
  c += vec3(0.7, 0.8, 1.0) * uMoonGlow * (1.0 - uGrey) * (0.022 * pow(max(md, 0.0), 900.0) + 0.006 * pow(max(md, 0.0), 60.0)) * uNight;
  float sd = dot(dir, uTrueSun);
  if (sd > 0.99985) { float r = clamp(acos(min(sd, 1.0)) / 0.0085, 0.0, 1.0); c += uDisc * (1.0 - 0.6 * r * r) * smoothstep(1.0, 0.9, r); }
  c = mix(c + uFlash, hazeColor(dir, uSunDir, uHorizonColor, uSunGlow), smoothstep(0.012, 0.03, uHaze.x));   // under water there is no sky to see
#endif
  gl_FragColor = vec4(c, 1.0);
}`;
const STAR_VERT = `
attribute vec3 tint; uniform mat3 uStarTurn; uniform float uNight, uTime, uPixel, uGrey; varying vec3 vTint;
void main() {
  vec3 d = position * uStarTurn;
  float mag = length(position), tw = 0.8 + 0.2 * sin(uTime * (2.0 + fract(mag * 91.7) * 5.0) + mag * 400.0);
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(normalize(d) * 10.0, 1.0);
  float dim = uNight * uNight * (1.0 - uGrey) * smoothstep(0.02, 0.35, normalize(d).y);
  vTint = tint * (mix(1.0, tw, smoothstep(0.9, 0.2, d.y)) * dim);
  gl_Position = dim < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy, p.w * 0.9999998, p.w);
  gl_PointSize = uPixel * (1.9 + 1.3 * smoothstep(0.05, 0.7, tint.g));
}`;
const STAR_FRAG = `
precision highp float; varying vec3 vTint;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vTint * exp(-dot(q, q) * 3.2), 1.0); }`;

function starField(count) {
  const pos = new Float32Array(count * 3), tint = new Float32Array(count * 3), v = new THREE.Vector3(), c = new THREE.Color();
  let seed = 9176;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < count; i++) {
    const milky = rand() < 0.42;
    const y = milky ? (rand() + rand() + rand() - 1.5) * 0.36 : rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    v.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(1 + rand() * 0.01);
    v.toArray(pos, i * 3);
    const mag = 0.022 / (0.022 + rand() ** 1.15);
    c.setHSL(rand() < 0.3 ? 0.08 : 0.6, 0.35 * rand(), 0.8, THREE.LinearSRGBColorSpace).multiplyScalar(0.05 + mag * 1.5);
    c.toArray(tint, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("tint", new THREE.BufferAttribute(tint, 3));
  return g;
}

const lum = c => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
const ramp = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createSky({ scene, renderer, quality }) {
  const atmosphere = createAtmosphere(renderer);
  skyUniforms.uSkyLut.value = atmosphere.texture;
  const clouds = createClouds({ renderer, scene, quality, haze: HAZE_GLSL });
  const rain = createRain({ scene, quality });
  scene.fog ??= new THREE.Fog(0xffffff, 1, 2000);   // switches the haze chunk on; the values are unused

  const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.name = "key-light";
  scene.add(sun, sun.target);

  const own = {
    ...U, ...skyUniforms, uDisc: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uGround: { value: new THREE.Color() },
    uFlash: { value: new THREE.Color(0, 0, 0) }, uCirrus: { value: 0 }, uStarTurn: { value: new THREE.Matrix3() }, uEyePos: { value: new THREE.Vector3() },
    uPixel: { value: 1 }, uMoonGlow: { value: 0.3 },
  };
  const box = new THREE.BoxGeometry(2, 2, 2);
  const domeMat = new THREE.ShaderMaterial({ name: "sky-dome", uniforms: own, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, toneMapped: false });
  const dome = new THREE.Mesh(box, domeMat);
  dome.frustumCulled = false; dome.renderOrder = 1000; dome.name = "sky";
  const probeMat = new THREE.ShaderMaterial({ name: "sky-probe", defines: { LIGHT_PROBE: 1 }, uniforms: own, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false });
  const probe = new THREE.Mesh(box, probeMat);
  probe.frustumCulled = false;
  const stars = new THREE.Points(starField(3200), new THREE.ShaderMaterial({
    name: "stars", uniforms: own, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  stars.frustumCulled = false; stars.renderOrder = -900;
  scene.add(dome, stars);

  const ibl = createIbl({ renderer, scene, dome: probe, size: quality.settings.envSize });
  const unlisten = quality.onChange(s => ibl.resize(s.envSize));

  const trueSun = skyUniforms.uTrueSun.value, moon = own.uMoonDir.value;
  const now = { ...WEATHER.clear };
  const raw = { sun: new THREE.Color(), amb: new THREE.Color(), horizon: new THREE.Color(), glow: new THREE.Color(), air: new THREE.Color() };
  const clear = { sun: new THREE.Color(), amb: new THREE.Color(), horizon: new THREE.Color(), glow: new THREE.Color(), air: new THREE.Color() };
  const sunE = new THREE.Color(), moonE = new THREE.Color(), tmp = new THREE.Color(), grey = new THREE.Color();
  const lutSun = new THREE.Vector3(), solvedSun = new THREE.Vector3(), iblSun = new THREE.Vector3();
  let iblLum = 1, capture = 1, tick = 0, snap = true, auto = true, nextWeather = 200, hour = -1, lutMie = 0, started = false;
  let glow = 0, flashes = 0, wait = 6;
  const bolt = clouds.view.uBolt.value, windTurn = { a: 0.64 };
  const api = {
    sun, dome,
    /** Set true in houses: no rain around the camera. */
    indoors: false,
    /** 1 under open sky .. 0 where none of it reaches. Scales image light and its ground bounce; takes effect at once and stays. */
    get ambient() { return ambient; },
    set ambient(v) { ambient = Math.min(1, Math.max(0, v)); skylight(); },
    /** Set to be told about lightning: (x, z, distance) => {} ; sound arrives after distance / 340 s. */
    onStrike: null,
    setHour(h) { env.hour = ((h % 24) + 24) % 24; },
    /** clear | cloudy | overcast | storm | mist, or "auto" to let it wander. `instant` skips the transition. */
    setWeather(name, instant = false) {
      if (name === "auto") { auto = true; nextWeather = 120; return; }
      if (!WEATHER[name]) return;
      auto = false; env.weather = name;
      if (instant) Object.assign(now, WEATHER[name]);
      if (instant) { env.rain = now.rain; U.uWet.value = now.rain; started = false; }
    },
    /** Skip history after a teleport or camera cut. */
    cut() { clouds.cut(); },
    strike(x, z) {
      rain.strike(x, z); bolt.set(x, CLOUD_BASE + 60, z, 0); glow = 1; flashes = 2 + Math.floor(Math.random() * 3);
      api.onStrike?.(x, z, Math.hypot(x - own.uEyePos.value.x, z - own.uEyePos.value.z));
    },
    update(dt, camera) {
      dt = Math.min(dt, 0.1);
      U.uTime.value += dt;
      if (!env.paused) env.hour = (env.hour + dt * 24 / env.dayLength) % 24;
      weather(dt);
      place();
      light(dt);
      own.uEyePos.value.setFromMatrixPosition(camera.matrixWorld);
      own.uPixel.value = renderer.getPixelRatio() * Math.max(1, renderer.domElement.clientHeight / 900);
      lightning(dt);
      // env.medium is set later in the frame by the underwater module, so this is last frame's.
      const medium = env.medium || "air", hidden = medium === "water" || (medium === "cave" && ambient < 0.12);
      stars.visible = !hidden && U.uNight.value > 0.05;
      rain.update(dt, camera, api.indoors || medium !== "air" || own.uEyePos.value.y > CLOUD_BASE ? 0 : now.rain);
      clouds.update(camera, hidden);
      if (!started) { ibl.now(); capture = iblLum; started = true; }
      else {
        const moved = iblSun.dot(trueSun) < 0.99998 || Math.abs(iblLum / capture - 1) > 0.04;
        if (!ibl.busy && moved) { pending = iblLum; iblSun.copy(trueSun); ibl.begin(); }
        if (ibl.busy) { ibl.tick(); if (!ibl.busy) capture = pending; }
      }
      skylight();
    },
    state() { return { hour: env.hour, weather: env.weather, sun: trueSun.toArray(), night: U.uNight.value, exposure: env.exposure, clouds: clouds.state() }; },
    dispose() { unlisten(); renderer.domElement.removeEventListener("webglcontextrestored", restore); },
  };
  let pending = 1, ambient = 1;
  function skylight() { scene.environmentIntensity = Math.min(3, iblLum / Math.max(capture, 1e-5)) * ambient; }

  function weather(dt) {
    if (auto && (nextWeather -= dt) < 0) {
      const r = Math.random();
      env.weather = DRIFT.find(w => r < w[1])[0];
      nextWeather = env.weather === "storm" ? 110 : 160 + Math.random() * 240;
    }
    const to = WEATHER[env.weather] || WEATHER.clear, k = 1 - Math.exp(-dt / 7);
    for (const key in now) now[key] += (to[key] - now[key]) * k;
    if (now.rain < 0.02 && !to.rain) now.rain = 0;
    env.cloud = now.cover; env.rain = now.rain;
    U.uWet.value += (Math.min(1, now.rain * 1.3) - U.uWet.value) * (1 - Math.exp(-dt / (now.rain > U.uWet.value ? 9 : 45)));
    const w = U.uWind.value, t = U.uTime.value;
    windTurn.a = 0.64 + 0.35 * Math.sin(t * 0.011) + 0.2 * Math.sin(t * 0.027);
    const gust = 0.8 + 0.2 * Math.sin(t * 0.31) + 0.16 * Math.sin(t * 0.83 + 1.7);
    w.set(Math.cos(windTurn.a), Math.sin(windTurn.a), Math.min(1, now.wind * gust), w.w + dt * (0.6 + now.wind * 1.8));
    const c = U.uCloudWind.value, speed = 3 + 9 * now.wind;
    c.x -= w.x * speed * dt; c.y -= w.y * speed * dt; c.z = now.cover;
  }

  function place() {
    if (hour === env.hour) return;
    if (Math.abs(hour - env.hour) > 0.05 && Math.abs(hour - env.hour) < 23.9) { snap = true; started = false; }   // a jump, not midnight
    hour = env.hour;
    const a = (hour - 6) / 12 * Math.PI, m = a + Math.PI + 0.3;
    trueSun.set(Math.cos(a), Math.sin(a) * 0.80, Math.sin(a) * 0.60).normalize();
    moon.set(Math.cos(m), Math.sin(m) * 0.86, Math.sin(m) * 0.51).normalize();
    const spin = hour / 24 * Math.PI * 2;
    own.uStarTurn.value.setFromMatrix4(rot.makeRotationAxis(axis, spin).multiply(tilt));
  }

  const probes = [];
  for (const [e, n, w] of [[0.18, 4, 0.10], [0.52, 4, 0.32], [0.95, 3, 0.42], [1.57, 1, 0.16]]) for (let i = 0; i < n; i++) {
    const a = (i + e) / n * Math.PI * 2; probes.push([Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a), w / n]);
  }
  function solve() {
    const y = trueSun.y, mie = now.mie;
    sunTransmittance(trueSun, mie, raw.sun).multiplyScalar(ramp(-0.018, 0.012, y));
    raw.sun.r *= SUN_POWER; raw.sun.g *= SUN_POWER * 0.985; raw.sun.b *= SUN_POWER * 0.95;
    // Forward-scattered light rides with the low sun, so it sets orange rather than pure red.
    raw.sun.g = Math.max(raw.sun.g, raw.sun.r * 0.36); raw.sun.b = Math.max(raw.sun.b, raw.sun.r * 0.10);
    sunE.setRGB(1, 0.985, 0.95, THREE.LinearSRGBColorSpace).multiplyScalar(SUN_POWER * Math.PI * SKY_GAIN);
    const moonUp = ramp(-0.02, 0.15, moon.y) * ramp(0.02, -0.16, y);
    moonE.setRGB(0.9, 0.9, 0.85, THREE.LinearSRGBColorSpace).multiplyScalar(MOON_POWER * Math.PI * 0.8 * moonUp);
    const L = atmosphere.uniforms;
    if (lutSun.dot(trueSun) < 0.9999999 || Math.abs(lutMie - mie) > 0.01) {
      lutSun.copy(trueSun); lutMie = mie;
      L.uSunA.value.copy(trueSun); L.uSunB.value.copy(moon); L.uSunAE.value.copy(sunE); L.uSunBE.value.copy(moonE); L.uMie.value = mie;
      atmosphere.render();
    }
    const add = (x, h, z, w, out) => {
      addRadiance(x, h, z, trueSun, sunE, mie, w, out);
      if (moonUp > 0) addRadiance(x, h, z, moon, moonE, mie, w, out);
    };
    raw.amb.setRGB(0, 0, 0); raw.horizon.setRGB(0, 0, 0); raw.glow.setRGB(0, 0, 0);
    for (const p of probes) add(p[0], p[1], p[2], p[3], raw.amb);
    const l = Math.hypot(trueSun.x, trueSun.z) || 1, sx = trueSun.x / l, sz = trueSun.z / l, h = 0.055, c = Math.sqrt(1 - h * h);
    add(-sz * c, h, sx * c, 0.4, raw.horizon); add(sz * c, h, -sx * c, 0.2, raw.horizon); add(-sx * c, h, -sz * c, 0.4, raw.horizon);
    const off = 0.30, dx = sx * Math.cos(off) - sz * Math.sin(off), dz = sz * Math.cos(off) + sx * Math.sin(off);
    add(dx * c, h, dz * c, 1, raw.glow);
    for (const k of ["r", "g", "b"]) raw.glow[k] = Math.max(0, raw.glow[k] - raw.horizon[k]) * 1.15;
    // Airglow keeps the darkest night readable; dusk keeps the blue that lingers
    // after sunset, which single scattering loses too early.
    const blue = ramp(0.10, -0.04, y) * ramp(-0.34, -0.12, y), base = 1 - 0.7 * ramp(0, 0.3, y);
    raw.air.setRGB(0.0042 * base + 0.015 * blue, 0.0062 * base + 0.034 * blue, 0.0112 * base + 0.060 * blue);
    raw.amb.add(raw.air); raw.horizon.add(raw.air);
    solvedSun.copy(trueSun);
  }

  function light(dt) {
    if (snap || (++tick % 4 === 0 && (solvedSun.dot(trueSun) < 0.99999999 || Math.abs(lutMie - now.mie) > 0.01))) solve();
    const k = snap ? 1 : 1 - Math.exp(-dt * 7);
    snap = false;
    for (const key in raw) clear[key].lerp(raw[key], k);
    const y = trueSun.y, night = ramp(0.03, -0.17, y);
    U.uNight.value = night;
    // The key light is dark for a few minutes at dusk while it swaps to the moon.
    const useMoon = y < -0.15, moonK = ramp(-0.15, -0.23, y) * ramp(0.02, 0.2, moon.y);
    U.uSunDir.value.copy(useMoon ? moon : trueSun);
    const key = U.uSunColor.value;
    if (useMoon) key.setRGB(0.62, 0.78, 1, THREE.LinearSRGBColorSpace).multiplyScalar(MOON_POWER * moonK);
    else key.copy(clear.sun);
    const open = lum(key) * Math.max(0.05, U.uSunDir.value.y) + lum(clear.amb);
    grey.setRGB(0.93, 0.99, 1.09, THREE.LinearSRGBColorSpace).multiplyScalar(open * 0.62 * now.dark + 0.013 * night);
    skyUniforms.uOvercast.value.copy(grey); skyUniforms.uGrey.value = now.grey;
    key.multiplyScalar(now.sun);
    U.uSkyColor.value.copy(clear.amb).lerp(tmp.copy(grey).multiplyScalar(0.95), now.grey);
    U.uHorizonColor.value.copy(clear.horizon).lerp(tmp.copy(grey).multiplyScalar(0.72), now.grey);
    U.uSunGlow.value.copy(clear.glow).multiplyScalar((1 - now.grey * 0.93) * ramp(-0.15, -0.09, y));
    skyUniforms.uAir.value.copy(clear.air);
    U.uHaze.value.set(now.haze, now.fall, -3, 1);
    clouds.view.uDense.value = now.dense;
    own.uCirrus.value = now.cirrus;
    own.uMoonGlow.value = (0.05 + 0.75 * night) * (1 - now.grey);
    own.uDisc.value.copy(clear.sun).multiplyScalar(95 * (1 - now.grey) * ramp(-0.02, 0.0, y));
    const ground = own.uGround.value;
    ground.copy(key).multiplyScalar(Math.max(0, U.uSunDir.value.y)).add(U.uSkyColor.value);
    ground.r *= 0.19; ground.g *= 0.18; ground.b *= 0.13;
    clouds.view.uGround.value.copy(ground);
    U.uCloudWind.value.w = 0.62 * (1 - now.grey) * ramp(0.04, 0.2, U.uSunDir.value.y);
    // The light steps in tenths of a degree so shadow edges rest between steps.
    if (sun.position.dot(U.uSunDir.value) < 0.9999985 * sun.position.length()) sun.position.copy(U.uSunDir.value).multiplyScalar(100);
    const peak = Math.max(key.r, key.g, key.b, 1e-6);
    sun.color.copy(key).multiplyScalar(1 / peak);
    sun.intensity = peak * Math.PI;
    iblLum = lum(U.uSkyColor.value) + 0.18 * lum(ground);
    // Eyes adapt, but not all the way: night must still read as night.
    const white = lum(key) * Math.max(0.12, U.uSunDir.value.y) + lum(U.uSkyColor.value) + 1e-5;
    env.exposure = 1.06 * (white / 0.85) ** -0.56 * (0.42 + 0.58 * ramp(0.01, 0.16, white)) * (1 - 0.28 * now.rain * (1 - night));
  }

  function lightning(dt) {
    if (now.rain > 0.6 && (wait -= dt) < 0) {
      wait = 3.5 + Math.random() * 11;
      const a = Math.random() * 6.2832, r = 160 + Math.random() * 700, e = own.uEyePos.value;
      api.strike(e.x + Math.cos(a) * r, e.z + Math.sin(a) * r);
    }
    if (glow > 0) {
      glow *= Math.exp(-dt * 11);
      if (glow < 0.25 && flashes > 0) { flashes--; glow = 0.55 + Math.random() * 0.45; }
      if (glow < 0.004) glow = 0;
    }
    rain.glow(glow); bolt.w = glow * 3.2;
    own.uFlash.value.setRGB(0.10, 0.12, 0.17, THREE.LinearSRGBColorSpace).multiplyScalar(glow);
    if (glow > 0) { iblLum *= 1 + glow * 1.6; }
  }
  function restore() { clouds.restore(); started = false; lutSun.set(0, 0, 0); ibl.restore(); }
  renderer.domElement.addEventListener("webglcontextrestored", restore);
  return api;
}
const rot = new THREE.Matrix4(), tilt = new THREE.Matrix4().makeRotationX(1.05), axis = new THREE.Vector3(0, 0.62, -0.78).normalize();
