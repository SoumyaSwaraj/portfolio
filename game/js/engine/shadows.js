// Sun and moon shadows. All cascades share one depth atlas with hardware compare,
// so a lit material spends one sampler however many cascades are on. The lookup is
// patched into three's own chunks: any material with receiveShadow gets it, and
// cloud shadows ride along.
import * as THREE from "three";
import { U } from "./env.js";
import { CLOUD_GLSL, CLOUD_BASE } from "./sky-clouds.js";

const MAX = 3, LIFT = 2.4, REACH = 170;
U.uShadowAtlas = { value: null };
U.uShadowMat = { value: Array.from({ length: MAX }, () => new THREE.Matrix4()) }; // focus-relative metres → cascade uv and depth
U.uShadowSlot = { value: new THREE.Vector4(0, 0, 0, 1) };                         // atlas column per cascade, cascade count
U.uShadowTexel = { value: new THREE.Vector4(1, 1, 1, 0) };                        // metres per texel per cascade, LIFT in depth units
U.uShadowCfg = { value: new THREE.Vector4(1 / 1024, 0, 0, 0) };                   // one texel in cascade uv, rich filter 0/1, noise phase, master strength
U.uShadowFocus = { value: new THREE.Vector3() };
U.uShadowSun = { value: new THREE.Vector3(0, 1, 0) };

/** `sunShadow(worldPos - uShadowFocus)` → 0 shaded .. 1 lit, clouds included. Bind with bindEnv/envUniforms. */
export const SUN_SHADOW_GLSL = `
uniform highp sampler2DShadow uShadowAtlas;
uniform mat4 uShadowMat[${MAX}];
uniform vec4 uShadowSlot, uShadowTexel, uShadowCfg;
uniform vec3 uShadowFocus, uShadowSun;
${CLOUD_GLSL}
vec3 toCascade(int c, vec3 p) {
  vec4 q = vec4(p, 1.0);
  if (c == 0) return (uShadowMat[0] * q).xyz;
  if (c == 1) return (uShadowMat[1] * q).xyz;
  return (uShadowMat[2] * q).xyz;
}
float cascadeTap(vec2 uv, float slot, float z) { return textureLod(uShadowAtlas, vec3((uv.x + slot) / uShadowSlot.w, uv.y, z), 0.0); }
float cascadeShadow(int c, vec3 p, vec3 n) {
  float texel = c == 0 ? uShadowTexel.x : c == 1 ? uShadowTexel.y : uShadowTexel.z;
  float slot = c == 0 ? uShadowSlot.x : c == 1 ? uShadowSlot.y : uShadowSlot.z;
  float ndl = clamp(dot(n, uShadowSun), 0.0, 1.0), px = uShadowCfg.x;
  vec3 s = toCascade(c, p + n * texel * (0.5 + 1.7 * sqrt(1.0 - ndl * ndl)) + uShadowSun * texel * 0.4);
  if (uShadowCfg.y < 0.5) return 0.25 * (cascadeTap(s.xy + px * vec2(-0.35, -0.95), slot, s.z) + cascadeTap(s.xy + px * vec2(0.95, -0.35), slot, s.z)
    + cascadeTap(s.xy + px * vec2(0.35, 0.95), slot, s.z) + cascadeTap(s.xy + px * vec2(-0.95, 0.35), slot, s.z));
  float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uShadowCfg.z);
  vec2 cs = vec2(cos(a), sin(a));
  // Compare again with the receiver lifted towards the light: whatever still
  // shades it stands well clear of the surface, so its edge should be softer.
  float wide = clamp(0.32 / texel, 1.4, 10.0), far = 0.0, sum = 0.0;
  if (c < 2) for (int i = 0; i < 4; i++) {
    float f = float(i), k = 2.39996 * f + 0.6; vec2 o = vec2(cos(k), sin(k)) * sqrt((f + 0.5) * 0.25);
    far += 1.0 - cascadeTap(s.xy + vec2(o.x * cs.x - o.y * cs.y, o.x * cs.y + o.y * cs.x) * wide * px, slot, s.z - uShadowTexel.w);
  }
  float radius = mix(1.4, wide, far * 0.25);
  for (int i = 0; i < 8; i++) {
    float f = float(i), k = 2.39996 * f; vec2 o = vec2(cos(k), sin(k)) * sqrt((f + 0.5) * 0.125);
    sum += cascadeTap(s.xy + vec2(o.x * cs.x - o.y * cs.y, o.x * cs.y + o.y * cs.x) * radius * px, slot, s.z);
  }
  return sum * 0.125;
}
float sunShadow(vec3 p) {
  vec3 n = normalize(cross(dFdx(p), dFdy(p)) + vec3(0.0, 1e-9, 0.0));
  n *= dot(n, uShadowSun) < 0.0 ? -1.0 : 1.0;
  vec3 w = p + uShadowFocus;
  float shade = 1.0 - uCloudWind.w * cloudCover(w.xz + uShadowSun.xz * max(${CLOUD_BASE}.0 - w.y, 0.0) / max(uShadowSun.y, 0.16), 2.5) * step(w.y, ${CLOUD_BASE}.0);
  if (uShadowCfg.w <= 0.0) return shade;
  int count = int(uShadowSlot.w + 0.5), c = -1; float m = 1.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= count) break;
    vec3 s = toCascade(i, p); vec2 q = abs(s.xy * 2.0 - 1.0); m = max(q.x, q.y);
    if (m < 0.97 && s.z < 1.0) { c = i; break; }
  }
  if (c < 0) return shade;
  float v = cascadeShadow(c, p, n), blend = smoothstep(0.80, 0.96, m);
  if (blend > 0.0) v = mix(v, c + 1 < count ? cascadeShadow(c + 1, p, n) : 1.0, blend);
  return shade * mix(1.0, v, uShadowCfg.w);
}`;

