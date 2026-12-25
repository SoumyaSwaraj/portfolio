// Rock, light and water of the caverns. All bounced light was traced offline
// and arrives per vertex in four channels (day, lamps, crystals, waking
// crystals), so the caves cost no real lights. A few nearby emitters add the
// wet glints and give the relief its direction.
import * as THREE from "three";
import { U, bindEnv, envUniforms } from "./env.js";
import { SEA_Y } from "./world-map.js";
import { ISLET, SHAFT } from "./caves-map.js";
import { ground, LAYER } from "./terrain.js";

export const GLINTS = { low: 2, medium: 3, high: 5, ultra: 6 };
export const caveUniforms = {
  uCaveDay: { value: new THREE.Color(0.5, 0.6, 0.7) },      // what the shaft and the mouths let in
  uCaveFlame: { value: new THREE.Color(1, 0.5, 0.18) },
  uCaveWake: { value: new THREE.Vector4(ISLET.x, ISLET.z, 0, 0) }, // centre, radius of the waking front, strength
  uBeam: { value: new THREE.Vector4(0, 0, 0, 3.4) },        // slope x, slope z, strength, radius
  uBeamColor: { value: new THREE.Color() },
  uGlint: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uGlintColor: { value: Array.from({ length: 6 }, () => new THREE.Color(0, 0, 0)) },
  uRipple: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) },
  uCaveRange: { value: new THREE.Vector4(6, 8, 5, 8) },
};

export const CAVE_LIGHT_GLSL = `
uniform vec3 uCaveDay, uCaveFlame, uBeamColor; uniform vec4 uCaveWake, uBeam, uCaveRange;
// Violet and rose in the grotto, sea green in the fungus hall.
vec3 glowTint(vec3 p) {
  float s = sin(p.x * 0.37 + p.z * 0.21) * 0.5 + 0.5;
  return p.x > 12.0 ? mix(vec3(0.10, 0.95, 0.72), vec3(0.08, 0.55, 1.0), s * 0.75) : mix(vec3(0.42, 0.34, 1.15), vec3(0.95, 0.30, 0.78), s * s * 0.85);
}
vec3 wakeTint(vec3 p) {
  float s = sin(p.x * 0.19 + p.y * 0.23 + 1.0) * 0.5 + 0.5, t = sin(p.z * 0.17 - p.y * 0.11) * 0.5 + 0.5;
  return mix(mix(vec3(0.16, 0.62, 1.1), vec3(0.62, 0.36, 1.15), s), vec3(0.16, 1.0, 0.72), t * t * 0.7);
}
float wakeAt(vec3 p) { float d = distance(p.xz, uCaveWake.xy); return uCaveWake.w * smoothstep(0.0, 7.0, uCaveWake.z - d) * (1.0 + 1.6 * exp(-pow((uCaveWake.z - d - 4.0) * 0.22, 2.0))); }
// Eyes adapt to the great cavern's thin daylight; near the mouths the day is simply bright.
vec3 dayTint(vec3 p) {
  float hall = smoothstep(-192.0, -204.0, p.z) * smoothstep(-268.0, -256.0, p.z); vec3 c = uCaveDay * mix(1.0, 8.0, hall);
  return p.z < -262.0 ? mix(c, c * vec3(0.12, 0.72, 0.85), smoothstep(-262.0, -290.0, p.z) * smoothstep(${SEA_Y.toFixed(1)} + 2.0, ${SEA_Y.toFixed(1)} - 1.0, p.y)) : c;
}
/** Bounced light at a surface. raw holds square roots, as baked. */
vec3 caveLight(vec4 raw, vec3 p) {
  vec4 e = raw * raw * uCaveRange;
  return e.x * dayTint(p) + e.y * uCaveFlame + e.z * (glowTint(p) * 0.30 + 0.035) + e.w * wakeTint(p) * wakeAt(p) + vec3(0.010, 0.013, 0.018);
}
float beamSpot(vec3 p) {
  float h = ${SHAFT.by.toFixed(1)} - p.y; vec2 c = vec2(${SHAFT.bx.toFixed(1)}, ${SHAFT.bz.toFixed(1)}) + uBeam.xy * h; float d = distance(p.xz, c) / uBeam.w;
  return uBeam.z * (1.0 - smoothstep(0.55, 1.12, d));
}`;

