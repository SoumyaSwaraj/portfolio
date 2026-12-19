// Run with node --test game/gameplay.test.mjs. No browser or asset server needed.
import test from "node:test";
import assert from "node:assert/strict";
import { BUILDINGS, HILL_ROADS, ROADS, GUILD_PLOT, BIRD_PLOT, streetGraph, nearestStreet } from "./js/streets.js";
import { drive, resolveCar } from "./js/driving.js";
import { recoverPedestrian, sweepPedestrians } from "./js/traffic.js";

const flat = () => 0;
const carAtRest = () => ({ x: 0, z: 0, y: 0, yaw: 0, steer: 0, speed: 0 });
const throttle = { ix: 0, iz: -1 };

test("every door, game and hill connects to the same street network", () => {
  const stops = BUILDINGS.map(b => ({ x: b.x, z: b.z + b.d / 2 + 1.7 }));
  stops.push(GUILD_PLOT.door, BIRD_PLOT.entry);
  for (const { ax: x, az: z } of HILL_ROADS) {
    assert.deepEqual(nearestStreet({ x, z }), { x, z });
    stops.push({ x, z });
  }
  const { nodes, edges } = streetGraph(stops);
  const reached = new Set([nodes[0].id]);
  for (const id of reached) {
    for (const [a, b] of edges) {
      if (a === id) reached.add(b);
      if (b === id) reached.add(a);
    }
  }
  assert.equal(reached.size, nodes.length);
  for (const stop of stops) {
    const { x, z } = nearestStreet(stop);
    assert.ok(nodes.some(n => n.x === x && n.z === z), `Missing kerb at ${x}, ${z}`);
  }
});

test("the full chassis clears plots along both lanes, including diagonal climbs", () => {
  const walls = [...BUILDINGS, GUILD_PLOT, BIRD_PLOT].map(({ x, z, w, d }) => ({
    minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2,
    minY: 0, maxY: 6,
  }));
  walls.push({ minX: -1.25, maxX: 1.25, minZ: -1.1, maxZ: 1.1, minY: 0, maxY: 3.58 });
  for (const road of [...ROADS, ...HILL_ROADS]) {
    const dx = road.bx - road.ax, dz = road.bz - road.az;
    const yaw = Math.atan2(dx, dz), steps = Math.ceil(Math.hypot(dx, dz) * 4);
    for (const lane of [-1.3, 1.3]) {
      for (let i = 0; i <= steps; i++) {
        const x = road.ax + dx * i / steps + lane * Math.cos(yaw);
        const z = road.az + dz * i / steps - lane * Math.sin(yaw);
        const hit = resolveCar(x, z, yaw, 0, walls);
        assert.ok(hit.x === x && hit.z === z, `${road.id} blocked at ${x}, ${z}`);
      }
    }
  }
});

test("steering and braking are stable across 30, 60 and 120 Hz", () => {
  function run(hz) {
    const car = carAtRest();
    for (let i = 0; i < hz * 3; i++) drive(car, 1 / hz, { ix: 0.3, iz: -1 }, [], [], flat, flat);
    for (let i = 0; i < hz / 2; i++) drive(car, 1 / hz, { ix: 0, iz: 1 }, [], [], flat, flat);
    return car;
  }
  const expected = run(120);
  assert.ok(expected.speed < 6 && expected.speed > 5);
  assert.deepEqual(run(30), expected);
  assert.deepEqual(run(60), expected);
});

test("a driver with full throttle stops for walkers and proceeds when clear", () => {
  const car = { ...carAtRest(), speed: 17 };
  const walker = { x: 0, z: 18 };
  const tick = () => drive(car, 1 / 60, throttle, [walker], [], flat, flat);
  for (let i = 0; i < 300; i++) tick();
  assert.equal(car.speed, 0);
  assert.ok(walker.z - car.z > 2.5 && walker.z - car.z < 3);
  assert.ok(!walker.impactTime);
  walker.x = 4;
  for (let i = 0; i < 60; i++) tick();
  assert.ok(car.speed > 8);
});

test("swept impact deflects once, with recovery on the current terrain", () => {
  const car = { ...carAtRest(), speed: 17, z: 4.25 };
  const previous = { x: 0, z: 0 };
  const pedestrian = { x: 0.7, z: 2.12 };
  const sweep = () => sweepPedestrians(previous, car, [pedestrian], 0.25);
  assert.equal(sweep(), 1);
  assert.ok(pedestrian.vx > 0 && pedestrian.vz > 0);
  assert.equal(sweep(), 0);
  for (let i = 0; i < 100; i++) {
    recoverPedestrian(pedestrian, 1 / 60, (x, z) => ({ x, z }), (_, z) => z / 5);
  }
  assert.equal(pedestrian.impactTime, 0);
  assert.equal(pedestrian.impactTilt, 0);
  assert.equal(pedestrian.y, pedestrian.z / 5);
});
