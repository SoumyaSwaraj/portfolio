// Plants, rocks and debris for the endless world. A worker decides where things
// stand and grows the meshes; this file streams cells, picks levels of detail and
// keeps everything in a handful of instanced draws.
import * as THREE from "three";
import { heightAt } from "./world-map.js";
import { TREES, PROPS, DECALS, SPRAY } from "./veg-species.js";
import { TREE_CELL, FLOOR_CELL, STRIDE, landIn, townPlants, setKeepOut, run } from "./veg-scatter.js";
import { growTree, growProp } from "./veg-grow.js";
import { V, BAND, loadFloraTextures, floraTextureBytes, floraMaterial, floraDepth, impostorMaterial, impostorDepth, decalMaterial, floraGeometry, instanced } from "./veg-material.js";
import { createGrass } from "./veg-grass.js";
export { townPlants };

const ROCKY = new Set(["boulder-a", "boulder-b", "slab", "rocks", "cairn"]);
const FINE_CASCADE = 45;  // shadow cascades wider than this only see impostor shadows
const SOLID = { hedge: [0.55, 1.05], stump: [0.34, 0.5], "boulder-a": [0.92, 0.78], "boulder-b": [0.95, 0.45], slab: [0.95, 0.34], wreck: [1.5, 1.2], cairn: [0.62, 1.8] };
const cellKey = (x, z) => (x + 32768) * 65536 + z + 32768;