const SURFACE_GLSL = `
precision highp sampler2DArray;
uniform sampler2DArray tColour, tRelief; uniform sampler2D tNoise;
uniform vec4 uGlint[6]; uniform vec3 uGlintColor[6]; uniform vec3 uPlayer; uniform float uTime, uWet;
varying vec3 vSpot, vFace; varying vec4 vLight; varying float vWake, vMoss;
vec3 cN, cAlbedo, cGlow; float cRough, cOpen;
void tapSide(vec2 u, float layer, float k, inout vec4 c, inout vec4 r) { c += k * texture(tColour, vec3(u, layer)); r += k * texture(tRelief, vec3(u, layer)); }
void rockAt(vec3 p, float inv, vec3 w, out vec4 c, out vec3 bump, out vec2 ra) {
  vec4 r; c = vec4(0.0); bump = vec3(0.0); ra = vec2(0.0);
  if (w.x > 0.01) { r = vec4(0.0); tapSide(vec2(p.z, -p.y) * inv, ${LAYER.rock}.0, w.x, c, r); vec2 s = r.xy * 2.0 - w.x; bump += vec3(0.0, -s.y, s.x); ra += r.zw; }
  if (w.z > 0.01) { r = vec4(0.0); tapSide(vec2(p.x, -p.y) * inv + 0.31, ${LAYER.rock}.0, w.z, c, r); vec2 s = r.xy * 2.0 - w.z; bump += vec3(s.x, -s.y, 0.0); ra += r.zw; }
  if (w.y > 0.01) { r = vec4(0.0); tapSide(p.xz * inv + 0.57, ${LAYER.rock}.0, w.y, c, r); vec2 s = r.xy * 2.0 - w.y; bump += vec3(s.x, 0.0, s.y); ra += r.zw; }
}
void caveSurface() {
  vec3 p = vSpot, N = normalize(vFace), V = normalize(cameraPosition - p); float dist = distance(cameraPosition, p);
  // Slow noise bends the projection so strata wander and tiles never line up.
  vec4 broad = textureLod(tNoise, p.xz * 0.013 + p.y * 0.021, 4.5), mid = texture(tNoise, vec2(p.x + p.z * 0.6, p.y * 1.4 - p.z * 0.5) * 0.061);
  vec3 q = p + (broad.rgb - 0.5) * 1.6;
  vec3 w = pow(abs(N), vec3(5.0));
#ifdef TRIPLANAR
  w = max(w - 0.02, 0.0);
#else
  w = vec3(greaterThanEqual(w, vec3(max(w.x, max(w.y, w.z)))));
#endif
  w /= max(w.x + w.y + w.z, 1e-5);
  vec4 c; vec3 bump; vec2 ra; rockAt(q, 1.0 / 4.6, w, c, bump, ra);
#ifdef DETAIL
  if (dist < 14.0) { vec4 c2; vec3 b2; vec2 r2; rockAt(q.yzx * 1.13, 1.0 / 1.15, w.yzx, c2, b2, r2); float k = 1.0 - smoothstep(6.0, 14.0, dist); bump += b2.zxy * 0.55 * k; c.rgb *= mix(1.0, 0.72 + 0.6 * c2.a, k); }
#endif
  float grey = dot(c.rgb, vec3(0.3, 0.6, 0.1));
  // Flowstone runs cream and ochre down the walls; beds of darker limestone band them.
  float up = N.y, bed = sin((p.y + (broad.r - 0.5) * 5.0) * 1.55) * 0.5 + 0.5, flow = smoothstep(0.42, 0.72, mid.r * 0.55 + broad.g * 0.6 - abs(up) * 0.12);
  vec3 lime = mix(vec3(0.30, 0.255, 0.205), vec3(0.155, 0.150, 0.150), bed * 0.75), cream = mix(vec3(0.60, 0.47, 0.32), vec3(0.50, 0.30, 0.16), smoothstep(0.45, 0.8, mid.g));
  cAlbedo = mix(lime, cream, flow * 0.75) * (0.35 + 1.75 * grey) ;
  float soil = smoothstep(0.62, 0.9, up + (mid.b - 0.5) * 0.5);
  if (soil > 0.01) {
    vec2 f = p.xz * mat2(0.8, 0.6, -0.6, 0.8); float wash = smoothstep(0.42, 0.62, mid.a * 0.6 + broad.b * 0.45);
    vec4 g = mix(texture(tColour, vec3(f / 2.9, ${LAYER.dirt}.0)), texture(tColour, vec3(p.xz / 1.35, ${LAYER.gravel}.0)), wash), gr = mix(texture(tRelief, vec3(f / 2.9, ${LAYER.dirt}.0)), texture(tRelief, vec3(p.xz / 1.35, ${LAYER.gravel}.0)), wash);
    gr.xy = (gr.xy - 0.5) * 0.6 + 0.5;
    float k = clamp((soil - 0.5) * 2.0 + (g.a - c.a) * 1.4 + 0.5, 0.0, 1.0) * smoothstep(0.0, 0.3, soil);
    cAlbedo = mix(cAlbedo, mix(vec3(0.20, 0.16, 0.12), vec3(0.27, 0.23, 0.19), broad.r) * (0.35 + 2.0 * dot(g.rgb, vec3(0.3, 0.6, 0.1))), k); bump = mix(bump, vec3(gr.x * 2.0 - 1.0, 0.0, gr.y * 2.0 - 1.0), k); ra = mix(ra, gr.zw, k); c.a = mix(c.a, g.a, k);
  }
  if (vMoss > 0.02) {
    vec4 g = texture(tColour, vec3(p.xz / 1.7, ${LAYER.forest}.0)); float k = smoothstep(0.25, 0.6, vMoss + (g.a - 0.5) * 0.6 + (mid.a - 0.5) * 0.7);
    float lum = dot(g.rgb, vec3(0.3, 0.6, 0.1)); cAlbedo = mix(cAlbedo, mix(vec3(0.10, 0.17, 0.028), vec3(0.17, 0.24, 0.05), mid.g) * (0.45 + 4.2 * lum), k); bump *= 1.0 - 0.35 * k; ra.x = mix(ra.x, 0.95, k);
  }
  // Water line: a dark soaked band under a pale mineral rim. Below it, silt.
  float tide = p.y - (${SEA_Y.toFixed(1)}) + (mid.b - 0.5) * 0.25, sunk = 1.0 - smoothstep(-0.05, 0.1, tide);
  cAlbedo *= mix(1.0, 0.55, smoothstep(0.55, 0.05, tide)); cAlbedo = mix(cAlbedo, vec3(0.62, 0.57, 0.48) * (0.5 + grey), 0.4 * smoothstep(0.1, 0.0, abs(tide - 0.5)) * mid.r);
  cAlbedo = mix(cAlbedo, cAlbedo * vec3(0.72, 0.95, 0.86), sunk);
  float seep = smoothstep(0.35, 0.7, mid.g * 0.6 + broad.b * 0.5) , damp = clamp(0.45 + 0.55 * seep, 0.0, 1.0) * (1.0 - vMoss);
  float puddle = smoothstep(0.93, 0.985, up) * smoothstep(0.52, 0.62, broad.a * 0.5 + mid.a * 0.5) * (1.0 - vMoss) * (1.0 - sunk) * step(-300.0, p.z);
  cAlbedo *= mix(1.0, 0.62, damp * 0.8); cRough = clamp(mix(ra.x, 0.30, damp * 0.75), 0.18, 0.95);
  cRough = mix(cRough, 0.06, puddle); cAlbedo *= 1.0 - 0.45 * puddle; bump *= 1.0 - puddle;
  // Water has drawn the flowstone into curtains: fine flutes running down the rock.
  if (flow > 0.05 && soil < 0.5) {
    float side = 1.0 - abs(up); bool face = abs(N.x) > abs(N.z); vec2 f = vec2((face ? p.z : p.x) * 0.55 + broad.g * 0.8, p.y * 0.055), e = vec2(0.012, 0.0);
    float h0 = texture(tNoise, f).r, h1 = texture(tNoise, f + e).r, h2 = texture(tNoise, f * 3.1 + 0.4).g, h3 = texture(tNoise, (f + e) * 3.1 + 0.4).g, k = flow * side * (1.0 - soil * 2.0);
    bump = bump * (1.0 - 0.55 * k) + (face ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)) * ((h1 - h0) * 7.0 + (h3 - h2) * 2.6) * k; cAlbedo *= mix(1.0, 0.62 + 0.75 * h0 * (0.6 + 0.8 * h2), k);
  }
  cN = normalize(N - (bump - N * dot(bump, N)) * 0.95);
  float cavity = mix(0.55, 1.0, ra.y) * vLight.x, feet = distance(p.xz, uPlayer.xz);
  cavity *= 1.0 - 0.5 * smoothstep(0.75, 0.05, feet) * smoothstep(1.2, 0.0, abs(p.y - uPlayer.y)) * smoothstep(0.3, 0.8, up);

  vec3 irradiance = caveLight(vec4(vLight.yzw, vWake), p), F = vec3(0.035 + 0.6 * pow(1.0 - max(dot(cN, V), 0.0), 5.0) * (1.0 - cRough));
  vec3 lean = vec3(0.0, 0.35 * vLight.y * vLight.y, 0.0), spec = vec3(0.0); float a = cRough * cRough, a2 = a * a;
  for (int i = 0; i < GLINT_COUNT; i++) {
    vec3 l = uGlint[i].xyz - p; float d2 = dot(l, l) + 0.4; l /= sqrt(d2); vec3 e = uGlintColor[i] * uGlint[i].w / d2;
    lean += l * dot(e, vec3(0.4));
    vec3 h = normalize(l + V); float nh = max(dot(cN, h), 0.0), nl = max(dot(cN, l), 0.0), g = nh * nh * (a2 - 1.0) + 1.0;
    spec += e * nl * min(a2 / (3.14159 * g * g) * 0.25 / max(0.1, dot(l, h) * dot(l, h) * (cRough + 0.5)), 24.0);
  }
  // Relief leans towards whatever lights this spot.
  float pull = length(lean); lean /= max(pull, 1e-5);
  float relief = 1.0 + 1.15 * (dot(cN, lean) - dot(N, lean)) * min(1.0, pull * 14.0) + 0.35 * dot(cN - N, V);
  irradiance *= max(relief, 0.12) * mix(cavity, 1.0, 0.12);
  float spot = beamSpot(p);
  if (spot > 0.0) {
    vec3 l = normalize(vec3(-uBeam.x, 1.0, -uBeam.y)); float dapple = 0.35 + 1.3 * smoothstep(0.35, 0.6, texture(tNoise, p.xz * 0.11 + vec2(sin(uTime * 0.21), cos(uTime * 0.17)) * 0.012).g);
    irradiance += uBeamColor * spot * dapple * max(dot(cN, l), 0.0) * vLight.x; spec += uBeamColor * spot * dapple * 0.4 * pow(max(dot(cN, normalize(l + V)), 0.0), 60.0) * (1.0 - cRough);
  }
  cGlow = irradiance * cAlbedo * (1.0 - F) + spec * F * cavity + irradiance * F * cavity * (0.4 + 0.8 * smoothstep(-0.2, 0.7, reflect(-V, cN).y));
  cOpen = p.z > -200.0 ? smoothstep(-161.0, -157.2, p.z) : smoothstep(-299.5, -302.0, p.z);
}`;

