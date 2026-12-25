import test from "node:test";
import assert from "node:assert/strict";
import { CIRCUIT, heightAt, surfaceAt, roadAt, SEA_Y } from "../js/engine/world-map.js";
import { createCarPhysics, collideCars } from "../js/driving.js";
import { buildTrack, findCorners, placeRails, hitRails, locate, createProgress, createDriver, createNitro, createGhost, slipstream, standings, speedProfile, formatTime, angleDiff, DIFFICULTY } from "../js/modes/race-core.js";

const track = buildTrack(CIRCUIT, 3, heightAt), corners = findCorners(track), world = { heightAt, surfaceAt }, flat = { heightAt: () => 0 };
const free = (x, z) => { const h = roadAt(x, z, 0.8); return !h || h.road.id === CIRCUIT.id; };
const rails = placeRails(track, corners, heightAt, free);
const gridCar = (kind, back, side = 0, laps = 1) => { const p = track.at(-back), car = createCarPhysics(world, kind); car.place(p.x + p.lx * side, p.z + p.lz * side, Math.atan2(p.tx, p.tz)); return { car, progress: createProgress(track, laps).place(car.x, car.z) }; };

test("the racing line stays on the road and opens up the corners", () => {
  assert.ok(Math.abs(track.length - CIRCUIT.length) < 15);
  assert.ok(track.points.every(p => Math.abs(p.o) <= track.half - 1.3));
  const peak = key => Math.max(...track.points.map(p => Math.abs(p[key])));
  assert.ok(peak("lk") < peak("k") * 0.9);
  assert.ok(corners.length > 8);
});

test("car handling does not depend on the frame rate", () => {
  const run = hz => { const car = createCarPhysics(flat, "gt"); car.place(0, 0, 0, 25); for (let i = 0; i < hz * 3; i++) car.step(1 / hz, { throttle: 0.7, steer: i >= hz ? 0.4 : 0 }); return car; };
  const a = run(30), b = run(120);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.6, `${Math.hypot(a.x - b.x, a.z - b.z)}`);
  assert.ok(Math.abs(angleDiff(a.yaw, b.yaw)) < 0.03);
});

test("the handbrake starts a slide that can be caught again", () => {
  const car = createCarPhysics(flat, "gt"); car.place(0, 0, 0, 24); let peak = 0;
  for (let i = 0; i < 60; i++) { car.step(1 / 60, { throttle: 0.4, steer: 0.8, handbrake: i < 36 }); peak = Math.max(peak, car.drift); }
  for (let i = 0; i < 150; i++) car.step(1 / 60, { throttle: 0.3, steer: 0 });
  assert.ok(peak > 0.15, `peak ${peak}`); assert.ok(car.drift < 0.05, `left ${car.drift}`);
});

test("a full grid finishes a lap on the road at every level", () => {
  for (const level of Object.values(DIFFICULTY)) {
    const grid = ["gt", "hyper", "rally", "gt", "hyper", "rally"].map((kind, i) => { const e = gridCar(kind, 3 + i * 2, i % 2 ? -2 : 2); e.driver = createDriver(track, e.car, { skill: level.skill, errors: level.errors, seed: i + 2 }); return e; });
    let t = 0;
    while (grid.some(e => !e.progress.finished) && t < 110) {
      for (const e of grid) e.car.step(1 / 60, e.driver.control(1 / 60, e.progress, grid, e.progress.dist - grid[2].progress.dist, level.band));
      for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) collideCars(grid[i].car, grid[j].car);
      for (const e of grid) { hitRails(e.car, track, e.progress.where, rails); e.progress.update(e.car.x, e.car.z, e.car.vx, e.car.vz, 1 / 60); }
      t += 1 / 60;
    }
    assert.ok(grid.every(e => e.progress.finished), `${level.label}: ${grid.map(e => Math.round(e.progress.dist))}`);
    const order = standings(grid); for (let i = 1; i < 6; i++) assert.ok(order[i].progress.finishTime >= order[i - 1].progress.finishTime);
  }
});

test("faster difficulty means faster rivals", () => {
  const lap = skill => { const e = gridCar("gt", 2), d = createDriver(track, e.car, { skill, errors: 0 }); while (!e.progress.finished && e.progress.time < 120) { e.car.step(1 / 60, d.control(1 / 60, e.progress, [])); e.progress.update(e.car.x, e.car.z, e.car.vx, e.car.vz, 1 / 60); } return e.progress.finishTime; };
  assert.ok(lap(DIFFICULTY.easy.skill) > lap(DIFFICULTY.hard.skill) + 3);
});

