// Open sea to the horizon, from above and below. The wave field lives in
// sea-field.js and is evaluated identically here in GLSL and on the CPU, so
// heightAt() is the surface you see. Depth and distance to the shore come from
// maps baked in a worker around the camera: shallows, breakers and foam need no
// depth pass.
import * as THREE from "three";
import { U, HAZE_GLSL, bindEnv, envUniforms } from "./env.js";
import { SEA_Y, clamp, lerp } from "./world-map.js";
import { ground, jobs } from "./terrain.js";
import { SHORE, shoreBuffers } from "./terrain.worker.js";
import { createRipples } from "./sea-ripples.js";
import { COUNT, SWELL, BODY, CHOP, SURF, waves, sea, FIELD_GLSL, CAUSTICS_GLSL, causticUniforms, step01, surf, surfClock, waveSize } from "./sea-field.js";
export { CAUSTICS_GLSL, causticUniforms };

const f = n => { const s = n.toFixed(6); return s.includes(".") ? s : `${s}.0`; };
const LEVEL = SEA_Y.toFixed(1), BOATS = 4;

const VERTEX_PARS = `
${FIELD_GLSL}
uniform vec4 uGrid;  // camera x, camera z, view bearing, near spacing scale
uniform float uFar; varying vec3 vRest; varying vec4 vSea; varying vec3 vSpot;
vec3 seaVertex() {
  float a = uGrid.w, r = a * (pow(uFar / a + 1.0, position.y) - 1.0), u = position.x;
  float bearing = uGrid.z + 3.14159265 * (0.35 * u + 0.65 * u * u * u);
  vec2 p = uGrid.xy + vec2(cos(bearing), sin(bearing)) * r, shore = shoreAt(p);
  float gap = max((r + a) * log(uFar / a + 1.0) * position.z, r * 3.14159265 * (0.35 + 1.95 * u * u) * position.z * 2.0);
  vec3 d = vec3(0.0);
  for (int i = 0; i < ${BODY}; i++) {
    vec4 w = WAVE[i]; float size = smoothstep(1.8, 3.6, WAVE2[i].x / gap) * waveSize(i, shore.x);
    if (size <= 0.0) continue;
    float q = dot(w.xy, p) - w.z * uTime + WAVE2[i].y, side = ${f(CHOP)} * size * cos(q) / length(w.xy);
    d += vec3(w.x * side, sin(q) * size, w.y * side);
  }
  vec3 s = surf(shore.y, p);
  vRest = vec3(p, gap); vSea = vec4(shore, d.y + s.x, s.z);
  vSpot = vec3(p.x + d.x, ${LEVEL} + d.y + s.x, p.y + d.z);
  return vSpot;
}`;
const FRAGMENT_PARS = `
#ifndef USE_FOG
uniform vec3 uSunDir, uHorizonColor;
#endif
${FIELD_GLSL}
${CAUSTICS_GLSL}
uniform sampler2D tNoise, tRipple, tFoam; uniform float uFar, uReach; uniform vec2 uDrift;
uniform vec4 uWind, uRing[6], uRipple, uFoam, uBoat[${BOATS}]; uniform vec2 uHull[${BOATS}]; uniform vec3 uSunColor, uSkyColor;
varying vec3 vRest; varying vec4 vSea; varying vec3 vSpot;
vec3 sN, sBody; float sRough, sFoam, sAlpha, sOver;
vec3 airAbove(vec3 dir) {
  dir.y = max(dir.y, 0.02);
#if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
  return textureCubeUV(envMap, envMapRotation * normalize(dir), 0.08).rgb * envMapIntensity;
#else
  return mix(uHorizonColor, uSkyColor, pow(dir.y, 0.45));
#endif
}
void shadeSea() {
  vec2 p = vRest.xy; vec3 toEye = cameraPosition - vSpot; float dist = length(toEye); vec3 V = toEye / dist;
  vec2 shore = shoreAt(p); float px = max(length(dFdx(p)), length(dFdy(p)));
  // Bend short waves and ripple tiles along slow noise so no grid ever lines up.
  vec4 bent = textureLod(tNoise, p * 0.0113, 3.6); vec2 q = p + (bent.rg - 0.5) * 5.0 + (textureLod(tNoise, p * 0.0031, 4.0).ga - 0.5) * 17.0;
  vec2 slope = vec2(0.0); float pinch = 0.0, lost = 0.0;
  for (int i = 0; i < WAVES; i++) {
    vec4 w = WAVE[i]; float k = length(w.xy), keep = smoothstep(1.6, 4.5, WAVE2[i].x / px), a = waveSize(i, shore.x);
    if (i >= ${BODY}) a *= 0.35 + 1.3 * (i % 2 == 0 ? bent.b : bent.r);
    float at = dot(w.xy, i < ${BODY} ? p : q) - w.z * uTime + WAVE2[i].y;
    slope += w.xy * cos(at) * a * keep; pinch += k * a * sin(at) * keep; lost += k * k * a * a * 0.5 * (1.0 - keep);
  }
  slope /= max(1.0 - pinch * ${f(CHOP)}, 0.35);

  // Cat's-paws: gusts darken the water as they race over it, and slicks lie between them.
  float broad = texture(tNoise, (p - uDrift * 0.35) * 0.0019).r, paw = texture(tNoise, (p - uDrift).yx * 0.0083).g * 0.62 + texture(tNoise, (p - uDrift * 0.8) * 0.031).b * 0.38;
  float gust = broad * 0.45 + paw * 0.55, press = mix(0.32, 1.55, smoothstep(0.36, 0.64, gust)) * (0.5 + 1.0 * uWind.z);
  float calm = mix(0.35, 1.0, smoothstep(0.0, 1.6, -shore.x));
  mat2 r1 = mat2(0.83, 0.557, -0.557, 0.83), r2 = mat2(0.42, -0.907, 0.907, 0.42);
  vec2 t1 = texture(tSea, q / 9.7 - uTime * vec2(0.051, 0.083)).rg * 2.0 - 1.0;
  vec2 t2 = (texture(tSea, r1 * q / 23.0 + uTime * vec2(0.031, -0.026)).rg * 2.0 - 1.0) * r1;
  vec2 t3 = (texture(tSea, r2 * q / 3.7 + uTime * vec2(-0.11, 0.13)).rg * 2.0 - 1.0) * r2;
  float f1 = 1.0 - smoothstep(0.05, 0.6, px), f2 = 1.0 - smoothstep(0.12, 1.5, px), f3 = 1.0 - smoothstep(0.015, 0.16, px);
  float ripple = 0.42 * press * calm;
  slope += (t1 * 0.75 * f1 + t2 * 0.62 * f2 + t3 * 0.55 * f3) * ripple;
  lost += ripple * ripple * 0.077 * (0.56 * (1.0 - f1) + 0.38 * (1.0 - f2) + 0.30 * (1.0 - f3));
  // Broad wind-sea far beyond the resolved waves.
  slope += (texture(tSea, r1 * q / 240.0 + uTime * 0.004).rg * 2.0 - 1.0) * 0.10 * smoothstep(0.6, 2.5, px) * (1.0 - smoothstep(2.0, 14.0, px)) * press;

  vec3 brk = vec3(0.0); float off = shore.y;
  if (off < ${f(SURF.reach)} && px < 4.0) {
    brk = surf(off, p);
    vec2 g = vec2(shoreAt(p + vec2(1.6, 0.0)).y - shoreAt(p - vec2(1.6, 0.0)).y, shoreAt(p + vec2(0.0, 1.6)).y - shoreAt(p - vec2(0.0, 1.6)).y) / 3.2;
    slope += clamp((surf(off + 0.45, p).x - surf(off - 0.45, p).x) / 0.9, -1.1, 1.1) * g * (1.0 - smoothstep(1.0, 4.0, px));
  }

  // ---- Things that touch the water ----
  float churn = 0.0, fresh = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 r = uRing[i]; float age = uTime - r.z; vec2 d = p - r.xy; float l = length(d);
    if (r.w <= 0.0 || age < 0.0 || age > 7.0 || l > r.w * 1.5 + 5.0 * age + 3.0) continue;
    float front = l - r.w * 0.4 - 2.6 * age, fade = exp(-age * 0.55) * min(r.w * 0.4, 1.2);
    slope += d / max(l, 0.05) * cos(front * 3.4) * exp(-front * front * 0.22) * 0.55 * fade;
    churn += (exp(-pow(l / (r.w * (0.6 + 0.35 * age)), 2.0) * 1.6) * 1.3 + exp(-front * front * 3.0) * 0.5) * exp(-age * 0.6);
  }
  if (uRipple.w > 0.0) {
    vec2 u = (p - uRipple.xy) * uRipple.z + 0.5; vec2 e = vec2(1.0 / RIPPLE_SIZE, 0.0);
    if (u.x > 0.0 && u.y > 0.0 && u.x < 1.0 && u.y < 1.0) {
      vec2 d = vec2(texture(tRipple, u + e).r - texture(tRipple, u - e).r, texture(tRipple, u + e.yx).r - texture(tRipple, u - e.yx).r) * uRipple.z * RIPPLE_SIZE * 0.5;
      slope += clamp(d, -1.2, 1.2);
    }
  }
  if (uFoam.w > 0.0) {
    vec2 u = (p - uFoam.xy) * uFoam.z + 0.5, b = min(u, 1.0 - u);
    vec2 trail = texture(tFoam, u).rg * smoothstep(0.0, 0.06, min(b.x, b.y)); churn += trail.r * 1.25; fresh = trail.g;
  }
  for (int i = 0; i < ${BOATS}; i++) {
    vec4 b = uBoat[i]; vec2 hull = uHull[i];
    if (hull.x < 0.4) continue;
    vec2 rel = p - b.xy, side = vec2(-b.w, b.z); float behind = -dot(rel, b.zw), across = dot(rel, side);
    if (behind < -3.0 || behind > 34.0) continue;
    // Bow waves fan out in the usual narrow V behind the hull.
    float arm = abs(across) - hull.y * 0.5 - max(behind, 0.0) * 0.34, wide = 0.7 + max(behind, 0.0) * 0.07, power = min(hull.x / 9.0, 1.0) * exp(-max(behind, 0.0) * 0.07) * smoothstep(-3.0, 0.0, behind);
    slope += (side * sign(across) * 0.85 - b.zw * 0.5) * cos(arm * 2.7 / wide) * exp(-arm * arm / (wide * wide)) * 0.55 * power;
    churn += exp(-arm * arm / (wide * wide * 0.25)) * power * 0.55 * exp(-max(behind, 0.0) * 0.12);
  }

  float sigma = sqrt(lost), L = max(uSunDir.y, 0.0);
  vec3 light = uSunColor * (0.15 + 0.85 * L) + uSkyColor * 1.3; float foamA = texture(tSea, p * 0.105 + slope * 0.10 - uDrift * 0.012).b, foamB = texture(tSea, r2 * p * 0.31 + slope * 0.35 + uDrift * 0.02).b, lace = foamA * 0.6 + foamB * 0.5;
  float cap = smoothstep(0.17 - 0.10 * uWind.z, 0.36 - 0.14 * uWind.z, pinch * ${f(CHOP)} + (gust - 0.5) * 0.18) * smoothstep(0.3, 0.75, uWind.z + (gust - 0.5) * 0.5);

  if (!gl_FrontFacing) {
    // ---- From below: Snell's window ----
    float blur = smoothstep(0.02, 0.35, px); vec3 up = normalize(vec3(-slope.x, 1.6 + 2.2 * blur, -slope.y)), I = -V; sOver = 0.0;
    float c = clamp(dot(I, up), 0.0, 1.0), k = 1.0 - 1.7689 * (1.0 - c * c), open_ = smoothstep(-0.02 - 0.10 * blur, 0.16 + 0.10 * blur, k);
    vec3 deep = vec3(0.012, 0.085, 0.098) * light * 1.35; vec3 colour = deep;
    // Outside the window the surface is a mirror of the water beneath it.
    vec3 back = reflect(I, -up); colour = mix(deep * 1.25, deep * 0.45, clamp(-back.y * 1.4, 0.0, 1.0)) + vec3(0.36, 0.30, 0.215) * light * 0.2 * exp(shore.x * 0.24) * vec3(0.3, 0.85, 0.9);
    if (open_ > 0.0) {
      float s = sqrt(max(k, 0.0)); vec3 T = normalize(I * 1.33 + up * (s - 1.33 * c));
      float rs = (1.33 * c - s) / (1.33 * c + s), rp = (c - 1.33 * s) / (c + 1.33 * s), F = clamp(0.5 * (rs * rs + rp * rp), 0.0, 1.0);
      float disc = max(dot(T, uSunDir), 0.0);
      vec3 sky = airAbove(T) + uSunColor * (min(pow(disc, 900.0) * 60.0, 26.0) + pow(disc, 40.0) * 0.55);
      colour = mix(colour, sky * vec3(0.80, 0.96, 0.98), open_ * (1.0 - F));
    }
    vec2 cq = p * 0.21 + slope * 0.25; float web = min(texture(tSea, cq + uTime * 0.035).a, texture(tSea, r1 * cq * 1.3 - uTime * 0.03).a);
    colour += (uSunColor * 0.55 * L + uSkyColor * 0.12) * web * vec3(0.50, 0.95, 0.95) * f1 * (0.35 + 0.65 * open_);
    float froth = clamp(churn + brk.y + cap * 0.4, 0.0, 1.0) * smoothstep(0.25, 0.7, lace + churn * 0.4);
    sAlpha = smoothstep(0.0, 0.05, vSpot.y - (${LEVEL}) - shore.x); sBody = mix(colour, light * vec3(0.16, 0.30, 0.30), froth) * sAlpha; sFoam = 0.0; sRough = 1.0; sN = -up; sOver = 0.0;
    return;
  }
  sOver = 1.0;
  sN = normalize(vec3(-slope.x, 1.0, -slope.y));
  // Seen edge-on, only the facets leaning towards the eye are visible.
  sN = normalize(sN + vec3(V.x, 0.0, V.z) * sigma * 0.9 * (1.0 - V.y));
  float facing = dot(sN, V); if (facing < 0.02) sN = normalize(sN + V * (0.02 - facing));
  sRough = clamp(sqrt(sqrt(2.0 * lost + 0.0006)), 0.09, 0.62);

  // ---- What the water itself sends back ----
  float column = max(vSpot.y - (${LEVEL}) - shore.x, 0.0) + 40.0 * smoothstep(uReach * 0.86, uReach * 0.96, dist);
  float path = column * (1.0 + 0.8 / max(V.y, 0.28));
  vec3 through = exp(-vec3(0.36, 0.062, 0.050) * path);
  float rich = smoothstep(0.0, 26.0, column);
  vec3 body = mix(vec3(0.022, 0.084, 0.090), vec3(0.0040, 0.025, 0.043), rich) * light * mix(1.0, 0.82 + 0.36 * gust, rich);
  vec3 bed = vec3(0.36, 0.30, 0.215) * light * 0.52;
  // The real bed shows only as far as an unrefracted ray would reach it; sand colour stands in for the rest.
  float ray = column / max(V.y, 0.03), veil = min(mix(exp(-0.36 * ray), exp(-0.062 * ray), 0.42), mix(through.r, through.g, 0.42));
  vec3 lit = body * (1.0 - through) + bed * max(through - veil, vec3(-0.2)) * step(0.02, column);
  // Sun through the back of a crest.
  float crest = smoothstep(0.05, 0.75, vSea.z + brk.z * 0.45), back = pow(clamp(dot(-V, normalize(uSunDir + vec3(0.0, -0.25, 0.0))), 0.0, 1.0), 3.0);
  lit += uSunColor * vec3(0.012, 0.15, 0.125) * crest * (0.16 + 1.5 * back) * (1.0 - V.y * 0.7) * smoothstep(1.4, 0.2, px);

  // ---- Foam ----
  float edge = smoothstep(0.30, 0.015, column) * smoothstep(-9.0, -0.5, off + 6.0);
  float trail = smoothstep(24.0, 3.0, off) * 0.40 * (0.55 + 0.45 * sin(off * 0.55 + wobble(p) * 5.0 + uTime * 0.25));
  float cover = clamp(brk.y * 1.15 + edge * 0.75 + max(trail, 0.0) * (1.0 - smoothstep(2.0, 6.0, px)) + cap * 0.75 + churn, 0.0, 1.3);
  float grain = mix(lace, 0.42, smoothstep(0.10, 0.9, px));
  sFoam = clamp(smoothstep(1.02 - cover, 1.32 - cover * 0.85, grain) * smoothstep(0.02, 0.12, cover), 0.0, 1.0) * smoothstep(0.0, 0.03, column);
  // Far breakers read as a thin pale line rather than a texture.
  if (px >= 1.5 && off < 30.0) sFoam = max(sFoam, 0.38 * smoothstep(14.0, 2.0, off) * smoothstep(1.5, 4.0, px) * smoothstep(-6.0, 0.0, off));
  // Aerated water under fresh foam glows pale green.
  lit += light * vec3(0.05, 0.13, 0.125) * clamp(brk.y + churn * 0.6 + fresh + cap * 0.3, 0.0, 1.0) * (1.0 - sFoam) * 0.8;

  float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(sN, V), 0.0, 1.0), 5.0) / (1.0 + 9.0 * sigma);
  sBody = lit * (1.0 - F) * (1.0 - sFoam);
  sAlpha = 1.0 - veil * (1.0 - F) * (1.0 - sFoam);
  sRough = mix(sRough, 0.95, sFoam);
  sN = normalize(mix(sN, normalize(vec3(-slope.x - (lace - 0.4) * 0.5, 1.4, -slope.y + (foamB - 0.4) * 0.5)), sFoam * 0.8));
  float soft = smoothstep(0.0, 0.035, column);
  sBody *= soft; sAlpha *= soft; sFoam *= soft;
}`;