/** `outside` keeps the sun, shadows and sky for the parts that stand in daylight. */
export function rockMaterial(quality, outside) {
  const s = quality.settings, m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 }), glints = GLINTS[quality.tier] || 3;
  m.name = outside ? "cave-mouth" : "cave";
  m.defines = { ...m.defines, GLINT_COUNT: glints };
  if (s.triplanar) m.defines.TRIPLANAR = 1;
  if (s.parallax) m.defines.DETAIL = 1;
  m.customProgramCacheKey = () => `cave-${outside}-${glints}-${s.triplanar}-${s.parallax}`;
  m.onBeforeCompile = shader => {
    bindEnv(shader); Object.assign(shader.uniforms, caveUniforms, { tColour: ground.colour, tRelief: ground.relief, tNoise: ground.noise });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aLight, aFace; attribute float aWake; varying vec3 vSpot, vFace; varying vec4 vLight; varying float vWake, vMoss;")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = aFace.xyz;")
      .replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalize((viewMatrix * vec4(aFace.xyz, 0.0)).xyz);")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvSpot = (modelMatrix * vec4(position, 1.0)).xyz; vFace = aFace.xyz; vMoss = max(aFace.w, 0.0); vLight = aLight; vWake = aWake;");
    let f = shader.fragmentShader
      .replace("#include <fog_pars_fragment>", `#include <fog_pars_fragment>\n${CAVE_LIGHT_GLSL}\n${SURFACE_GLSL}`)
      .replace("#include <map_fragment>", "caveSurface(); diffuseColor = vec4(cAlbedo, 1.0);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = cRough;")
      .replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 normal = normalize((viewMatrix * vec4(cN, 0.0)).xyz); vec3 nonPerturbedNormal = normalize((viewMatrix * vec4(vFace, 0.0)).xyz);")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = cGlow;");
    if (outside) f = f.replace("#include <aomap_fragment>", `
      reflectedLight.directDiffuse *= cOpen; reflectedLight.directSpecular *= cOpen;
      reflectedLight.indirectDiffuse *= cOpen * vLight.x; reflectedLight.indirectSpecular *= cOpen * vLight.x; totalEmissiveRadiance *= 1.0 - cOpen;`);
    else f = f.replace("#include <lights_fragment_begin>", "").replace("#include <lights_fragment_maps>", "").replace("#include <lights_fragment_end>", "");
    shader.fragmentShader = f;
  };
  return m;
}

