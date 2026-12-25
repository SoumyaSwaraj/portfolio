// Stage for the combat harness: real sky, terrain, ocean and post when they
// load, plain stand-ins when they do not.
import * as THREE from "three";
import { U, env } from "../js/engine/env.js";
import { createQuality } from "../js/engine/quality.js";
import { heightAt, normalAt, surfaceAt, SEA_Y } from "../js/engine/world-map.js";

const TINT = { water: [0.3, 0.27, 0.2], sand: [0.62, 0.5, 0.34], grass: [0.09, 0.13, 0.045], dirt: [0.24, 0.17, 0.1], rock: [0.24, 0.22, 0.2], snow: [0.8, 0.82, 0.86], asphalt: [0.09, 0.09, 0.09], cobble: [0.28, 0.25, 0.22], wood: [0.3, 0.2, 0.12], ash: [0.1, 0.1, 0.1] };
export async function createStage({ real = true, size = [960, 540] } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("view"), antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(1); renderer.setSize(...size);
  const quality = createQuality(renderer.getContext());
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, size[0] / size[1], 0.3, 5000);
  scene.fog = new THREE.FogExp2(0xffffff, 0.0002);
  const stage = { renderer, quality, scene, camera, parts: {}, errors: [] };
  const load = async (name, path, make) => { if (!real) return; try { const m = await import(path); stage.parts[name] = await make(m); } catch (e) { stage.errors.push(`${name}: ${e.message}`); } };
  await load("sky", "../js/engine/sky.js", m => m.createSky({ scene, renderer, quality }));
  if (!stage.parts.sky) {
    const dir = U.uSunDir.value, sun = new THREE.DirectionalLight(0xffedd2, 4.6);
    sun.position.copy(dir).multiplyScalar(400); scene.add(sun, new THREE.HemisphereLight(0x9fc0ff, 0x6b5a40, 1.3));
    U.uSunColor.value.setRGB(4.4, 3.9, 3.2); U.uSkyColor.value.setRGB(0.5, 0.75, 1.2); U.uHorizonColor.value.setRGB(0.95, 1.05, 1.15); U.uSunGlow.value.setRGB(1.2, 0.9, 0.6);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { d: U.uSunDir, h: U.uHorizonColor, z: U.uSkyColor }, vertexShader: "varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); }", fragmentShader: "varying vec3 v; uniform vec3 d, h, z; void main(){ vec3 r = normalize(v); vec3 c = mix(h, z * 0.8, pow(clamp(r.y, 0.0, 1.0), 0.45)); float s = max(dot(r, d), 0.0); c += vec3(1.0, 0.8, 0.5) * (pow(s, 8.0) * 0.4 + pow(s, 700.0) * 30.0); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}" }));
    dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);
  }
  await load("materials", "../js/engine/materials.js", m => m.loadMaterials({ renderer, quality }));
  await load("terrain", "../js/engine/terrain.js", m => m.createTerrain({ scene, quality, renderer }));
  if (!stage.parts.terrain) {
    const g = new THREE.PlaneGeometry(900, 900, 220, 220).rotateX(-Math.PI / 2), p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), h = heightAt(x, z), t = TINT[surfaceAt(x, z, h)] || TINT.grass, n = 0.8 + 0.4 * Math.abs(Math.sin(x * 1.7) * Math.cos(z * 1.3)); p.setY(i, h); c.set(t.map(v => v * n), i * 3); }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  }
  await load("ocean", "../js/engine/ocean.js", m => m.createOcean({ scene, renderer, quality }));
  if (!stage.parts.ocean) { const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c3a4a, roughness: 0.18, metalness: 0 })); sea.position.y = SEA_Y; scene.add(sea); }
  await load("post", "../js/engine/post.js", m => m.createPipeline({ renderer, scene, camera, quality }));
  if (!stage.parts.post) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.6; }
  stage.parts.post?.resize?.(...size);
  const last = new THREE.Vector3(), velocity = new THREE.Vector3();
  stage.render = dt => {
    U.uTime.value += dt;
    const { sky, terrain, ocean, post } = stage.parts;
    velocity.copy(camera.position).sub(last).divideScalar(Math.max(dt, 1e-3)); last.copy(camera.position);
    sky?.update(dt, camera); terrain?.update(camera.position, velocity, camera, dt); ocean?.update(dt, camera);
    camera.updateMatrixWorld();
    if (post) post.render(dt); else renderer.render(scene, camera);
  };
  /** Draw until the ground around a point has streamed in. */
  stage.settle = async (x, z, limit = 900) => {
    const t = stage.parts.terrain;
    for (let i = 0; i < limit; i++) { terrainOnly(); if (!t || (i > 40 && t.state().patches > 20 && t.ready(x, z) && t.ready(x + 60, z) && t.ready(x, z - 90))) break; await new Promise(r => setTimeout(r, 16)); }
  };
  const still = new THREE.Vector3();
  const terrainOnly = () => stage.parts.terrain?.update(camera.position, still, camera, 1 / 60);
  stage.world = { heightAt, normalAt, surfaceAt, seaAt: (x, z) => stage.parts.ocean?.heightAt?.(x, z) ?? SEA_Y };
  stage.env = env;
  return stage;
}