const chunk = THREE.ShaderChunk;
const call = name => new RegExp(`getShadow\\( directionalShadowMap\\[ i \\], ${name}\\.shadowMapSize.*?vDirectionalShadowCoord\\[ i \\] \\)`);
for (const [key, name] of [["lights_fragment_begin", "directionalLightShadow"], ["shadowmask_pars_fragment", "directionalLight"]]) {
  if (!call(name).test(chunk[key])) throw new Error(`shadow hook: ${key} changed`);
  chunk[key] = chunk[key].replace(call(name), "sunShadow( vDirectionalShadowCoord[ i ].xyz )");
}
chunk.shadowmap_pars_fragment += `\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\n${SUN_SHADOW_GLSL}\n#endif`;

const ORDER = [[0], [0, 1], [1, 0, 2]];   // cascade 0 sits in the middle so any scheduled set is one contiguous scissor
const SPLIT = [[1], [0.2, 1], [0.075, 0.3, 1]];

// three draws a light once per "viewport" (made for point lights). Handing it the
// cascades due this frame as viewports keeps one light, one map and one pass.
function cascaded(shadow) {
  const list = [], cam = shadow.camera;
  cam.matrixAutoUpdate = false;
  return Object.assign(shadow, {
    list,
    getViewportCount: () => list.length,
    getViewport: i => list[i].viewport,
    updateMatrices(light, i) {
      const c = list[i];
      cam.left = cam.bottom = -c.radius; cam.right = cam.top = c.radius; cam.near = 0; cam.far = c.range;
      cam.updateProjectionMatrix();
      cam.matrix.copy(c.pose); cam.matrixWorld.copy(c.pose); cam.matrixWorldInverse.copy(c.view);
      shadow._frustum.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, c.view));
    },
  });
}
const m4 = new THREE.Matrix4(), bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3(), eye = new THREE.Vector3(), centre = new THREE.Vector3(), delta = new THREE.Vector3();

