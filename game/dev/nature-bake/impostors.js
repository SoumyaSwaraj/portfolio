// Photographs every tree of the generator from the hemi-octahedral directions
// the impostor shader expects.
import * as THREE from "three";
import { growTree } from "../../js/engine/veg-grow.js";
import { IMPOSTOR, TREES } from "../../js/engine/veg-species.js";
import { V, loadFloraTextures, floraGeometry } from "../../js/engine/veg-material.js";
import { PRESETS } from "../../js/engine/quality.js";

const VERT = `attribute vec4 misc; attribute float aAo; varying vec4 vK; varying vec2 vT; varying vec3 vN, vP;
  void main() { vK = vec4(floor(misc.x * 255.0 + 0.5), aAo, misc.w, position.y); vT = uv; vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `precision mediump sampler2DArray; uniform sampler2D uFlora, uFloraN; uniform sampler2DArray uBark, uBarkN; uniform float pass; varying vec4 vK; varying vec2 vT; varying vec3 vN, vP;
  void main() {
    vec4 t; vec3 b = vec3(0.0, 0.0, 1.0);
    if (vK.x < 0.5) { t = texture(uFlora, vT, -1.0); if (t.a < 0.5) discard; float dry = smoothstep(0.16, 0.06, vK.z), l = dot(t.rgb, vec3(0.3, 0.6, 0.1)); t.rgb = mix(t.rgb, l * vec3(1.52, 1.14, 0.52), dry) * (0.62 + 0.76 * vK.z); b = texture(uFloraN, vT).xyz * 2.0 - 1.0; }
    else { t = texture(uBark, vec3(vT, vK.x - 1.0)); t.rgb *= 0.4 + 1.2 * vK.z; b = vec3(texture(uBarkN, vec3(vT, vK.x - 1.0)).xy * 2.0 - 1.0, 1.0); }
    vec3 n = normalize(vN), q0 = dFdx(vP), q1 = dFdy(vP), x = cross(q1, n), y = cross(n, q0); vec2 dx = dFdx(vT), dy = dFdy(vT);
    vec3 T = x * dx.x + y * dy.x, B = x * dx.y + y * dy.y; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
    n = normalize(T * k * b.x * 0.7 - B * k * b.y * 0.7 + n * max(b.z, 0.25));
    gl_FragColor = pass < 0.5 ? vec4(pow(t.rgb * (0.30 + 0.70 * vK.y), vec3(1.0 / 2.2)), 1.0) : vec4(n * 0.5 + 0.5, 1.0);
  }`;
let ready;
export async function bake(renderer, index) {
  ready ??= loadFloraTextures(PRESETS.high, "../../assets/nature/").catch(e => console.log(e.message));
  await ready;
  const { frames: n, frame, pad } = IMPOSTOR, ss = 4, tile = frame * ss;
  const mesh = growTree(index, 0), g = floraGeometry(mesh, 1), size = boxOf(mesh, n), grow = frame / (frame - 2 * pad);
  g.instanceCount = 1;
  const cam = new THREE.OrthographicCamera(-size.x * grow, size.x * grow, size.y * grow, -size.y * grow, 0.1, 200);
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...V, pass: { value: 0 } } });
  const scene = new THREE.Scene(), m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m);
  renderer.setSize(tile * n, tile * n, false); renderer.setScissorTest(true); renderer.setClearColor(0, 0);
  const out = [];
  for (const pass of [0, 1]) {
    mat.uniforms.pass.value = pass;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = viewDir(x, y, n);
      cam.position.set(0, size.z, 0).addScaledVector(d, 100); cam.up.set(0, 1, 0); cam.lookAt(0, size.z, 0);
      renderer.setViewport(x * tile, (n - 1 - y) * tile, tile, tile); renderer.setScissor(x * tile, (n - 1 - y) * tile, tile, tile);
      renderer.render(scene, cam);
    }
    out.push(renderer.domElement.toDataURL("image/png"));
  }
  g.dispose(); mat.dispose(); console.log(TREES[index].id, mesh.index.length / 3);
  return { images: out, box: size.toArray().map(v => +v.toFixed(3)) };
}
const viewDir = (x, y, n) => { const ex = x / (n - 1) * 2 - 1, ey = y / (n - 1) * 2 - 1, px = (ex + ey) / 2, pz = (ex - ey) / 2; return new THREE.Vector3(px, 1 - Math.abs(px) - Math.abs(pz), pz).normalize(); };
/** Half width, half height and centre of the tightest frame that holds every view. */
function boxOf(mesh, n) {
  let w = 0, h = 0; const c = mesh.height / 2, p = mesh.position;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = viewDir(x, y, n), r = new THREE.Vector3(d.z, 0, -d.x).normalize(), u = d.clone().cross(r);
    for (let i = 0; i < p.length; i += 3) { w = Math.max(w, Math.abs(p[i] * r.x + p[i + 2] * r.z)); h = Math.max(h, Math.abs(p[i] * u.x + (p[i + 1] - c) * u.y + p[i + 2] * u.z)); }
  }
  return new THREE.Vector3(w, h, c);
}
