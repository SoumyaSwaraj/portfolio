// What the camera is in: air, sea or cave. Decides env.medium once per frame,
// after sky and ocean, and overrides the shared haze and light for that frame.
// Under water every fogged material absorbs light by colour, red first, and
// catches caustics, because the shared fog chunk below does it for all of them.
//
// createUnderwater({scene, camera, quality, ocean, sky, pipeline, caves?, audio?}) -> {
//   update(dt)                                after sky, ocean and caves; the camera is final
//   bubbles(x, y, z, count, size, spread)     stir(x, y, z, strength)    glow of disturbed plankton at night
//   surfaceAt(x, z)                           water level there: open sea, or the still lake inside the caves
//   medium, depth (of the camera), state(), dispose() }
import * as THREE from "three";
import { U, env, envUniforms } from "./env.js";
import { SEA_Y, clamp, lerp } from "./world-map.js";
import { ground } from "./terrain.js";

U.uDeep = { value: new THREE.Vector4(0, SEA_Y, 0, 0) };         // under water 0 | 1, surface height, clock, caustic strength
U.uDeepGlow = { value: new THREE.Color() };                     // light scattered back by open water at the surface
U.uDeepSun = { value: new THREE.Vector4(0, 1, 0, 0) };          // refracted sun direction, strength of the glow around it

