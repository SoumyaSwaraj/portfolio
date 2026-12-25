// Bench for everything below the surface. Drive it from the console or a test:
// H.shot([x,y,z], [tx,ty,tz], {hour, frames}), H.stats(), H.play() for a walkable session (?play=1).
import * as THREE from "three";
import { U, env } from "../js/engine/env.js";
import { createUnderwater } from "../js/engine/underwater.js";
import { createQuality } from "../js/engine/quality.js";
import * as W from "../js/engine/world-map.js";
import { createSky } from "../js/engine/sky.js";
import { createShadows } from "../js/engine/shadows.js";
import { createPipeline } from "../js/engine/post.js";
import { createTerrain } from "../js/engine/terrain.js";
import { createOcean } from "../js/engine/ocean.js";
import { createCaves } from "../js/engine/caves.js";

const q = new URLSearchParams(location.search), canvas = document.getElementById("view");
const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: false, powerPreference: "high-performance" });
renderer.info.autoReset = false; renderer.shadowMap.enabled = !q.has("noshadow");
const quality = createQuality(renderer.getContext()), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.12, 6000);
scene.fog = new THREE.Fog(0xffffff, 1, 2000);
const optional = async (path, make) => { try { return make(await import(path)); } catch (e) { if (!q.has("quiet")) console.warn(path, e.message); return null; } };
const sky = createSky({ scene, renderer, quality }); env.paused = true; sky.setHour(+(q.get("hour") ?? 11)); sky.setWeather("clear", true);
const shadows = createShadows({ scene, camera, sun: sky.sun, quality, renderer });
const pipeline = createPipeline({ renderer, scene, camera, quality });
const terrain = createTerrain({ scene, quality, renderer }), ocean = createOcean({ scene, renderer, quality });
const caves = createCaves({ scene, quality, ocean, renderer });
const underwater = createUnderwater({ scene, camera, quality, ocean, sky, pipeline, caves });
const reef = q.has("noreef") ? null : await optional("../js/engine/reef.js", m => m.createReef({ scene, quality, ocean, renderer, caves, underwater }));
const velocity = new THREE.Vector3(), focus = new THREE.Vector3(), timing = { caves: 0, water: 0, reef: 0, n: 0, reefMax: 0, cavesMax: 0 };
function size() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); pipeline.resize(innerWidth, innerHeight); }
size(); addEventListener("resize", size);
function frame(dt) {
  camera.updateMatrixWorld(); focus.copy(camera.position);
  sky.update(dt, camera); ocean.update(dt, camera);
  let t = performance.now(); caves.update(dt, camera); let e = performance.now() - t; timing.caves += e; timing.cavesMax = Math.max(timing.cavesMax, e);
  t = performance.now(); reef?.update(dt, focus, camera); e = performance.now() - t; timing.reef += e; timing.reefMax = Math.max(timing.reefMax, e);
  t = performance.now(); underwater.update(dt); timing.water += performance.now() - t; timing.n++;
  const v = caves.visibility(); terrain.mesh && (terrain.mesh.visible = v.outdoors); ocean.mesh.visible = v.ocean; if (sky.dome) sky.dome.visible = v.outdoors && !U.uDeep.value.x;
  if (v.outdoors) terrain.update(focus, velocity, camera, dt);
  if (!v.inside || v.outdoors) shadows.update();
  pipeline.render(dt);
}
const wait = ms => new Promise(r => setTimeout(r, ms));
window.H = {
  THREE, W, U, env, renderer, scene, camera, terrain, ocean, quality, sky, caves, reef, underwater, pipeline, frame, timing, wait,
  async settle(x = camera.position.x, z = camera.position.z) {
    await terrain.ready(x, z);
    for (let i = 0; i < 400; i++) { terrain.update(camera.position, velocity, camera, 0.03); reef?.update(0.016, camera.position, camera); const s = terrain.state(); if (!s.waiting && !s.arrivals && (!reef || !reef.state().pending) && i > 4) break; await wait(12); }
    ocean.update(0.05, camera); await ocean.ready();
  },
  async shot(from, to, { hour, fov = 60, frames = 5, dt = 0.03, t, cave = false } = {}) {
    if (hour !== undefined) sky.setHour(hour);
    camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...from); camera.lookAt(...to); camera.updateMatrixWorld();
    if (cave) await caves.load(); if (!cave || camera.position.z > -165 || camera.position.z < -290) await H.settle();
    if (t) U.uTime.value = t;
    sky.cut(); pipeline.cut(); renderer.info.reset(); frame(1.5); for (let i = 0; i < frames; i++) { if (i === frames - 1) renderer.info.reset(); frame(dt); }
    return H.stats();
  },
  stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, programs: renderer.info.programs.length, textures: renderer.info.memory.textures, cavesMs: +(timing.caves / timing.n).toFixed(3), reefMs: +(timing.reef / timing.n).toFixed(3), reefMax: +timing.reefMax.toFixed(2), cavesMax: +timing.cavesMax.toFixed(2), waterMs: +(timing.water / timing.n).toFixed(3), caves: caves.state(), water: underwater.state(), reef: reef?.state(), exposure: env.exposure }),
  reset() { timing.caves = timing.water = timing.reef = timing.n = timing.reefMax = timing.cavesMax = 0; },
};
H.booted = true;
