// Two small ping-pong maps that travel with the player: a wave equation for
// ripples, and a slower foam map that boats and swimmers paint their wakes into.
// Both sleep, at no cost, once the water has settled.
import * as THREE from "three";

const DROPS = 8;
const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const RIPPLE = `varying vec2 vUv; uniform sampler2D tLast; uniform vec4 uDrop[${DROPS}]; uniform vec3 uAt; uniform vec2 uShift; uniform float uTexel;
void main() {
  vec2 u = vUv + uShift, e = vec2(uTexel, 0.0); vec2 s = texture2D(tLast, u).rg;
  float around = texture2D(tLast, u + e).r + texture2D(tLast, u - e).r + texture2D(tLast, u + e.yx).r + texture2D(tLast, u - e.yx).r;
  float h = (2.0 * s.r - s.g + 0.13 * (around - 4.0 * s.r)) * 0.982;
  vec2 p = uAt.xy + (vUv - 0.5) * uAt.z;
  for (int i = 0; i < ${DROPS}; i++) { vec4 d = uDrop[i]; if (d.w <= 0.0) continue; vec2 q = (p - d.xy) / d.w; float r = dot(q, q); if (r < 6.0) h -= d.z * (1.0 - r) * exp(-r); }
  vec2 b = min(vUv, 1.0 - vUv); h *= smoothstep(0.0, 0.08, min(b.x, b.y));
  gl_FragColor = vec4(clamp(h, -0.6, 0.6), s.r, 0.0, 1.0);
}`;
const FOAM = `varying vec2 vUv; uniform sampler2D tLast; uniform vec4 uFrom[${DROPS}], uLine[${DROPS}]; uniform vec3 uAt; uniform vec2 uShift; uniform float uTexel;
void main() {
  vec2 u = vUv + uShift, e = vec2(uTexel, 0.0), s = u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0 ? vec2(0.0) : texture2D(tLast, u).rg * 0.88 + 0.03 * (texture2D(tLast, u + e).rg + texture2D(tLast, u - e).rg + texture2D(tLast, u + e.yx).rg + texture2D(tLast, u - e.yx).rg);  // the trail spreads as it ages
  s = max(s * vec2(0.995, 0.93) - vec2(0.0030, 0.006), 0.0);
  vec2 p = uAt.xy + (vUv - 0.5) * uAt.z;
  for (int i = 0; i < ${DROPS}; i++) {
    vec4 a = uFrom[i], l = uLine[i]; if (l.w <= 0.0) continue;
    vec2 d = l.xy - a.xy; float t = clamp(dot(p - a.xy, d) / max(dot(d, d), 1e-4), 0.0, 1.0), r = distance(p, a.xy + d * t) / a.z;
    s = max(s, vec2(l.w, l.w) * smoothstep(1.15, 0.35, r));
  }
  gl_FragColor = vec4(s, 0.0, 1.0);
}`;

