// Decodes one surface (albedo above, height below) and derives the packed maps:
// albedo.rgb + occlusion, and normal.xy + roughness + height. Runs in a worker
// where it can, on the main thread where OffscreenCanvas is missing.
function boxBlur(src, n, r) {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n), k = 1 / (2 * r + 1), m = n - 1;
  for (let y = 0; y < n; y++) {
    const o = y * n; let s = 0;
    for (let i = -r; i <= r; i++) s += src[o + (i & m)];
    for (let x = 0; x < n; x++) { tmp[o + x] = s * k; s += src[o + ((x + r + 1) & m)] - src[o + ((x - r) & m)]; }
  }
  for (let x = 0; x < n; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[(i & m) * n + x];
    for (let y = 0; y < n; y++) { out[y * n + x] = s * k; s += tmp[((y + r + 1) & m) * n + x] - tmp[((y - r) & m) * n + x]; }
  }
  return out;
}

export function derive(px, n, { span, depth, rough, vary, grain = 0.25 }) {
  const count = n * n, h = new Float32Array(count), l = new Float32Array(count);
  const albedo = new Uint8Array(count * 4), detail = new Uint8Array(count * 4), m = n - 1;
  for (let i = 0, j = 0; i < count; i++, j += 4) {
    h[i] = px[j + count * 4] / 255;
    l[i] = (px[j] * 0.3 + px[j + 1] * 0.59 + px[j + 2] * 0.11) / 255;
  }
  const wide = boxBlur(h, n, Math.max(2, n >> 6)), soft = boxBlur(l, n, Math.max(2, n >> 7));
  const slope = depth / (span / n) / 8, cavity = Math.min(3, 28 * depth + 0.7);
  for (let y = 0; y < n; y++) {
    const u = ((y - 1) & m) * n, c = y * n, d = ((y + 1) & m) * n;
    for (let x = 0; x < n; x++) {
      const a = (x - 1) & m, b = (x + 1) & m, i = c + x, j = i * 4;
      const dx = (h[u + b] - h[u + a] + 2 * (h[c + b] - h[c + a]) + h[d + b] - h[d + a]) * slope + (l[c + b] - l[c + a]) * grain;
      const dy = (h[u + a] - h[d + a] + 2 * (h[u + x] - h[d + x]) + h[u + b] - h[d + b]) * slope + (l[u + x] - l[d + x]) * grain;
      const s = 127 / Math.sqrt(dx * dx + dy * dy + 1), pit = h[i] - wide[i];
      albedo[j] = px[j]; albedo[j + 1] = px[j + 1]; albedo[j + 2] = px[j + 2];
      albedo[j + 3] = Math.max(70, Math.min(255, 255 * (1 + Math.min(0, pit) * cavity)));
      detail[j] = 128 - dx * s; detail[j + 1] = 128 - dy * s;
      detail[j + 2] = Math.max(8, Math.min(255, 255 * (rough - vary * (l[i] - soft[i]) * 3 - vary * pit)));
      detail[j + 3] = h[i] * 255;
    }
  }
  return { albedo, detail };
}

export async function decode(url, n, spec) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: n, height: n * 2 }) : new OffscreenCanvas(n, n * 2);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0, n, n * 2);
  bitmap.close();
  return derive(g.getImageData(0, 0, n, n * 2).data, n, spec);
}

if (typeof WorkerGlobalScope !== "undefined") {
  onmessage = async ({ data }) => {
    try {
      const { albedo, detail } = await decode(data.url, data.n, data.spec);
      postMessage({ id: data.id, albedo, detail }, [albedo.buffer, detail.buffer]);
    } catch (err) { postMessage({ id: data.id, error: String(err) }); }
  };
}
