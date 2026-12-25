// Rain streaks, ground splashes and lightning bolts. Everything is pooled: one
// instanced draw each, moved in the vertex shader.
import * as THREE from "three";
import { U, envUniforms } from "./env.js";
import { heightAt, SEA_Y } from "./world-map.js";

const RAIN_VERT = `
attribute vec4 seed;
uniform float uTime, uAmount; uniform vec3 uVelocity; uniform vec3 uDrift;
varying float vA; varying vec2 vQ;
void main() {
  vec3 box = vec3(44.0, 26.0, 44.0);
  vec3 fall = uVelocity * (0.85 + 0.3 * seed.w);
  vec3 p = seed.xyz * box + fall * uTime;
  p = mod(p - cameraPosition, box) - box * 0.5;
  float near = length(p.xz);
  vec3 along = normalize(fall - uDrift) , side = normalize(cross(along, p));
  float len = 0.55 + 0.35 * seed.w;
  p += along * position.y * len + side * position.x * (0.006 + near * 0.0009);
  vA = step(seed.w * 0.999, uAmount) * smoothstep(22.0, 12.0, near) * smoothstep(0.6, 2.2, near);
  vQ = position.xy;
  gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p + cameraPosition, 1.0);
}`;
const RAIN_FRAG = `
precision highp float;
uniform vec3 uSkyColor, uHorizonColor, uSunColor;
varying float vA; varying vec2 vQ;
void main() {
  float a = (1.0 - vQ.x * vQ.x * 4.0) * (1.0 - vQ.y * vQ.y * 4.0);
  gl_FragColor = vec4(uHorizonColor * 1.25 + uSkyColor * 0.4 + uSunColor * 0.1, a * vA * 0.20);
}`;
const SPLASH_VERT = `
attribute vec4 slot; // x, y, z, birth
uniform float uTime; varying vec2 vQ; varying float vT; varying float vUp;
void main() {
  vT = (uTime - slot.w) / 0.34; vQ = position.xy * 2.0; vUp = position.z;
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  float s = 0.022 + 0.05 * vT;
  vec3 p = slot.xyz + (position.z > 0.5 ? r * position.x * s * 1.5 + vec3(0.0, (position.y + 0.5) * s * 1.9, 0.0) : vec3(position.x, 0.0, position.y) * s * 2.6 + vec3(0.0, 0.015, 0.0));
  gl_Position = vT < 0.0 || vT > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SPLASH_FRAG = `
