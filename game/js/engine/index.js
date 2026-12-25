// Assembles the renderer and every world system, and runs them in one fixed order.
import * as THREE from "three";
import { U, env } from "./env.js";
import { createQuality } from "./quality.js";
import { createSky } from "./sky.js";
import { createShadows } from "./shadows.js";
import { createPipeline } from "./post.js";
import { createTerrain } from "./terrain.js";
import { createOcean } from "./ocean.js";
import { createRoads } from "./roads.js";
import { createVegetation } from "./vegetation.js";
import { createWildlife } from "./wildlife.js";
import { createFx } from "./fx.js";
import { createAudio } from "./audio.js";
import { createMeter } from "./bench.js";
import { heightAt, normalAt, surfaceAt, groundAt, SEA_Y, MAIN_RADIUS } from "./world-map.js";

export function createEngine({ canvas, scene, camera }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false;
  const quality = createQuality(renderer.getContext());
  const sky = createSky({ scene, renderer, quality });
  const shadows = createShadows({ scene, camera, sun: sky.sun, quality, renderer });
  const pipeline = createPipeline({ renderer, scene, camera, quality });
  const terrain = createTerrain({ scene, quality, renderer });
  const ocean = createOcean({ scene, renderer, quality });
  const roads = createRoads({ scene, quality });
  const vegetation = createVegetation({ scene, quality, renderer });
  const wildlife = createWildlife({ scene, quality, ocean, camera });
  const fx = createFx({ scene, quality, ocean });
  const audio = createAudio();
  const meter = createMeter(renderer);
  // Thunder follows its flash at the speed of sound.
  sky.onStrike = (x, z, d) => audio.play("thunder", { x, y: 300, z, delay: Math.min(6, d / 340), reach: 600 });

  // Solid things near a moving body: trees and boulders from the planting, plus
  // whatever walls the town registers. The wall list is rebuilt only after a few metres.
  let walls = [];
  const near = [], out = [];
  let nx = Infinity, nz = Infinity, count = -1;
  function colliders(x, z, r = 3) {
    if (Math.abs(x - nx) > 6 || Math.abs(z - nz) > 6 || count !== walls.length) {
      nx = x; nz = z; count = walls.length; near.length = 0;
      for (const w of walls) if (w.maxX > x - 16 && w.minX < x + 16 && w.maxZ > z - 16 && w.minZ < z + 16) near.push(w);
    }
    out.length = 0;
    for (const c of vegetation.colliders(x, z, r)) out.push(c);
    for (const w of near) if (w.maxX > x - r && w.minX < x + r && w.maxZ > z - r && w.minZ < z + r) out.push(w);
    return out;
  }
  const world = { heightAt, normalAt, surfaceAt, groundAt, colliders, seaAt: (x, z) => ocean.heightAt(x, z), SEA_Y };

  let fov = camera.fov;
  return {
    renderer, quality, sky, shadows, pipeline, terrain, ocean, roads, vegetation, wildlife, fx, audio, meter, world, env, U,
    setWalls(list) { walls = list; },
    async ready(x, z) {
      // Before the frame loop starts nothing else asks for the shore maps.
      const pump = setInterval(() => ocean.update(0, camera), 60);
      try { await Promise.all([terrain.ready(x, z), vegetation.ready(x, z), ocean.ready()]); } finally { clearInterval(pump); }
    },
    resize(w, h) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      pipeline.resize(w, h);
    },
    /** After gameplay has placed the camera. focus: {x, y, z}; velocity: {x, z}. */
    update(dt, focus, velocity, indoors = false) {
      if (camera.far !== 6000) { camera.far = 6000; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld();
      U.uPlayer.value.set(focus.x, focus.y || 0, focus.z);
      sky.indoors = indoors;
      sky.update(dt, camera);
      terrain.update(focus, velocity, camera, dt);
      roads.update(focus, camera);
      ocean.update(dt, camera);
      vegetation.update(focus, camera, dt);
      wildlife.update(dt, focus, camera.position);
      fx.update(dt);
      audio.listener(camera);
      audio.update(dt, { night: U.uNight.value, rain: env.rain, wind: U.uWind.value.z, indoors, forest: surfaceAt(focus.x, focus.z) === "grass" ? 0.8 : 0.3 });
    },
    render(dt) {
      // A jump in field of view is a cut, not motion: drop the temporal history.
      if (Math.abs(camera.fov - fov) > 12) pipeline.cut();
      fov = camera.fov;
      shadows.update();
      pipeline.render(dt);
    },
    cut() { pipeline.cut(); sky.cut?.(); },
    nearMain: (x, z) => Math.hypot(x, z) < MAIN_RADIUS + 60,
  };
}
