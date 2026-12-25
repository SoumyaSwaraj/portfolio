// Grass that costs the CPU nothing per blade. Patches near the viewer are drawn
// as instances, and the vertex shader finds each tuft's place, height, species
// and colour from a small wrapping map of the ground.
import * as THREE from "three";
import { bindEnv } from "./env.js";
import { rng } from "./world-map.js";
import { TILE } from "./veg-scatter.js";
import { CARDS, SPRAY } from "./veg-species.js";
import { V, WIND_GLSL, TINT_GLSL, LEAF_LIGHT_GLSL } from "./veg-material.js";

const HEAD = `
attribute vec4 aRoot;
attribute vec2 aPatch;
uniform highp sampler2D uGround;
uniform vec3 uEye, uPlayer;
uniform vec4 uWind, uLay;          // patch size, tufts per side, thinning start, end
uniform float uTime, uMapSize, uSpacing;
varying vec4 vBlade;                // along, dryness, tint, sky visibility
varying vec3 vBladeCol;
varying vec2 vTex;
${WIND_GLSL}
vec4 hash4(vec3 p) { vec4 q = fract(vec4(p.xyzx) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
// What the ground shader shows here on average, so far grass melts into it.
vec3 fieldColour(float dry, float tint) {
  vec3 green = mix(vec3(0.080, 0.112, 0.025), vec3(0.146, 0.143, 0.033), tint);
  vec3 straw = mix(vec3(0.126, 0.123, 0.045), vec3(0.204, 0.158, 0.060), tint);
  return mix(green, straw, dry);
}
struct Tuft { vec3 at; vec3 up; vec4 r; float keep; float kind; float dry; float tint; float dist; };
Tuft tuft() {
  Tuft t;
  float per = uLay.y, id = mod(float(gl_InstanceID), per * per);
  vec2 g = vec2(mod(id, per), floor(id / per));
  t.r = hash4(vec3(mod(aPatch / uLay.x, 512.0), id));
  vec2 p = aPatch + (g + t.r.xy) * uLay.x / per, uv = p / (uSpacing * uMapSize);
  vec4 m = textureLod(uGround, uv, 0.0);
  float e = 1.0 / uMapSize;
  t.up = normalize(vec3(m.x - textureLod(uGround, uv + vec2(e, 0.0), 0.0).x, uSpacing, m.x - textureLod(uGround, uv + vec2(0.0, e), 0.0).x));
  float code = texelFetch(uGround, ivec2(mod(floor(p / uSpacing), uMapSize)), 0).z;
  t.kind = floor(code * 0.5 + 0.001); t.dry = clamp(code - t.kind * 2.0, 0.0, 1.0); t.tint = m.w;
  t.at = vec3(p.x, m.x, p.y); t.dist = distance(t.at, uEye);
  float cover = m.y * (1.0 - smoothstep(uLay.z, uLay.w, t.dist));
  t.keep = smoothstep(0.0, 0.22, cover - t.r.z * 0.8 - 0.03);
  return t;
}`;

