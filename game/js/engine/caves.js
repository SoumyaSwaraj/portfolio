// The caverns beneath the northern massif: one continuous space from the mine
// door to the drowned sea arch. Shape and bounced light are baked (see
// dev/cave-bake.mjs), so walking in costs less than standing outside.
//
// createCaves({scene, quality, ocean?, renderer?, audio?}) -> {
//   ready              promise, resolves when the caves can be entered; load() starts early
//   update(dt, camera, player?)      after the camera has moved
//   caveAt, push(p, r, n?), clear(ax..bz, r)       collision, see caves-map.js
//   lightAt(x, y, z, out Color)      bounced light in the open, for people and mist
//   visibility()       {inside, room, outdoors, ocean}: what the rest of the world may skip
//   ripple(x, z, strength)           rings on the lake
//   wake(on), waking 0..1, crystals [[x, y, z, r]]     the great awakening, touchable crystals
//   state(), dispose() }
import * as THREE from "three";
import { U, envUniforms } from "./env.js";
import { SEA_Y, clamp } from "./world-map.js";
import { CAVE_MOUTHS, ISLET, SHAFT, caveAt, cavePush, caveClear, caveSdf } from "./caves-map.js";
import { ground } from "./terrain.js";
import { CAVE_LIGHT_GLSL, GLINTS, caveUniforms, rockMaterial, propMaterial } from "./cave-material.js";
import * as shapes from "./cave-shapes.js";

const FILE = new URL("../../assets/depths/cave.bin", import.meta.url).href;
const HALVES = ["cavern-nw", "cavern-sw", "cavern-ne", "cavern-se"];
// What can be seen from each room.
const SEEN = {
  gallery: ["gallery", ...HALVES, "grotto"], cavern: [...HALVES, "gallery", "hall", "grotto", "tunnel"], hall: ["hall", "cavern-ne", "cavern-se", "tunnel"],
  grotto: ["grotto", "cavern-nw", "cavern-sw", "tunnel"], tunnel: ["tunnel", "refuge", "arch", "cavern-nw", "cavern-ne", "hall", "grotto"], refuge: ["refuge", "tunnel"], arch: ["arch", "tunnel", "refuge"],
};

async function unpack() {
  const res = await fetch(FILE);
  if (!res.ok) throw new Error(`cave.bin: ${res.status}`);
  let buf = await res.arrayBuffer();
  if (new Uint8Array(buf, 0, 2)[0] === 0x1f) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  return { buf, head, base: 4 + n };
}
function undelta(Type, buf, at, count, stride) {
  const src = new Type(buf, at, count * stride), out = new Type(count * stride);
  for (let c = 0; c < stride; c++) for (let i = 0, v = 0; i < count; i++) { v += src[c * count + i]; out[i * stride + c] = v; }
  return out;
}
const breathe = () => new Promise(r => setTimeout(r));