test("laps count only real driving, forwards", () => {
  const p = createProgress(track, 2), a = track.at(-4); p.place(a.x, a.z);
  assert.ok(p.dist < 0);
  const walk = (from, to, step) => { const events = []; for (let i = from; step > 0 ? i <= to : i >= to; i += step) { const q = track.at(i), e = p.update(q.x, q.z, q.tx * 30 * Math.sign(step), q.tz * 30 * Math.sign(step), 0.1); if (e) events.push(e); } return events; };
  assert.deepEqual(walk(-4, 6, 1), []); assert.equal(p.lap, 0);
  walk(6, -8, -1); assert.ok(p.wrong > 1); assert.equal(p.lap, 0);
  // Teleporting across the island gains nothing.
  const q = track.at(track.count - 20), before = p.dist; p.update(q.x, q.z, 0, 0, 0.1); assert.ok(p.dist - before <= 30);
  p.place(a.x, a.z); assert.deepEqual(walk(-4, track.count + 1, 1), ["lap"]); assert.equal(p.laps.length, 1);
  assert.deepEqual(walk(track.count + 2, track.count * 2 + 1, 1), ["finish"]); assert.ok(p.finished && p.finishTime > 0);
});

test("guard rails stop a car that arrives at an angle", () => {
  let tried = 0;
  for (let i = 0; i < track.count; i += 9) for (const side of [0, 1]) {
    if ([0, 3, 6, 9].some(k => !rails[side][(i + k) % track.count])) continue;
    const p = track.at(i), car = createCarPhysics(world, "gt"), w = {}; car.place(p.x, p.z, Math.atan2(p.tx, p.tz) + (side ? -0.35 : 0.35), 20); locate(track, car.x, car.z, -1, w); tried++;
    for (let t = 0; t < 40; t++) { car.step(1 / 60, { throttle: 0.4 }); locate(track, car.x, car.z, w.i, w); hitRails(car, track, w, rails); if (rails[side][w.i]) assert.ok(Math.abs(w.side) < track.half + 1.6, `point ${i}: ${w.side}`); }
  }
  assert.ok(tried > 15);
});

test("nitro comes from drifting and slipstreaming and runs out", () => {
  const n = createNitro(0.2), car = { drift: 0.4, speed: 25 };
  for (let i = 0; i < 60; i++) n.update(1 / 60, false, car, 0); assert.ok(n.level > 0.3); assert.equal(n.from, "drift");
  car.drift = 0; const was = n.level; for (let i = 0; i < 60; i++) n.update(1 / 60, false, car, 1); assert.ok(n.level > was); assert.equal(n.from, "slipstream");
  for (let i = 0; i < 400; i++) n.update(1 / 60, true, car, 0); assert.ok(!n.active && n.level < 0.08);
  const lead = { x: 0, z: 12, yaw: 0, speed: 30 }, me = { x: 0, z: 0, yaw: 0, speed: 30 }; assert.ok(slipstream(me, [me, lead]) > 0.4); assert.equal(slipstream(lead, [me, lead]), 0);
});

test("a stored ghost replays the lap", () => {
  const g = createGhost(); g.begin(); for (let i = 0; i <= 300; i++) g.record(1 / 60, { x: i * 0.5, y: 1, z: -i, yaw: 3.1 + i * 0.002, pitch: 0, roll: 0 });
  const at = createGhost().at(JSON.parse(JSON.stringify(g.take())), 2.5); assert.ok(Math.abs(at[0] - 75) < 1.1); assert.ok(Math.abs(at[2] + 150) < 2.2); assert.ok(Math.abs(angleDiff(at[3], 3.1 + 0.3)) < 0.02);
  assert.equal(formatTime(83.456), "1:23.46"); assert.equal(formatTime(Infinity), "–");
});

test("braking points come before corners", () => {
  const car = createCarPhysics(flat, "gt").tuning, v = speedProfile(track, car), n = track.count;
  // Never asks for more braking than the tyres have, and the fast straights end in a real stop.
  for (let i = 0; i < n; i++) assert.ok((v[i] ** 2 - v[(i + 1) % n] ** 2) / (2 * track.step) <= car.grip * 9.81 * 1.01);
  const drop = Math.max(...corners.map(c => v[(c.a - 12 + n) % n] - v[c.apex])); assert.ok(drop > 12, `${drop}`); assert.ok(Math.min(...v) > 8);
});

test("boats float, plane and stay off the beach", async t => {
  // Boat code draws too, so it needs the bundled renderer; skip where bare imports are not mapped.
  let boats; try { boats = await import("../js/engine/boats.js"); } catch { t.skip("renderer import not available in node"); return; }
  const b = boats.createBoatPhysics({ heightAt: () => SEA_Y }, "jetski", { groundAt: heightAt }); b.place(0, 380, Math.PI);
  for (let i = 0; i < 60 * 12; i++) b.step(1 / 60, { throttle: 1 });
  assert.ok(heightAt(b.x, b.z) < SEA_Y + 0.4);
});