const BLADE = `
  Tuft T = tuft();
  float kind = T.kind, along = position.y, rnd = position.z;
  // meadow, dune, daisy, poppy, heather, reed, lawn
  float tall = kind < 0.5 ? 0.50 : kind < 1.5 ? 0.62 : kind < 2.5 ? 0.33 : kind < 3.5 ? 0.42 : kind < 4.5 ? 0.20 : kind < 5.5 ? 0.60 : kind < 6.5 ? 0.075 : 0.12;
  float stand = (kind > 0.5 && kind < 1.5 ? 0.0 : 1.0) * tall * (0.55 + 0.75 * aRoot.w) * (0.62 + 0.55 * T.r.w + 0.35 * (T.tint - 0.5)) * T.keep;
  float turnA = T.r.w * 40.0, c0 = cos(turnA), s0 = sin(turnA);
  vec2 off = mat2(c0, s0, -s0, c0) * aRoot.xy * (kind > 5.5 ? 1.25 : kind > 0.5 && kind < 1.5 ? 0.6 : 1.0);
  vec2 lean = vec2(cos(aRoot.z + turnA), sin(aRoot.z + turnA));
  float curl = (0.25 + 0.75 * rnd) * (kind > 5.5 ? 0.5 : 1.0);
  vec2 wind = uWind.xy * uWind.z * (0.18 + 1.05 * gust(T.at.xz, uTime, uWind));
  wind += 0.05 * (0.4 + uWind.z) * vec2(sin(uTime * 3.1 + T.r.x * 30.0 + rnd * 9.0), cos(uTime * 2.7 + T.r.y * 30.0 + rnd * 7.0));
  vec2 away = T.at.xz + off - uPlayer.xz; float gap = length(away), press = smoothstep(0.85, 0.15, gap) * step(abs(T.at.y - uPlayer.y), 1.4);
  vec2 bow = lean * curl * 0.62 + wind * 1.25 + away / max(gap, 0.05) * press * 1.3;
  float drop = clamp(length(bow), 0.0, 1.35);
  vec3 blade = vec3(0.0);
  blade.xz = off + bow * stand * along * along * (1.0 - 0.18 * drop);
  blade.y = stand * along * (1.0 - 0.34 * drop * along) * (1.0 - 0.45 * press);
  blade.y -= dot(T.up.xz, blade.xz) / T.up.y + 0.02;
  vec2 across = vec2(-lean.y, lean.x);
  // Blades never get thinner than a pixel can hold, so distant grass does not sparkle.
  float wide = (kind < 0.5 ? 0.0044 : kind < 1.5 ? 0.0042 : kind > 5.5 ? 0.0034 : 0.0042) * (0.7 + 0.6 * rnd) * (1.0 + T.dist * 0.085) * THICK;
  vec3 toEye = normalize(uEye - T.at);
  vec2 flat2 = normalize(vec2(-toEye.z, toEye.x)); across = normalize(mix(across, dot(across, flat2) < 0.0 ? -flat2 : flat2, 0.45));
  blade.xz += across * position.x * wide * (1.0 - along * along * 0.92) * step(0.001, T.keep);
  vec3 grassAt = T.at + blade;
  vec3 face = normalize(vec3(lean.x, 0.55 + drop * along, lean.y));
  vec3 grassN = normalize(T.up * 1.15 + face * 0.55 + vec3(across.x, 0.0, across.y) * position.x * 0.45);
  float fade = smoothstep(uLay.z * 0.55, uLay.w, T.dist);
  float dry = clamp(T.dry * 0.8 + (kind > 0.5 && kind < 1.5 ? 0.35 : 0.0) + smoothstep(0.86, 1.0, rnd) * 0.7, 0.0, 1.0);
  vec3 field = fieldColour(dry, T.tint);
  vBladeCol = mix(field * mix(0.62, 1.55, along) * (0.78 + 0.44 * rnd), field * 1.05, fade);
  vBlade = vec4(along, dry, T.tint, mix(mix(0.28, 1.0, smoothstep(0.0, 0.75, along)), 0.9, fade));
  vTex = vec2(0.0);`;

const CARD = `
  Tuft T = tuft();
  int species = int(T.kind + 0.5);
  float show = T.keep, lot = fract(T.r.x * 7.31 + T.r.y * 3.7);
  if (species == 6) { species = lot < 0.10 ? 8 : 0; show *= lot < 0.10 ? 0.32 : 0.0; }
  else if (species == 7) species = 9;
  else if ((species == 2 || species == 3) && lot < 0.62) species = 0;          // flowers stand in loose drifts
  else if (species == 4 && lot < 0.35) species = 0;
  if (species == 0 && show > 0.35) species = lot < T.dry * 0.30 ? 7 : lot > 0.92 ? 8 : lot > 0.78 ? 6 : 0;
  vec4 cell = uCells[species];
  vec2 size = species == 9 ? vec2(0.88, 0.86) : species == 8 ? vec2(0.60, 0.50) : species == 7 ? vec2(1.15, 0.90) : species == 6 ? vec2(0.98, 0.98) : species == 0 ? vec2(1.10, 0.86) : species == 1 ? vec2(1.15, 0.98) : species == 2 ? vec2(0.62, 0.52) : species == 3 ? vec2(0.6, 0.62) : species == 4 ? vec2(0.86, 0.60) : vec2(0.36, 1.45);
  size *= (0.66 + 0.6 * T.r.w) * show;
  float a0 = T.r.w * 25.0 + aRoot.z, along = position.y; vec2 dir = vec2(cos(a0), sin(a0));
  vec2 wind = uWind.xy * uWind.z * (0.15 + 0.95 * gust(T.at.xz, uTime, uWind)) + 0.03 * vec2(sin(uTime * 2.3 + T.r.x * 30.0), cos(uTime * 2.0 + T.r.y * 30.0));
  vec2 away = T.at.xz - uPlayer.xz; float gap = length(away), press = smoothstep(1.0, 0.2, gap) * step(abs(T.at.y - uPlayer.y), 1.4);
  vec2 bow = wind * (species == 4 ? 0.25 : 0.8) + away / max(gap, 0.05) * press * 0.9;
  vec3 blade = vec3(dir.x * position.x * size.x * 0.5, along * size.y * (1.0 - 0.35 * press), dir.y * position.x * size.x * 0.5);
  blade.xz += bow * along * along * size.y;
  blade.y -= dot(T.up.xz, blade.xz) / T.up.y + 0.03;
  vec3 grassAt = T.at + blade;
  vec3 grassN = normalize(T.up + vec3(dir.x, 0.0, dir.y) * position.x * 0.45);
  float fade = smoothstep(uLay.z * 0.55, uLay.w, T.dist);
  vBlade = vec4(along, clamp(T.dry, 0.0, 1.0) * (species == 0 || species == 6 || species == 8 ? 0.7 : 0.15), T.tint, mix(mix(0.35, 1.0, smoothstep(0.0, 0.6, along)), 0.9, fade));
  vBladeCol = vec3(fade);
  vTex = vec2(mix(cell.x, cell.z, position.x * 0.5 + 0.5), mix(cell.w, cell.y, along));`;

