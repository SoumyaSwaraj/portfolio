// Swimming and cave shape, without a browser: node game/tests/swim.test.mjs
import assert from "node:assert/strict";
import { SEA_Y, heightAt } from "../js/engine/world-map.js";
import * as C from "../js/engine/caves-map.js";
import { createSwim, LUNGS } from "../js/engine/swim.js";

const idle = { ix: 0, iz: 0, yaw: 0, pitch: 0, sprint: false, up: false, down: false, jump: false };
const body = (x, y, z) => ({ x, y, z, yaw: 0, vx: 0, vy: 0, vz: 0 });
const run = (swim, b, input, seconds, hz = 60) => { for (let i = 0; i < seconds * hz; i++) swim.step(b, { ...idle, ...input }, 1 / hz); return b; };
const test = (name, fn) => { fn(); console.log("ok", name); };
const offshore = { x: 0, z: 420 };   // deep, open water south of the beach
assert.ok(heightAt(offshore.x, offshore.z) < SEA_Y - 5, "bench point is deep");

test("caves never come near the surface outside their mouths", () => {
  for (let x = -78; x <= 72; x += 2) for (let z = -299; z <= -150; z += 2) {
    if (C.caveMouthDistance(x, z) < 1.5) continue;
    const h = heightAt(x, z);
    for (let y = Math.min(37, h + 2); y > -19; y -= 1) if (C.caveSdf(x, y, z) < 0) { assert.ok(h - y > 2, `cover ${h - y} at ${x},${y},${z}`); break; }
  }
});
test("one connected way from the mine to the sea", () => {
  let y = 14; for (const [x, z] of [[0, -153], [0, -160], [4, -170], [10, -180], [12.5, -189], [8, -197], [13, -203.5], [20, -208.5], [24, -215]]) { const c = C.caveAt(x, y + 0.6, z); assert.ok(c, `floor at ${x},${z}`); assert.ok(c.ceiling - c.floor > 2.2); assert.ok(Math.abs(c.floor - y) < 4); y = c.floor; }
  // Flood fill on a coarse lattice proves there is a swimmer-wide route.
  const S = 1.5, key = (i, j, k) => i + 200 * (j + 60 * k), seen = new Set(), queue = [[Math.round(12), Math.round((1 + 20) / S), Math.round((-215 + 320) / S)]], open = (i, j, k) => C.caveSdf(i * S, -20 + j * S, -320 + k * S) < -0.55;
  let sea = false, grotto = false, hall = false; const from = [16, 14, 70]; queue[0] = from; assert.ok(open(...from));
  while (queue.length) { const [i, j, k] = queue.pop(); for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const n = [i + a, j + b, k + c], q = key(n[0] + 60, n[1], n[2]); if (n[1] < 0 || n[1] > 40 || seen.has(q) || !open(...n)) continue; seen.add(q); queue.push(n); const x = n[0] * S, z = -320 + n[2] * S; sea ||= z < -303; grotto ||= x < -58; hall ||= x > 48; } }
  assert.ok(sea && grotto && hall, `sea ${sea} grotto ${grotto} hall ${hall}`);
});
test("caveAt matches the field and stays out of the open", () => {
  assert.equal(C.caveAt(0, heightAt(0, -200), -200), null); assert.equal(C.caveAt(0, 2, 0), null); assert.equal(C.caveAt(0, -20, 300), null);
  const c = C.caveAt(-14, 1, -230); assert.ok(Math.abs(C.caveSdf(-14, c.floor, -230)) < 0.05); assert.equal(c.room, "cavern");
});
test("a still swimmer floats with the head out", () => { const b = run(createSwim(), body(offshore.x, SEA_Y - 1, offshore.z), {}, 6); assert.ok(b.swim.on && !b.swim.under); assert.ok(Math.abs(b.y - (SEA_Y - 1.42)) < 0.12, `rests at ${b.y - SEA_Y}`); assert.ok(Math.abs(b.vy) < 0.05); });
test("crawl and sprint reach sensible speeds", () => {
  const a = run(createSwim(), body(offshore.x, SEA_Y - 1.4, offshore.z), { iz: -1, yaw: Math.PI }, 5), s = run(createSwim(), body(offshore.x, SEA_Y - 1.4, offshore.z), { iz: -1, yaw: Math.PI, sprint: true }, 5);
  assert.ok(a.swim.speed > 1.9 && a.swim.speed < 3.6, `crawl ${a.swim.speed}`); assert.ok(s.swim.speed > 4 && s.swim.speed < 6.4, `sprint ${s.swim.speed}`); assert.ok(!a.swim.under && !s.swim.under);
});
test("frame rate does not change the swim", () => {
  const ends = [24, 30, 60, 144].map(hz => run(createSwim(), body(offshore.x, SEA_Y - 1.4, offshore.z), { iz: -1, yaw: Math.PI, pitch: -0.7 }, 3, hz));
  for (const e of ends) assert.ok(Math.hypot(e.x - ends[3].x, e.y - ends[3].y, e.z - ends[3].z) < 0.35, `drift ${Math.hypot(e.x - ends[3].x, e.y - ends[3].y, e.z - ends[3].z)}`);
});
test("diving, gliding and rising", () => {
  const swim = createSwim(), b = run(swim, body(offshore.x, SEA_Y - 1.4, offshore.z), { down: true }, 2.5); assert.ok(b.swim.under && b.y < SEA_Y - 3.4, `dived to ${b.y}`);
  const v = b.y; run(swim, b, {}, 1); assert.ok(b.vy > -1.2, "momentum bleeds off"); run(swim, b, {}, 30); assert.ok(b.y > v, "drifts up");
  run(swim, b, { up: true }, 6); assert.ok(!b.swim.under, "kicks to the surface");
});
test("running out of air lifts you, and air comes back", () => {
  const swim = createSwim(), b = body(offshore.x, SEA_Y - 5, offshore.z); run(swim, b, { down: true }, 5); b.swim.breath = 0; run(swim, b, { down: true }, 7); assert.ok(b.y > SEA_Y - 5, `pushed up to ${b.y}`); b.swim.breath = 0; b.y = SEA_Y - 1.4; run(swim, b, {}, 6); assert.ok(b.swim.breath > 0.95); assert.ok(LUNGS >= 50);
});
test("a sprint can leave the water and falls back in", () => {
  const swim = createSwim(), b = run(swim, body(offshore.x, SEA_Y - 1.4, offshore.z), { iz: -1, yaw: Math.PI, sprint: true }, 3); let top = -99; for (let i = 0; i < 120; i++) { swim.step(b, { ...idle, iz: -1, yaw: Math.PI, sprint: true, up: i < 30 }, 1 / 60); top = Math.max(top, b.y); } assert.ok(top > SEA_Y + 0.1, `leapt to ${top - SEA_Y}`); run(swim, b, {}, 3); assert.ok(b.swim.on);
});
test("a high jump goes under and comes up again", () => { const swim = createSwim(), b = body(offshore.x, SEA_Y + 9, offshore.z); let low = 0; for (let i = 0; i < 180; i++) { swim.step(b, idle, 1 / 60); low = Math.min(low, b.y); } assert.ok(low < SEA_Y - 2.2 && low > SEA_Y - 7, `plunged to ${low - SEA_Y}`); run(swim, b, { up: true }, 4); assert.ok(!b.swim.under); });
test("swims ashore and stands up", () => { const swim = createSwim(); let z = 290; while (heightAt(0, z) > SEA_Y - 2.4) z++; const b = body(0, SEA_Y - 1.4, z); run(swim, b, { iz: -1, yaw: 0 }, 60); assert.ok(!b.swim.on && b.y > SEA_Y - 0.4, `ended at ${b.y}, ${b.z}`); assert.ok(b.z < z - 20); });
test("walls and floors of the caves hold", () => {
  const swim = createSwim(); for (let k = 0; k < 24; k++) { const b = body(-6, SEA_Y - 1.4, -222), yaw = k / 24 * 6.283; for (let i = 0; i < 900; i++) { swim.step(b, { ...idle, iz: -1, yaw, pitch: Math.sin(i * 0.01 + k) * 1.1, sprint: true }, 1 / 60); assert.ok(C.caveSdf(b.x, b.y + 1, b.z) < 0.25, `left the cave at ${b.x},${b.y},${b.z}`); } }
});
test("the mine can be walked down to the lake", () => {
  const swim = createSwim(), b = body(0, 14, -152), way = [[0, -160], [4, -170], [10, -180], [12, -189], [8.5, -196], [7, -200], [13, -203.5], [20, -208.5], [24, -215]]; let at = 0;
  for (let i = 0; i < 60 * 60 && at < way.length; i++) { const [x, z] = way[at]; if (Math.hypot(b.x - x, b.z - z) < 1.1) { at++; continue; } swim.step(b, { ...idle, iz: -1, yaw: Math.atan2(b.x - x, b.z - z) }, 1 / 60); }
  assert.equal(at, way.length, `stopped at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)} before point ${at}`); assert.ok(b.swim.cave && !b.swim.on);
});
console.log("swim tests passed");
