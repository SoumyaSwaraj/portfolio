// Frame statistics and a repeatable benchmark route (?bench=1). Results are
// measured on the visitor's own device and never leave it.
import * as THREE from "three";

export function createMeter(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const frames = new Float32Array(4096), script = new Float32Array(4096), gpu = [];
  const pending = [];
  let n = 0, last = 0, t0 = 0, query = null, calls = 0, triangles = 0;
  return {
    begin(now) {
      if (last && n < frames.length) frames[n] = now - last;
      last = now;
      t0 = performance.now();
      if (ext && pending.length < 6) {
        query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      }
    },
    end() {
      if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(query); query = null; }
      if (n < frames.length) { script[n] = performance.now() - t0; n++; }
      calls = Math.max(calls, renderer.info.render.calls);
      triangles = Math.max(triangles, renderer.info.render.triangles);
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && gpu.length < 4096) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    },
    reset() { n = 0; last = 0; calls = triangles = 0; gpu.length = 0; },
    report() {
      const times = Array.from(frames.subarray(1, n)).sort((a, b) => a - b), cpu = Array.from(script.subarray(1, n)).sort((a, b) => a - b);
      if (times.length < 2) return null;
      const mean = list => list.reduce((s, v) => s + v, 0) / list.length;
      const at = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))];
      const worst = times.slice(Math.floor(times.length * 0.99));
      const r2 = v => Math.round(v * 100) / 100;
      return {
        frames: times.length, avgFps: r2(1000 / mean(times)), low1Fps: r2(1000 / mean(worst)),
        frameMs: { avg: r2(mean(times)), p50: r2(at(times, 0.5)), p95: r2(at(times, 0.95)), p99: r2(at(times, 0.99)) },
        scriptMs: { avg: r2(mean(cpu)), p95: r2(at(cpu, 0.95)) },
        gpuMs: gpu.length ? r2(mean(gpu)) : null,
        draws: calls, triangles,
        geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length || 0,
        heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      };
    },
  };
}

/** Bytes held by textures and geometry reachable from the scene. An estimate: drivers pad and compress differently. */
export function sceneMemory(scene) {
  const textures = new Set(), geometries = new Set();
  const add = v => { if (v?.isTexture) textures.add(v); };
  scene.traverse(o => {
    if (o.geometry) geometries.add(o.geometry);
    for (const m of [o.material, o.customDepthMaterial].flat()) {
      if (!m) continue;
      for (const key in m) add(m[key]);
      for (const key in m.uniforms) add(m.uniforms[key].value);
    }
  });
  add(scene.environment);
  let tex = 0, geo = 0;
  textures.forEach(t => {
    if (t.mipmaps?.length && t.isCompressedTexture) { t.mipmaps.forEach(m => { tex += m.data?.byteLength || 0; }); return; }
    const img = t.image, w = img?.width || 0, h = img?.height || 0;
    const bytes = t.type === THREE.HalfFloatType ? 8 : t.type === THREE.FloatType ? 16 : 4;
    tex += w * h * (img?.depth || 1) * bytes * (t.generateMipmaps ? 1.33 : 1);
  });
  geometries.forEach(g => {
    for (const a of Object.values(g.attributes)) geo += (a.data?.array || a.array)?.byteLength || 0;
    geo += g.index?.array.byteLength || 0;
  });
  return { textureMB: Math.round(tex / 1048576), geometryMB: Math.round(geo / 1048576) };
}

export async function runBench({ meter, scene, quality, stages, seconds = 8, onStage }) {
  const results = [];
  for (const stage of stages) {
    onStage?.(stage.name);
    await stage.setup();
    await new Promise(r => setTimeout(r, 2500));
    meter.reset();
    await new Promise(r => setTimeout(r, (stage.seconds || seconds) * 1000));
    results.push({ stage: stage.name, tier: quality.tier, scale: Math.round(quality.scale * 100) / 100, ...meter.report(), ...sceneMemory(scene) });
  }
  return { date: new Date().toISOString(), hardware: quality.hardware, screen: [innerWidth, innerHeight, devicePixelRatio], results };
}

export function showBench(report) {
  const panel = document.createElement("div");
  panel.className = "bench-panel";
  const rows = report.results.map(r => `<tr><th>${r.stage}</th><td>${r.avgFps}</td><td>${r.low1Fps}</td><td>${r.frameMs?.p95}</td><td>${r.scriptMs?.avg}</td><td>${r.gpuMs ?? "n/a"}</td><td>${r.draws}</td><td>${(r.triangles / 1e6).toFixed(2)}M</td><td>${r.textureMB + r.geometryMB} MB</td></tr>`).join("");
  panel.innerHTML = `<h2>Benchmark · ${report.results[0]?.tier}</h2><p></p><div class="bench-scroll"><table>
    <tr><th>Scene</th><td>Avg FPS</td><td>1% low</td><td>p95 ms</td><td>Script ms</td><td>GPU ms</td><td>Draws</td><td>Triangles</td><td>GPU memory (est.)</td></tr>${rows}</table></div>
    <div><button class="btn btn-gold" data-copy>Copy results</button> <button class="btn" data-close>Close</button></div>`;
  panel.querySelector("p").textContent = `${report.hardware.gpu || "Unknown GPU"} · ${report.screen[0]}×${report.screen[1]} @${report.screen[2]}`;
  panel.querySelector("[data-copy]").onclick = e => navigator.clipboard?.writeText(JSON.stringify(report, null, 1)).then(() => { e.target.textContent = "Copied"; });
  panel.querySelector("[data-close]").onclick = () => panel.remove();
  document.body.append(panel);
}
