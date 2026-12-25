// One shader for every vehicle, aircraft and machine. Surface type is stored
// per vertex (colour, occlusion, roughness, metalness, paint, light channel),
// so paint, chrome, rubber, cloth and lamps share a single draw call.
import * as THREE from "three";
import { U, bindEnv, DITHER_GLSL } from "./env.js";

/** Light channels, indices into the `lights` array of a skin. */
export const LAMP = { head: 1, tail: 2, brake: 3, left: 4, right: 5, reverse: 6, beaconA: 7, beaconB: 8, burner: 9, dash: 10, navRed: 11, navGreen: 12, strobe: 13, eye: 14, blur: 15 };

let noiseMap = null;
function noise() {
  if (noiseMap) return noiseMap;
  // r soft grime, g flakes and grain, b streaks, a droplets. Tiles.
  const N = 256, data = new Uint8Array(N * N * 4), h = (x, y, s) => { let a = Math.imul(x, 374761393) + Math.imul(y, 668265263) + s; a = Math.imul(a ^ (a >>> 13), 1274126177); return ((a ^ (a >>> 16)) >>> 0) / 4294967296; };
  const v = (x, y, px, py, s) => { const ix = Math.floor(x), iy = Math.floor(y), f = t => t * t * (3 - 2 * t), a = f(x - ix), b = f(y - iy), g = (i, j) => h((ix + i) % px, (iy + j) % py, s); return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, u = x / N, w = y / N;
    let g = 0; for (let o = 0, a = 0.5, p = 4; o < 6; o++, a /= 2, p *= 2) g += a * v(u * p, w * p, p, p, o);
    let s = 0; for (let o = 0, a = 0.6; o < 3; o++, a /= 2) s += a * v(u * (24 << o), w * 3, 24 << o, 3, 40 + o);
    const d = v(u * 40, w * 40, 40, 40, 77);
    data[i] = g * 255; data[i + 1] = h(x, y, 5) * 255; data[i + 2] = Math.min(255, s * 255); data[i + 3] = Math.max(0, d - 0.55) * 566;
  }
  noiseMap = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noiseMap.wrapS = noiseMap.wrapT = THREE.RepeatWrapping;
  noiseMap.magFilter = THREE.LinearFilter; noiseMap.minFilter = THREE.LinearMipmapLinearFilter;
  noiseMap.generateMipmaps = true; noiseMap.anisotropy = 4; noiseMap.needsUpdate = true;
  return noiseMap;
}

const flat = (data, format) => { const t = new THREE.DataTexture(new Uint8Array(data), 1, 1, format); t.needsUpdate = true; return t; };
let noLines = null, noLivery = null;

