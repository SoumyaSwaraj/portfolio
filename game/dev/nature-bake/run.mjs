// node run.mjs sprays|impostors <work dir> [base url]: drives the bake page and writes PNGs for pack.py.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const [what, out, base = "http://localhost:4191"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage();
  page.on("console", m => console.log(m.text())); page.on("pageerror", e => console.log("error", e.message));
  await page.goto(`${base}/dev/nature-bake/`);
  await page.waitForFunction(() => window.ready);
  const save = (name, urls) => urls.forEach((u, i) => writeFileSync(`${out}/${name}_${"cn"[i]}.png`, Buffer.from(u.split(",")[1], "base64")));
  if (what === "sprays") for (const name of await page.evaluate(() => window.sprayNames)) save(name, await page.evaluate(n => window.bakeSpray(n), name));
  else {
    const boxes = [];
    for (let i = 0; i < 16; i++) { const r = await page.evaluate(n => window.bakeImpostor(n), i); save(`tree${i}`, r.images); boxes.push(r.box); }
    writeFileSync(`${out}/boxes.json`, JSON.stringify(boxes));
  }
} finally { await browser.close(); }