export function createRipples(renderer) {
  const gl = renderer.getContext(), able = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  const uniforms = { tRipple: { value: null }, tFoam: { value: null }, uRipple: { value: new THREE.Vector4(0, 0, 0, 0) }, uFoam: { value: new THREE.Vector4(0, 0, 0, 0) } };
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  uniforms.tRipple.value = uniforms.tFoam.value = blank;
  const scene = new THREE.Scene(), camera = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; scene.add(quad);
  const list = () => Array.from({ length: DROPS }, () => new THREE.Vector4());
  const make = (fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tLast: { value: null }, uAt: { value: new THREE.Vector3() }, uShift: { value: new THREE.Vector2() }, uTexel: { value: 0 }, ...extra } });
  const layers = {
    ripple: { material: make(RIPPLE, { uDrop: { value: list() } }), type: THREE.HalfFloatType, format: THREE.RGFormat, rate: 1 / 30, life: 7, out: uniforms.uRipple, map: uniforms.tRipple },
    foam: { material: make(FOAM, { uFrom: { value: list() }, uLine: { value: list() } }), type: THREE.UnsignedByteType, format: THREE.RGFormat, rate: 1 / 15, life: 18, out: uniforms.uFoam, map: uniforms.tFoam },
  };
  for (const l of Object.values(layers)) Object.assign(l, { a: null, b: null, x: 0, z: 0, clock: 0, awake: 0, pending: 0, fresh: true, span: 1, size: 0 });
  const viewport = new THREE.Vector4();

  function resize(size, span, foamSize, foamSpan) {
    for (const [l, n, s] of [[layers.ripple, size, span], [layers.foam, foamSize, foamSpan]]) {
      if (l.size === n && l.span === s) continue;
      l.a?.dispose(); l.b?.dispose();
      const target = () => new THREE.WebGLRenderTarget(n, n, { type: l.type, format: l.format, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      l.a = target(); l.b = target(); l.size = n; l.span = s; l.fresh = true; l.awake = 0; l.out.value.w = 0;
      l.material.uniforms.uTexel.value = 1 / n;
    }
  }
  function step(l, x, z) {
    const u = l.material.uniforms, texel = l.span / l.size, nx = Math.round(x / texel) * texel, nz = Math.round(z / texel) * texel;
    if (l.fresh) { for (const t of [l.a, l.b]) { renderer.setRenderTarget(t); renderer.clearColor(); } l.fresh = false; l.x = nx; l.z = nz; }
    u.uShift.value.set((nx - l.x) / l.span, (nz - l.z) / l.span); u.uAt.value.set(nx, nz, l.span); l.x = nx; l.z = nz;
    u.tLast.value = l.a.texture; quad.material = l.material;
    renderer.setRenderTarget(l.b); renderer.render(scene, camera);
    const swap = l.a; l.a = l.b; l.b = swap;
    l.map.value = l.a.texture; l.out.value.set(nx, nz, 1 / l.span, 1);
    for (const v of l.pending ? (u.uDrop ?? u.uLine).value : []) v.w = 0;
    l.pending = 0;
  }
  const api = {
    uniforms, resize,
    /** Pushes the surface down by `strength` metres over `radius`. */
    drop(x, z, strength, radius) {
      const l = layers.ripple;
      if (!able || l.pending >= DROPS || Math.max(Math.abs(x - l.near?.x), Math.abs(z - l.near?.z)) > l.span * 0.48) return;
      l.material.uniforms.uDrop.value[l.pending++].set(x, z, strength, Math.max(radius, l.span / l.size * 1.6)); l.awake = l.life;
    },
    line(ax, az, bx, bz, width, strength) {
      const l = layers.foam;
      if (l.pending >= DROPS || Math.max(Math.abs(bx - l.near?.x), Math.abs(bz - l.near?.z)) > l.span * 0.48) return false;
      l.material.uniforms.uFrom.value[l.pending].set(ax, az, Math.max(width, l.span / l.size * 0.9), 0);
      l.material.uniforms.uLine.value[l.pending++].set(bx, bz, 0, strength); l.awake = l.life;
      return true;
    },
    update(dt, x, z) {
      let saved = false, target, clear;
      for (const key in layers) {
        const l = layers[key];
        (l.near ??= new THREE.Vector3()).set(x, 0, z);
        if (l.awake <= 0) { if (l.out.value.w) { l.out.value.w = 0; l.fresh = true; } continue; }
        l.awake -= dt; l.clock = Math.min(l.clock + dt, l.rate * 2);
        if (l.clock < l.rate) continue;
        if (!saved) { saved = true; target = renderer.getRenderTarget(); clear = renderer.autoClear; renderer.getViewport(viewport); renderer.autoClear = false; }
        while (l.clock >= l.rate) { l.clock -= l.rate; step(l, x, z); }
      }
      if (saved) { renderer.setRenderTarget(target); renderer.autoClear = clear; renderer.setViewport(viewport); }
    },
    state: () => ({ ripples: layers.ripple.awake > 0, foam: layers.foam.awake > 0, textureMB: (layers.ripple.size ** 2 * 8 + layers.foam.size ** 2 * 4) / 1048576 }),
    dispose() { for (const l of Object.values(layers)) { l.a?.dispose(); l.b?.dispose(); l.material.dispose(); } quad.geometry.dispose(); blank.dispose(); },
  };
  return api;
}
