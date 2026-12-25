// Weathered rock towers off the south beach, dressed in the terrain's own rock
// and grass so they belong to the coast behind them.
import * as THREE from "three";
import { SEA_Y, fbm } from "../engine/world-map.js";
import { bindEnv } from "../engine/env.js";
import { ground, LAYER } from "../engine/terrain.js";

/** [x, z, radius, height above the sea] */
export const STACKS = [[150, 392, 15, 46], [118, 372, 9, 27], [52, 398, 12, 38], [-22, 336, 10, 24], [-52, 372, 14, 52], [-120, 352, 9, 30], [214, 402, 11, 34], [-236, 330, 12, 40]];
const mix = (a, b, t) => a + (b - a) * t, step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

function tower([x, z, r, h], fine) {
  const around = fine ? 72 : 40, up = fine ? 64 : 34, foot = SEA_Y - 14, pos = [], index = [], lean = fbm(x * 0.1, z * 0.1, 2, 5) * 3;
  const spot = (a, t) => {
    const y = t * (h + 14), over = y - 14, ca = Math.cos(a), sa = Math.sin(a);
    // Beds of harder and softer rock step in and out; joints cut down through them.
    const bed = fbm(over * 0.21 + x, 3.1, 3, 17), ledge = Math.round((over + bed * 5) / 3.1) * 0.37, tier = (Math.sin(ledge * 9.7 + x) + Math.sin(ledge * 23.1)) * 0.035;
    const joint = Math.abs(fbm(ca * 2.1 + x * 0.3, sa * 2.1 + over * 0.012, 3, 41)), cut = -0.26 * Math.exp(-joint * joint * 160), bulk = fbm(ca * 0.9 + x * 0.13, sa * 0.9 + over * 0.03 + z * 0.1, 4, 23) * 0.85, grain = fbm(ca * 5 + over * 0.13, sa * 5 + over * 0.21, 3, 61) * 0.17;
    const taper = mix(1.12, 0.62, step(0, 1, Math.max(0, over) / h)) + 0.35 * step(4, -14, over), notch = -0.2 * Math.exp(-((over - 1.1) ** 2) / 3.2);
    const k = r * Math.max(0.3, taper + tier + cut + bulk * 0.4 + grain + notch);
    return [x + ca * k + lean * over / h, foot + y + (t > 0.9 ? fbm(ca + x, sa + z, 2, 9) * 6 * (t - 0.9) * 10 : 0), z + sa * k + lean * 0.6 * over / h];
  };
  for (let j = 0; j <= up; j++) for (let i = 0; i <= around; i++) pos.push(...spot(i / around * Math.PI * 2, j / up));
  // The crown: rings shrinking to a rounded, uneven top.
  const caps = 6; for (let c = 1; c <= caps; c++) for (let i = 0; i <= around; i++) { const a = i / around * Math.PI * 2, p = spot(a, 1), q = 1 - c / caps, cx = x + lean, cz = z + lean * 0.6, px = mix(cx, p[0], q), pz = mix(cz, p[2], q); pos.push(px, mix(p[1], SEA_Y + h, 1 - q) + Math.sqrt(1 - q * q) * r * 0.16 + fbm(px * 0.22, pz * 0.22, 3, 3) * 1.6 * (1 - q * 0.4), pz); }
  const row = around + 1; for (let j = 0; j < up + caps; j++) for (let i = 0; i < around; i++) { const a = j * row + i, b = a + row; index.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  const n = g.attributes.normal; for (let j = 0; j <= up + caps; j++) { const a = j * row, b = a + around, v = [0, 1, 2].map(k => n.array[a * 3 + k] + n.array[b * 3 + k]), l = Math.hypot(...v) || 1; for (const s of [a, b]) n.setXYZ(s, v[0] / l, v[1] / l, v[2] / l); }
  return g;
}
export function createStacks(quality) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.93 }), group = new THREE.Group();
  material.onBeforeCompile = s => {
    bindEnv(s); Object.assign(s.uniforms, { tColour: ground.colour, tRelief: ground.relief });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRock, vRockN;").replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvRockN = objectNormal;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRock = position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
precision highp sampler2DArray; uniform sampler2DArray tColour, tRelief; varying vec3 vRock, vRockN;
vec4 rockAt(vec2 p, float layer, out vec4 r) { r = texture(tRelief, vec3(p, layer)); return texture(tColour, vec3(p, layer)); }`)
      .replace("#include <map_fragment>", `
  vec3 rn = normalize(vRockN), w = pow(abs(rn), vec3(5.0)); w /= w.x + w.y + w.z; vec4 rx, rz, ry, rg, rb;
  vec4 cx = rockAt(vRock.zy / 5.6, ${LAYER.rock}.0, rx), cz = rockAt(vRock.xy / 5.6, ${LAYER.rock}.0, rz), big = rockAt((abs(rn.x) > abs(rn.z) ? vRock.zy : vRock.xy) / 23.0, ${LAYER.rock}.0, rb), cy = rockAt(vRock.xz / 3.1, ${LAYER.grass}.0, rg);
  vec4 cr = rockAt(vRock.xz / 5.6, ${LAYER.rock}.0, ry); vec3 rock = cx.rgb * w.x + cz.rgb * w.z + cr.rgb * w.y; rock *= 0.5 + 0.95 * big.rgb / 0.22 * 0.5;
  float band = sin(vRock.y * 0.9 + big.a * 5.0) * 0.5 + 0.5, above = vRock.y - (${SEA_Y.toFixed(1)}); rock *= mix(vec3(0.86, 0.80, 0.74), vec3(1.16, 1.08, 0.96), band);
  float turf = smoothstep(0.62, 0.86, rn.y + (cx.a - 0.5) * 0.3) * smoothstep(9.0, 16.0, above), tide = 1.0 - smoothstep(0.6, 2.6 + big.a * 1.6, above), weed = smoothstep(2.2, 0.4, above) * smoothstep(0.35, 0.7, cx.a);
  rock = mix(rock, vec3(0.62, 0.60, 0.55), smoothstep(0.5, 0.95, rn.y) * smoothstep(0.52, 0.7, big.a) * 0.6 * smoothstep(8.0, 20.0, above));
  rock = mix(rock * mix(1.0, 0.42, tide), vec3(0.045, 0.055, 0.02), weed * 0.6); diffuseColor.rgb = mix(rock, cy.rgb, turf);
  float hollow = mix((rx.a * w.x + rz.a * w.z + ry.a * w.y), rg.a, turf) * mix(0.62, 1.0, smoothstep(0.1, 0.6, big.a));`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.32, tide * 0.8);")
      .replace("#include <normal_fragment_maps>", `
  vec2 sx = rx.xy * 2.0 - 1.0, sz = rz.xy * 2.0 - 1.0, sy = mix(ry.xy, rg.xy, turf) * 2.0 - 1.0, sb = rb.xy * 2.0 - 1.0;
  vec3 bump = vec3(0.0, sx.y, sx.x) * w.x + vec3(sz.x, sz.y, 0.0) * w.z + vec3(sy.x, 0.0, sy.y) * w.y + (abs(rn.x) > abs(rn.z) ? vec3(0.0, sb.y, sb.x) : vec3(sb.x, sb.y, 0.0)) * 0.9;
  normal = normalize(normal - mat3(viewMatrix) * bump * 1.1);`)
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= hollow; reflectedLight.directDiffuse *= mix(0.7, 1.0, hollow);");
  };
  for (const s of STACKS) { const m = new THREE.Mesh(tower(s, quality.tier !== "low"), material); m.castShadow = m.receiveShadow = true; group.add(m); }
  return group;
}