function seaMaterial(uniforms) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0, transparent: true, premultipliedAlpha: true, side: THREE.DoubleSide, forceSinglePass: true });
  material.name = "sea";
  material.onBeforeCompile = shader => {
    bindEnv(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <beginnormal_vertex>", "vec3 seaPoint = seaVertex(); vec3 objectNormal = vec3(0.0, 1.0, 0.0);")
      .replace("#include <begin_vertex>", "vec3 transformed = seaPoint;");
    // A tilted facet must never mirror the ground half of the environment.
    const env = THREE.ShaderChunk.envmap_physical_pars_fragment.replace("reflectVec = inverseTransformDirection( reflectVec, viewMatrix );", "$& reflectVec.y = abs( reflectVec.y ) + 0.01; reflectVec = normalize( reflectVec );");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <envmap_physical_pars_fragment>", env)
      .replace("#include <fog_pars_fragment>", `#include <fog_pars_fragment>\n${FRAGMENT_PARS}`)
      .replace("#include <map_fragment>", "shadeSea(); diffuseColor = vec4(vec3(0.74, 0.76, 0.75) * sFoam, 1.0);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = sRough;")
      .replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 normal = normalize((viewMatrix * vec4(sN, 0.0)).xyz); vec3 nonPerturbedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.02 * (1.0 - sFoam)) * sOver; material.specularF90 = (1.0 - sFoam) * sOver;")
      .replace("#include <opaque_fragment>", `
        float gloss = smoothstep(0.0, 0.05, sAlpha + sFoam);
        gl_FragColor = vec4(outgoingLight * gloss * sOver + sBody, max(sAlpha, sFoam));`)
      .replace("#include <fog_fragment>", `
        #ifdef USE_FOG
          vec3 away = vHazePos - cameraPosition; float reach = length(away);
          float mist = max(hazeAmount(cameraPosition, vHazePos, uHaze), smoothstep(uFar * 0.35, uFar * 0.92, reach));
          gl_FragColor = mix(gl_FragColor, vec4(hazeColor(away / reach, uSunDir, uHorizonColor, uSunGlow), 1.0) * smoothstep(0.0, 0.05, gl_FragColor.a), mist);
        #endif`)
      .replace("#include <premultiplied_alpha_fragment>", "");
  };
  return material;
}