// Formations, timber and rubble: ordinary PBR surfaces that take their light from
// the bake, one set of four channels per instance.
/** kind: 0 dripstone, 1 loose rock, 2 vertex colour. */
export function propMaterial(quality, kind, { rough = 0.5, sway = 0, side = THREE.FrontSide } = {}) {
  const glints = Math.min(3, GLINTS[quality.tier] || 3);
  return new THREE.ShaderMaterial({
    name: `cave-prop-${kind}`, side, fog: true, vertexColors: kind === 2,
    defines: { GLINT_COUNT: glints, KIND: kind },
    uniforms: { ...envUniforms(), ...caveUniforms, tColour: ground.colour, tRelief: ground.relief, tNoise: ground.noise, uRough: { value: rough }, uSway: { value: sway } },
    vertexShader: `
      attribute vec4 iLight; attribute vec2 iMore; varying vec3 vSpot, vFace, vTint; varying vec4 vLight; varying float vAo; varying vec2 vGrain; uniform float uTime, uSway;
      #include <fog_pars_vertex>
      void main() {
        vGrain = vec2(-1.0); vec4 at = modelMatrix * instanceMatrix * vec4(position, 1.0);
        at.xz += uSway * position.y * vec2(sin(uTime * 1.1 + at.x * 1.7), cos(uTime * 0.9 + at.z * 1.3)) * 0.05;
        vSpot = at.xyz; vFace = normalize(mat3(instanceMatrix) * normal); vLight = iLight; vAo = iMore.x;
        #if KIND == 2
          vTint = color; vGrain = uv;
        #else
          vTint = vec3(fract(iMore.y * 7.13), fract(iMore.y * 3.71), position.y);
        #endif
        vec4 mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      precision highp sampler2DArray;
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2DArray tColour, tRelief; uniform sampler2D tNoise; uniform vec4 uGlint[6]; uniform vec3 uGlintColor[6]; uniform float uRough, uTime;
      varying vec3 vSpot, vFace, vTint; varying vec4 vLight; varying float vAo; varying vec2 vGrain;
      ${CAVE_LIGHT_GLSL}
      void main() {
        vec3 p = vSpot, N = normalize(vFace) * (gl_FrontFacing ? 1.0 : -1.0), V = normalize(cameraPosition - p), albedo; float rough = uRough;
        #if KIND == 2
          // Timber where the geometry carries grain coordinates, rusted iron elsewhere.
          vec3 grain = texture(tNoise, vec2(p.x + p.z, p.y) * 0.9).rgb; albedo = vTint;
          if (vGrain.x >= 0.0) { vec4 c = texture(tColour, vec3(vGrain, ${LAYER.wood}.0)); albedo *= 0.25 + 2.6 * dot(c.rgb, vec3(0.3, 0.6, 0.1)); rough = 0.8; }
          else { albedo = mix(albedo, vec3(0.20, 0.075, 0.03), smoothstep(0.45, 0.65, grain.g)); rough = mix(0.42, 0.85, smoothstep(0.45, 0.65, grain.g)); }
          N = normalize(N + (grain - 0.5) * 0.4);
        #else
          vec2 u = abs(N.y) > 0.7 ? p.xz : abs(N.x) > abs(N.z) ? vec2(p.z, -p.y) : vec2(p.x, -p.y);
          vec4 c = texture(tColour, vec3(u / 2.3, ${LAYER.rock}.0)), r = texture(tRelief, vec3(u / 2.3, ${LAYER.rock}.0)); float grey = dot(c.rgb, vec3(0.3, 0.6, 0.1)), n = texture(tNoise, vec2(p.x + p.z, p.y * 0.22) * 0.31).r;
          #if KIND == 0
            // Dripstone: cream and rust in rings down its length, slick with water.
            albedo = mix(vec3(0.58, 0.47, 0.34), vec3(0.42, 0.24, 0.13), smoothstep(0.35, 0.75, n + (vTint.x - 0.5) * 0.4)) * (0.45 + 1.2 * grey); albedo = mix(albedo, albedo * 0.5, vTint.y * 0.55);
            rough = 0.26 + 0.3 * n;
          #else
            albedo = mix(vec3(0.24, 0.21, 0.18), vec3(0.32, 0.26, 0.19), vTint.x) * (0.3 + 1.7 * grey);
          #endif
          vec2 s = r.xy * 2.0 - 1.0; vec3 b = abs(N.y) > 0.7 ? vec3(s.x, 0.0, s.y) : abs(N.x) > abs(N.z) ? vec3(0.0, -s.y, s.x) : vec3(s.x, -s.y, 0.0); N = normalize(N - b * 0.6);
        #endif
        float tide = p.y - (${SEA_Y.toFixed(1)}); albedo *= mix(0.55, 1.0, smoothstep(0.0, 0.35, tide));
        vec3 irradiance = caveLight(vLight, p), spec = vec3(0.0), lean = vec3(0.0, 0.2 * vLight.x, 0.0); float a = rough * rough, a2 = a * a;
        for (int i = 0; i < GLINT_COUNT; i++) {
          vec3 l = uGlint[i].xyz - p; float d2 = dot(l, l) + 0.4; l /= sqrt(d2); vec3 e = uGlintColor[i] * uGlint[i].w / d2; lean += l * dot(e, vec3(0.4));
          vec3 h = normalize(l + V); float nh = max(dot(N, h), 0.0), g = nh * nh * (a2 - 1.0) + 1.0; spec += e * max(dot(N, l), 0.0) * min(a2 / (3.14159 * g * g), 20.0) * 0.4;
        }
        float pull = length(lean); irradiance *= 0.45 + 0.75 * mix(0.6, max(0.0, dot(N, lean / max(pull, 1e-5)) * 0.5 + 0.5), min(1.0, pull * 12.0)) * (0.5 + 0.5 * vAo) + 0.12 * N.y;
        float spot = beamSpot(p); vec3 l = normalize(vec3(-uBeam.x, 1.0, -uBeam.y)); irradiance += uBeamColor * spot * (0.3 + 0.7 * max(dot(N, l), 0.0));
        float F = 0.04 + 0.5 * pow(1.0 - max(dot(N, V), 0.0), 5.0) * (1.0 - rough);
        gl_FragColor = vec4(irradiance * albedo + (spec + irradiance * 0.6) * F, 1.0);
        #include <fog_fragment>
      }`,
  });
}