// ---- Jobs -----------------------------------------------------------------
function createCrew(keepOut) {
  const waiting = new Map(), slow = [];
  let worker = null, next = 1;
  const settle = (id, out) => { const w = waiting.get(id); waiting.delete(id); w?.resolve(out); };
  const fallBack = () => { worker?.terminate(); worker = null; for (const [id, w] of waiting) if (!slow.some(j => j.id === id)) slow.push({ ...w.job, id }); };
  setKeepOut(keepOut);
  try {
    worker = new Worker(new URL("./veg-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => { if (data.id) settle(data.id, data.out); };
    worker.onerror = e => { e.preventDefault(); fallBack(); };
    worker.postMessage({ type: "keepOut", list: keepOut });
  } catch { fallBack(); }
  return {
    get busy() { return waiting.size; },
    get threaded() { return !!worker; },
    run(job) {
      const id = next++;
      return new Promise(resolve => {
        waiting.set(id, { resolve, job });
        if (worker) worker.postMessage({ ...job, id }); else slow.push({ ...job, id });
      });
    },
    slice() { // one job at a time where workers are missing
      const job = slow.shift();
      if (job) settle(job.id, job.type === "grow" ? (job.prop ? growProp(job.prop, job.lod) : growTree(job.tree, job.lod)) : run(job));
    },
    keepOut(list) { setKeepOut(list); worker?.postMessage({ type: "keepOut", list }); },
    dispose() { worker?.terminate(); waiting.clear(); slow.length = 0; },
  };
}

/**
 * keepOut: [{x, z, r}] circles the game wants free of plants.
 * base: folder of nature.bin, for pages outside the game root.
 */
export function createVegetation({ scene, quality, renderer, keepOut = [], base = "assets/nature/" }) {
  const crew = createCrew(keepOut);
  const group = new THREE.Group(); group.name = "vegetation"; group.matrixAutoUpdate = false; scene.add(group);
  let casters = 0; // metres around the viewer in which meshes, not impostors, throw shadows
  const isFine = light => { if (light.right > FINE_CASCADE) return false; if (Math.abs(light.right + 9 - casters) > 1) { casters = light.right + 9; listDirty = true; } return true; };
  let settings = quality.settings, lean = !settings.triplanar, disposed = false;

  // ---- Batches ------------------------------------------------------------
  const materials = {}, depths = { flora: floraDepth({}), rock: floraDepth({ rock: true }), imp: impostorDepth() };
  function makeMaterials() {
    for (const m of Object.values(materials)) m.dispose();
    for (const level of [0, 1]) {
      materials[`tree${level}`] = floraMaterial({ level, lean });
      materials[`prop${level}`] = floraMaterial({ level, lean, prop: true });
      materials[`rock${level}`] = floraMaterial({ level, lean, rock: true });
    }
    materials.imp = impostorMaterial({ smoothViews: settings.taa });
    materials.decal = decalMaterial(DECALS.map(id => SPRAY[id]));
  }
  makeMaterials();
  // A batch is one mesh at one level. `count` are drawn, `cast` more only throw shadows.
  const batches = [];
  function makeBatch(mesh, type, lod, material, depth, capacity) {
    const geometry = floraGeometry(mesh, capacity), object = new THREE.Mesh(geometry, materials[material]);
    const b = { object, geometry, type, lod, material, count: 0, cast: 0, triangles: mesh.index.length / 3, height: mesh.height, radius: mesh.radius };
    object.customDepthMaterial = depth; object.castShadow = false; object.receiveShadow = true; object.frustumCulled = false; object.visible = false; object.matrixAutoUpdate = false;
    object.onBeforeRender = () => { b.geometry.instanceCount = b.count; };
    object.onBeforeShadow = (r, o, camera, light) => { b.geometry.instanceCount = isFine(light) ? b.cast : 0; };
    object.onAfterShadow = () => { b.geometry.instanceCount = b.count; };
    object.name = type + lod;
    group.add(object); batches.push(b);
    return b;
  }
  function reserve(b, need) {
    if (need <= b.geometry.userData.capacity) return;
    const old = b.geometry, g = new THREE.InstancedBufferGeometry();
    for (const k in old.attributes) if (k[0] !== "i") g.setAttribute(k, old.attributes[k]);
    g.setIndex(old.index); instanced(g, Math.ceil(need * 1.5), old.userData.extra);
    old.dispose();
    b.geometry = b.object.geometry = g;
  }
  const treeBatch = TREES.map(() => [null, null]), propBatch = PROPS.map(() => [null, null]);

  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]); instanced(quad, 4096, 1);
  const far = { geometry: quad, count: 0, object: new THREE.Mesh(quad, materials.imp) };
  far.object.name = "tree-impostors"; far.object.frustumCulled = false; far.object.receiveShadow = true; far.object.castShadow = true;
  far.object.customDepthMaterial = depths.imp; far.object.visible = false; far.object.matrixAutoUpdate = false;
  far.object.onBeforeShadow = (r, o, camera, light) => { V.uCast.value = isFine(light) ? casters : 0; };
  const tile = new THREE.InstancedBufferGeometry();
  tile.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  tile.setAttribute("normal", quad.attributes.normal); tile.setIndex([0, 2, 1, 0, 3, 2]); instanced(tile, 1024, 1);
  const decals = { geometry: tile, count: 0, object: new THREE.Mesh(tile, materials.decal) };
  decals.object.name = "ground-decals"; decals.object.frustumCulled = false; decals.object.receiveShadow = true; decals.object.visible = false; decals.object.matrixAutoUpdate = false; decals.object.renderOrder = 1;
  group.add(far.object, decals.object);
  const flush = (b, count) => { const d = b.geometry.userData.data; b.geometry.instanceCount = count; b.object.visible = count > 0; if (count) { d.clearUpdateRanges(); d.addUpdateRange(0, count * d.stride); d.needsUpdate = true; } };

  // ---- Streams ------------------------------------------------------------
  const trees = new Map(), floor = new Map();
  let pending = 0;
  // Two triangles a tree: worth carrying past the preset wherever the GPU allows.
  const treeReach = () => settings.impostor * (lean ? 1 : 1.35), floorReach = () => 26 + settings.scatter * 44;
  const treeDensity = () => settings.trees, floorDensity = () => settings.scatter;
  let farDirty = true, listDirty = true, epoch = 0, farClock = 0;
  const wanted = [];
  function want(store, size, reach, x, z, type) {
    const n = Math.ceil(reach / size), cx = Math.floor(x / size), cz = Math.floor(z / size);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const px = (cx + i) * size, pz = (cz + j) * size, d = Math.hypot(px + size / 2 - x, pz + size / 2 - z);
      if (d > reach + size * 0.7) continue;
      const key = cellKey(cx + i, cz + j);
      if (store.has(key)) continue;
      if (!landIn(px, pz, size)) { store.set(key, { x: px, z: pz, size, state: 2 }); continue; }
      wanted.push({ store, key, type, cx: cx + i, cz: cz + j, px, pz, size, rank: d + (type === "floor" ? 0 : -30) });
    }
  }
  function forget(store, reach, x, z) {
    for (const [key, c] of store) if (c.state === 2 && Math.hypot(c.x + c.size / 2 - x, c.z + c.size / 2 - z) > reach + c.size * 1.6) {
      store.delete(key);
      if (c.trees?.length) farDirty = true;
      if (c.trees || c.props) listDirty = true;
    }
  }
  const byRank = (a, b) => a.rank - b.rank;
  function send(limit) {
    wanted.sort(byRank);
    for (const w of wanted) {
      if (crew.busy >= limit) break;
      const cell = { x: w.px, z: w.pz, size: w.size, state: 1 }, born = epoch; w.store.set(w.key, cell); pending++;
      crew.run({ type: w.type, cx: w.cx, cz: w.cz, density: w.type === "trees" ? treeDensity() : floorDensity() }).then(out => {
        pending--; if (born !== epoch) return;
        Object.assign(cell, out); cell.state = 2; cell.top = -Infinity; cell.low = Infinity;
        for (const list of [cell.trees, cell.rocks, cell.props, cell.decals]) if (list) for (let i = 1; i < list.length; i += STRIDE) { cell.top = Math.max(cell.top, list[i]); cell.low = Math.min(cell.low, list[i]); }
        if (cell.trees?.length) farDirty = true;
        listDirty = true;
      });
    }
    wanted.length = 0;
  }

  // ---- Visibility ---------------------------------------------------------
  const planes = new Float32Array(24), pv = new THREE.Matrix4(), eye = new THREE.Vector3(), looked = new THREE.Vector3(1e9, 0, 0), aim = new THREE.Vector3(), aimed = new THREE.Vector3();
  function frustum(camera) {
    const e = pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    for (let i = 0; i < 6; i++) {
      const row = i >> 1, sign = i & 1 ? -1 : 1, o = i * 4;
      for (let c = 0; c < 4; c++) planes[o + c] = e[c * 4 + 3] + sign * e[c * 4 + row];
      const l = 1 / Math.hypot(planes[o], planes[o + 1], planes[o + 2]);
      for (let c = 0; c < 4; c++) planes[o + c] *= l;
    }
  }
  function inView(x, y, z, r) {
    for (let o = 0; o < 20; o += 4) if (planes[o] * x + planes[o + 1] * y + planes[o + 2] * z + planes[o + 3] < -r) return false;
    return true;
  }
  const MARGIN = 2.2; // lists stay valid while the viewer moves less than this
  function put(b, list, i) {
    reserve(b, b.fill + 1);
    const a = b.geometry.userData.data.array, o = b.fill++ * 8;
    for (let k = 0; k < 8; k++) a[o + k] = list[i + k];
  }
  // Growing a full buffer would lose what this pass already wrote, so size it first.
  function rebuild() {
    for (const b of batches) b.want = b.fill = 0;
    decals.fill = 0;
    for (const phase of [0, 1]) {
      if (phase) for (const b of batches) { reserve(b, b.want); b.fill = 0; }
      const nearTo = V.uNearTo.value, meshTo = V.uMeshTo.value, prop = V.uPropTo.value;
      for (const pass of [0, 1]) { // drawn plants first, then those that only cast
        if (pass && phase) for (const b of batches) b.count = b.fill;
        for (const c of trees.values()) {
          if (!c.trees) continue;
          const dx = Math.max(c.x - eye.x, 0, eye.x - c.x - TREE_CELL), dz = Math.max(c.z - eye.z, 0, eye.z - c.z - TREE_CELL), gap = Math.hypot(dx, dz, Math.max(0, eye.y - c.top - 14));
          if (gap < meshTo + MARGIN) for (let i = 0, t = c.trees; i < t.length; i += STRIDE) {
            const x = t[i], y = t[i + 1], z = t[i + 2], d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
            if (d > meshTo + MARGIN) continue;
            const kind = t[i + 8], s = t[i + 3], h = TREES[kind].h * s, seen = inView(x, y + h / 2, z, h * 0.62 + MARGIN), near = d < nearTo + MARGIN, mid = d > nearTo - BAND - MARGIN;
            for (const lod of [0, 1]) {
              const b = treeBatch[kind][lod];
              if (!b) continue;
              const drawn = seen && (lod ? mid : near);
              if (pass ? lod && !drawn && d < casters : drawn) { if (phase) put(b, t, i); else b.want++; }
            }
          }
          if (!pass && gap < 420) for (let i = 0, t = c.rocks; i < t.length; i += STRIDE) prop3(t, i, prop, phase);
        }
        if (!pass) for (const c of floor.values()) if (c.props && Math.hypot(c.x + 12 - eye.x, c.z + 12 - eye.z) < prop.y * 1.2 + 24 && inView(c.x + 12, (c.top + c.low) / 2, c.z + 12, 19 + (c.top - c.low) / 2)) {
          for (let i = 0, t = c.props; i < t.length; i += STRIDE) prop3(t, i, prop, phase);
          if (phase && c.decals.length) { const a = decals.geometry.userData.data.array, n = Math.min(c.decals.length, a.length - decals.fill * 9); a.set(n < c.decals.length ? c.decals.subarray(0, n) : c.decals, decals.fill * 9); decals.fill += n / 9; }
        }
      }
    }
    for (const b of batches) { b.cast = b.object.castShadow ? b.fill : 0; if (b.isProp) b.count = b.fill; flush(b, b.fill); b.geometry.instanceCount = b.count; }
    decals.count = decals.fill; flush(decals, decals.fill);
  }
  function prop3(t, i, prop, phase) {
    const kind = t[i + 8], s = t[i + 3], x = t[i], y = t[i + 1], z = t[i + 2], d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    const [b0, b1] = propBatch[kind];
    if (!b0 || !b1 || d > prop.y * (0.55 + b1.stone * s) + MARGIN || !inView(x, y, z, b1.radius * s + MARGIN + 2)) return;
    const swap = prop.x * Math.max(s, 0.6);
    if (d < swap + MARGIN) { if (phase) put(b0, t, i); else b0.want++; }
    if (d > swap * 0.75 - MARGIN) { if (phase) put(b1, t, i); else b1.want++; }
  }
  function rebuildFar() {
    let n = 0; for (const c of trees.values()) if (c.trees) n += c.trees.length / STRIDE;
    reserve(far, n);
    const a = far.geometry.userData.data.array; let o = 0;
    for (const c of trees.values()) if (c.trees) { a.set(c.trees, o); o += c.trees.length; }
    far.count = n; flush(far, n); farDirty = false;
  }

  // ---- Settings -----------------------------------------------------------
  const grass = createGrass({ scene: group, renderer, ask: (job, rank) => rank < 400 && crew.busy < 7 ? crew.run(job) : null });
  function configure() {
    const wasLean = lean; settings = quality.settings; lean = !settings.triplanar;
    if (wasLean !== lean) { makeMaterials(); for (const b of batches) b.object.material = materials[b.material]; far.object.material = materials.imp; decals.object.material = materials.decal; }
    V.uMeshTo.value = settings.treeMesh; V.uFarTo.value = treeReach();
    V.uNearTo.value = lean ? -50 : Math.min(52, settings.treeMesh * 0.29);
    V.uPropTo.value.set(lean ? 7 : 16, floorReach());
    grass.configure(settings);
    epoch++; trees.clear(); floor.clear(); farDirty = listDirty = true;
  }
  const unlisten = quality.onChange(configure);
  configure();

  const textures = loadFloraTextures(settings, base, quality.hardware?.touch);
  // Reduced meshes first: with them and the impostors the world is already whole.
  const jobs = [];
  for (const lod of [1, 0]) {
    TREES.forEach((t, i) => { if (lod || !lean) jobs.push(crew.run({ type: "grow", tree: i, lod }).then(mesh => { if (disposed) return; const b = makeBatch(mesh, t.id, lod, `tree${lod}`, depths.flora, 48); b.object.castShadow = lod === 1; treeBatch[i][lod] = b; listDirty = true; })); });
    PROPS.forEach((id, i) => jobs.push(crew.run({ type: "grow", prop: id, lod }).then(mesh => {
      if (disposed) return;
      const rock = ROCKY.has(id), b = makeBatch(mesh, id, lod, `${rock ? "rock" : "prop"}${lod}`, rock ? depths.rock : depths.flora, 48);
      b.isProp = true; b.stone = rock ? 1.9 : 0.45; b.object.castShadow = id !== "fern" && id !== "rocks"; propBatch[i][lod] = b; listDirty = true;
    })));
  }
  const grown = Promise.all(jobs);
  let loaded = false, wake = null;
  const booted = Promise.all([textures, grown]).then(() => { loaded = true; });
  group.visible = false; textures.then(() => { group.visible = true; });

  // ---- Colliders ----------------------------------------------------------
  const pool = [], hits = [];
  function collect(list, x, z, r, solid) {
    for (let i = 0; i < list.length; i += STRIDE) {
      const kind = list[i + 8], s = list[i + 3]; let cr, ch;
      if (solid) { const t = TREES[kind]; if (!t.trunk) continue; cr = t.trunk * s; ch = t.h * s; }
      else { const q = SOLID[PROPS[kind]]; if (!q || s < 0.4) continue; cr = q[0] * s; ch = q[1] * s; }
      const dx = list[i] - x, dz = list[i + 2] - z;
      if (dx * dx + dz * dz > (r + cr) * (r + cr)) continue;
      const hit = pool[hits.length] ??= { x: 0, z: 0, r: 0, h: 0, y: 0, tree: false };
      hit.x = list[i]; hit.z = list[i + 2]; hit.r = cr; hit.h = ch; hit.y = list[i + 1]; hit.tree = solid;
      hits.push(hit);
    }
  }

  const ahead = new THREE.Vector3(), before = new THREE.Vector3(NaN), speed = new THREE.Vector3();
  let worst = 0, last = 0, running = 0;
  function stream(x, z, altitude) {
    want(trees, TREE_CELL, treeReach(), x + ahead.x, z + ahead.z, "trees");
    if (altitude < floorReach() * 1.2) want(floor, FLOOR_CELL, floorReach(), x + ahead.x * 0.5, z + ahead.z * 0.5, "floor");
    send(6);
    if (!crew.threaded) crew.slice();
  }
  let step = 0;
  return {
    group,
    get materials() { return [...Object.values(materials), ...grass.materials]; },
    /** Resolves once meshes, textures and the cells around a point are in place. */
    async ready(x, z) {
      await booted;
      for (;;) {
        if (performance.now() - running > 200) { ahead.set(0, 0, 0); stream(x, z, 0); grass.stream(x, z, 0, ahead); }
        const settled = (store, size, r) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const c = store.get(cellKey(Math.floor(x / size) + i, Math.floor(z / size) + j)); if (!c || c.state < 2) return false; } return true; };
        if (settled(trees, TREE_CELL, 1) && settled(floor, FLOOR_CELL, 1) && grass.held >= 4) return;
        await new Promise(resolve => { wake = resolve; setTimeout(resolve, crew.threaded ? 25 : 0); });
      }
    },
    update(focus, camera, dt) {
      const start = running = performance.now();
      eye.setFromMatrixPosition(camera.matrixWorld); V.uEye.value.copy(eye);
      if (before.x === before.x && dt > 0) speed.lerp(ahead.copy(eye).sub(before).divideScalar(dt).clampLength(0, 120), Math.min(1, dt * 2));
      before.copy(eye); ahead.copy(speed).multiplyScalar(2.2); ahead.y = 0;
      const ground = heightAt(eye.x, eye.z), altitude = Math.max(0, eye.y - Math.max(ground, -3));
      // One kind of upkeep per frame keeps the cost flat.
      switch (step = (step + 1) % 6) {
        case 0: stream(eye.x, eye.z, altitude); break;
        case 2: forget(trees, treeReach(), eye.x, eye.z); break;
        case 4: forget(floor, floorReach() * 1.3, eye.x, eye.z); break;
        default: grass.stream(eye.x, eye.z, altitude, ahead);
      }
      if (farDirty && (farClock += dt) > 0.18) { farClock = 0; rebuildFar(); }
      camera.getWorldDirection(aim);
      if (loaded && (listDirty || looked.distanceToSquared(eye) > 1.2 || aim.dot(aimed) < 0.9992)) {
        looked.copy(eye); aimed.copy(aim); listDirty = false;
        frustum(camera); rebuild(); grass.cull(eye, inView, altitude);
      }
      if (!crew.threaded) crew.slice();
      last = performance.now() - start; worst = Math.max(last, worst * 0.995);
    },
    /** Trunks, boulders, hedges near a point: reused {x, z, r, h, y, tree} records. Copy what you keep. */
    colliders(x, z, r = 3) {
      hits.length = 0;
      for (let i = Math.floor((x - r - 2) / TREE_CELL); i <= Math.floor((x + r + 2) / TREE_CELL); i++) for (let j = Math.floor((z - r - 2) / TREE_CELL); j <= Math.floor((z + r + 2) / TREE_CELL); j++) {
        const c = trees.get(cellKey(i, j)); if (c?.trees) { collect(c.trees, x, z, r, true); collect(c.rocks, x, z, r, false); }
      }
      for (let i = Math.floor((x - r - 1) / FLOOR_CELL); i <= Math.floor((x + r + 1) / FLOOR_CELL); i++) for (let j = Math.floor((z - r - 1) / FLOOR_CELL); j <= Math.floor((z + r + 1) / FLOOR_CELL); j++) {
        const c = floor.get(cellKey(i, j)); if (c?.props) collect(c.props, x, z, r, false);
      }
      return hits;
    },
    /** Replaces the keep-out circles and replants. */
    clearings(list) { crew.keepOut(list); epoch++; trees.clear(); floor.clear(); grass.configure(settings); farDirty = listDirty = true; },
    state() {
      const live = batches.filter(b => b.count), draws = live.length + (far.count > 0) + (decals.count > 0) + grass.layers.filter(l => l.count).length;
      let triangles = far.count * 2 + decals.count * 2, meshes = 0;
      for (const b of live) { triangles += b.count * b.triangles; if (!b.isProp) meshes += b.count; }
      let blades = 0; for (const l of grass.layers) if (l.count) { const n = l.mesh.geometry.instanceCount * l.mesh.geometry.index.count / 3; triangles += n; blades += n; }
      return { ready: loaded, pending: pending + crew.busy, treeCells: trees.size, floorCells: floor.size, trees: far.count, meshes, props: live.reduce((n, b) => n + (b.isProp ? b.count : 0), 0), decals: decals.count,
        draws, triangles: Math.round(triangles), grassTriangles: Math.round(blades), casters: batches.reduce((n, b) => n + (b.isProp ? 0 : b.cast), 0), ms: last, worstMs: worst, threaded: crew.threaded, textureMB: (floraTextureBytes() + grass.bytes) / 1048576 };
    },
    dispose() {
      disposed = true; unlisten(); crew.dispose(); grass.dispose(); scene.remove(group);
      for (const b of [...batches, far, decals]) b.geometry.dispose();
      for (const m of [...Object.values(materials), ...Object.values(depths)]) m.dispose();
      for (const k of ["uFlora", "uFloraN", "uImp", "uImpN", "uBark", "uBarkN"]) { V[k].value?.dispose(); V[k].value = null; }
    },
  };
}
