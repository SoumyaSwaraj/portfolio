// Decodes the people packs built by tools/people: shared skin, outfits and
// hair topologies once, then a small position set per person.
import * as THREE from "three";

const BASE = new URL("../../assets/people/", import.meta.url);
const TYPES = [Int16Array, Uint16Array, Int8Array, Uint8Array];

async function unzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** Undo planar delta coding: every column is stored as running differences, 16-bit values as split byte planes. */
function read(pack, [offset, size, type, cols]) {
  const T = TYPES[type];
  if (!cols) return new T(pack.buffer.slice(pack.base + offset, pack.base + offset + size * T.BYTES_PER_ELEMENT));
  const out = new T(size), src = new Uint8Array(pack.buffer, pack.base + offset, size * T.BYTES_PER_ELEMENT), rows = size / cols, wide = T.BYTES_PER_ELEMENT === 2;
  for (let c = 0, i = 0; c < cols; c++) for (let r = 0, v = 0, at = c; r < rows; r++, i++, at += cols) {
    v = wide ? (v + src[i] + (src[i + size] << 8)) & 65535 : (v + src[i]) & 255;
    out[at] = v;
  }
  return out;
}

export async function loadPack(name) {
  const buffer = await unzip(new URL(name + ".bin", BASE)), n = new Uint32Array(buffer, 0, 1)[0];
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const pack = { buffer, base: 4 + n, head, cache: new Map() };
  pack.get = ref => { let a = pack.cache.get(ref); if (!a) pack.cache.set(ref, a = read(pack, ref)); return a; };
  return pack;
}

const bit = (a, i) => (a[i >> 3] >> (i & 7)) & 1;

function unoct(src, dst, at, count) {
  for (let i = 0; i < count; i++) {
    let x = src[i * 2] / 127, y = src[i * 2 + 1] / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const t = x; x = (1 - Math.abs(y)) * (x < 0 ? -1 : 1); y = (1 - Math.abs(t)) * (y < 0 ? -1 : 1); }
    const k = 127 / Math.hypot(x, y, z), o = (at + i) * 4;
    dst[o] = x * k; dst[o + 1] = y * k; dst[o + 2] = z * k;
  }
}

/** Merge skin, eyes and clothes of one person into a vertex buffer with three index ranges. */
export function buildBody(pack, id) {
  const { head, get } = pack, P = head.people[id], S = head.skin, E = head.eyes, O = head.outfits[P.outfit];
  const used = get(P.skin.used), map = new Int32Array(S.n).fill(-1);
  let ns = 0;
  for (let i = 0; i < S.n; i++) if (bit(used, i)) map[i] = ns++;
  const n = ns + E.n + O.n, k = 1 / (head.q * 10);
  const position = new Float32Array(n * 3), normal = new Int8Array(n * 4), uv = new Uint16Array(n * 2), skinIndex = new Uint8Array(n * 4), skinWeight = new Uint8Array(n * 4), aux = new Uint8Array(n * 4);
  const put = (at, count, pos, nor) => {
    const p = get(pos);
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) position[(at + i) * 3 + c] = p[i * 3 + c] * k + (c === 1 ? 0.95 : 0);
    unoct(get(nor), normal, at, count);
  };
  put(0, ns, P.skin.pos, P.skin.nor); put(ns, E.n, P.eyes.pos, P.eyes.nor); put(ns + E.n, O.n, P.cloth.pos, P.cloth.nor);
  const su = get(S.uv), si = get(S.bi), sw = get(S.bw), sa = get(S.aux);
  for (let i = 0; i < S.n; i++) {
    const j = map[i]; if (j < 0) continue;
    uv[j * 2] = su[i * 2]; uv[j * 2 + 1] = su[i * 2 + 1];
    for (let c = 0; c < 4; c++) { skinIndex[j * 4 + c] = si[i * 4 + c]; skinWeight[j * 4 + c] = sw[i * 4 + c]; }
    aux[j * 4 + 1] = sa[i * 2]; aux[j * 4 + 2] = sa[i * 2 + 1];
  }
  uv.set(get(E.uv), ns * 2); skinIndex.set(get(E.bi), ns * 4); skinWeight.set(get(E.bw), ns * 4);
  for (let i = 0; i < E.n; i++) { aux[(ns + i) * 4] = 1; aux[(ns + i) * 4 + 2] = 255; }
  const c0 = ns + E.n, slot = get(O.slot);
  uv.set(get(O.uv), c0 * 2); skinIndex.set(get(O.bi), c0 * 4); skinWeight.set(get(O.bw), c0 * 4);
  for (let i = 0; i < O.n; i++) { aux[(c0 + i) * 4] = slot[i] + 2; aux[(c0 + i) * 4 + 2] = 255; }
  const attributes = {
    position: new THREE.BufferAttribute(position, 3), normal: new THREE.BufferAttribute(normal, 4, true), uv: new THREE.BufferAttribute(uv, 2, true),
    skinIndex: new THREE.BufferAttribute(skinIndex, 4), skinWeight: new THREE.BufferAttribute(skinWeight, 4, true), aux: new THREE.BufferAttribute(aux, 4),
  };
  const levels = [0, 1, 2].map(l => {
    const show = get(P.skin.show[l]), a = get(S.idx[l]), b = get(O.idx[l]), e = l < 2 ? get(E.idx) : [], idx = new Uint16Array(a.length + b.length + e.length);
    let m = 0;
    for (let f = 0; f * 3 < a.length; f++) if (bit(show, f)) for (let c = 0; c < 3; c++) idx[m++] = map[a[f * 3 + c]];
    for (let i = 0; i < e.length; i++) idx[m++] = e[i] + ns;
    for (let i = 0; i < b.length; i++) idx[m++] = b[i] + c0;
    return geometry(attributes, idx.slice(0, m));
  });
  return { levels, slots: O.slots, side: O.side, outfit: P.outfit, joints: Float32Array.from(P.joints), lift: P.lift, height: P.height };
}