function polarGrid(sectors, rings) {
  const at = new Float32Array((sectors + 1) * (rings + 1) * 3), index = [], w = sectors + 1;
  for (let j = 0, o = 0; j <= rings; j++) for (let i = 0; i <= sectors; i++) { at[o++] = i / sectors * 2 - 1; at[o++] = j / rings; at[o++] = 1 / Math.min(rings, sectors); }
  for (let j = 0; j < rings; j++) for (let i = 0; i < sectors; i++) { const a = j * w + i; index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(at, 3));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

/** Water climbing the lens while the camera straddles the surface, with a bright meniscus. */
function waterline() {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { ...envUniforms(), uLens: { value: new THREE.Vector3() }, uLevel: { value: new THREE.Vector4() }, uBelow: sea.uBelow },
    vertexShader: `uniform vec3 uLens; varying vec3 vNear;
      void main() { vNear = (inverse(viewMatrix) * vec4(position.x * uLens.x * uLens.z, position.y * uLens.y * uLens.z, -uLens.z, 0.0)).xyz; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `uniform vec4 uLevel; uniform float uBelow; uniform vec3 uSunColor, uSkyColor, uSunDir; varying vec3 vNear;
      void main() {
        float d = uLevel.x + dot(uLevel.yz, vNear.xz) - vNear.y, line = uLevel.w;       // metres of water over this point of the lens
        float wet = smoothstep(-line * 0.1, line * 0.3, d) * (1.0 - uBelow), rim = exp(-pow((d - line * 0.5) / line, 2.0) * 2.0);
        vec3 light = uSunColor * (0.15 + 0.85 * max(uSunDir.y, 0.0)) + uSkyColor * 1.3, c = vec3(0.026, 0.185, 0.200) * light * (1.25 - clamp(d * 3.0, 0.0, 0.6));
        float a = max(wet * 0.84, rim * 0.6); if (a < 0.004) discard;
        gl_FragColor = vec4(mix(c, light * vec3(0.42, 0.55, 0.56), rim * 0.8), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 900; mesh.visible = false;
  return mesh;
}

export function createOcean({ scene, renderer, quality }) {
  const STEPS = [1.5, 6, 24];
  const shoreData = new Uint16Array(SHORE * SHORE * 2 * 3), tShore = new THREE.DataArrayTexture(shoreData, SHORE, SHORE, 3);
  tShore.format = THREE.RGFormat; tShore.type = THREE.HalfFloatType; tShore.minFilter = tShore.magFilter = THREE.LinearFilter; tShore.needsUpdate = true;
  const maps = STEPS.map(step => ({ step, x: 0, z: 0, valid: false, busy: false, live: shoreBuffers(), spare: shoreBuffers() }));
  const ripples = createRipples(renderer), vectors = (n, make) => ({ value: Array.from({ length: n }, make) });
  const uniforms = {
    ...sea, ...causticUniforms(ground), ...ripples.uniforms, tNoise: ground.noise, uReach: ground.reach,
    tShore: { value: tShore }, uShore: vectors(3, () => new THREE.Vector4()), uGrid: { value: new THREE.Vector4(0, 0, 0, 6) }, uFar: { value: 9000 },
    uRing: vectors(6, () => new THREE.Vector4(0, 0, -99, 0)), uBoat: vectors(BOATS, () => new THREE.Vector4()), uHull: vectors(BOATS, () => new THREE.Vector2()),
  };
  const material = seaMaterial(uniforms), mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = "sea"; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.renderOrder = -10; mesh.visible = false;
  const lens = waterline();
  // Open water behind everything a diver can see, in whatever haze is current.
  const murk = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthWrite: false, uniforms: envUniforms(),
    vertexShader: "varying vec3 vRay; void main() { vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0); vRay = (inverse(viewMatrix) * vec4(v.xyz / v.w, 0.0)).xyz; gl_Position = vec4(position.xy, 0.99999, 1.0); }",
    fragmentShader: `varying vec3 vRay; uniform vec3 uSunDir, uHorizonColor, uSunGlow; ${HAZE_GLSL} void main() { gl_FragColor = vec4(hazeColor(normalize(vRay), uSunDir, uHorizonColor, uSunGlow), 1.0); }`,
  }));
  murk.name = "murk"; murk.frustumCulled = false; murk.visible = false; murk.renderOrder = 50;
  scene.add(mesh, lens, murk);

  function configure() {
    const n = quality.settings.water.segments, cells = n < 100 ? 128 : n < 160 ? 192 : 256;
    mesh.geometry.dispose();
    mesh.geometry = polarGrid(n, Math.round(n * 1.2));
    ripples.resize(cells, 26, cells, cells * 0.8);
    material.defines = { ...material.defines, WAVES: n < 100 ? 10 : COUNT, RIPPLE_SIZE: `${cells}.0` };
    material.customProgramCacheKey = () => `sea-${n}`;
    material.needsUpdate = true;
  }
  const unlisten = quality.onChange(configure);
  configure();
  ground.load(quality).then(() => { mesh.visible = true; });

  // ---- Shore maps ----
  function recentre(i, x, z) {
    const m = maps[i], span = SHORE * m.step;
    if (m.busy || (m.valid && Math.max(Math.abs(m.x + span / 2 - x), Math.abs(m.z + span / 2 - z)) < span * 0.1)) return;
    m.busy = true;
    // Snap to whole samples so the shore never shivers when the map moves.
    const ox = Math.round((x - span / 2) / m.step) * m.step, oz = Math.round((z - span / 2) / m.step) * m.step;
    jobs.run({ type: "shore", x: ox, z: oz, step: m.step, out: m.spare }).then(out => {
      m.spare = m.live; m.live = out; m.x = ox; m.z = oz; m.valid = true; m.busy = false;
      shoreData.set(out.packed, i * out.packed.length);
      tShore.addLayerUpdate(i); tShore.needsUpdate = true;
      uniforms.uShore.value[i].set(ox, oz, 1 / span, 1);
    }, () => { m.busy = false; m.spare = shoreBuffers(); });
  }
  const shoreHit = { seabed: 0, off: 0 };
  function sample(m, x, z, weight) {
    const u = (x - m.x) / m.step - 0.5, v = (z - m.z) / m.step - 0.5, i = clamp(Math.floor(u), 0, SHORE - 2), j = clamp(Math.floor(v), 0, SHORE - 2), fx = u - i, fz = v - j, o = j * SHORE + i;
    const h = m.live.heights, d = m.live.dist;
    shoreHit.seabed = lerp(shoreHit.seabed, lerp(lerp(h[o], h[o + 1], fx), lerp(h[o + SHORE], h[o + SHORE + 1], fx), fz), weight);
    shoreHit.off = lerp(shoreHit.off, lerp(lerp(d[o], d[o + 1], fx), lerp(d[o + SHORE], d[o + SHORE + 1], fx), fz), weight);
  }
  function shoreAt(x, z) {
    shoreHit.seabed = -34; shoreHit.off = 300;
    for (let i = 2; i >= 0; i--) {
      const m = maps[i], span = SHORE * m.step;
      if (!m.valid) continue;
      const w = 1 - step01(0.8, 0.96, Math.max(Math.abs((x - m.x) / span * 2 - 1), Math.abs((z - m.z) / span * 2 - 1)));
      if (w > 0) sample(m, x, z, w);
    }
    return shoreHit;
  }

  // ---- The surface on the CPU ----
  const size = new Float32Array(BODY);
  function heightAt(x, z) {
    const s = shoreAt(x, z), off = s.off, t = U.uTime.value;
    for (let i = 0; i < BODY; i++) size[i] = waveSize(i, s.seabed);
    // The field moves points sideways, so walk back to the one that lands here.
    let px = x, pz = z, y = 0;
    for (let pass = 0; pass < 4; pass++) {
      let dx = 0, dz = 0; y = 0;
      for (let i = 0; i < BODY; i++) {
        if (!size[i]) continue;
        const w = waves[i], q = w.x * px + w.z * pz - w.w * t + w.p, c = Math.cos(q) * CHOP * size[i] / w.k;
        dx += w.x * c; dz += w.z * c; y += Math.sin(q) * size[i];
      }
      px = x - dx; pz = z - dz;
    }
    return SEA_Y + y + surf(off, px, pz, t);
  }
  const flow = { x: 0, z: 0 };
  /** Water velocity in m/s near the surface: orbital sway, shoreward surge under a breaker, then backwash. Reused object. */
  function flowAt(x, z) {
    const t = U.uTime.value;
    let e = shoreAt(x + 2, z).off, w = shoreAt(x - 2, z).off, n = shoreAt(x, z - 2).off, s = shoreAt(x, z + 2).off;
    const gx = (e - w) / 4, gz = (s - n) / 4, here = shoreAt(x, z), off = here.off, seabed = here.seabed;
    flow.x = U.uWind.value.x * U.uWind.value.z * 0.12; flow.z = U.uWind.value.y * U.uWind.value.z * 0.12;
    for (let i = 0; i < SWELL; i++) {
      const v = waves[i], a = waveSize(i, seabed) * v.w * Math.sin(v.x * x + v.z * z - v.w * t + v.p) / v.k;
      flow.x += v.x * a; flow.z += v.z * a;
    }
    if (off < 40 && off > -8) {
      const phase = Math.max(off, 0) / SURF.span + surfClock(x, z, t), u = phase - Math.floor(phase), near = step01(40, 8, off) * sea.uSea.value.z;
      // Shoreward is down the distance field, so positive push is minus its gradient.
      const push = (2.5 * Math.max(Math.exp(-u * 5), step01(0.9, 1, u)) - 0.75 * step01(0.18, 0.5, u) * step01(1, 0.8, u)) * near;
      flow.x -= gx * push; flow.z -= gz * push;
    }
    return flow;
  }

  // ---- Interaction ----
  let ring = 0;
  const hulls = Array.from({ length: BOATS + 4 }, () => ({ id: null, x: 0, z: 0, yaw: 0, speed: 0, width: 0, seen: -9 }));
  function wake(id, x, z, yaw, speed, width = 1.6) {
    const t = U.uTime.value;
    let h = hulls.find(v => v.id === id);
    if (!h) {
      h = hulls.reduce((a, b) => (b.seen < a.seen ? b : a));
      h.id = id; h.x = x; h.z = z;
    } else if (t - h.seen > 0.6) { h.x = x; h.z = z; }
    h.yaw = yaw; h.speed = speed; h.width = width; h.seen = t;
    const moved = Math.hypot(x - h.x, z - h.z);
    if (moved > 0.35 + speed * 0.05) {
      const strength = clamp((speed - 0.4) / 5, 0, 1) * 0.85;
      if (moved < 30 && strength > 0.05 && !ripples.line(h.x, h.z, x, z, width * 0.55, strength)) return;
      h.x = x; h.z = z;
    }
  }
  function placeHulls(t, x, z) {
    // The nearest few hulls get a bow wave; the rest keep their foam.
    for (let i = 0; i < BOATS; i++) uniforms.uHull.value[i].x = 0;
    let n = 0;
    for (const h of hulls) {
      const age = t - h.seen;
      if (n >= BOATS || age > 0.5 || age < 0 || Math.hypot(h.x - x, h.z - z) > 260) continue;
      uniforms.uBoat.value[n].set(h.x, h.z, Math.sin(h.yaw), Math.cos(h.yaw)); uniforms.uHull.value[n++].set(Math.abs(h.speed) * (1 - age * 2), h.width);
    }
  }

  const looking = new THREE.Vector3();
  let settled = false;
  return {
    mesh, materials: [material],
    /** Run after sky.update() (and after underwater.js, if it moves the camera). */
    update(dt, camera) {
      const { x, y, z } = camera.position, wind = U.uWind.value, s = sea.uSea.value, t = U.uTime.value;
      // Chop answers the wind in seconds; swell builds and dies over a minute.
      s.x += (0.55 + 0.9 * wind.z + 1.3 * wind.z * wind.z - s.x) * (settled ? Math.min(1, dt / 35) : 1);
      s.y += (0.35 + 1.35 * wind.z - s.y) * (settled ? Math.min(1, dt / 7) : 1);
      settled = true;
      const sun = U.uSunColor.value, air = U.uSkyColor.value, direct = sun.g * Math.max(U.uSunDir.value.y, 0);
      sea.uGleam.value = clamp(direct / (direct + air.g * 1.2 + 1e-4) * 1.5 - 0.25, 0, 1);
      s.z = 0.6 * s.x + 0.4 * s.y;
      const carry = (1.2 + 7 * wind.z) * dt;
      sea.uDrift.value.x += wind.x * carry; sea.uDrift.value.y += wind.y * carry;
      camera.getWorldDirection(looking);
      uniforms.uFar.value = Math.min(camera.far * 0.97, 14000);
      uniforms.uGrid.value.set(x, z, Math.atan2(looking.z, looking.x), clamp(Math.abs(y - SEA_Y) * 0.9, 4, 260));
      for (let i = 0; i < 3; i++) recentre(i, x, z);
      if (!jobs.threaded) jobs.slice(2);
      placeHulls(t, x, z);
      const p = U.uPlayer.value, close = Math.hypot(p.x - x, p.z - z) < 40;
      ripples.update(dt, close ? p.x : x, close ? p.z : z);
      const near = camera.near * 1.02, tan = Math.tan(camera.fov * Math.PI / 360);
      lens.visible = murk.visible = false; sea.uBelow.value = 0;
      if (maps[0].valid && y < SEA_Y + 4 && y > SEA_Y - 40) {
        const level = heightAt(x, z);
        if (shoreHit.off > -3 && shoreHit.seabed + SEA_Y < y) {
          sea.uBelow.value = y < level ? 1 : 0;
          murk.visible = y < level;
          if (Math.abs(y - level) < near * (tan + 0.4) + 0.03) {
            const v = lens.material.uniforms;
            v.uLens.value.set(tan * camera.aspect, tan, near);
            v.uLevel.value.set(level - y, heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5), near * 0.028);
            lens.visible = mesh.visible;
          }
        }
      }
    },
    heightAt, flowAt, wake,
    /** Small touches: a foot, a stroke, a bullet. `strength` about 0.02 (finger) to 0.3 (body), in metres. */
    ripple(x, z, strength = 0.08, radius = 0.35 + strength) { ripples.drop(x, z, strength, radius); },
    /** Expanding rings and foam where something hits the water. `size` is the crater radius in metres. */
    splash(x, z, s = 1) { uniforms.uRing.value[ring++ % 6].set(x, z, U.uTime.value, s); ripples.drop(x, z, Math.min(0.35, s * 0.18), s * 0.6); },
    /** {seabed: metres relative to still water, off: metres offshore}. Reused object. */
    shoreAt,
    /** Resolves once the shore maps around the camera are in. */
    async ready() { while (!maps.every(m => m.valid && !m.busy)) { if (!jobs.threaded) jobs.slice(12); await new Promise(r => setTimeout(r, 20)); } },
    get submerged() { return sea.uBelow.value > 0; },
    state: () => ({ triangles: mesh.geometry.index.count / 3, maps: maps.filter(m => m.valid).length, sea: sea.uSea.value.toArray(), below: sea.uBelow.value, ...ripples.state(), shoreMB: shoreData.byteLength / 1048576 }),
    dispose() { unlisten(); scene.remove(mesh, lens, murk); murk.geometry.dispose(); murk.material.dispose(); mesh.geometry.dispose(); material.dispose(); lens.geometry.dispose(); lens.material.dispose(); ripples.dispose(); tShore.dispose(); sea.uBelow.value = 0; },
  };
}
