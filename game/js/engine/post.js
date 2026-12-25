// The lens. Scene → HDR target → (occlusion, temporal resolve, bloom, light shafts)
// → one final pass with exposure, ACES and grade. Low runs scene + final only.
//
// Frame order: opaque → sky (1000) → refraction copy (first transparent, -1000) →
// stars (-900) → water (use renderOrder -10) → clouds (-5) → other transparents → rain.
// Anything the clouds must be able to cover needs a renderOrder below -5.
//
// Refraction (High+): U.uSceneColor / U.uSceneDepth hold the opaque scene without
// water, or 1x1 black when off. Sample them at gl_FragCoord.xy / vec2(textureSize(uSceneColor, 0)),
// never at 0..1 screen uv, because dynamic resolution uses only part of the texture;
// the used part ends at U.uSceneInfo.xy. U.uSceneInfo.zw = camera near, far.
import * as THREE from "three";
import { U, env } from "./env.js";
import { pass, hdrTarget, blit, fullscreenGeometry } from "./post-pass.js";
import { AO_FRAG, AO_BLUR_FRAG, TAA_FRAG, DOWN_FRAG, UP_FRAG, RAYS_FRAG, METER_FRAG, FINAL_VERT, FINAL_FRAG } from "./post-shaders.js";

U.uSceneColor = { value: null };
U.uSceneDepth = { value: null };
U.uSceneInfo = { value: new THREE.Vector4(1, 1, 0.1, 1000) };

const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
const JITTER = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const v2 = () => ({ value: new THREE.Vector2(1, 1) }), tex = () => ({ value: null }), num = v => ({ value: v });