export const WATER_GLSL = `
uniform vec4 uDeep, uDeepSun; uniform vec3 uDeepGlow;
float causticNet(vec2 p, float t) {
  vec2 q = p; float c = 0.0;
  for (int i = 0; i < 3; i++) { float s = t * (1.0 - 0.22 * float(i)); q = p + vec2(cos(s - q.x) + sin(s + q.y), sin(s - q.y) + cos(s + q.x)); c += 1.0 / max(length(vec2(p.x / sin(q.x + s), p.y / cos(q.y + s))) * 0.42, 1e-3) * 0.10; }
  c = 1.17 - pow(c / 3.0, 1.4); return pow(abs(c), 8.0);
}
vec3 deepScatter(vec3 dir, float camDepth) {
  float up = smoothstep(-0.75, 0.95, dir.y), s = max(dot(dir, uDeepSun.xyz), 0.0);
  return uDeepGlow * (mix(0.30, 1.55, up * up) + uDeepSun.w * (0.45 * s * s * s + 1.3 * pow(s, 18.0)) * exp(-camDepth * 0.05)) * exp(-vec3(0.150, 0.040, 0.024) * camDepth);
}
vec3 throughWater(vec3 c, vec3 p) {
  vec3 d = p - cameraPosition; float dist = length(d), deep = clamp(uDeep.y - p.y, 0.0, 40.0), camDepth = max(uDeep.y - cameraPosition.y, 0.0);
#ifndef LAYERS_USED   /* the ground already lights its own seabed */
  if (uDeep.w > 0.0 && deep > 0.02) {
    vec3 n = cross(dFdx(p), dFdy(p)); float facing = clamp(abs(n.y) / max(length(n), 1e-9) * 1.4 - 0.15, 0.0, 1.0);
    float k = uDeep.w * facing * smoothstep(0.0, 0.7, deep) * exp(-deep * 0.10) * (1.0 - smoothstep(14.0, 34.0, dist));
    if (k > 0.01) { vec2 q = (p.xz - uDeepSun.xz / max(uDeepSun.y, 0.3) * p.y) * 0.62; c *= 1.0 + k * (min(causticNet(mod(q, 6.2831853) - 250.0, uDeep.z * 0.55), 2.6) * 1.5 - 0.42); }
  }
  c *= exp(-vec3(0.260, 0.066, 0.040) * deep);
#endif
  vec3 away = exp(-vec3(0.215, 0.066, 0.054) * dist);
  return c * away + deepScatter(d / max(dist, 1e-4), camDepth) * (1.0 - exp(-vec3(0.085, 0.075, 0.072) * dist));
}`;
// Installed before any material compiles. Shaders that never bind these uniforms see zeros, which means air.
const chunk = THREE.ShaderChunk;
chunk.fog_pars_fragment = chunk.fog_pars_fragment.replace(/#endif\s*$/, `${WATER_GLSL}\n#endif`);
chunk.fog_fragment = chunk.fog_fragment.replace("#ifdef USE_FOG", "#ifdef USE_FOG\n  if (uDeep.x > 0.5) gl_FragColor.rgb = throughWater(gl_FragColor.rgb, vHazePos); else");

const N = { low: { snow: 260, shafts: 7, motes: 90 }, medium: { snow: 520, shafts: 12, motes: 150 }, high: { snow: 900, shafts: 18, motes: 220 }, ultra: { snow: 1400, shafts: 24, motes: 320 } };

export function createUnderwater({ scene, camera, quality, ocean = null, sky = null, pipeline = null, caves = null, audio = null }) {
  const group = new THREE.Group(); group.name = "underwater"; scene.add(group);
  // One soft fill light for people and props below ground. It always exists, so
  // no material recompiles when somebody walks into a cave.
  const fill = new THREE.HemisphereLight(0xffffff, 0x222222, 0); fill.name = "cave-fill"; scene.add(fill);

  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({
    name: "deep-backdrop", side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: envUniforms(),
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = (projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0)).xyww; }",
    fragmentShader: `varying vec3 vDir; ${WATER_GLSL} void main() { gl_FragColor = vec4(deepScatter(normalize(vDir), max(uDeep.y - cameraPosition.y, 0.0)), 1.0); }`,
  }));
  backdrop.frustumCulled = false; backdrop.renderOrder = -4; backdrop.visible = false; group.add(backdrop);

  // ---- Sun shafts: cards hung from the surface, fixed in the world, fading in and out with the waves ----
  const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); quad.setIndex([0, 1, 2, 2, 1, 3]);
  const ids = new Float32Array(24); for (let i = 0; i < 24; i++) ids[i] = i;
  quad.setAttribute("aId", new THREE.InstancedBufferAttribute(ids, 1));
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const shaftUniforms = { ...envUniforms(), uShaft: { value: new THREE.Color() }, tNoise: ground.noise };
  const shafts = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    name: "deep-shafts", ...additive, side: THREE.DoubleSide, uniforms: shaftUniforms,
    vertexShader: `attribute float aId; varying vec2 vUv; varying float vFade, vSeed; uniform float uTime; uniform vec4 uDeep, uDeepSun;
      float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      void main() {
        // Each card lives in its own tile of a wrapped field, so it stays put while you swim past.
        vec2 span = vec2(26.0), home = vec2(h1(aId), h1(aId + 7.3)) * span, at = home + floor((cameraPosition.xz - home) / span + 0.5) * span; vec2 cell = floor((cameraPosition.xz - home) / span + 0.5);
        float seed = h1(aId + dot(cell, vec2(3.1, 7.7))), len = 9.0 + 9.0 * h1(aId + 2.0), wide = 0.35 + 1.25 * seed * seed; vec3 axis = normalize(-uDeepSun.xyz);
        vec3 top = vec3(at.x, uDeep.y, at.y) + vec3(sin(uTime * 0.23 + aId), 0.0, cos(uTime * 0.19 + aId * 2.0)) * 0.5, p = top + axis * position.y * len;
        vec3 side = normalize(cross(axis, p - cameraPosition)); p += side * position.x * wide * (0.6 + position.y * 0.9);
        float dist = distance(p, cameraPosition); vUv = position.xy; vSeed = seed;
        vFade = smoothstep(1.0, 4.0, dist) * (1.0 - smoothstep(9.0, 15.0, distance(top.xz, cameraPosition.xz))) * (0.35 + 0.65 * sin(uTime * (0.35 + seed * 0.4) + aId * 1.7) * sin(uTime * 0.21 + aId)) ;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying vec2 vUv; varying float vFade, vSeed; uniform vec3 uShaft; uniform sampler2D tNoise; uniform float uTime;
      void main() { float x = abs(vUv.x), rays = texture(tNoise, vec2(vUv.x * 0.10 + vSeed * 3.0 + uTime * 0.006, vSeed)).r;
        float a = (1.0 - x * x) * (1.0 - x) * smoothstep(0.25, 0.75, rays) * (1.0 - vUv.y) * (1.0 - vUv.y * 0.4) * smoothstep(0.0, 0.05, vUv.y); gl_FragColor = vec4(uShaft * a * max(vFade, 0.0), 1.0); }`,
  }));
  shafts.frustumCulled = false; shafts.renderOrder = 8; shafts.visible = false; group.add(shafts);

  // ---- Marine snow; the same drifting points are lamplit dust in the caves ----
  const snowGeo = new THREE.BufferGeometry(), seeds = new Float32Array(1400 * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(1400 * 3), 3)); snowGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const snowUniforms = { ...envUniforms(), uSnow: { value: new THREE.Color() }, uPixel: { value: 500 }, uAir: { value: 0 } };
  const snow = new THREE.Points(snowGeo, new THREE.ShaderMaterial({
    name: "deep-snow", ...additive, uniforms: snowUniforms,
    vertexShader: `attribute vec4 aSeed; varying float vA; uniform float uTime, uPixel, uAir; uniform vec4 uDeep;
      void main() {
        vec3 span = vec3(15.0, 11.0, 15.0), p = aSeed.xyz * span + vec3(sin(uTime * 0.17 + aSeed.w * 40.0) * 0.6, -uTime * (0.05 + 0.09 * aSeed.w) * (1.0 - 0.6 * uAir), cos(uTime * 0.13 + aSeed.w * 30.0) * 0.6);
        p = mod(p - cameraPosition + span * 0.5, span) - span * 0.5; float d = length(p); vec3 w = p + cameraPosition; vec4 mv = viewMatrix * vec4(w, 1.0);
        vA = smoothstep(0.25, 1.2, d) * (1.0 - smoothstep(4.5, 7.4, d)) * (0.35 + 0.65 * aSeed.w) * (uAir > 0.5 ? step(uDeep.y, w.y) * (0.5 + 0.5 * sin(uTime * 0.9 + aSeed.w * 90.0)) : step(w.y, uDeep.y));
        gl_PointSize = clamp(uPixel * mix(0.006 + 0.016 * aSeed.w * aSeed.w, 0.007, uAir) / max(-mv.z, 0.2), 1.0, 9.0); gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: "varying float vA; uniform vec3 uSnow; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uSnow * vA * smoothstep(1.0, 0.25, d), 1.0); }",
  }));
  snow.frustumCulled = false; snow.renderOrder = 9; snow.visible = false; group.add(snow);

  // ---- Bubbles and plankton sparks share one pool and one draw ----
  const MAX = 320, bx = new Float32Array(MAX * 3), bv = new Float32Array(MAX * 3), bLife = new Float32Array(MAX), bData = new Float32Array(MAX * 4), motes = new THREE.InstancedBufferGeometry();
  motes.index = quad.index; motes.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  const aAt = new THREE.InstancedBufferAttribute(bx, 3).setUsage(THREE.DynamicDrawUsage), aData = new THREE.InstancedBufferAttribute(bData, 4).setUsage(THREE.DynamicDrawUsage); motes.setAttribute("aAt", aAt); motes.setAttribute("aData", aData);
  const moteUniforms = { ...envUniforms(), uLit: { value: new THREE.Color(1, 1, 1) } };
  const pool = new THREE.Mesh(motes, new THREE.ShaderMaterial({
    name: "deep-bubbles", transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: moteUniforms,
    vertexShader: `attribute vec3 aAt; attribute vec4 aData; varying vec2 vUv; varying vec4 vData; varying float vDist; uniform float uTime;
      void main() { vUv = position.xy; vData = aData; vec4 mv = viewMatrix * vec4(aAt, 1.0); vDist = -mv.z; float wob = 1.0 + 0.16 * sin(uTime * 13.0 + aData.w * 40.0) * step(aData.y, 0.5); mv.xy += position.xy * aData.x * vec2(wob, 2.0 - wob); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec4 vData; varying float vDist; uniform vec3 uLit;
      void main() { float r = length(vUv); if (r > 1.0) discard; float clear = exp(-vDist * 0.07);
        if (vData.y > 0.5) { float g = exp(-r * r * 5.0) - 0.0067; gl_FragColor = vec4(mix(vec3(0.05, 0.55, 1.0), vec3(0.2, 1.0, 0.85), vData.w) * (g * 1.5 + smoothstep(0.22, 0.0, r) * 2.4) * vData.z * clear, 0.0); }
        else { float rim = smoothstep(0.62, 0.97, r) * smoothstep(1.0, 0.97, r), top = smoothstep(0.34, 0.0, distance(vUv, vec2(-0.30, 0.42))), low = smoothstep(0.5, 0.0, distance(vUv, vec2(0.25, -0.5))) * 0.35; float a = (0.06 + rim * 0.75 + top + low) * vData.z * clear; gl_FragColor = vec4(uLit * a, a * 0.35); } }`,
  }));
  pool.frustumCulled = false; pool.renderOrder = 10; pool.visible = false; group.add(pool);
  let cursor = 0, alive = 0, top = 0;
  function mote(kind, x, y, z, vx, vy, vz, size, life) {
    const limit = (N[quality.tier] || N.medium).motes, i = cursor; cursor = (cursor + 1) % limit; top = Math.max(top, i + 1);
    bx[i * 3] = x; bx[i * 3 + 1] = y; bx[i * 3 + 2] = z; bv[i * 3] = vx; bv[i * 3 + 1] = vy; bv[i * 3 + 2] = vz; bLife[i] = life; bData[i * 4] = size; bData[i * 4 + 1] = kind; bData[i * 4 + 2] = 1; bData[i * 4 + 3] = Math.random();
  }
  function drift(dt) {
    alive = 0; const t = U.uTime.value;
    for (let i = 0; i < top; i++) {
      if (bLife[i] <= 0) continue;
      const k = i * 3, glow = bData[i * 4 + 1] > 0.5; bLife[i] -= dt;
      if (glow) { const f = Math.exp(-2.2 * dt); bv[k] *= f; bv[k + 1] *= f; bv[k + 2] *= f; bData[i * 4 + 2] = clamp(bLife[i] * 1.4, 0, 1); }
      else { const rise = 0.35 + bData[i * 4] * 7; bv[k + 1] += (rise - bv[k + 1]) * Math.min(1, dt * 4); bv[k] += (Math.sin(t * 5 + i) * 0.22 - bv[k]) * Math.min(1, dt * 3); bv[k + 2] += (Math.cos(t * 4.3 + i * 1.7) * 0.22 - bv[k + 2]) * Math.min(1, dt * 3); bData[i * 4] += dt * 0.0012; bData[i * 4 + 2] = Math.min(1, bLife[i] * 3); }
      bx[k] += bv[k] * dt; bx[k + 1] += bv[k + 1] * dt; bx[k + 2] += bv[k + 2] * dt;
      if (bx[k + 1] > SEA_Y + 0.6) bLife[i] = 0;
      if (bLife[i] <= 0) bData[i * 4] = 0; else alive++;
    }
    if (!alive && top) top = cursor = 0;
    motes.instanceCount = top; pool.visible = top > 0;
    if (top) { aAt.clearUpdateRanges(); aAt.addUpdateRange(0, top * 3); aAt.needsUpdate = true; aData.clearUpdateRanges(); aData.addUpdateRange(0, top * 4); aData.needsUpdate = true; }
  }

  const murk = scene.getObjectByName("murk"), tint = new THREE.Color(), lit = new THREE.Color(), was = new THREE.Vector3(NaN), sun = new THREE.Vector3(); let inCave = 0, spark = 0, heard = "", amount = 0, coloured = -1;
  const api = {
    medium: "air", depth: 0, fill,
    surfaceAt: (x, z) => (caves?.visibility().inside && z > -290 ? SEA_Y : ocean?.heightAt?.(x, z) ?? SEA_Y),
    bubbles(x, y, z, count = 4, size = 0.02, spread = 0.15) { for (let i = 0; i < count; i++) mote(0, x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread, z + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 0.5, 0.2, (Math.random() - 0.5) * 0.5, size * (0.35 + Math.random() ** 2), 7); },
    stir(x, y, z, strength = 1, vx = 0, vy = 0, vz = 0) { if (U.uNight.value > 0.3 || caves?.visibility().inside) for (let i = 0, n = 1 + strength * 2; i < n; i++) mote(1, x + (Math.random() - 0.5) * 0.7, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.7, vx * 0.3 + (Math.random() - 0.5) * 0.4, vy * 0.3 + (Math.random() - 0.5) * 0.4, vz * 0.3 + (Math.random() - 0.5) * 0.4, 0.025 + Math.random() * 0.045, 0.7 + Math.random() * 1.1); },
    update(dt) {
      const { x, y, z } = camera.position, hall = caves?.visibility(), inside = !!hall?.inside, level = api.surfaceAt(x, z), n = N[quality.tier] || N.medium;
      const under = y < level && y < SEA_Y + 3 && (inside || (ocean?.submerged ?? true)), t = U.uTime.value, day = 1 - U.uNight.value;
      const medium = under ? "water" : inside ? "cave" : "air"; api.medium = env.medium = medium; api.depth = under ? level - y : 0;
      inCave += ((inside ? 1 : 0) - inCave) * (1 - Math.exp(-dt * 2.5)); if (Math.abs(inCave - (inside ? 1 : 0)) < 0.01) inCave = inside ? 1 : 0;
      const deep = U.uDeep.value, sunC = U.uSunColor.value, skyC = U.uSkyColor.value, dir = U.uSunDir.value, high = clamp(dir.y * 1.6, 0, 1);
      deep.set(under ? 1 : 0, level, t, under ? clamp((sunC.r + sunC.g) * 0.5, 0, 1) * high * (1 - inCave) : 0);
      // Snell bends the sun towards the vertical.
      sun.set(dir.x / 1.33, 0, dir.z / 1.33); sun.y = Math.sqrt(Math.max(0.2, 1 - sun.x * sun.x - sun.z * sun.z)); U.uDeepSun.value.set(sun.x, sun.y, sun.z, high * (1 - inCave));
      caves?.lightAt?.(x, y, z, lit); if (!caves) lit.setRGB(0, 0, 0);
      if (under) {
        const e = 0.2 + 0.8 * high, g = U.uDeepGlow.value.setRGB(0.016 * (sunC.r * e + skyC.r) + 0.0004, 0.135 * (sunC.g * e * 0.5 + skyC.g) + 0.0022, 0.185 * (sunC.b * e * 0.55 + skyC.b) + 0.0048);
        if (inCave) g.lerp(tint.setRGB(lit.r * 0.02 + 0.0008, lit.g * 0.085 + 0.004, lit.b * 0.105 + 0.006), inCave);
        // Plain haze for shaders that only know the shared uniforms.
        U.uHaze.value.set(0.085, 0.0001, SEA_Y, 1); U.uHorizonColor.value.setRGB(g.r * 0.5 * Math.exp(-api.depth * 0.15), g.g * 0.5 * Math.exp(-api.depth * 0.04), g.b * 0.5 * Math.exp(-api.depth * 0.024)); U.uSunGlow.value.setRGB(0, 0, 0);
      } else if (inside) {
        const h = U.uHaze.value; h.set(lerp(h.x, 0.0065, inCave), 0.0002, SEA_Y, 1); U.uHorizonColor.value.lerp(tint.setRGB(lit.r * 0.075 + 0.002, lit.g * 0.08 + 0.003, lit.b * 0.09 + 0.005), inCave); U.uSunGlow.value.multiplyScalar(1 - inCave);
      }
      // People below ground are lit by what the bake says is there.
      const people = inCave > 0; fill.intensity = people ? Math.PI * inCave : 0;
      if (people) { fill.color.copy(lit).multiplyScalar(0.9); fill.groundColor.copy(lit).multiplyScalar(0.4); if (sky) { const open = hall?.outdoors ? 0.35 : 0; if (sky.sun) sky.sun.intensity *= lerp(1, open, inCave); if ("ambient" in sky) sky.ambient = lerp(1, open * 0.5, inCave); } env.exposure = lerp(env.exposure, 1.75, inCave); }
      else if (sky && coloured > 0 && "ambient" in sky) sky.ambient = 1;
      coloured = inCave;

      backdrop.visible = under; if (murk && under) murk.visible = false;
      shafts.visible = under && high > 0.05 && api.depth < 22 && !inside; quad.instanceCount = n.shafts;
      if (shafts.visible) shaftUniforms.uShaft.value.setRGB(0.10 * sunC.r, 0.30 * sunC.g, 0.30 * sunC.b).multiplyScalar(high * (1 - env.cloud * 0.6) * Math.exp(-api.depth * 0.07) * 0.75);
      snow.visible = under || (inside && !hall?.outdoors); snowGeo.setDrawRange(0, under ? n.snow : Math.round(n.snow * 0.4));
      if (snow.visible) { snowUniforms.uAir.value = under ? 0 : 1; snowUniforms.uPixel.value = (ocean?.pixels ?? globalThis.innerHeight ?? 700) * 0.9; if (under) snowUniforms.uSnow.value.copy(U.uDeepGlow.value).multiplyScalar(2.6).addScalar(0.004 + 0.05 * day * high * Math.exp(-api.depth * 0.08)); else snowUniforms.uSnow.value.copy(lit).multiplyScalar(0.30); }
      if (under) moteUniforms.uLit.value.setRGB(0.12, 0.42, 0.45).multiplyScalar(0.25 + 1.2 * day * high).add(tint.copy(lit).multiplyScalar(inCave)); else moteUniforms.uLit.value.copy(U.uHorizonColor.value);

      // Anything that moves through dark water leaves a trail of cold light.
      const p = U.uPlayer.value, moved = was.distanceTo(p) / Math.max(dt, 1e-3);
      if (moved < 30 && p.y < api.surfaceAt(p.x, p.z) - 0.3 && (spark += moved * dt * 6) > 1) { const c = Math.min(4, Math.floor(spark)); spark = 0; api.stir(p.x, p.y + 0.8, p.z, c * 0.5, (p.x - was.x) / dt, 0, (p.z - was.z) / dt); }
      was.copy(p); drift(dt);
      amount += ((under ? 1 : 0) - amount) * Math.min(1, dt * 14); if (Math.abs(amount - (under ? 1 : 0)) < 0.02) amount = under ? 1 : 0;
      if (pipeline?.setMedium) pipeline.setMedium(under ? amount : 0, under ? U.uDeepGlow.value : null, medium === "cave" ? "cave" : "water");
      if (medium !== heard) { heard = medium; audio?.setMedium?.(medium); }
    },
    state: () => ({ medium: env.medium, depth: api.depth, motes: alive, shafts: shafts.visible ? quad.instanceCount : 0, snow: snow.visible ? snowGeo.drawRange.count : 0 }),
    dispose() { scene.remove(group, fill); group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); U.uDeep.value.x = 0; env.medium = "air"; },
  };
  return api;
}