export function createShadows({ scene, camera, sun, quality, renderer }) {
  const shadow = cascaded(sun.shadow);
  sun.castShadow = true;
  const cascades = Array.from({ length: MAX }, () => ({
    radius: 1, range: 1, viewport: new THREE.Vector4(0, 0, 1, 1), pose: new THREE.Matrix4(), view: new THREE.Matrix4(), clip: new THREE.Matrix4(), dir: new THREE.Vector3(0, 1, 0),
  }));
  let count = 0, size = 0, every = 1, reach = 0, frame = 0, dirty = true;

  function setup() {
    const s = quality.settings.shadow;
    U.uShadowCfg.value.y = quality.settings.taa ? 1 : 0;
    if (s.cascades === count && s.size === size) { every = s.every; reach = s.far; dirty = true; return; }
    count = s.cascades; size = s.size; every = s.every; reach = s.far; dirty = true;
    shadow.map?.depthTexture.dispose(); shadow.map?.dispose();
    shadow.mapSize.set(size, size);
    shadow._frameExtents.set(count, 1);
    const depth = new THREE.DepthTexture(size * count, size, count > 1 ? THREE.UnsignedIntType : THREE.UnsignedShortType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    // Colour is never read. One byte per texel is the least three will attach.
    const map = new THREE.WebGLRenderTarget(size * count, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth });
    map.texture.name = "sun-shadow";
    map.scissorTest = true;
    shadow.map = map;
    U.uShadowAtlas.value = depth;
    const slot = U.uShadowSlot.value;
    ORDER[count - 1].forEach((c, column) => { cascades[c].viewport.set(column, 0, 1, 1); slot.setComponent(c, column); });
    slot.w = count;
    U.uShadowCfg.value.x = 1 / size;
  }
  const unlisten = quality.onChange(setup);
  setup();

  /** Bounding sphere of a view slice: constant size while turning, so texels never swim. */
  function place(i, far) {
    const c = cascades[i], split = SPLIT[count - 1];
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)), k = Math.hypot(tan, tan * camera.aspect);
    const z1 = far * split[i], mid = Math.min(z1, z1 * (1 + k * k) * 0.5);
    let r = Math.hypot(z1 * k, z1 - mid);
    r = Math.ceil(r * 4) / 4;
    c.radius = r; c.range = 2 * (r + REACH);
    c.dir.copy(sun.position).sub(sun.target.position).normalize();
    fwd.copy(c.dir);
    right.set(0, 1, 0).cross(fwd);
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    right.normalize(); up.crossVectors(fwd, right);
    camera.getWorldDirection(delta);
    centre.copy(eye).addScaledVector(delta, mid);
    const texel = 2 * r / size;
    const x = Math.round(centre.dot(right) / texel) * texel, y = Math.round(centre.dot(up) / texel) * texel;
    centre.addScaledVector(right, x - centre.dot(right)).addScaledVector(up, y - centre.dot(up)).addScaledVector(fwd, c.range * 0.5);
    c.pose.makeBasis(right, up, fwd).setPosition(centre);
    c.view.copy(c.pose).invert();
    m4.makeOrthographic(-r, r, r, -r, 0, c.range);
    c.clip.multiplyMatrices(bias, m4).multiply(c.view);
    U.uShadowTexel.value.setComponent(i, texel);
    U.uShadowTexel.value.w = LIFT / c.range;
  }

  const restore = () => { dirty = true; };
  renderer?.domElement.addEventListener("webglcontextrestored", restore);

  return {
    /** Call after the camera and the sky have moved, before the scene is rendered. */
    update() {
      const strength = sun.intensity > 0.02 ? 1 : 0;
      U.uShadowCfg.value.w = strength;
      U.uShadowSun.value.copy(sun.position).sub(sun.target.position).normalize();
      eye.setFromMatrixPosition(camera.matrixWorld);
      shadow.list.length = 0;
      shadow.autoUpdate = false;
      shadow.needsUpdate = false;
      if (strength || dirty) {   // once even in the dark: the atlas must exist before it is sampled
        // Seen from the air the ground is far below, so the cascades stretch in steps.
        const lift = 1.35 ** Math.min(4, Math.max(0, Math.round(Math.log(Math.max(1, eye.y / 45)) / 0.3)));
        const far = reach * lift, tick = frame++ % (every * 4);
        const due = i => dirty || (count === 1 || i === 0 ? tick % every === 0 : tick % 4 === (i === 1 ? 0 : 1) || (i === 1 && tick % 4 === 2));
        let first = MAX, last = -1;
        for (const i of ORDER[count - 1]) if (due(i)) {
          place(i, far); shadow.list.push(cascades[i]);
          const column = cascades[i].viewport.x; first = Math.min(first, column); last = Math.max(last, column);
        }
        if (last >= 0) {
          shadow.map.scissor.set(first * size, 0, (last - first + 1) * size, size);
          shadow.needsUpdate = true;
        }
        dirty = false;
      }
      U.uShadowFocus.value.copy(eye);
      shadow.matrix.makeTranslation(-eye.x, -eye.y, -eye.z);
      for (let i = 0; i < count; i++) U.uShadowMat.value[i].copy(cascades[i].clip).multiply(m4.makeTranslation(eye.x, eye.y, eye.z));
      U.uShadowCfg.value.z = quality.settings.taa ? (frame * 0.61803399) % 1 : 0;
    },
    /** Lit materials need nothing. Custom ShaderMaterials: include SUN_SHADOW_GLSL and envUniforms(). */
    attach(material) { return material; },
    refresh() { dirty = true; },
    dispose() { unlisten(); renderer?.domElement.removeEventListener("webglcontextrestored", restore); shadow.map.depthTexture.dispose(); shadow.map.dispose(); },
    state() { return { cascades: count, size, radii: cascades.slice(0, count).map(c => c.radius) }; },
  };
}