function geometry(attributes, index) {
  const g = new THREE.BufferGeometry();
  for (const name in attributes) g.setAttribute(name, attributes[name]);
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6);
  return g;
}

/** Hair cards: uv picks a strand clump, aux carries root-to-tip and occlusion. */
export function buildHair(pack, id) {
  const { head, get } = pack, P = head.people[id].hair;
  if (!P) return null;
  const H = head.hair[P.style], n = H.n, k = 1 / (head.q * 10), p = get(P.pos), position = new Float32Array(n * 3), normal = new Int8Array(n * 4);
  for (let i = 0; i < n * 3; i++) position[i] = p[i] * k + (i % 3 === 1 ? 0.95 : 0);
  unoct(get(P.nor), normal, 0, n);
  const attributes = {
    position: new THREE.BufferAttribute(position, 3), normal: new THREE.BufferAttribute(normal, 4, true), uv: new THREE.BufferAttribute(get(H.uv), 2, true),
    skinIndex: new THREE.BufferAttribute(get(H.bi), 4), skinWeight: new THREE.BufferAttribute(get(H.bw), 4, true), aux: new THREE.BufferAttribute(get(H.aux), 4),
  };
  return H.idx.map(ref => geometry(attributes, get(ref)));
}

async function pixels(name, scale) {
  const blob = await (await fetch(new URL(name + ".webp", BASE))).blob(), img = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, 0, 0, w, h); img.close();
  return ctx.getImageData(0, 0, w, h);
}

function finish(tex, anisotropy) {
  tex.colorSpace = THREE.NoColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = anisotropy; tex.needsUpdate = true;
  return tex;
}

/** Four grey quadrants become RGBA. Rows flip so v points up. */
export async function loadQuad(name, scale, anisotropy) {
  const { data, width, height } = await pixels(name, scale), w = width / 2, h = height / 2, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = ((h - 1 - y) * w + x) * 4, a = (y * width + x) * 4, b = a + h * width * 4;
    out[o] = data[a]; out[o + 1] = data[a + w * 4]; out[o + 2] = data[b]; out[o + 3] = data[b + w * 4];
  }
  return finish(new THREE.DataTexture(out, w, h), anisotropy);
}

export async function loadColor(name, scale, anisotropy) {
  const { data, width, height } = await pixels(name, scale), out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) out.set(data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
  return finish(new THREE.DataTexture(out, width, height), anisotropy);
}

/** Fabric strip → array texture: normal xy from the height column, shade, height. */
export async function loadFabric(anisotropy) {
  const { data, width } = await pixels("fabric", 1), n = width / 2, layers = data.length / 4 / width / n, out = new Uint8Array(n * n * layers * 4), at = (l, x, y) => data[((l * n + (y & (n - 1))) * width + (x & (n - 1))) * 4];
  for (let l = 0; l < layers; l++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = ((l * n + (n - 1 - y)) * n + x) * 4;
    out[o] = 127.5 + (at(l, x - 1, y) - at(l, x + 1, y)) * 0.5; out[o + 1] = 127.5 + (at(l, x, y + 1) - at(l, x, y - 1)) * 0.5;
    out[o + 2] = data[((l * n + y) * width + n + x) * 4]; out[o + 3] = at(l, x, y);
  }
  return finish(new THREE.DataArrayTexture(out, n, n, layers), anisotropy);
}
