// Image-based light from the live sky. A full prefilter is far too long for one
// frame, so the faces and blur levels are spread out, then copied into a texture
// whose identity never changes: materials keep their programs and nothing hitches.
import * as THREE from "three";
import { blit } from "./post-pass.js";

export function createIbl({ renderer, scene, dome, size }) {
  const envScene = new THREE.Scene();
  envScene.add(dome);
  const eye = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  const faces = [[1, 0, 0, 0, 1, 0], [0, 1, 0, 0, 0, -1], [0, 0, 1, 0, 1, 0], [-1, 0, 0, 0, 1, 0], [0, -1, 0, 0, 0, 1], [0, 0, -1, 0, 1, 0]];
  let gen = null, work = null, live = null, step = -1, levels = 0;

  function setup(lost = false) {
    if (!lost) { gen?.dispose(); work?.dispose(); live?.dispose(); }
    gen = new THREE.PMREMGenerator(renderer);
    gen._setSize(size);
    work = gen._allocateTargets();
    live = gen._allocateTargets();
    live.scissorTest = false;
    live.texture.name = "sky-light";
    levels = gen._lodPlanes.length;
    scene.environment = live.texture;
  }
  const area = (t, x, y, w, h) => { t.viewport.set(x, y, w, h); t.scissor.set(x, y, w, h); };
  function face(i) {
    const f = faces[i];
    eye.up.set(f[3], f[4], f[5]);
    eye.lookAt(f[0], f[1], f[2]);
    area(work, (i % 3) * size, i > 2 ? size : 0, size, size);
    renderer.setRenderTarget(work);
    renderer.render(envScene, eye);
  }
  function blur(i) {
    const s = gen._sigmas, sigma = Math.sqrt(s[i] * s[i] - s[i - 1] * s[i - 1]);
    gen._blur(work, i - 1, i, sigma, axes[(levels - i - 1) % axes.length]);
  }
  function run(from, to) {
    const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = from; i < to; i++) {
      if (i < 6) face(i);
      else if (i < 5 + levels) blur(i - 5);
      else blit(renderer, work, live, live.width, live.height);
    }
    renderer.setRenderTarget(old);
    renderer.autoClear = auto;
  }
  setup();
  return {
    get busy() { return step >= 0; },
    begin() { if (step < 0) step = 0; },
    /** One slice of work: two faces or two blur levels. */
    tick() {
      if (step < 0) return;
      const total = 6 + levels, next = Math.min(total, step + 2);
      run(step, next);
      step = next >= total ? -1 : next;
    },
    now() { run(0, 6 + levels); step = -1; },
    resize(next) { if (next !== size) { size = next; setup(); this.now(); } },
    restore() { setup(true); step = -1; },
  };
}
const P = (1 + Math.sqrt(5)) / 2, Q = 1 / P;
const axes = [[-P, Q, 0], [P, Q, 0], [-Q, 0, P], [Q, 0, P], [0, P, -Q], [0, P, Q], [-1, 1, -1], [1, 1, -1], [-1, 1, 1], [1, 1, 1]].map(v => new THREE.Vector3(...v));