// Shut lines are stored as distance to the nearest line, so a 4 mm gap stays
// crisp from a texture whose texels are as wide as the gap itself.
const SIZE = 1024, REACH = 6;
const ROW = { side: [0, 0.42], top: [0.42, 0.28], end: [0.7, 0.3] };
export function drawLines(frame, draw) {
  const c = document.createElement("canvas"); c.width = c.height = SIZE;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000"; g.fillRect(0, 0, SIZE, SIZE);
  g.globalCompositeOperation = "lighten"; g.lineJoin = "round"; g.lineCap = "round";
  const { z0, length: L, y0 = 0, height: H, half: W } = frame;
  const ink = (matrix, [row, share], u0, u1) => (d, weight = 1) => {
    const p = new Path2D(); p.addPath(new Path2D(d), matrix);
    g.save(); g.beginPath(); g.rect(u0 * SIZE, row * SIZE + 1, (u1 - u0) * SIZE, share * SIZE - 2); g.clip();
    for (let r = REACH; r > 0; r -= 0.5) { const k = Math.round(255 * (1 - r / REACH) * weight); g.strokeStyle = `rgb(${k},${k},${k})`; g.lineWidth = r * 2; g.stroke(p); }
    g.strokeStyle = `rgb(${255 * weight},${255 * weight},${255 * weight})`; g.lineWidth = 0.7; g.stroke(p);
    g.restore();
  };
  const sx = SIZE / L, sideY = ROW.side[1] * SIZE / H, topY = ROW.top[1] * SIZE / W, endX = 0.5 * SIZE / W, endY = ROW.end[1] * SIZE / H;
  // Paths use metres: side(z, y), top(z, |x|), front and rear(|x|, y).
  draw({
    side: ink(new DOMMatrix([sx, 0, 0, sideY, -z0 * sx, -y0 * sideY]), ROW.side, 0, 1),
    top: ink(new DOMMatrix([sx, 0, 0, topY, -z0 * sx, ROW.top[0] * SIZE]), ROW.top, 0, 1),
    front: ink(new DOMMatrix([endX, 0, 0, endY, 0, ROW.end[0] * SIZE - y0 * endY]), ROW.end, 0, 0.5),
    rear: ink(new DOMMatrix([endX, 0, 0, endY, 0.5 * SIZE, ROW.end[0] * SIZE - y0 * endY]), ROW.end, 0.5, 1),
  });
  const rgba = g.getImageData(0, 0, SIZE, SIZE).data, data = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
/** Decals. draw({left, right, top}) receives 2D contexts scaled to metres, y down as usual, readable from outside; ground is y = 0, nose is up in top(). */
export function drawLivery(frame, draw, size = 1024) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"), { z0, length: L, y0 = 0, height: H, half: W } = frame, S = size;
  const region = (row, share, m, fn) => { g.save(); g.beginPath(); g.rect(0, row * S, S, share * S); g.clip(); g.transform(...m); fn(g); g.restore(); };
  const sx = S / L, sy = 0.3 * S / H, st = 0.2 * S / W, zc = z0 + L / 2;
  // Origin of every region: middle of the vehicle, ground level (sides) or centreline (top). +x reads to the right.
  const api = {
    left: fn => region(0, 0.3, [-sx, 0, 0, -sy, S / 2, -y0 * sy], fn),
    right: fn => region(0.3, 0.3, [sx, 0, 0, -sy, S / 2, 0.3 * S - y0 * sy], fn),
    top: fn => region(0.6, 0.4, [0, st, -sx, 0, S / 2, 0.8 * S], fn),
    zc,
  };
  draw(api);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.premultiplyAlpha = true; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const VERT_HEAD = `
attribute vec4 aCol, aSurf;
#ifdef ANIMATED
  attribute vec4 aAnim;
#endif
#ifdef USE_INSTANCING
  attribute vec4 aState;
  uniform float uTime;
#endif
varying vec4 vCol; varying vec4 vSurf; varying vec3 vO, vON; varying vec2 vGlow;
uniform float uLamps[16];
`;
const FRAG_HEAD = `
varying vec4 vCol; varying vec4 vSurf; varying vec3 vO, vON; varying vec2 vGlow;
uniform vec3 uPaint, uFlakeColor; uniform vec4 uFrame; uniform vec3 uFrame2; uniform float uFlake, uDirt, uWet, uRib;
uniform sampler2D uLines, uLivery, uGrain;
${DITHER_GLSL}
vec4 gSkin; vec4 gGrain; float gLine; vec3 gBump; float gDirt;
`;

/**
 * A skin is one vehicle's pair of materials (solid, glass) with its own colour, lamps, dirt and damage.
 * quality.settings decides clearcoat, flakes and bump.
 */
export function createSkin({ quality, color = 0xffffff, flake = 0, frame = null, lines = null, livery = null, swarm = false, glassTint = 0x0b1012, glassAlpha = 0.42 }) {
  noLines ??= flat([0, 0, 0, 255], THREE.RGBAFormat); noLivery ??= flat([0, 0, 0, 0], THREE.RGBAFormat);
  const f = frame || { z0: -1, length: 2, y0: 0, height: 1, half: 1 };
  const own = {
    uPaint: { value: new THREE.Color(color) }, uFlakeColor: { value: new THREE.Color(1, 1, 1) }, uFlake: { value: flake },
    uDirt: { value: 0.12 }, uDamage: { value: 0 }, uLamps: { value: new Float32Array(16) },
    uFrame: { value: new THREE.Vector4(f.z0, 1 / f.length, f.y0 || 0, 1 / f.height) }, uFrame2: { value: new THREE.Vector3(1 / f.half, f.height, 0) },
    uLines: { value: lines || noLines }, uLivery: { value: livery || noLivery }, uGrain: { value: noise() }, uRib: { value: f.rib || 0 },
  };
  const make = glass => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, envMapIntensity: 1 });
    if (glass) { m.transparent = true; m.premultipliedAlpha = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.forceSinglePass = true; }
    m.defines = { ...m.defines, STANDARD: "", PHYSICAL: "" };
    m.onBeforeCompile = shader => {
      bindEnv(shader);
      Object.assign(shader.uniforms, own);
      shader.uniforms.uTint = { value: new THREE.Vector4(...new THREE.Color(glassTint).toArray(), glassAlpha) };
      shader.vertexShader = VERT_HEAD + shader.vertexShader
        .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
          vCol = vec4(aCol.rgb * aCol.rgb, aCol.a); vSurf = aSurf; vO = position; vON = normal;
          int lamp = int(aSurf.w * 15.0 + 0.5);
          vGlow = vec2(lamp > 0 && lamp < 15 ? uLamps[lamp] : 0.0, lamp == 15 ? 1.0 : 0.0);
          vec3 swung = vec3(position);
          #if defined(ANIMATED) && defined(USE_INSTANCING)
            if (aAnim.w != 0.0) {
              vec3 d = position - aAnim.xyz;
              float a = aAnim.w > 0.0 ? uTime * aAnim.w + aState.y * 6.28 : sin(uTime * 7.0 * aState.w + aState.y * 6.28 - aAnim.w * 1.5708) * 0.4 * min(aState.w, 1.0);
              float s = sin(a), c = cos(a);
              if (aAnim.w > 0.0) { d.xz = vec2(c * d.x + s * d.z, c * d.z - s * d.x); objectNormal.xz = vec2(c * objectNormal.x + s * objectNormal.z, c * objectNormal.z - s * objectNormal.x); }
              else { d.yz = vec2(c * d.y - s * d.z, s * d.y + c * d.z); objectNormal.yz = vec2(c * objectNormal.y - s * objectNormal.z, s * objectNormal.y + c * objectNormal.z); }
              swung = aAnim.xyz + d;
            }
          #endif
          #ifdef USE_INSTANCING
            if (lamp == 14) vGlow.x = 1.0;
            vGlow.x += aState.z * 3.0;
          #endif`)
        .replace("#include <begin_vertex>", "vec3 transformed = swung;")
        .replace("void main() {", `${swarm ? "varying float vHurt;" : ""}\nvoid main() {\n${swarm ? "#ifdef USE_INSTANCING\nvHurt = aState.x;\n#endif" : ""}`);
      let frag = FRAG_HEAD + (swarm ? "varying float vHurt;\n#define DAMAGE vHurt\n" : "uniform float uDamage;\n#define DAMAGE uDamage\n") + (glass ? "uniform vec4 uTint;\n" : "") + shader.fragmentShader;
      frag = frag
        .replace("#include <color_fragment>", glass ? `
          gGrain = texture2D(uGrain, vO.zy * 0.7 + vO.x * 0.3);
          diffuseColor = vec4(mix(uTint.rgb, vCol.rgb, step(0.01, vSurf.w)), 1.0); gLine = 0.0; gBump = vec3(0.0); gDirt = 0.0;` : `
          if (vGlow.y > 0.5) ditherFade(0.34, gl_FragCoord.xy);
          vec3 an = abs(vON);
          if (vSurf.z > 0.07 && vSurf.z < 0.13) {
            // Honeycomb grille; closes up to a dark sheet before it can shimmer.
            vec2 h = (an.y > 0.6 ? vO.xz : an.x > 0.75 ? vO.zy : vO.xy) * 62.0;
            float wide = max(fwidth(h.x), fwidth(h.y));
            h.x *= 1.1547; h.y += 0.5 * mod(floor(h.x), 2.0);
            vec2 c = abs(fract(h) - 0.5);
            if (wide < 0.7 && abs(max(c.x * 1.5 + c.y, c.y * 2.0) - 1.0) > 0.26 + wide * 0.4) discard;
          }
          gGrain = texture2D(uGrain, an.y > 0.6 ? vO.xz * 0.61 : an.x > an.z ? vO.zy * 0.61 : vO.xy * 0.61);
          float paint = smoothstep(0.2, 0.3, vSurf.z);
          diffuseColor.rgb = vCol.rgb * mix(vec3(1.0), uPaint, paint);
          #ifdef USE_COLOR
            diffuseColor.rgb *= vColor;
          #endif
          gLine = 0.0; gBump = vec3(0.0);
          if (vSurf.z > 0.8) {
            float z = (vO.z - uFrame.x) * uFrame.y, y = clamp((vO.y - uFrame.z) * uFrame.w, 0.0, 1.0), x = vO.x * uFrame2.x;
            vec3 dx = dFdx(vO), dy = dFdy(vO);
            vec2 uv, gx, gy; vec3 axisU = vec3(0.0, 0.0, 1.0), axisV = vec3(0.0, 1.0, 0.0);
            vec2 k;
            bool top = an.y > 0.6, side = !top && an.x > an.z * 0.9;
            if (top) { k = vec2(uFrame.y, 0.28 * uFrame2.x); uv = vec2(z, 0.42 + min(abs(x), 0.99) * 0.28); gx = dx.zx * k; gy = dy.zx * k; axisV = vec3(sign(vO.x), 0.0, 0.0); }
            else if (side) { k = vec2(uFrame.y, 0.42 * uFrame.w); uv = vec2(z, y * 0.42); gx = dx.zy * k; gy = dy.zy * k; }
            else { k = vec2(0.5 * uFrame2.x, 0.3 * uFrame.w); uv = vec2(min(abs(x), 0.99) * 0.5 + (vON.z < 0.0 ? 0.5 : 0.0), 0.7 + y * 0.3); gx = dx.xy * k; gy = dy.xy * k; axisU = vec3(sign(vO.x), 0.0, 0.0); }
            float foot = max(length(gx), length(gy)) * ${SIZE}.0;
            float d = (1.0 - textureGrad(uLines, uv, gx, gy).r) * ${REACH}.0;
            float w = max(0.62, foot * 0.75);
            gLine = (1.0 - smoothstep(w * 0.45, w * 1.25, d)) * min(1.0, 0.95 / w);
            #ifdef FINE
              if (foot < 1.6) {
                vec2 e = vec2(1.2 / ${SIZE}.0, 0.0);
                vec2 q = vec2(textureGrad(uLines, uv + e.xy, gx, gy).r - textureGrad(uLines, uv - e.xy, gx, gy).r, textureGrad(uLines, uv + e.yx, gx, gy).r - textureGrad(uLines, uv - e.yx, gx, gy).r);
                gBump = (axisU * q.x + axisV * q.y) * smoothstep(3.2, 1.0, d) * (1.0 - gLine) * 1.1;
              }
            #endif
            {
              // Bumpers borrow the stripes that run into them.
              bool deck = top || (!side && abs(x) < 0.6);
              vec2 luv = deck ? vec2(z, 0.8 - clamp(x, -0.99, 0.99) * 0.2) : vec2(z, (vO.x > 0.0 ? 0.0 : 0.3) + clamp(y, 0.01, 0.99) * 0.3);
              float s = deck ? 0.2 / 0.28 : 0.3 / 0.42;
              vec4 decal = textureGrad(uLivery, luv, gx * vec2(1.0, s), gy * vec2(1.0, s));
              diffuseColor.rgb = mix(diffuseColor.rgb, decal.rgb / max(decal.a, 0.01), decal.a);
            }
          }
          diffuseColor.rgb *= 1.0 - 0.93 * gLine;
          // Road film: heavy low on the body and in the corners, thin streaks above.
          float low = 1.0 - clamp((vO.y - uFrame.z) * uFrame.w * 1.5, 0.0, 1.0);
          gDirt = clamp(uDirt * (0.25 + 1.6 * low * low + 0.5 * (1.0 - vCol.a)) * smoothstep(0.55 - uDirt * 0.5, 0.95, gGrain.r + 0.3 * gGrain.b + 0.25 * low), 0.0, 0.92) * step(vSurf.w, 0.03);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.155, 0.115) * (0.7 + 0.5 * gGrain.b), gDirt);
          float burnt = smoothstep(1.02 - DAMAGE * 0.75, 1.12 - DAMAGE * 0.6, gGrain.r * 1.3 + 0.2 * gGrain.b) * step(0.02, DAMAGE);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.011, 0.01), burnt);`)
        .replace("#include <roughnessmap_fragment>", glass ? "float roughnessFactor = max(vSurf.x, 0.03);" : `
          float roughnessFactor = vSurf.x * (0.86 + 0.28 * gGrain.r);
          roughnessFactor = mix(mix(roughnessFactor, 0.85, max(gDirt, burnt)), roughnessFactor * 0.45, uWet * 0.8);`)
        .replace("#include <metalnessmap_fragment>", glass ? "float metalnessFactor = 0.0;" : "float metalnessFactor = mix(vSurf.y, uFlake * 0.55, paint) * (1.0 - max(gDirt, burnt));")
        .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
          #ifdef FINE
            normal = normalize(normal - (viewMatrix * vec4(gBump * ${glass ? "0.0" : "1.0"}, 0.0)).xyz);
            float beads = uWet * gGrain.a * smoothstep(0.1, 0.5, vON.y);
            normal = normalize(normal + (gGrain.xyz - 0.5) * beads * 0.35);
            nonPerturbedNormal = normal;
          #endif`)
        .replace("#include <normal_fragment_maps>", glass ? "" : `
          #ifdef FINE
            if (uFlake > 0.0 && paint > 0.5) { vec4 fl = texture2D(uGrain, vO.zy * 9.0 + vO.x * 7.0); normal = normalize(normal + (vec3(fl.g, fract(fl.g * 7.31), fract(fl.g * 13.7)) - 0.5) * 0.22 * uFlake); }
          #endif`)
        .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
          #if defined(USE_CLEARCOAT) && !${glass ? 1 : 0}
            material.clearcoat *= paint * (1.0 - gDirt) * (1.0 - burnt) * (1.0 - gLine);
          #endif`)
        .replace("#include <emissivemap_fragment>", glass ? `
          totalEmissiveRadiance += vCol.rgb * vGlow.x * step(0.01, vSurf.w);` : `
          // Lamp lenses are moulded in small ribs; they catch light even when off.
          vec2 rib = abs(fract(vO.xy * 46.0) - 0.5);
          float lens = 0.72 + 0.56 * smoothstep(0.12, 0.42, min(rib.x, rib.y + 0.12));
          totalEmissiveRadiance += vCol.rgb * vGlow.x * lens;
          #ifdef BURN
            totalEmissiveRadiance += vec3(2.2, 0.5, 0.08) * burnt * smoothstep(0.55, 0.9, gGrain.b) * smoothstep(0.6, 1.0, DAMAGE);
          #endif`)
        .replace("#include <aomap_fragment>", glass ? "" : `
          float occ = vCol.a;
          reflectedLight.indirectDiffuse *= occ;
          reflectedLight.indirectSpecular *= clamp(occ * 1.25 - 0.18, 0.0, 1.0) * (1.0 - gLine);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= clamp(occ * 1.3 - 0.12, 0.0, 1.0);
          #endif`);
      if (glass) frag = frag
        .replace("#include <opaque_fragment>", `
          float facing = saturate(abs(dot(normal, normalize(vViewPosition))));
          float fres = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
          vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
          float solid = step(0.01, vSurf.w);
          float alpha = mix(clamp(uTint.a + fres, 0.0, 1.0), 0.5, solid);
          gl_FragColor = vec4((reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * alpha + shine * mix(1.0, 0.7, solid) + totalEmissiveRadiance, alpha);`)
        .replace("#include <premultiplied_alpha_fragment>", "");
      shader.fragmentShader = frag;
    };
    m.customProgramCacheKey = () => `vehicle-${glass ? "glass" : "solid"}-${swarm ? 1 : 0}-${+!!m.defines.FINE}-${+!!m.defines.ANIMATED}`;
    return m;
  };
  const solid = make(false), glass = swarm ? null : make(true);
  if (swarm) solid.defines.ANIMATED = "";
  solid.defines.BURN = "";
  const tune = () => {
    const tier = quality?.tier || "high", fine = tier === "high" || tier === "ultra";
    solid.clearcoat = fine && !swarm ? 1 : 0; solid.clearcoatRoughness = 0.04;
    for (const m of [solid, glass]) if (m && !!m.defines.FINE !== fine) { if (fine) m.defines.FINE = ""; else delete m.defines.FINE; m.needsUpdate = true; }
  };
  tune();
  const off = quality?.onChange?.(tune);
  return {
    solid, glass, uniforms: own, lamps: own.uLamps.value,
    set color(c) { own.uPaint.value.set(c); }, set dirt(v) { own.uDirt.value = v; }, set damage(v) { own.uDamage.value = v; },
    get dirt() { return own.uDirt.value; },
    dispose() { off?.(); solid.dispose(); glass?.dispose(); },
  };
}