function material(uniforms, card, thick) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, side: THREE.DoubleSide });
  m.defines = { ...m.defines, THICK: thick.toFixed(2) };
  m.onBeforeCompile = shader => {
    bindEnv(shader); Object.assign(shader.uniforms, uniforms, { uEye: V.uEye, uFlora: V.uFlora });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${HEAD}\n${card ? `uniform vec4 uCells[${CARDS.length}];` : ""}`)
      .replace("#include <beginnormal_vertex>", `${card ? CARD : BLADE}\nvec3 objectNormal = grassN;`)
      .replace("#include <begin_vertex>", "vec3 transformed = grassAt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nif (T.keep <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uWet; varying vec4 vBlade; varying vec3 vBladeCol; varying vec2 vTex;\n${card ? `uniform sampler2D uFlora;\n${TINT_GLSL}` : ""}`)
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT_GLSL}`)
      .replace("#include <map_fragment>", `${card ? `
        vec4 t = texture2D(uFlora, vTex);
        if (t.a < 0.5) discard;
        diffuseColor.rgb = dressLeaf(t.rgb, vBlade.z, vBlade.y) * mix(0.95, 0.8, vBladeCol.x);` : "diffuseColor.rgb = vBladeCol;"}
        diffuseColor.rgb *= 1.0 - 0.3 * uWet; gThin = 0.75 * vBlade.x;`)
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vBlade.w; reflectedLight.indirectSpecular *= vBlade.w * vBlade.w * 0.6; reflectedLight.directDiffuse *= 0.35 + 0.65 * vBlade.w; reflectedLight.directSpecular *= vBlade.w * vBlade.w * 0.7;");
  };
  m.customProgramCacheKey = () => `veg-grass-${card}-${thick}`;
  return m;
}

function bladeGeometry(blades, rows) {
  const rand = rng(99), p = [], root = [], index = [];
  for (let b = 0; b < blades; b++) {
    const a = rand() * 6.283, r = Math.sqrt(rand()) * 0.3, yaw = rand() * 6.283, h = rand(), rnd = rand(), base = p.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      for (const s of i === rows ? [0] : [-1, 1]) { p.push(s, t, rnd); root.push(Math.cos(a) * r, Math.sin(a) * r, yaw, h); }
      if (i === rows) index.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2);
      else if (i) { const k = base + i * 2; index.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    }
  }
  return pack(p, root, index);
}
function cardGeometry() {
  const p = [], root = [], index = [];
  for (let c = 0; c < 2; c++) { const k = p.length / 3; for (const [x, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { p.push(x, y, 0); root.push(0, 0, c * 1.45, 0); } index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  return pack(p, root, index);
}
function pack(p, root, index) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(p.length), 3));
  g.setAttribute("aRoot", new THREE.Float32BufferAttribute(root, 4));
  g.setIndex(index);
  return g;
}

/** `ask(job, priority) → Promise` runs a planting job. */
export function createGrass({ scene, renderer, ask }) {
  const uniforms = { uGround: { value: null }, uMapSize: { value: 128 }, uSpacing: { value: 1 } };
  const cells = { uCells: { value: CARDS.map(id => { const [a, b, c, d] = SPRAY[id], q = 0.004; return new THREE.Vector4(a + q, b + q, c - q, d - 0.0015); }) } };
  const layers = [], place = new THREE.Vector2();
  let tiles = [], side = 4, reach = 0, epoch = 0, held = 0;

  function layer(card, patch, per, start, end, geometry, thick = 1) {
    const g = geometry, max = Math.ceil((2 * end / patch + 2) ** 2 * 0.62), data = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2, false, per * per);
    data.setUsage(THREE.DynamicDrawUsage); g.setAttribute("aPatch", data); g.instanceCount = 0;
    const u = { ...uniforms, ...(card ? cells : {}), uLay: { value: new THREE.Vector4(patch, per, start, end) } };
    const mesh = new THREE.Mesh(g, material(u, card, thick));
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = card ? "grass-cards" : "grass-blades";
    mesh.renderOrder = 2; // after the ground and trunks, which hide much of it
    scene.add(mesh);
    layers.push({ mesh, data, max, patch, per, end, count: 0 });
  }
  function clear() {
    for (const l of layers) { scene.remove(l.mesh); l.mesh.geometry.dispose(); l.mesh.material.dispose(); }
    layers.length = 0;
    uniforms.uGround.value?.dispose();
  }
  function configure(s) {
    clear(); epoch++;
    reach = s.grassDistance; side = reach > 58 ? 8 : 4;
    const n = side * TILE, map = new THREE.DataTexture(new Uint16Array(n * n * 4), n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
    uniforms.uGround.value = map; uniforms.uMapSize.value = n;
    renderer.initTexture(map);
    tiles = Array.from({ length: side * side }, () => ({ tx: NaN, tz: NaN, state: 0, any: false }));
    held = 0;
    const lean = s.grass < 0.4, near = Math.min(20, 6 + reach * 0.17);
    layer(false, 4, Math.round(4 * Math.sqrt(2.6 + 5 * s.grass)), near * 0.4, near, bladeGeometry(lean ? 8 : 12, s.grass > 0.7 ? 3 : 2), lean ? 1.5 : 1);
    layer(true, 8, Math.round(8 * Math.sqrt(1.1 + 2.6 * s.grass)), reach * 0.34, reach, cardGeometry());
  }

  const half = new Uint16Array(TILE * TILE * 4), stamp = new THREE.DataTexture(half, TILE, TILE, THREE.RGBAFormat, THREE.HalfFloatType);
  function arrive(tile, out) {
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(out.data[i]);
    const wrap = v => ((v % side) + side) % side;
    renderer.copyTextureToTexture(stamp, uniforms.uGround.value, null, place.set(wrap(tile.tx) * TILE, wrap(tile.tz) * TILE));
    tile.state = 2; tile.any = out.any; held++;
  }
  const at = (tx, tz) => tiles[(((tz % side) + side) % side) * side + ((tx % side) + side) % side];
  const arrivals = [];

  return {
    configure, layers,
    /** Keeps the ground map centred. Returns the number of tiles still missing. */
    stream(x, z, altitude, ahead) {
      while (arrivals.length) {
        const [tile, out, id] = arrivals.shift();
        if (id === tile.id) { arrive(tile, out); break; }
      }
      if (altitude > reach * 1.4) return 0;
      const cx = Math.round((x + ahead.x) / TILE), cz = Math.round((z + ahead.z) / TILE), h = side / 2;
      let missing = 0;
      for (let tz = cz - h; tz < cz + h; tz++) for (let tx = cx - h; tx < cx + h; tx++) {
        const tile = at(tx, tz);
        if (tile.tx === tx && tile.tz === tz) { if (tile.state < 2) missing++; continue; }
        const gap = Math.hypot((tx + 0.5) * TILE - x, (tz + 0.5) * TILE - z);
        missing++;
        const id = tile.id = (tile.id || 0) + 1, born = epoch;
        const job = ask({ type: "ground", cx: tx, cz: tz, spacing: 1 }, gap * 0.6);
        if (!job) { tile.id--; continue; }
        if (tile.state === 2) held--;
        tile.tx = tx; tile.tz = tz; tile.state = 1;
        job.then(out => { if (born === epoch) arrivals.push([tile, out, id]); });
      }
      return missing;
    },
    /** Lists the patches worth drawing: near, in view and over ground that grows something. */
    cull(eye, inView, altitude) {
      for (const l of layers) {
        let n = 0; const { patch, end, data, max } = l, a = data.array, r = Math.ceil(end / patch), px = Math.floor(eye.x / patch), pz = Math.floor(eye.z / patch);
        if (altitude < end) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
          const x = (px + i) * patch, z = (pz + j) * patch, cx = x + patch / 2, cz = z + patch / 2;
          if (Math.hypot(cx - eye.x, cz - eye.z) > end + patch * 0.5 || n >= max) continue;
          const tile = at(Math.floor(cx / TILE), Math.floor(cz / TILE));
          if (tile.state !== 2 || !tile.any || tile.tx !== Math.floor(cx / TILE) || tile.tz !== Math.floor(cz / TILE) || !inView(cx, eye.y - altitude, cz, patch * 0.72 + 1.5)) continue;
          a[n * 2] = x; a[n * 2 + 1] = z; n++;
        }
        l.count = n; l.mesh.geometry.instanceCount = n * l.per * l.per; l.mesh.visible = n > 0;
        if (n) { data.clearUpdateRanges(); data.addUpdateRange(0, n * 2); data.needsUpdate = true; }
      }
    },
    dispose() { clear(); stamp.dispose(); },
    get materials() { return layers.map(l => l.mesh.material); },
    get bytes() { return (side * TILE) ** 2 * 8; },
    get held() { return held; },
  };
}