export function createCaves({ scene, quality, ocean = null, renderer = null, audio = null }) {
  const group = new THREE.Group(); group.name = "caves"; group.visible = false; scene.add(group);
  const mirror = Object.assign(new THREE.Scene(), { fog: new THREE.Fog(0, 1, 1000) }), mirrorRoot = new THREE.Group(); mirrorRoot.scale.y = -1; mirrorRoot.position.y = 2 * SEA_Y; mirror.add(mirrorRoot);
  const shells = [], sets = [], materials = [], emitters = [], disposables = [], drops = [], crystalSpots = [];
  const at = { floor: 0, ceiling: 0, room: "" }, view = { inside: false, room: "", outdoors: true, ocean: true }, seen = new Set();
  let promise = null, loaded = false, probes = null, lake = null, beam = null, rt = null, waking = 0, wakeOn = false, front = 0, ring = 0, flicker = 1, bats = null, fish = null, fall = null, dripT = 0, sound = null, light = null;

  // ---- Building ----
  async function build() {
    const [{ buf, head, base }] = await Promise.all([unpack(), ground.load(quality)]);
    const B = head.box, size = new THREE.Vector3(B.x1 - B.x0, B.y1 - B.y0, B.z1 - B.z0);
    caveUniforms.uCaveRange.value.fromArray(head.range);
    const geos = new Map();
    for (const m of head.meshes) {
      const pos = undelta(Uint16Array, buf, base + m.pos, m.verts, 4), normal = undelta(Int8Array, buf, base + m.normal, m.verts, 4), lit = undelta(Uint8Array, buf, base + m.light, m.verts, 4), index = undelta(Uint16Array, buf, base + m.index, m.count / 3, 3);
      const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(pos, 4);
      g.setAttribute("position", new THREE.InterleavedBufferAttribute(ib, 3, 0, true)); g.setAttribute("aWake", new THREE.InterleavedBufferAttribute(ib, 1, 3, true));
      g.setAttribute("aFace", new THREE.BufferAttribute(normal, 4, true)); g.setAttribute("aLight", new THREE.BufferAttribute(lit, 4, true)); g.setIndex(new THREE.BufferAttribute(index, 1));
      const [x, y, z] = m.box, lo = new THREE.Vector3((x[0] - B.x0) / size.x, (y[0] - B.y0) / size.y, (z[0] - B.z0) / size.z), hi = new THREE.Vector3((x[1] - B.x0) / size.x, (y[1] - B.y0) / size.y, (z[1] - B.z0) / size.z);
      g.boundingBox = new THREE.Box3(lo, hi); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      geos.set(`${m.lod}:${m.room}`, g); disposables.push(g);
      await breathe();
    }
    for (const room of new Set(head.meshes.map(m => m.room))) {
      const mesh = new THREE.Mesh(geos.get(`hi:${room}`), null);
      mesh.name = `cave-${room}`; mesh.position.set(B.x0, B.y0, B.z0); mesh.scale.copy(size); mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
      mesh.castShadow = room === "arch"; mesh.receiveShadow = room === "gallery" || room === "arch";
      const image = new THREE.Mesh(geos.get(`lo:${room}`), mirrorMaterial()); image.position.copy(mesh.position); image.scale.copy(size);
      group.add(mesh); if (/cavern|hall|grotto|gallery/.test(room)) mirrorRoot.add(image);
      shells.push({ room, mesh, image, hi: geos.get(`hi:${room}`), lo: geos.get(`lo:${room}`) });
    }
    await breathe();
    const list = name => { const p = head.props[name]; return Array.from({ length: p.count }, (_, i) => new Float32Array(buf, base + p.at + i * 52, 13)); };
    furnish(Object.fromEntries(Object.keys(head.props).map(k => [k, list(k)])), head);
    const p = head.probes; probes = { ...p, box: B, data: new Uint8Array(buf, base + p.at, p.nx * p.ny * p.nz * 4), range: head.range };
    makeLake(head, buf, base); makeBeam(); makeFall(head.fall); makeLife();
    configure(); loaded = true;
    if (renderer) { group.visible = true; for (const s of shells) s.mesh.visible = true; await renderer.compileAsync(group, light || new THREE.PerspectiveCamera(), scene).catch(() => {}); }
  }

  const PI2 = Math.PI * 2, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), N = new THREE.Vector3();
  /** One instanced draw per room and shape, so a room you cannot see costs nothing. */
  function instance(items, geometries, material, place, { reflect = false, thin = false } = {}) {
    const groups = new Map();
    items.forEach((p, i) => { const room = p[0] > 33 ? "hall" : p[0] < -44 ? "grotto" : p[2] > -200 ? "gallery" : p[2] < -262 ? "arch" : "cavern", key = `${room}:${i % geometries.length}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(p); });
    for (const [key, own] of groups) {
      const [room, g] = key.split(":"), geometry = geometries[+g].clone(), n = own.length, l = new Float32Array(n * 4), more = new Float32Array(n * 2), mesh = new THREE.InstancedMesh(geometry, material, n);
      own.forEach((p, i) => {
        place(p); mesh.setMatrixAt(i, M.compose(P, Q, S));
        for (let c = 0; c < 3; c++) l[i * 4 + c] = Math.sqrt(clamp(p[9 + c] / caveUniforms.uCaveRange.value.getComponent(c), 0, 1)); l[i * 4 + 3] = Math.sqrt(clamp(p[12] / caveUniforms.uCaveRange.value.w, 0, 1));
        more[i * 2] = p[8]; more[i * 2 + 1] = p[7];
      });
      geometry.setAttribute("iLight", new THREE.InstancedBufferAttribute(l, 4)); geometry.setAttribute("iMore", new THREE.InstancedBufferAttribute(more, 2));
      mesh.name = `cave-${key}`; mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false; group.add(mesh); disposables.push(geometry); sets.push({ room, mesh, full: n, thin });
      if (reflect) { const m = new THREE.InstancedMesh(geometry, material, n); m.instanceMatrix = mesh.instanceMatrix; m.boundingSphere = mesh.boundingSphere; m.matrixAutoUpdate = false; m.updateMatrix(); mirrorRoot.add(m); sets.push({ room, mesh: m, full: n, thin, mirrored: true }); }
    }
  }
  const along = (p, sink, s, spin = p[7] * PI2) => { N.set(p[3], p[4], p[5]); Q.setFromUnitVectors(UP, N).multiply(Q2.setFromAxisAngle(UP, spin)); P.set(p[0] - N.x * sink, p[1] - N.y * sink, p[2] - N.z * sink); S.setScalar(s); };
  const upright = (p, sink, sx, sy) => { Q.setFromAxisAngle(UP, p[7] * PI2); P.set(p[0], p[1] - sink, p[2]); S.set(sx, sy, sx); };

  function furnish(props) {
    const fine = quality.tier !== "low", seg = fine ? 11 : 7, keep = m => { materials.push(m); return m; };
    const drip = keep(propMaterial(quality, 0)), stone = keep(propMaterial(quality, 1, { rough: 0.62 })), wood = keep(propMaterial(quality, 2, { side: THREE.FrontSide }));
    instance(props.down, [shapes.dripstone(3, seg, 1), shapes.dripstone(8, seg, 4), shapes.dripstone(21, seg, 6)], drip, p => upright(p, 0, p[6] * (0.65 + 0.5 * p[7]), p[6] * 1.35), { thin: true, reflect: fine });
    instance(props.up, [shapes.stalagmite(5, seg), shapes.stalagmite(12, seg)], drip, p => upright(p, 0.05, p[6] * 1.15, p[6] * 1.3), { thin: true });
    instance(props.rock, [shapes.boulder(2, fine ? 2 : 1), shapes.boulder(9, fine ? 2 : 1)], stone, p => { along(p, -p[6] * 0.1, p[6]); }, { thin: true });
    instance(props.frame, [shapes.timberSet()], wood, p => { Q.setFromAxisAngle(UP, p[7]); P.set(p[0], p[1], p[2]); S.set(p[3], p[4], 1); });
    instance(props.rail, [shapes.railBed()], wood, p => { Q.setFromAxisAngle(UP, p[7]); P.set(p[0], p[1], p[2]); S.setScalar(1); });
    const cart = props.rail[Math.min(props.rail.length - 1, 17)].slice(); instance([cart], [shapes.mineCart()], wood, p => { Q.setFromAxisAngle(UP, p[7]); P.set(p[0], p[1] + 0.12, p[2]); S.setScalar(1); });
    instance(props.lamp, [shapes.lantern()], wood, p => { Q.setFromAxisAngle(UP, p[7]); P.set(p[0], p[1], p[2]); S.set(1.25, p[4] ? 1.25 : 1.25, 1.25); });
    instance(props.fern, [shapes.fern(4), shapes.fern(17)], keep(fernMaterial()), p => { along(p, 0.03, p[6] * 1.25); });
    const gem = keep(crystalMaterial()), gems = [shapes.crystals(3, fine ? 8 : 5), shapes.crystals(11, fine ? 7 : 4), shapes.crystals(29, fine ? 9 : 5)];
    instance(props.crystal, gems, gem, p => along(p, 0, p[6]), { reflect: true });
    instance(props.waker, gems, gem, p => along(p, 0, p[6]), { reflect: true });
    instance(props.shroom, [shapes.fungi(2, fine ? 10 : 7), shapes.fungi(14, fine ? 9 : 6)], keep(fungusMaterial()), p => upright(p, 0, p[6], p[6]), { thin: true });
    instance(props.thread, [new THREE.PlaneGeometry(0.07, 1).translate(0, -0.5, 0)], keep(threadMaterial()), p => upright(p, 0, 1, p[6] * 1.5), { thin: true });
    const flame = new THREE.PlaneGeometry(1, 1); instance(props.lamp, [flame], keep(flameMaterial()), p => { Q.identity(); P.set(p[0], p[1] + 0.19, p[2]); S.setScalar(0.42); }, { reflect: true });
    for (const p of props.lamp) emitters.push({ x: p[0], y: p[1] + 0.2, z: p[2], power: 5.2, kind: 1 });
    for (const p of props.crystal) { emitters.push({ x: p[0] + p[3] * p[6] * 0.7, y: p[1] + p[4] * p[6] * 0.7, z: p[2] + p[5] * p[6] * 0.7, power: 1.9 * p[6], kind: 2 }); crystalSpots.push([p[0], p[1], p[2], p[6]]); }
    for (const p of props.waker) { emitters.push({ x: p[0] + p[3] * p[6] * 0.8, y: p[1] + p[4] * p[6] * 0.8, z: p[2] + p[5] * p[6] * 0.8, power: 7 * p[6], kind: 3 }); crystalSpots.push([p[0], p[1], p[2], p[6]]); }
    for (let i = 0; i < props.shroom.length; i += 3) { const p = props.shroom[i]; emitters.push({ x: p[0], y: p[1] + p[6] * 0.6, z: p[2], power: 1.4 * p[6], kind: 2 }); }
    // Water falls from long stalactites that hang over the lake.
    for (const p of props.down) if (p[6] > 0.9 && p[1] > SEA_Y + 2 && caveSdf(p[0], SEA_Y - 0.6, p[2]) < -0.4) { const y = p[1] - p[6] * 1.35; if (caveSdf(p[0], (y + SEA_Y) / 2, p[2]) < -0.2) drops.push([p[0], y, p[2]]); }
  }

  // ---- Things that shine ----
  const glowVertex = (body, out = "") => `
    attribute vec4 iLight; attribute vec2 iMore; varying vec3 vSpot, vFace; varying vec4 vLight; varying vec2 vUv, vSeed; ${out} uniform float uTime;
    #include <fog_pars_vertex>
    void main() { vUv = uv; vSeed = iMore; vLight = iLight; vec3 p = position; mat4 im = instanceMatrix; vec4 mvPosition; ${body}
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const solid = `vec4 at = modelMatrix * im * vec4(p, 1.0); vSpot = at.xyz; vFace = normalize(mat3(im) * normal); mvPosition = viewMatrix * at;`;
  const shine = (name, vertexShader, fragment, { vary = "", ...extra } = {}) => new THREE.ShaderMaterial({
    name, fog: true, uniforms: { ...envUniforms(), ...caveUniforms, tNoise: ground.noise }, vertexShader, ...extra,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vSpot, vFace; varying vec4 vLight; varying vec2 vUv, vSeed; uniform sampler2D tNoise; uniform float uTime; ${vary}
      ${CAVE_LIGHT_GLSL}
      void main() { ${fragment}
      }`,
  });
  function crystalMaterial() {
    // Glass that is lit from inside: a hot root, clearer tips, facets catching the rim.
    return shine("cave-crystal", glowVertex(`vTip = uv.x; vCell = uv.y; ${solid}`, "varying float vTip, vCell;"), `
      vec3 N = normalize(vFace), V = normalize(cameraPosition - vSpot); bool resting = vSpot.x > -46.0 && vLight.w > 0.30 && vSpot.x < 30.0;
      float f = pow(1.0 - abs(dot(N, V)), 2.5), cloud = texture(tNoise, vSpot.xy * 0.35 + vSpot.z * 0.21).b, crack = smoothstep(0.62, 0.70, texture(tNoise, vSpot.zy * 0.9 + vSpot.x * 0.4).r);
      float wake = wakeAt(vSpot), lit = resting ? wake * 1.25 + 0.035 : 1.0 + wake * 0.5; vec3 tint = resting ? wakeTint(vSpot) : glowTint(vSpot);
      float pulse = 0.82 + 0.18 * sin(uTime * (0.6 + vSeed.y * 0.5) + vSeed.y * 40.0), root = mix(1.35, 0.38, smoothstep(0.0, 0.85, vTip)) * (0.6 + 0.8 * cloud);
      vec3 R = reflect(-V, N), room = caveLight(vLight, vSpot);
      vec3 c = tint * lit * pulse * (root * root * 0.42 + f * 0.34 + crack * 0.22 * root) + mix(vec3(0.9), tint, 0.5) * lit * f * f * 0.35;
      c += room * (0.10 + 0.9 * f + 0.5 * pow(max(R.y, 0.0), 6.0)) * (0.7 + 0.6 * vCell) + tint * room * 0.25;
      gl_FragColor = vec4(c, 1.0);
      #include <fog_fragment>`, { vary: "varying float vTip, vCell;" });
  }
  function fungusMaterial() {
    return shine("cave-fungus", glowVertex(`vShine = color.r; p.xz += (sin(uTime * 0.7 + iMore.y * 30.0) * 0.02) * p.y; ${solid}`, "attribute vec3 color; varying float vShine;"), `
      vec3 N = normalize(vFace) * (gl_FrontFacing ? 1.0 : -1.0), V = normalize(cameraPosition - vSpot), tint = glowTint(vSpot); float pulse = 0.75 + 0.25 * sin(uTime * 0.8 + vSeed.y * 50.0 + vSpot.x);
      float gills = 0.7 + 0.3 * sin(vUv.x * 240.0), spots = smoothstep(0.50, 0.75, texture(tNoise, vSpot.xz * 0.9).g) * step(0.3, vShine) * step(vShine, 0.8), rim = pow(1.0 - abs(dot(N, V)), 2.0);
      vec3 room = caveLight(vLight, vSpot), skin = mix(vec3(0.34, 0.26, 0.20), tint * 0.3 + 0.1, 0.35);
      float edge = step(0.3, vShine) * step(vShine, 0.8) * smoothstep(0.35, 0.0, N.y);
      vec3 c = room * skin * (0.55 + 0.45 * N.y) + tint * pulse * (step(0.8, vShine) * 0.62 * gills + spots * 0.10 + edge * 0.34 + rim * 0.10 + 0.03);
      gl_FragColor = vec4(c, 1.0);
      #include <fog_fragment>`, { side: THREE.DoubleSide, vary: "varying float vShine;" });
  }
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const card = "vec4 at = modelMatrix * im * vec4(0.0, 0.0, 0.0, 1.0); vSpot = at.xyz; vFace = vec3(0.0, 1.0, 0.0); float sc = length(im[0].xyz); mvPosition = viewMatrix * at + vec4(p.xy * sc, 0.0, 0.0);";
  // Light sources add to the haze in front of them, so only the clear part of the air counts.
  const fade = "float air = 1.0 - hazeAmount(cameraPosition, vSpot, uHaze);";
  function threadMaterial() {
    return shine("cave-threads", glowVertex(`float len = length(im[1].xyz); vec4 at = modelMatrix * im * vec4(0.0, 0.0, 0.0, 1.0); at.y += p.y * len; at.xz += vec2(sin(uTime * 0.6 + iMore.y * 20.0), cos(uTime * 0.5 + iMore.y * 31.0)) * 0.03 * p.y; vSpot = at.xyz; vFace = vec3(0.0); mvPosition = viewMatrix * at; mvPosition.x += p.x * (1.0 + 0.02 * -mvPosition.z);`), `
      ${fade} float x = abs(vUv.x - 0.5) * 2.0, beads = fract(vUv.y * 11.0 + vSeed.y * 5.0) - 0.5, bead = exp(-(beads * beads * 26.0 + x * x * 5.0)), top = exp(-pow((1.0 - vUv.y) * 16.0, 2.0) - x * x * 1.5);
      float pulse = 0.65 + 0.35 * sin(uTime * 0.9 + vSeed.y * 60.0); vec3 tint = mix(vec3(0.08, 0.8, 1.0), vec3(0.15, 1.0, 0.65), vSeed.y);
      gl_FragColor = vec4(tint * (bead * 0.30 * vUv.y + top * 2.6 * pulse + exp(-x * x * 40.0) * 0.03) * air, 1.0);`, additive);
  }
  function flameMaterial() {
    return shine("cave-flame", glowVertex(card), `
      ${fade} vec2 q = (vUv - 0.5) * 2.0; float t = uTime * 7.0 + vSeed.y * 40.0, w = 0.9 + 0.1 * sin(t) * sin(t * 0.37 + 1.0); q.x += sin(q.y * 6.0 - t) * 0.015;
      float core = smoothstep(0.17, 0.02, length(vec2(q.x * 1.9, (q.y + 0.04) * 0.95 + 0.25 * q.x * q.x))), halo = exp(-dot(q, q) * 5.0) - 0.0067;
      gl_FragColor = vec4((vec3(1.0, 0.72, 0.34) * core * 7.0 + uCaveFlame * max(halo, 0.0) * 0.55) * w * air, 1.0);`, additive);
  }
  function fernMaterial() {
    return shine("cave-fern", glowVertex(`p.xz += vec2(sin(uTime * 0.8 + iMore.y * 30.0 + p.x * 3.0), cos(uTime * 0.7 + p.z * 3.0)) * 0.03 * p.y; ${solid}`), `
      float along = fract(vUv.y * 1.35), leaf = 1.0 - abs(along - 0.5) * 2.0, reach = abs(vUv.x); if (reach > 0.10 && reach > leaf * 1.25 - 0.12) discard;
      vec3 N = normalize(vFace) * (gl_FrontFacing ? 1.0 : -1.0), room = caveLight(vLight, vSpot); float open = smoothstep(-161.0, -157.0, vSpot.z);
      vec3 green = mix(vec3(0.07, 0.15, 0.025), vec3(0.17, 0.27, 0.05), vSeed.y) * (0.65 + 0.5 * texture(tNoise, vSpot.xz * 0.8).r) * mix(1.25, 0.8, step(reach, 0.1));
      vec3 l = normalize(vec3(-uBeam.x, 1.0, -uBeam.y)), sunny = uBeamColor * beamSpot(vSpot) * (0.35 + 0.65 * abs(dot(N, l)));
      vec3 sky = (uSunColor * (0.25 + 0.6 * abs(dot(N, uSunDir))) + uHorizonColor * 0.6) * open;
      gl_FragColor = vec4(green * (room * (0.75 + 0.4 * abs(N.y)) * (1.0 - open) + sunny * 1.4 + sky), 1.0);
      #include <fog_fragment>`, { side: THREE.DoubleSide, vary: "uniform vec3 uSunColor;" });
  }
  /** The lake's mirror image needs only colour and light. */
  let mirrorMat = null;
  function mirrorMaterial() {
    return mirrorMat ??= new THREE.ShaderMaterial({
      name: "cave-mirror", uniforms: { ...envUniforms(), ...caveUniforms },
      vertexShader: "attribute vec4 aLight, aFace; attribute float aWake; varying vec4 vRaw; varying vec3 vSpot; varying vec3 vN; void main() { vRaw = vec4(aLight.yzw, aWake); vN = aFace.xyz; vec4 at = modelMatrix * vec4(position, 1.0); vSpot = vec3(at.x, 2.0 * (" + SEA_Y.toFixed(1) + ") - at.y, at.z); gl_Position = projectionMatrix * viewMatrix * at; }",
      fragmentShader: `varying vec4 vRaw; varying vec3 vSpot, vN; ${CAVE_LIGHT_GLSL} void main() { if (vSpot.y < ${(SEA_Y - 0.1).toFixed(2)}) discard; float bed = sin(vSpot.y * 1.55 + vSpot.x * 0.2) * 0.5 + 0.5; gl_FragColor = vec4(caveLight(vRaw, vSpot) * mix(vec3(0.34, 0.29, 0.23), vec3(0.22, 0.2, 0.18), bed) + uBeamColor * beamSpot(vSpot) * vec3(0.12, 0.18, 0.05) * max(vN.y, 0.0), 1.0); }`,
    });
  }

  // ---- The lake ----
  function makeLake(head, buf, base) {
    const L = head.lake, src = new Float32Array(buf, base + L.data, L.verts * 8), pos = new Float32Array(L.verts * 3), raw = new Float32Array(L.verts * 4), depth = new Float32Array(L.verts * 2), R = head.range;
    for (let i = 0; i < L.verts; i++) {
      pos.set([src[i * 8], SEA_Y, src[i * 8 + 1]], i * 3); depth.set([src[i * 8 + 2], src[i * 8 + 7]], i * 2);
      for (let c = 0; c < 4; c++) raw[i * 4 + c] = Math.sqrt(clamp(src[i * 8 + 3 + c] / R[c], 0, 1));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aRaw", new THREE.BufferAttribute(raw, 4)); g.setAttribute("aDepth", new THREE.BufferAttribute(depth, 2)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, base + L.index, L.count), 1));
    disposables.push(g);
    const m = new THREE.ShaderMaterial({
      name: "cave-lake", transparent: true, side: THREE.DoubleSide, fog: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...envUniforms(), ...caveUniforms, tNoise: ground.noise, tMirror: { value: null }, uMirrorOn: { value: 0 } },
      vertexShader: `attribute vec4 aRaw; attribute vec2 aDepth; varying vec4 vRaw, vClip; varying vec3 vSpot; varying vec2 vDepth;
        #include <fog_pars_vertex>
        void main() { vRaw = aRaw; vDepth = aDepth; vSpot = position; vec4 mvPosition = viewMatrix * vec4(position, 1.0); gl_Position = vClip = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        varying vec4 vRaw, vClip; varying vec3 vSpot; varying vec2 vDepth; uniform sampler2D tNoise, tMirror; uniform float uTime, uMirrorOn; uniform vec4 uRipple[8], uGlint[6]; uniform vec3 uGlintColor[6];
        ${CAVE_LIGHT_GLSL}
        vec2 slopeAt(vec2 p) { vec2 e = vec2(0.012, 0.0), a = p * 0.13 + uTime * vec2(0.006, 0.009), b = p.yx * 0.31 - uTime * vec2(0.011, 0.007);
          float h = texture(tNoise, a).r + 0.45 * texture(tNoise, b).g; return vec2(texture(tNoise, a + e.xy).r + 0.45 * texture(tNoise, b + e.yx).g - h, texture(tNoise, a + e.yx).r + 0.45 * texture(tNoise, b + e.xy).g - h); }
        void main() {
          vec3 p = vSpot, V = normalize(cameraPosition - p); float dist = distance(cameraPosition, p), depth = vDepth.x; vec2 slope = slopeAt(p.xz) * 0.55 * smoothstep(60.0, 5.0, dist);
          for (int i = 0; i < 8; i++) {
            vec4 r = uRipple[i]; float age = uTime - r.z; vec2 d = p.xz - r.xy; float l = length(d);
            if (r.w <= 0.0 || age < 0.0 || age > 5.0 || l > 1.3 * age + 1.0) continue;
            float w = l - 0.9 * age; slope += d / max(l, 0.04) * cos(w * 9.0) * exp(-w * w * 5.0 - age * 0.9) * 0.20 * r.w / (1.0 + l * 0.35);
          }
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y)); bool under = !gl_FrontFacing; float nv = clamp(dot(N, under ? -V : V), 0.0, 1.0);
          vec3 light = caveLight(vRaw, p); float spot = beamSpot(p);
          // Light that entered the water and came back: turquoise where the bed is near or the sun falls in.
          vec3 body = (light * 0.75 + uBeamColor * spot * 0.5 + uBeamColor * 0.05 * exp(-distance(p.xz, vec2(${ISLET.x.toFixed(1)}, ${ISLET.z.toFixed(1)})) * 0.09)) * mix(vec3(0.045, 0.30, 0.27), vec3(0.008, 0.095, 0.14), smoothstep(0.5, 8.0, depth));
          if (under) {
            float window = smoothstep(0.62, 0.74, nv); vec3 c = mix(body * 1.4, light * vec3(0.45, 0.8, 0.85) * 1.2 + uBeamColor * spot, window) + light * 0.6 * pow(max(length(slope) * 2.5, 0.0), 2.0);
            gl_FragColor = vec4(c, 0.92);
          } else {
            float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0); vec2 uv = vClip.xy / vClip.w * 0.5 + 0.5; uv += slope * vec2(0.22, 0.4) / (1.0 + dist * 0.03);
            vec3 mirror = mix(light * 0.12, texture(tMirror, uv).rgb, uMirrorOn), spec = vec3(0.0);
            for (int i = 0; i < GLINT_COUNT; i++) { vec3 l = uGlint[i].xyz - p; float d2 = dot(l, l) + 0.4; l /= sqrt(d2); vec3 h = normalize(l + V); spec += uGlintColor[i] * uGlint[i].w / d2 * pow(max(dot(N, h), 0.0), 900.0) * 60.0; }
            float path = depth * (1.0 + 0.7 / max(nv, 0.3)); vec3 T = exp(-vec3(0.42, 0.10, 0.075) * path); float keep = dot(T, vec3(0.3, 0.45, 0.25));
            vec3 c = body * (1.0 - T) * (1.0 - F) + mirror * F + spec * (F + 0.02); float a = 1.0 - keep * (1.0 - F), shore = smoothstep(0.0, 0.10, depth + 0.02);
            gl_FragColor = vec4(c, a) * mix(0.35, 1.0, shore);
          }
          #ifdef USE_FOG
            float haze = hazeAmount(cameraPosition, vHazePos, uHaze); gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(-V, uSunDir, uHorizonColor, uSunGlow) * gl_FragColor.a, haze);
          #endif
        }`,
      defines: { GLINT_COUNT: 3 },
    });
    lake = new THREE.Mesh(g, m); lake.name = "cave-lake"; lake.renderOrder = 4; lake.matrixAutoUpdate = false; group.add(lake); materials.push(m);
  }
  function reflect(camera) {
    if (!renderer || !lake.visible || camera.position.y < SEA_Y) { lake.material.uniforms.uMirrorOn.value = 0; return; }
    const s = renderer.getDrawingBufferSize(S), k = quality.tier === "low" ? 0.3 : quality.tier === "medium" ? 0.4 : 0.5, w = Math.max(64, Math.round(s.x * k)), h = Math.max(64, Math.round(s.y * k));
    if (!rt) { rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: false }); rt.texture.name = "cave-mirror"; lake.material.uniforms.tMirror.value = rt.texture; }
    else if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    const old = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, tone = renderer.toneMapping;
    renderer.shadowMap.autoUpdate = false; renderer.toneMapping = THREE.NoToneMapping; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(mirror, camera); renderer.setRenderTarget(old); renderer.shadowMap.autoUpdate = auto; renderer.toneMapping = tone;
    lake.material.uniforms.uMirrorOn.value = 1;
  }

  // ---- Sunbeam ----
  // The ray is bent into the beam's own upright space, where the shaft of light
  // is a plain cylinder and its length along the ray has a closed form.
  function makeBeam() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false).translate(0, -0.5, 0), top = SHAFT.by - 0.5, bottom = ISLET.y - 1;
    const m = new THREE.ShaderMaterial({
      name: "cave-beam", ...additive, side: THREE.DoubleSide, uniforms: { ...envUniforms(), ...caveUniforms, tNoise: ground.noise },
      vertexShader: `uniform vec4 uBeam; varying vec3 vSpot; void main() { float h = ${(top - bottom).toFixed(1)} * -position.y; vec3 p = vec3(${SHAFT.bx.toFixed(1)}, ${top.toFixed(1)} - h, ${SHAFT.bz.toFixed(1)}); p.xz += uBeam.xy * h + position.xz * uBeam.w * 1.25; vSpot = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec3 vSpot; uniform vec4 uBeam, uHaze; uniform vec3 uBeamColor; uniform sampler2D tNoise; uniform float uTime;
        vec3 straight(vec3 p) { float h = ${top.toFixed(1)} - p.y; return vec3(p.x - ${SHAFT.bx.toFixed(1)} - uBeam.x * h, p.y, p.z - (${SHAFT.bz.toFixed(1)}) - uBeam.y * h); }
        void main() {
          vec3 o = straight(cameraPosition), e = straight(vSpot), d = e - o; float a = dot(d.xz, d.xz), b = dot(o.xz, d.xz), r = uBeam.w * 1.25, c = dot(o.xz, o.xz) - r * r;
          bool within = c < 0.0; if (within == gl_FrontFacing) discard;
          float q = b * b - a * c; if (q <= 0.0) discard; q = sqrt(q); float t0 = max((-b - q) / a, 0.0), t1 = (-b + q) / a; float near = max(0.0, 1.0 - (c + r * r - b * b / a) / (r * r));
          vec3 m = o + d * (t0 + t1) * 0.5; float chord = (t1 - t0) * length(vSpot - cameraPosition);
          float strands = 0.25 + 1.5 * smoothstep(0.25, 0.8, texture(tNoise, m.xz * 0.075 + vec2(0.0, uTime * 0.004)).g), dust = 0.7 + 0.6 * texture(tNoise, vec2(m.x + m.z, m.y * 0.6 - uTime * 0.12) * 0.045).r;
          float fall = smoothstep(${(ISLET.y - 0.5).toFixed(1)}, ${(ISLET.y + 3).toFixed(1)}, vSpot.y) * mix(0.55, 1.0, smoothstep(0.0, 26.0, m.y));
          gl_FragColor = vec4(uBeamColor * uBeam.z * near * near * min(chord, 9.0) * strands * dust * fall * 0.0085, 1.0);
        }`,
    });
    beam = new THREE.Mesh(g, m); beam.name = "cave-beam"; beam.frustumCulled = false; beam.renderOrder = 6; group.add(beam); disposables.push(g); materials.push(m);
    // The opening overhead: sky through a ring of roots and leaves.
    const sky = new THREE.Mesh(new THREE.CircleGeometry(5.5, 24).rotateX(Math.PI / 2), new THREE.ShaderMaterial({
      name: "cave-skylight", side: THREE.DoubleSide, uniforms: { ...envUniforms(), tNoise: ground.noise },
      vertexShader: "varying vec3 vSpot; void main() { vSpot = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vSpot; uniform vec3 uSkyColor, uHorizonColor, uSunColor; uniform sampler2D tNoise; uniform float uTime;
        void main() { float r = length(vSpot.xz) / 4.4, a = atan(vSpot.z, vSpot.x), n = texture(tNoise, vec2(a * 0.9, r * 0.5) + vec2(sin(uTime * 0.4) * 0.004, 0.0)).r, m = texture(tNoise, vSpot.xz * 0.16 + sin(uTime * 0.5) * 0.004).g;
          float leaf = smoothstep(0.50, 0.58, r * 0.62 + n * 0.45 + m * 0.35 - 0.12); vec3 sky = mix(uSkyColor, uHorizonColor, 0.5) * 2.2 + uSunColor * 0.25;
          gl_FragColor = vec4(mix(sky, (uSunColor * 0.05 + uSkyColor * 0.12) * vec3(0.35, 0.8, 0.12), leaf), 1.0); }`,
    }));
    sky.position.set(SHAFT.bx, SHAFT.by - 0.8, SHAFT.bz); sky.name = "cave-skylight"; group.add(sky); disposables.push(sky.geometry); materials.push(sky.material);
  }

  // ---- Waterfall ----
  function makeFall(f) {
    const rows = 22, cols = 6, pos = [], uv = [], index = [], drop = f.y - SEA_Y, tx = -f.dz, tz = f.dx;
    for (const [off, wide] of [[0, 1.5], [0.35, 1.0]]) {
      const start = pos.length / 3;
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
        const t = j / rows, u = i / cols * 2 - 1, y = f.y + 0.4 - drop * t * 1.03, out = -0.9 + (0.7 + off) * Math.sqrt(t * drop) * 0.72 + 0.35 * (1 - u * u), w = wide * (0.75 + 0.5 * t);
        pos.push(f.x + f.dx * out + tx * u * w, y, f.z + f.dz * out + tz * u * w); uv.push(u, t);
        if (j < rows && i < cols) { const a = start + j * (cols + 1) + i; index.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeBoundingSphere();
    const uLight = { value: new THREE.Vector4(...[1, 2, 3, 4].map(c => Math.sqrt(clamp(f.light[c] / caveUniforms.uCaveRange.value.getComponent(c - 1), 0, 1)))) };
    const m = new THREE.ShaderMaterial({
      name: "cave-fall", transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, uniforms: { ...envUniforms(), ...caveUniforms, tNoise: ground.noise, uFall: uLight },
      vertexShader: `varying vec3 vSpot; varying vec2 vUv;
        #include <fog_pars_vertex>
        void main() { vUv = uv; vSpot = position; vec4 mvPosition = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        varying vec3 vSpot; varying vec2 vUv; uniform sampler2D tNoise; uniform float uTime; uniform vec4 uFall; ${CAVE_LIGHT_GLSL}
        void main() {
          // Falling water speeds up: the pattern stretches as the square root of the drop.
          float s = sqrt(vUv.y + 0.02), t = uTime * 0.62; vec2 q = vec2(vUv.x * 0.34, s * 1.15 - t);
          float a = texture(tNoise, vec2(q.x * 1.7, q.y * 0.33)).r, b = texture(tNoise, vec2(q.x * 3.9 + 0.3, q.y * 0.52 + 0.17)).g, strand = a * 0.6 + b * 0.5;
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(vUv.x) + (a - 0.5) * 0.5), body = smoothstep(0.40, 0.72, strand + 0.12 * (1.0 - vUv.y)), foot = smoothstep(0.80, 1.0, vUv.y);
          float alpha = edge * (0.14 + 0.72 * body + 0.5 * foot) * smoothstep(0.0, 0.05, vUv.y); vec3 light = caveLight(uFall, vSpot) + uCaveDay * 0.05;
          gl_FragColor = vec4(light * mix(vec3(0.45, 0.62, 0.66), vec3(0.95), body) * 1.5, clamp(alpha, 0.0, 0.95));
          #include <fog_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, m); mesh.name = "cave-fall"; mesh.renderOrder = 5; group.add(mesh); const image = new THREE.Mesh(g, m); mirrorRoot.add(image);
    disposables.push(g); materials.push(m);
    const reach = -0.9 + 0.7 * Math.sqrt(drop) * 0.72 + 0.3; fall = { x: f.x + f.dx * reach, z: f.z + f.dz * reach, t: 0, mesh, spray: spray(f.x + f.dx * reach, f.z + f.dz * reach, uLight) };
  }
  function spray(x, z, uFall) {
    const n = 26, g = new THREE.InstancedBufferGeometry(); g.index = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1); g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n * 4 }, Math.random)), 4)); g.instanceCount = n;
    const m = new THREE.ShaderMaterial({ name: "cave-spray", transparent: true, depthWrite: false, uniforms: { ...envUniforms(), ...caveUniforms, tNoise: ground.noise, uFall },
      vertexShader: `attribute vec4 aSeed; varying vec2 vUv; varying float vLife, vS; varying vec3 vSpot; uniform float uTime; void main() { float t = fract(uTime * (0.22 + aSeed.x * 0.16) + aSeed.y); float a = aSeed.z * 6.283, r = 0.3 + t * (1.4 + aSeed.w * 1.8); vec3 c = vec3(${x.toFixed(2)} + cos(a) * r, ${SEA_Y.toFixed(1)} + 0.1 + (0.9 + aSeed.w) * t * (1.4 - t), ${z.toFixed(2)} + sin(a) * r); vSpot = c; vUv = position.xy; vLife = t; vS = aSeed.x; vec4 mv = viewMatrix * vec4(c, 1.0); mv.xy += position.xy * (0.5 + 1.5 * t); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying float vLife, vS; varying vec3 vSpot; uniform sampler2D tNoise; uniform vec4 uFall; ${CAVE_LIGHT_GLSL} void main() { float d = length(vUv); if (d > 1.0) discard; float n = texture(tNoise, vUv * 0.22 + vS * 7.0).r; gl_FragColor = vec4((caveLight(uFall, vSpot) + uCaveDay * 0.05) * 1.3, smoothstep(1.0, 0.1, d + (n - 0.5) * 0.9) * 0.20 * sin(3.1416 * sqrt(vLife))); }` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 7; group.add(mesh); disposables.push(g); materials.push(m); return mesh;
  }

  // ---- Bats, blind fish, falling drops ----
  function makeLife() {
    const creature = (name, geometry, count, move, shade) => {
      const m = new THREE.ShaderMaterial({ name, side: THREE.DoubleSide, fog: true, uniforms: { ...envUniforms(), ...caveUniforms, uFall: { value: new THREE.Vector4(0.25, 0.1, 0.1, 0.3) } },
        vertexShader: `attribute float aSeed; varying vec3 vSpot; varying vec2 vUv; uniform float uTime;
          #include <fog_pars_vertex>
          void main() { vec3 p = position; vUv = uv; ${move} vec4 at = instanceMatrix * vec4(p, 1.0); vSpot = at.xyz; vec4 mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          #include <common>
          #include <fog_pars_fragment>
          varying vec3 vSpot; varying vec2 vUv; uniform vec4 uFall; uniform vec3 uSkyColor; ${CAVE_LIGHT_GLSL} void main() { vec3 light = vSpot.z > -158.0 ? uHorizonColor + uSkyColor : caveLight(uFall, vSpot) + 0.02; ${shade}
            #include <fog_fragment>
          }` });
      geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: count }, Math.random)), 1));
      const mesh = new THREE.InstancedMesh(geometry, m, count); mesh.name = name; mesh.frustumCulled = false; mesh.visible = false; group.add(mesh); disposables.push(geometry); materials.push(m); return mesh;
    };
    const wing = new THREE.BufferGeometry();
    wing.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.09, 0, 0, -0.08, 0.14, 0.01, 0.07, 0.15, 0, -0.07, 0.30, 0, 0.02, 0.24, 0, -0.10, -0.14, 0.01, 0.07, -0.15, 0, -0.07, -0.30, 0, 0.02, -0.24, 0, -0.10], 3));
    wing.setAttribute("uv", new THREE.Float32BufferAttribute(Array(20).fill(0), 2)); wing.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 0, 6, 1, 6, 7, 1, 6, 8, 7, 8, 9, 7]);
    bats = creature("cave-bats", wing, quality.tier === "low" ? 24 : 56, "float f = sin(uTime * 21.0 + aSeed * 40.0); p.y += abs(p.x) * (f * 1.1 + 0.25) - 0.03 * f; p.x *= 1.0 - 0.25 * abs(f);", "gl_FragColor = vec4(vec3(0.05, 0.04, 0.035) * light, 1.0);");
    const body = new THREE.BufferGeometry(), fp = [], fu = [], fi = [], prof = [[0.5, 0.01, 0.01], [0.38, 0.07, 0.05], [0.15, 0.10, 0.06], [-0.15, 0.07, 0.04], [-0.36, 0.025, 0.015], [-0.5, 0.10, 0.004]];
    prof.forEach(([z, h, w], j) => { for (const [x, y] of [[0, h], [w, 0], [0, -h], [-w, 0]]) { fp.push(x, y, z); fu.push(z + 0.5, y / 0.1); } if (j) for (let i = 0; i < 4; i++) { const a = (j - 1) * 4 + i, b = (j - 1) * 4 + (i + 1) % 4; fi.push(a, a + 4, b, b, a + 4, b + 4); } });
    body.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3)); body.setAttribute("uv", new THREE.Float32BufferAttribute(fu, 2)); body.setIndex(fi);
    fish = creature("cave-fish", body, quality.tier === "low" ? 14 : 30, "p.x += sin(uTime * 5.0 + aSeed * 30.0 + p.z * 6.0) * 0.07 * (0.6 - p.z);", "gl_FragColor = vec4(vec3(0.85, 0.62, 0.55) * (0.6 + 0.4 * vUv.y) * light * 1.4 + vec3(0.10, 0.03, 0.03) * light, 1.0);");
    const drop = new THREE.PlaneGeometry(0.018, 0.22); bats.drops = creature("cave-drops", drop, 10, "", "gl_FragColor = vec4(light * 1.6 + 0.05, 1.0);");
  }
  const falling = Array.from({ length: 10 }, () => ({ on: false, x: 0, y: 0, z: 0, v: 0 }));
  const ROUTE = [[-20, 14, -234], [8, 15, -214], [7, 9.5, -198], [12, 11.6, -189], [10, 13.4, -180], [4, 15.2, -170], [0, 16, -161], [0, 17.2, -154], [6, 25, -144], [20, 38, -128], [2, 46, -112], [-24, 52, -128], [-10, 58, -150]];
  function life(dt, camera, inside) {
    const t = U.uTime.value, sunset = U.uNight.value > 0.08 && U.uNight.value < 0.97, near = Math.hypot(camera.position.x, camera.position.z + 185) < 120;
    bats.visible = sunset && near;
    if (bats.visible) for (let i = 0; i < bats.count; i++) {
      const u = ((t * 0.045 + i / bats.count * 0.8 + (i % 7) * 0.013) % 1) * (ROUTE.length - 1), k = Math.min(ROUTE.length - 2, Math.floor(u)), f = u - k, a = ROUTE[Math.max(0, k - 1)], b = ROUTE[k], c = ROUTE[k + 1], d = ROUTE[Math.min(ROUTE.length - 1, k + 2)], w = k > 1 && k < 7 ? 0.55 : 2.6;
      const cm = j => 0.5 * (2 * b[j] + (c[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f * f * f), g = j => 0.5 * (c[j] - a[j] + 2 * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f + 3 * (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f * f);
      P.set(cm(0) + Math.sin(i * 2.4 + t * 1.7) * w, cm(1) + Math.sin(i * 1.7 + t * 2.3) * w * 0.45, cm(2) + Math.cos(i * 3.1 + t * 1.3) * w * 0.7);
      Q.setFromAxisAngle(UP, Math.atan2(g(0), g(2)) + Math.sin(t * 2 + i) * 0.2); S.setScalar(0.8 + (i % 5) * 0.09); bats.setMatrixAt(i, M.compose(P, Q, S));
    }
    if (bats.visible) bats.instanceMatrix.needsUpdate = true;
    fish.visible = inside && /cavern|tunnel/.test(view.room);
    if (fish.visible) {
      for (let i = 0; i < fish.count; i++) {
        const shoal = i % 3, a = t * (0.05 + 0.012 * (i % 4)) + i * 0.41 + shoal * 2.1, r = 7 + (i % 6) * 0.9, cx = shoal === 0 ? -2 : shoal === 1 ? 5 : -3, cz = shoal === 0 ? -226 : shoal === 1 ? -229 : -231;
        P.set(cx + Math.cos(a) * r + Math.sin(t * 0.4 + i) * 0.4, -7 - (i % 5) * 0.7 + Math.sin(t * 0.3 + i * 1.3) * 0.5, cz + Math.sin(a) * r * 0.8); Q.setFromAxisAngle(UP, -a); S.setScalar(0.32 + (i % 4) * 0.07); fish.setMatrixAt(i, M.compose(P, Q, S));
      }
      fish.instanceMatrix.needsUpdate = true;
    }
    const mesh = bats.drops; mesh.visible = inside && drops.length > 0;
    if (!mesh.visible) return;
    if ((dripT -= dt) < 0) {
      dripT = 0.12 + Math.random() * 0.4; const d = drops[Math.floor(Math.random() * drops.length)], f = falling.find(q => !q.on);
      if (f && Math.hypot(d[0] - camera.position.x, d[2] - camera.position.z) < 36) { f.on = true; f.x = d[0]; f.y = d[1]; f.z = d[2]; f.v = 0; }
    }
    let n = 0; const yaw = Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]);
    for (const f of falling) if (f.on) {
      f.v += 9.8 * dt; f.y -= f.v * dt;
      if (f.y < SEA_Y) { f.on = false; api.ripple(f.x, f.z, 0.55); api.onDrip?.(f.x, SEA_Y, f.z); continue; }
      P.set(f.x, f.y, f.z); Q.setFromAxisAngle(UP, yaw); S.set(1, clamp(f.v * 0.12, 0.2, 1), 1); mesh.setMatrixAt(n++, M.compose(P, Q, S));
    }
    mesh.count = n; if (n) mesh.instanceMatrix.needsUpdate = true;
  }

  // ---- Every frame ----
  const near = Array.from({ length: 7 }, () => ({ e: null, w: 0 }));
  function glints(x, y, z) {
    const n = GLINTS[quality.tier] || 3; for (const s of near) { s.e = null; s.w = 0; }
    for (const e of emitters) {
      const power = e.kind === 3 ? e.power * (waking > 0 && Math.hypot(e.x - ISLET.x, e.z - ISLET.z) < front ? waking : 0) : e.power; if (!power) continue;
      const w = power / ((e.x - x) ** 2 + (e.y - y) ** 2 + (e.z - z) ** 2 + 6);
      if (w <= near[n].w) continue;
      let i = n; while (i > 0 && near[i - 1].w < w) { near[i].e = near[i - 1].e; near[i].w = near[i - 1].w; i--; } near[i].e = e; near[i].w = w;
    }
    // The strongest left-out light sets the floor, so swapping one for another never pops.
    for (let i = 0; i < 6; i++) {
      const s = near[i], g = caveUniforms.uGlint.value[i], c = caveUniforms.uGlintColor.value[i];
      if (!s.e || i >= n) { g.w = 0; continue; }
      g.set(s.e.x, s.e.y, s.e.z, s.e.power * (1 - near[n].w / s.w) * (s.e.kind === 1 ? flicker : s.e.kind === 3 ? waking : 1));
      if (s.e.kind === 1) c.copy(caveUniforms.uCaveFlame.value); else if (s.e.x > 12 && s.e.kind === 2) c.setRGB(0.05, 0.42, 0.46); else if (s.e.kind === 2) c.setRGB(0.33, 0.2, 0.55); else c.setRGB(0.3, 0.72, 1.0);
    }
  }
  function daylight() {
    const sun = U.uSunColor.value, sky = U.uSkyColor.value, dir = U.uSunDir.value, high = clamp(dir.y * 1.4, 0, 1);
    caveUniforms.uCaveDay.value.setRGB((sky.r * 0.75 + sun.r * 0.2 * high) * 1.3, (sky.g * 0.8 + sun.g * 0.2 * high) * 1.3, (sky.b * 0.8 + sun.b * 0.17 * high) * 1.3);
    // The beam leans with the sun but always lands on or near the islet.
    const lean = 0.30, l = Math.hypot(dir.x, dir.z) || 1, k = Math.min(lean, l / Math.max(dir.y, 0.05)) / l, aimX = (ISLET.x - SHAFT.bx) / 34, aimZ = (ISLET.z - SHAFT.bz) / 34;
    caveUniforms.uBeam.value.set(aimX - dir.x * k * 0.55, aimZ - dir.z * k * 0.55, clamp((dir.y - 0.08) * 3, 0, 1), 3.4);
    caveUniforms.uBeamColor.value.copy(sun).multiplyScalar(1.5);
  }
  const api = {
    get ready() { return promise ? promise.then(() => {}) : api.load(); },
    load() { return promise ??= build().catch(error => { promise = null; throw error; }); },
    caveAt, push: cavePush, clear: caveClear, crystals: crystalSpots, onDrip: null,
    get waking() { return waking; },
    wake(on = true, instant = false) { wakeOn = on; if (instant) { waking = on ? 1 : 0; front = on ? 90 : 0; } else if (on) front = Math.min(front, 1); },
    ripple(x, z, strength = 1) { caveUniforms.uRipple.value[ring++ % 8].set(x, z, U.uTime.value, strength); },
    update(dt, camera, player = null) {
      light = camera; const { x, y, z } = camera.position;
      if (!loaded) { if (!promise && CAVE_MOUTHS.some(m => Math.hypot(x - m.x, z - m.z) < 170)) api.load().catch(e => console.warn("Caves unavailable:", e.message)); return; }
      const c = caveAt(x, y, z, at), inside = !!c && !(z > -158.5) && !(z < -300), t = U.uTime.value;
      view.inside = inside; view.room = c ? c.room : ""; view.outdoors = !inside || z > -178 || z < -280; view.ocean = !inside || z < -270;
      seen.clear();
      if (inside) for (const r of SEEN[at.room] || []) seen.add(r);
      else for (const m of CAVE_MOUTHS) if (Math.hypot(x - m.x, z - m.z) < (m.id === "mine" ? 260 : 420) && (y < 120 || Math.hypot(x - m.x, z - m.z) < 200)) { if (m.id === "mine") { seen.add("gallery"); } else { seen.add("arch"); if (y < SEA_Y + 1 && z > -345) seen.add("tunnel"); } }
      if (inside && at.room === "cavern") { if (y > SEA_Y) seen.delete("tunnel"); if (z < -236 || x < -24) seen.delete("gallery"); }
      if (inside && at.room === "gallery" && z > -183) for (const r of [...HALVES, "grotto"]) seen.delete(r);
      if (inside && at.room === "tunnel") { if (z < -262) { seen.delete("cavern-nw"); seen.delete("cavern-ne"); } if (x < 24) seen.delete("hall"); if (x > -28) seen.delete("grotto"); }
      group.visible = seen.size > 0;
      if (!group.visible) return;
      const main = HALVES.some(r => seen.has(r)), lean = quality.tier === "low";
      for (const s of shells) { s.mesh.visible = seen.has(s.room); s.image.visible = s.mesh.visible; }
      for (const s of sets) s.mesh.visible = s.room === "cavern" ? main : s.room === "arch" ? seen.has("arch") || seen.has("tunnel") : seen.has(s.room);
      lake.visible = inside && z > -292; beam.visible = main && caveUniforms.uBeam.value.z > 0.01; fall.mesh.visible = fall.spray.visible = main;
      flicker = 0.93 + 0.05 * Math.sin(t * 9.1) * Math.sin(t * 3.7) + 0.03 * Math.sin(t * 23);
      caveUniforms.uCaveFlame.value.setRGB(0.80 * flicker, 0.40 * flicker, 0.15 * flicker);
      waking += ((wakeOn ? 1 : 0) - waking) * (1 - Math.exp(-dt * (wakeOn ? 3 : 0.8))); if (wakeOn && front < 90) front += dt * 9; if (!wakeOn && waking < 0.01) front = 0;
      caveUniforms.uCaveWake.value.set(ISLET.x, ISLET.z, front, waking);
      daylight(); glints(player ? player.x : x, player ? player.y + 1 : y, player ? player.z : z);
      if (inside && main && (fall.t -= dt) < 0) { fall.t = 0.7; api.ripple(fall.x + Math.random() - 0.5, fall.z + Math.random() - 0.5, lean ? 0.8 : 1.4); }
      life(dt, camera, inside);
      if (inside) reflect(camera);
      if (audio && !sound && inside) sound = audio.loop?.("rain"); sound?.set({ gain: inside ? 0.55 : 0, rate: 0.72, x: fall.x, y: SEA_Y + 2, z: fall.z });
    },
    lightAt(x, y, z, out = new THREE.Color()) {
      out.setRGB(0, 0, 0); if (!probes) return out;
      const p = probes, u = clamp((x - p.box.x0) / p.size - 0.5, 0, p.nx - 1.001), v = clamp((y - p.box.y0) / p.size - 0.5, 0, p.ny - 1.001), w = clamp((z - p.box.z0) / p.size - 0.5, 0, p.nz - 1.001), i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), fx = u - i, fy = v - j, fz = w - k;
      let day = 0, lamp = 0, glow = 0, wake = 0;
      for (let q = 0; q < 8; q++) {
        const a = q & 1, b = (q >> 1) & 1, c = q >> 2, o = (((k + c) * p.ny + j + b) * p.nx + i + a) * 4, s = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
        day += p.data[o] * s; lamp += p.data[o + 1] * s; glow += p.data[o + 2] * s; wake += p.data[o + 3] * s;
      }
      const e = (n, c) => (n / 255) ** 2 * p.range[c]; day = e(day, 0); lamp = e(lamp, 1); glow = e(glow, 2); wake = e(wake, 3) * waking;
      day *= z < -195 && z > -265 ? 8 : 1; const d = caveUniforms.uCaveDay.value, f = caveUniforms.uCaveFlame.value, hall = x > 12;
      return out.setRGB(d.r * day + f.r * lamp + (hall ? 0.06 : 0.2) * glow + 0.3 * wake, d.g * day + f.g * lamp + (hall ? 0.28 : 0.14) * glow + 0.7 * wake, d.b * day + f.b * lamp + (hall ? 0.28 : 0.34) * glow + wake);
    },
    visibility: () => view,
    state() {
      const shown = group.visible ? shells.filter(s => s.mesh.visible) : [];
      return { loaded, room: view.room, inside: view.inside, rooms: [...seen], triangles: shown.reduce((n, s) => n + s.mesh.geometry.index.count / 3, 0) + (group.visible ? sets.filter(s => s.mesh.visible && !s.mirrored).reduce((n, s) => n + s.mesh.count * (s.mesh.geometry.index ? s.mesh.geometry.index.count : s.mesh.geometry.attributes.position.count) / 3, 0) : 0), waking, mirror: rt ? [rt.width, rt.height] : null };
    },
    dispose() { unlisten(); sound?.stop(); scene.remove(group); disposables.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); shells.forEach(s => s.mesh.material?.dispose()); mirrorMat?.dispose(); rt?.dispose(); },
  };
  function configure() {
    const low = quality.tier === "low", inner = rockMaterial(quality, false), outer = rockMaterial(quality, true); configure.old?.forEach(m => m.dispose()); configure.old = [inner, outer];
    for (const s of shells) { s.mesh.geometry = low ? s.lo : s.hi; s.mesh.material = s.room === "gallery" || s.room === "arch" ? outer : inner; }
    for (const s of sets) if (s.thin) s.mesh.count = Math.ceil(s.full * (low ? 0.55 : quality.tier === "medium" ? 0.8 : 1));
  }
  const unlisten = quality.onChange(() => { if (loaded) configure(); });
  return api;
}