export function createPipeline({ renderer, scene, camera, quality }) {
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  let s = quality.settings, full = { w: 1, h: 1 }, used = { w: 0, h: 0 }, css = { w: 1, h: 1 };
  let rt = null, copy = null, ao = null, aoSoft = null, history = [], mips = [], rays = null, raysWide = null, meter = [];
  let eye = 1, cave = 0, wetLens = 0, submerged = false;
  const medium = { amount: 0, kind: "water", tint: { value: new THREE.Color(0.2, 0.75, 0.8) }, state: { value: new THREE.Vector2() } };
  let frame = 0, fresh = true, flash = 0, passes = {}, copied = false, meterRate = 1;
  const uSize = v2(), uJitter = v2(), uCam = { value: new THREE.Vector4() }, uDepth = tex(), uMax = v2(), uAoMax = v2();
  const vp = new THREE.Matrix4(), prevVP = new THREE.Matrix4(), inv = new THREE.Matrix4(), sunView = new THREE.Vector3(), flashColor = new THREE.Color(1, 0.96, 0.9);

  // Lives at the head of the transparent queue and copies what has been drawn so far.
  const grab = new THREE.Mesh(fullscreenGeometry(), new THREE.ShaderMaterial({
    name: "refraction-copy", transparent: true, depthWrite: false, depthTest: false, colorWrite: false,
    vertexShader: "void main() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }", fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
  }));
  grab.frustumCulled = false; grab.matrixAutoUpdate = false; grab.renderOrder = -1000; grab.name = "refraction-copy";
  grab.onBeforeRender = () => { if (copy && renderer.getRenderTarget() === rt && !copied) { blit(renderer, rt, copy, used.w, used.h, true); copied = true; } };
  scene.add(grab);

  const target = (w, h, o) => hdrTarget(renderer, w, h, o);
  function free() {
    for (const t of [rt, copy, ao, aoSoft, rays, raysWide, ...history, ...mips, ...meter]) { t?.depthTexture?.dispose(); t?.dispose(); }
    for (const k in passes) passes[k].dispose();
    rt = copy = ao = aoSoft = rays = raysWide = null; history = []; mips = []; meter = []; passes = {};
  }
  function sceneTarget() {
    const depthTexture = new THREE.DepthTexture(full.w, full.h, THREE.UnsignedIntType);
    return target(full.w, full.h, { depthBuffer: true, depthTexture });
  }
  function build(lost = false) {
    if (!lost) free(); else { grab.visible = false; history = []; mips = []; meter = []; rays = raysWide = ao = aoSoft = copy = null; passes = {}; }
    s = quality.settings;
    const { w, h } = full;
    rt = sceneTarget();
    rt.scissorTest = true;
    uDepth.value = rt.depthTexture;
    if (s.water.refraction) copy = sceneTarget();
    grab.visible = !!copy;
    U.uSceneColor.value = copy?.texture ?? null; U.uSceneDepth.value = copy?.depthTexture ?? null;
    const defines = {};
    if (s.ssao) {
      ao = target(w / 2, h / 2); aoSoft = target(w / 2, h / 2);
      ao.scissorTest = aoSoft.scissorTest = true;
      passes.ao = pass("occlusion", AO_FRAG, { uDepth, uCam, uSize, uSunView: { value: sunView }, uPhase: num(0), uRadius: num(1.1), uContact: num(0) }, { defines: { AO_SAMPLES: s.ssao } });
      passes.aoBlur = pass("occlusion-blur", AO_BLUR_FRAG, { uAo: { value: ao.texture }, uTexel: { value: new THREE.Vector2(1 / ao.width, 1 / ao.height) }, uMax: uAoMax });
    }
    if (s.taa) {
      history = [target(w, h), target(w, h)];
      passes.taa = pass("temporal", TAA_FRAG, {
        uDepth, uCam, uSize, uJitter, uColor: { value: rt.texture }, uHistory: tex(), uAo: { value: aoSoft?.texture ?? null }, uAoMax, uAoOn: num(ao ? 1 : 0),
        uOut: { value: new THREE.Vector2(w, h) }, uReproject: { value: new THREE.Matrix4() }, uFeedback: num(0), uHaze: U.uHaze,
      });
    } else defines.FXAA = 1;
    if (s.bloom) {
      const levels = s.taa ? 6 : 5;
      for (let i = 0, mw = w, mh = h; i < levels; i++) { mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1); mips.push(target(mw, mh)); }
      passes.first = pass("bloom-first", DOWN_FRAG, { uSrc: tex(), uTexel: { value: new THREE.Vector2(1 / w, 1 / h) }, uMax: s.taa ? v2() : uMax, uDepth, uDepthMax: uMax, uThreshold: num(1.5) }, { defines: { FIRST: 1 } });
      passes.down = pass("bloom-down", DOWN_FRAG, { uSrc: tex(), uTexel: v2(), uMax: v2() });
      passes.up = pass("bloom-up", UP_FRAG, { uSrc: tex(), uTexel: v2(), uMix: num(0.6) }, { transparent: true, blending: THREE.NormalBlending });
      meter = [0, 1].map(() => target(1, 1, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
      passes.meter = pass("light-meter", METER_FRAG, { uSrc: { value: mips[levels - 1].texture }, uOld: tex(), uRate: v2() });
      defines.BLOOM = 1; defines.METER = 1;
    }
    if (s.godRays && s.bloom) {
      rays = target(w / 4, h / 4);
      raysWide = target(w / 4, h / 4);
      const uSun = v2();
      passes.rays = pass("light-shafts", RAYS_FRAG, { uSrc: { value: mips[1].texture }, uSun, uBase: num(0) });
      passes.raysFine = pass("light-shafts-fine", RAYS_FRAG, { uSrc: { value: raysWide.texture }, uSun, uBase: num(0) }, { defines: { FINE: 1 } });
      defines.RAYS = 1; defines.LENS = 1;
    }
    const finalUniforms = {
      uColor: { value: rt.texture }, uTexel: { value: new THREE.Vector2(1 / w, 1 / h) }, uMax: s.taa ? v2() : uMax, uTime: U.uTime, uExposure: num(1), uFlash: num(0), uFlashColor: { value: flashColor },
      uSpeed: num(0), uAspect: num(w / h), uSharp: num(s.taa ? 0.55 : 0.35), uMeter: tex(), uBloom: { value: mips[0]?.texture ?? null },
      uRays: { value: rays?.texture ?? null }, uRayTint: { value: new THREE.Color(0, 0, 0) }, uSunScreen: { value: new THREE.Vector4() },
      uMeterRange: { value: new THREE.Vector3(0.62, 1.55, 0.34) }, uDepth, uCam, uDepthMax: uMax, uMediumTint: medium.tint, uMedium: medium.state,
    };
    passes.final = pass("final", FINAL_FRAG, finalUniforms, { defines, vertexShader: FINAL_VERT });
    // The wet lens is its own program, so dry frames pay nothing. Warmed here to avoid a hitch at the first dive.
    passes.finalWet = pass("final-wet", FINAL_FRAG, finalUniforms, { defines: { ...defines, WATER: 1 }, vertexShader: FINAL_VERT });
    passes.finalWet.compile(renderer);
    used.w = 0; fresh = true; meterRate = 1;
  }
  function resize(w, h, lost = false) {
    css = { w, h };
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, quality.settings.pixelRatio));
    renderer.setSize(w, h, false);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    full = { w: Math.max(4, size.x), h: Math.max(4, size.y) };
    build(lost);
  }
  const unlisten = quality.onChange(() => resize(css.w, css.h));
  const canvas = renderer.domElement, restored = () => resize(css.w, css.h, true);   // the old GL objects died with the context
  canvas.addEventListener("webglcontextrestored", restored);

  /** Dynamic resolution draws into a corner of targets that keep their full size. */
  function region() {
    const w = Math.max(4, Math.round(full.w * quality.scale / 2) * 2), h = Math.max(4, Math.round(full.h * quality.scale / 2) * 2);
    if (w === used.w && h === used.h) return;
    used = { w: Math.min(w, full.w), h: Math.min(h, full.h) };
    rt.viewport.set(0, 0, used.w, used.h); rt.scissor.copy(rt.viewport);
    uSize.value.set(used.w, used.h); uMax.value.set(used.w / full.w, used.h / full.h);
    if (ao) {
      const aw = Math.min(ao.width, Math.ceil(used.w / 2)), ah = Math.min(ao.height, Math.ceil(used.h / 2));
      for (const t of [ao, aoSoft]) { t.viewport.set(0, 0, aw, ah); t.scissor.copy(t.viewport); }
      uAoMax.value.set(aw / ao.width, ah / ao.height);
    }
    U.uSceneInfo.value.set(used.w, used.h, camera.near, camera.far);
  }

  const api = {
    /** 0..1 radial speed blur (High+). */
    speed: 0,
    /** Development hook: called with a pass name after each pass. */
    probe: null,
    get sceneColor() { return U.uSceneColor.value; },
    get sceneDepth() { return U.uSceneDepth.value; },
    resize,
    /** White-out, e.g. from a nearby blast. */
    flash(amount) { flash = Math.max(flash, Math.min(1, amount)); },
    /**
     * What the lens is in. "water": swell, absorption towards `tint` and soft distance; dropping
     * back to 0 leaves droplets for a second. "cave": eyes adapt over a wider range. Call when it changes or every frame.
     */
    setMedium(amount, tint = null, kind = env.medium === "cave" ? "cave" : "water") {
      medium.amount = Math.min(1, Math.max(0, amount)); medium.kind = kind;
      if (tint) medium.tint.value.set(tint);
    },
    /** Forget temporal history after a camera cut or teleport. */
    cut() { fresh = true; meterRate = 1; },
    render(dt = 1 / 60) {
      if (renderer.getContext().isContextLost()) return;
      if (!rt) resize(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height);
      renderer.info.reset();
      region();
      copied = false;
      camera.updateMatrixWorld();
      const p = camera.projectionMatrix.elements, p8 = p[8], p9 = p[9];
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      uCam.value.set(camera.near, camera.far, 1 / p[0], 1 / p[5]);
      uJitter.value.set(0, 0);
      if (s.taa) {
        const j = JITTER[frame % 16];
        uJitter.value.set(j[0], j[1]);
        p[8] -= 2 * j[0] / used.w; p[9] -= 2 * j[1] / used.h;
      }
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      p[8] = p8; p[9] = p9;
      api.probe?.("scene");

      const phase = s.taa ? (frame * 0.61803399) % 1 : 0;
      if (ao) {
        const u = passes.ao.uniforms;
        sunView.copy(U.uSunDir.value).transformDirection(camera.matrixWorldInverse);
        u.uPhase.value = phase;
        u.uContact.value = Math.min(1, Math.max(U.uSunColor.value.g, U.uSunColor.value.r) * 1.2) * 0.62;
        passes.ao.render(renderer, ao); passes.aoBlur.render(renderer, aoSoft);
        api.probe?.("occlusion");
      }
      const final = passes.final.uniforms;
      let image = rt.texture;
      if (s.taa) {
        const u = passes.taa.uniforms, out = history[frame & 1];
        u.uHistory.value = history[(frame + 1) & 1].texture;
        u.uReproject.value.multiplyMatrices(prevVP, inv.copy(vp).invert());
        u.uFeedback.value = fresh ? 0 : 0.93;
        passes.taa.render(renderer, out);
        image = out.texture;
        api.probe?.("temporal");
      }
      prevVP.copy(vp);
      final.uColor.value = image;
      const lens = final.uSunScreen.value; lens.z = 0; lens.w = full.h / full.w;
      if (mips.length) {
        passes.first.uniforms.uSrc.value = image;
        passes.first.render(renderer, mips[0]);
        const d = passes.down.uniforms, up = passes.up.uniforms;
        for (let i = 1; i < mips.length; i++) { d.uSrc.value = mips[i - 1].texture; d.uTexel.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height); passes.down.render(renderer, mips[i]); }
        const m = passes.meter.uniforms, a = meter[frame & 1];
        m.uOld.value = meter[(frame + 1) & 1].texture;
        const step = Math.min(dt, 0.1);
        if (meterRate) m.uRate.value.set(1, 1); else m.uRate.value.set(1 - Math.exp(-step * 2.6), 1 - Math.exp(-step * 0.75));
        meterRate = 0;
        passes.meter.render(renderer, a);
        final.uMeter.value = a.texture;
        if (rays) shafts(final, lens);
        for (let i = mips.length - 2; i >= 0; i--) { up.uSrc.value = mips[i + 1].texture; up.uTexel.value.set(1 / mips[i + 1].width, 1 / mips[i + 1].height); passes.up.render(renderer, mips[i], false); }
        api.probe?.("bloom");
      }
      adapt(final, dt);
      final.uFlash.value = flash; flash = flash < 0.004 ? 0 : flash * Math.exp(-dt * 5);
      final.uSpeed.value = api.speed;
      (medium.state.value.x > 0 || wetLens > 0 ? passes.finalWet : passes.final).render(renderer, null);
      api.probe?.("final");
      frame++; fresh = false;
    },
    /** Compile for the buffer the scene is really drawn to; for the screen, every shader would be built twice. */
    prepare(start) { renderer.setRenderTarget(rt); try { return start(); } finally { renderer.setRenderTarget(null); } },
    dispose() { unlisten(); canvas.removeEventListener("webglcontextrestored", restored); scene.remove(grab); free(); },
    state() {
      const list = [rt, copy, ao, aoSoft, rays, raysWide, ...history, ...mips].filter(Boolean);
      return { tier: quality.tier, full: [full.w, full.h], used: [used.w, used.h], targets: list.length,
        megabytes: list.reduce((n, t) => n + t.width * t.height * (8 + (t.depthTexture ? 4 : 0)), 0) / 1048576 };
    },
  };
  /** Glare fades in a second, darkness opens up over several, as eyes do. */
  function adapt(final, dt) {
    dt = Math.min(dt, 0.1);
    const inCave = medium.kind === "cave" ? medium.amount : env.medium === "cave" ? 1 : 0, water = medium.kind === "water" ? medium.amount : 0;
    // Under rock the hour outside stops mattering. Without a meter (Low) the open pupil is assumed.
    const target = THREE.MathUtils.lerp(env.exposure, mips.length ? 1.6 : 3.2, inCave);
    if (fresh) { eye = target; cave = inCave; }
    eye *= Math.exp(Math.log(target / eye) * (1 - Math.exp(-dt * (target < eye ? 2.6 : 0.75))));
    cave += (inCave - cave) * (1 - Math.exp(-dt * (inCave < cave ? 1.6 : 0.9)));
    final.uExposure.value = eye;
    final.uMeterRange.value.set(0.62 - 0.22 * cave, 1.55 + 2.6 * cave + 0.7 * water, 0.34 + 0.24 * cave);
    if (submerged && water < 0.15) { wetLens = 1; submerged = false; } else if (water > 0.5) submerged = true;
    wetLens = water > 0.15 ? 0 : Math.max(0, wetLens - dt / 1.3);
    medium.state.value.set(water, wetLens);
  }
  const sunPoint = new THREE.Vector4();
  function shafts(final, lens) {
    const d = U.uSunDir.value, tint = final.uRayTint.value.setRGB(0, 0, 0);
    sunPoint.set(d.x, d.y, d.z, 0).applyMatrix4(vp);
    if (sunPoint.w <= 0.05 || U.uNight.value > 0.6 || (env.medium && env.medium !== "air")) return;
    const x = sunPoint.x / sunPoint.w * 0.5 + 0.5, y = sunPoint.y / sunPoint.w * 0.5 + 0.5;
    const off = Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)), k = Math.min(1, Math.max(0, (0.95 - off) / 0.45));
    if (k <= 0) return;
    const u = passes.rays.uniforms, h = U.uHorizonColor.value, c = U.uSunColor.value;
    u.uSun.value.set(x, y); u.uBase.value = h.g * 1.1;
    passes.rays.render(renderer, raysWide); passes.raysFine.render(renderer, rays);
    tint.setRGB(1, 0.92, 0.8).multiplyScalar(0.34 * k);
    if (off < 0.5) { lens.x = x; lens.y = y; lens.z = Math.min(1, c.r); }
  }
  return api;
}
