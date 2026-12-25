// Ground truth checks: continuity, road grades, junctions, determinism, and the
// chunk builder agreeing with the map. Run with: node --test tests/world.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as W from "../js/engine/world-map.js";
import { chunkSteps, chunkBuffers, shoreSteps, shoreBuffers, landNear, HGRID, SGRID, SHORE } from "../js/engine/terrain.worker.js";

const drain = steps => { while (!steps.next().done); };
const TOWN = 112;                        // streets meet the hills with deliberate kerbs inside this radius

test("ground is continuous on the main island and across island cells", () => {
  const rand = W.rng(11);
  const regions = [[-420, -420, 840, 60000]];
  for (const i of W.islandsNear(0, 0, 1500)) regions.push([i.ix * W.CELL - 40, i.iz * W.CELL - 40, W.CELL + 80, 6000]);
  for (const [x0, z0, span, n] of regions) {
    for (let k = 0; k < n; k++) {
      const x = x0 + rand() * span, z = z0 + rand() * span, a = rand() * Math.PI * 2;
      if (Math.hypot(x, z) < TOWN) continue;
      const e = 0.01, step = Math.abs(W.heightAt(x + Math.cos(a) * e, z + Math.sin(a) * e) - W.heightAt(x, z));
      assert.ok(step < 0.3, `step of ${step.toFixed(2)} m at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test("cell borders and the edge of the main region meet without a wall", () => {
  for (let k = 0; k < 4000; k++) {
    const t = (k / 4000 - 0.5) * 6 * W.CELL, line = W.CELL * (1 + (k % 3));
    if (Math.hypot(line, t) < 560) continue;
    assert.ok(Math.abs(W.heightAt(line - 0.01, t) - W.heightAt(line + 0.01, t)) < 0.5, `wall at x=${line}, z=${t.toFixed(1)}`);
  }
  for (let a = 0; a < 6.28; a += 0.01) {
    const r = W.MAIN_RADIUS + 230, c = Math.cos(a), s = Math.sin(a);
    assert.ok(Math.abs(W.heightAt(c * (r - 0.01), s * (r - 0.01)) - W.heightAt(c * (r + 0.01), s * (r + 0.01))) < 0.5, `wall at bearing ${a.toFixed(2)}`);
  }
});

test("roads can be driven: gentle grades and a level bed across the lane", () => {
  for (const road of W.COUNTRY_ROADS) {
    const n = road.points.length;
    for (let i = 1; i < n; i++) {
      const a = road.points[i - 1], b = road.points[i], run = Math.hypot(b.x - a.x, b.z - a.z);
      const limit = road.id === "circuit" ? 0.18 : 0.3;
      assert.ok(Math.abs(b.y - a.y) / run < limit, `${road.id} climbs ${(100 * Math.abs(b.y - a.y) / run).toFixed(0)}% at ${a.x.toFixed(0)}, ${a.z.toFixed(0)}`);
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
      if (Math.hypot(x, z) < 124) continue;
      const nx = -(b.z - a.z) / run, nz = (b.x - a.x) / run, w = road.half * 0.9;
      const left = W.heightAt(x - nx * w, z - nz * w), right = W.heightAt(x + nx * w, z + nz * w);
      assert.ok(Math.abs(left - right) < 0.9, `${road.id} leans ${(left - right).toFixed(2)} m at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }
});

test("spurs meet the circuit at its own height", () => {
  for (const road of W.COUNTRY_ROADS) {
    if (road === W.CIRCUIT) continue;
    for (const end of [road.points[0], road.points.at(-1)]) {
      const near = W.CIRCUIT.points.reduce((a, b) => (Math.hypot(b.x - end.x, b.z - end.z) < Math.hypot(a.x - end.x, a.z - end.z) ? b : a));
      if (Math.hypot(near.x - end.x, near.z - end.z) > 3) continue;
      assert.ok(Math.abs(near.y - end.y) < 0.35, `${road.id} misses the circuit by ${(near.y - end.y).toFixed(2)} m`);
      assert.ok(Math.abs(W.heightAt(end.x, end.z) - near.y) < 0.35, `${road.id} junction ground is off`);
    }
  }
});

test("islands stand where their centre says, and the map is deterministic", async () => {
  const again = await import("../js/engine/world-map.js?again");
  const rand = W.rng(5);
  for (const isle of W.islandsNear(0, 0, 3000)) assert.ok(W.heightAt(isle.x, isle.z) > W.SEA_Y + 2, `${isle.id} centre is under water`);
  for (let k = 0; k < 5000; k++) {
    const x = (rand() - 0.5) * 6000, z = (rand() - 0.5) * 6000;
    assert.equal(W.heightAt(x, z), again.heightAt(x, z));
    assert.ok(Number.isFinite(W.heightAt(x, z)));
  }
});

test("chunks reproduce the map and neighbours agree along their edge", () => {
  const make = (x, z, size) => { const out = chunkBuffers(); drain(chunkSteps({ x, z, size }, out)); return out; };
  const a = make(-160, 224, 32), b = make(-128, 224, 32), c = make(-160, 224, 64);
  for (let j = 0; j < HGRID; j++) {
    assert.equal(a.heights[j * HGRID + HGRID - 1], b.heights[j * HGRID]);
    for (let k = 0; k < 4; k++) assert.equal(a.surface[(j * SGRID + SGRID - 1) * 4 + k], b.surface[j * SGRID * 4 + k]);
    assert.ok(Math.abs(a.heights[j * HGRID + 3] - W.heightAt(-157, 224 + j)) < 1e-4);
  }
  for (let j = 0; j <= 16; j++) for (let i = 0; i <= 16; i++) assert.equal(c.heights[j * HGRID + i], a.heights[j * 2 * HGRID + i * 2]);
});

test("open water needs no chunk, and nothing above the sea is ever skipped", () => {
  const rand = W.rng(3);
  let dry = 0;
  for (let k = 0; k < 20000; k++) {
    const x = (rand() - 0.5) * 8000, z = (rand() - 0.5) * 8000;
    if (!landNear(x, z, 32)) { dry++; assert.ok(W.heightAt(x + 16, z + 16) < W.SEA_Y - 5, `land skipped at ${x.toFixed(0)}, ${z.toFixed(0)}`); }
  }
  assert.ok(dry > 4000);
});

test("shore map distance grows away from the waterline and changes sign on it", () => {
  const out = shoreBuffers(), step = 1.5;
  drain(shoreSteps({ x: -96, z: 180, step }, out));
  let wet = 0;
  for (let o = 0; o < SHORE * SHORE; o++) {
    assert.ok(Number.isFinite(out.dist[o]));
    assert.ok(out.heights[o] > 0 ? out.dist[o] <= 0 : out.dist[o] >= 0);
    if (o % SHORE && Math.sign(out.dist[o]) === Math.sign(out.dist[o - 1])) assert.ok(Math.abs(out.dist[o] - out.dist[o - 1]) <= step * 1.02 + 1e-3);
    wet += out.dist[o] > 20;
  }
  assert.ok(wet > 1000);
});