precision highp float;
uniform vec3 uSkyColor, uHorizonColor; varying vec2 vQ; varying float vT, vUp;
void main() {
  float a;
  if (vUp > 0.5) { float x = abs(vQ.x), y = vQ.y * 0.5 + 0.5, arc = abs(y - (1.0 - x * x) * (0.4 + 0.6 * vT)); a = smoothstep(0.16, 0.0, arc) * step(0.25, fract(x * 5.3 + 0.2)) * (1.0 - vT); }
  else { float d = length(vQ); a = smoothstep(0.22, 0.0, abs(d - 0.75)) * (1.0 - vT) * 0.7; }
  gl_FragColor = vec4(uHorizonColor * 1.2 + uSkyColor * 0.5, a * 0.5);
}`;
const BOLT_VERT = `
attribute vec3 next; attribute float side; varying float vSide;
void main() {
  vec4 a = viewMatrix * vec4(position, 1.0), b = viewMatrix * vec4(next, 1.0);
  vec2 d = normalize(b.xy / -b.z - a.xy / -a.z + 1e-6);
  float w = (0.35 + -a.z * 0.0016) * abs(side); vSide = sign(side);
  a.xy += vec2(-d.y, d.x) * w * vSide; gl_Position = projectionMatrix * a;
}`;
const BOLT_FRAG = `
precision highp float; uniform float uGlow; varying float vSide;
void main() { float c = 1.0 - abs(vSide); gl_FragColor = vec4(vec3(0.62, 0.74, 1.0) * uGlow * (c * c * 34.0 + c * 3.0), 1.0); }`;

export function createRain({ scene, quality }) {
  const velocity = new THREE.Vector3(0, -9, 0), drift = new THREE.Vector3(), last = new THREE.Vector3();
  const plain = { transparent: true, depthWrite: false, toneMapped: false };
  const uniforms = { ...envUniforms(), uAmount: { value: 0 }, uVelocity: { value: velocity }, uDrift: { value: drift } };
  const quadGeo = new THREE.InstancedBufferGeometry();
  quadGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  quadGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const MAX = 6000, seeds = new Float32Array(MAX * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  quadGeo.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  const streaks = new THREE.Mesh(quadGeo, new THREE.ShaderMaterial({ name: "rain", uniforms, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, ...plain, side: THREE.DoubleSide }));
  streaks.frustumCulled = false; streaks.renderOrder = 20; streaks.visible = false;

  const SPLASH = 160, slots = new THREE.InstancedBufferAttribute(new Float32Array(SPLASH * 4).fill(-99), 4);
  slots.setUsage(THREE.DynamicDrawUsage);
  const crown = new THREE.InstancedBufferGeometry();
  crown.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 1, 0.5, -0.5, 1, 0.5, 0.5, 1, -0.5, 0.5, 1]), 3));
  crown.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]);
  crown.setAttribute("slot", slots);
  crown.instanceCount = SPLASH;
  const splashes = new THREE.Mesh(crown, new THREE.ShaderMaterial({ name: "rain-splash", uniforms, vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, ...plain, side: THREE.DoubleSide }));
  splashes.frustumCulled = false; splashes.renderOrder = 19; splashes.visible = false;

  const SEG = 220, verts = new Float32Array(SEG * 9), nexts = new Float32Array(SEG * 9), sides = new Float32Array(SEG * 3), index = [];
  const bolt = new THREE.BufferGeometry();
  for (let i = 0; i < SEG - 1; i++) { const a = i * 3, b = a + 3; index.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1); }
  bolt.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  bolt.setAttribute("next", new THREE.BufferAttribute(nexts, 3));
  bolt.setAttribute("side", new THREE.BufferAttribute(sides, 1));
  bolt.setIndex(index);
  const boltMat = new THREE.ShaderMaterial({ name: "lightning", uniforms: { uGlow: { value: 0 } }, vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, ...plain, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const boltMesh = new THREE.Mesh(bolt, boltMat);
  boltMesh.frustumCulled = false; boltMesh.renderOrder = -4; boltMesh.visible = false;
  scene.add(streaks, splashes, boltMesh);

  let cursor = 0, spawn = 0, n = 0;
  function put(x, y, z, nx, ny, nz, width) {
    if (n >= SEG) return;
    for (let k = 0; k < 3; k++) {
      const o = (n * 3 + k) * 3;
      verts[o] = x; verts[o + 1] = y; verts[o + 2] = z; nexts[o] = nx; nexts[o + 1] = ny; nexts[o + 2] = nz;
      sides[n * 3 + k] = k === 1 ? 0 : (k - 1) * width;
    }
    n++;
  }
  function branch(x, y, z, floor, width, spread, steps) {
    const drop = (y - floor) / steps;
    let dx = (Math.random() - 0.5) * spread, dz = (Math.random() - 0.5) * spread;
    put(x, y, z, x, y - 1, z, 0);
    for (let i = 0; i < steps && n < SEG - 2; i++) {
      dx = dx * 0.55 + (Math.random() - 0.5) * spread; dz = dz * 0.55 + (Math.random() - 0.5) * spread;
      const px = x, py = y, pz = z;
      x += dx; y -= drop * (0.6 + Math.random() * 0.8); z += dz;
      put(px, py, pz, x, y, z, width * (1 - 0.6 * i / steps));
      if (width > 0.6 && y > floor + 110 && Math.random() < 0.12 && n < SEG - 24) { forks.push(x, y, z); }
    }
    put(x, floor, z, x, floor - 1, z, 0);
  }
  const forks = [];
  return {
    boltMat,
    strike(x, z) {
      n = 0; forks.length = 0;
      const floor = Math.max(SEA_Y, heightAt(x, z));
      branch(x, 300, z, floor, 1, 16, 70);
      for (let i = 0; i < forks.length && n < SEG - 20; i += 3) branch(forks[i], forks[i + 1], forks[i + 2], Math.max(floor + 20, forks[i + 1] - 40 - Math.random() * 110), 0.45, 15, 16);
      for (; n < SEG;) put(x, floor, z, x, floor - 1, z, 0);
      bolt.attributes.position.needsUpdate = bolt.attributes.next.needsUpdate = bolt.attributes.side.needsUpdate = true;
    },
    glow(v) { boltMat.uniforms.uGlow.value = v; boltMesh.visible = v > 0.004; },
    update(dt, camera, amount) {
      const e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14];
      const particles = quality.settings.particles;
      uniforms.uAmount.value = amount;
      streaks.visible = splashes.visible = amount > 0.01;
      if (dt > 0) { drift.set((x - last.x) / dt, (y - last.y) / dt, (z - last.z) / dt).clampLength(0, 40).multiplyScalar(0.35); }
      last.set(x, y, z);
      if (!streaks.visible) return;
      quadGeo.instanceCount = Math.min(MAX, Math.round(4200 * particles));
      const w = U.uWind.value;
      velocity.set(w.x * w.z * 5, -10.5, w.y * w.z * 5);
      spawn = Math.min(6, spawn + dt * amount * 260 * Math.min(1, particles));
      if (y > 60) spawn = 0;
      let touched = false;
      while (spawn >= 1) {
        spawn--;
        const a = Math.random() * 6.2832, r = 1.5 + 15 * Math.sqrt(Math.random()), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        slots.setXYZW(cursor, px, Math.max(SEA_Y, heightAt(px, pz)), pz, U.uTime.value);
        cursor = (cursor + 1) % SPLASH; touched = true;
      }
      if (touched) slots.needsUpdate = true;
    },
  };
}
