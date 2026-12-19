import assert from "node:assert/strict";
import test from "node:test";
import { recoverPedestrian, safeSpeed, sweepPedestrians } from "../js/traffic.js";

const origin = { x: 0, z: 0 };
const car = { ...origin, y: 0, yaw: 0, speed: 16 };
const walk = (x, z, vx = 0, vz = 0) => ({ x, z, y: 0, vx, vz });
const free = (x, z) => ({ x, z });
const flat = () => 0;

test("predictive braking is pure, signed, and respects braking strength and heading", () => {
  const driver = Object.freeze({ ...car, yaw: Math.PI / 2, speed: -12 });
  const obstacle = Object.freeze(walk(-11, 0));
  assert.equal(safeSpeed(driver, [obstacle], 0.05), -11);
  assert.equal(safeSpeed(driver, [obstacle], 0.05, 10), -11.5);
  assert.equal(safeSpeed(driver, [walk(6, 0)], 0.05), -12);
  assert.equal(safeSpeed(driver, [walk(-2.2, 0)], 0.05), 0);
  assert.equal(safeSpeed(driver, [obstacle], 0), -12);
});

test("a late hazard overrides the normal deceleration limit without reversing", () => {
  const dt = 0.05;
  const speed = safeSpeed(car, [walk(0, 40), walk(0, 5)], dt);
  assert.ok(speed > 0 && speed < car.speed - 20 * dt);
  assert.ok(speed * dt + speed ** 2 / 40 <= 5 - 2.68 + 1e-8);
});

test("a standing pedestrian stays clear of the bumper under sustained throttle", () => {
  for (const speed of [19, 17, 16, 5, -5]) {
    for (const dt of [1 / 120, 1 / 30, 0.05]) {
      const driver = { ...car, speed };
      const person = walk(0, Math.sign(speed) * 25);
      for (let i = 0; i < 10 / dt; i++) {
        driver.speed = Math.sign(speed) * Math.min(Math.abs(speed), Math.abs(driver.speed) + 11.5 * dt);
        driver.speed = safeSpeed(driver, [person], dt);
        const previous = { x: driver.x, z: driver.z };
        driver.z += driver.speed * dt;
        assert.equal(sweepPedestrians(previous, driver, [person], dt), 0);
      }
      assert.equal(driver.speed, 0);
      const separation = Math.sign(speed) * (person.z - driver.z);
      assert.ok(separation > 2.03 && separation < 3, `gap ${separation} at ${speed} m/s, dt=${dt}`);
      assert.equal(safeSpeed({ ...driver, speed }, [person], dt), 0);
      assert.equal(safeSpeed({ ...driver, speed }, [], dt), speed);
    }
  }
});

test("predict and sweep a fast crossing with both endpoints outside the lane", () => {
  const crossing = walk(24, 5, -120);
  assert.ok(safeSpeed(car, [crossing], 1 / 60) < car.speed);
  assert.equal(sweepPedestrians(origin, { ...car, z: 8 }, [crossing], 0.5), 1);
  assert.ok(crossing.x > 0 && crossing.x <= 1.23 + 1e-8);
  assert.ok(crossing.vz > 0 && crossing.vx > 0);
});

test("yield to a crossing pedestrian and resume once clear", () => {
  const dt = 0.05;
  const driver = { ...car };
  const person = walk(-3, 12, 4);
  for (let i = 0; i < 60; i++) {
    const previous = { x: driver.x, z: driver.z };
    driver.speed = Math.min(car.speed, driver.speed + 8 * dt);
    driver.speed = safeSpeed(driver, [person], dt);
    driver.z += driver.speed * dt;
    assert.equal(sweepPedestrians(previous, driver, [person], dt), 0);
    person.x += person.vx * dt;
  }
  assert.ok(driver.z > person.z);
  assert.equal(driver.speed, car.speed);
});

test("no phantom stops or strikes for separated tracks and mistimed crossings", () => {
  const clear = [
    walk(12, 5, -120), walk(60, 5, -120), // before the nose / behind the tail
    walk(1.25, 4), walk(-1.3, 3, -2), walk(0, -4), walk(0, 80),
    walk(0, 4, 0, 17), { ...walk(0, 3), y: 3 },
  ].map(Object.freeze);
  assert.equal(safeSpeed(car, clear, 0.05), car.speed);
  assert.equal(sweepPedestrians(origin, { ...car, z: 8 }, clear, 0.5), 0);
  assert.equal(sweepPedestrians(origin, { ...car, z: 0.04 }, [walk(1.2, 2.02)], 0.01), 0);
  assert.equal(sweepPedestrians(origin, { ...car, z: 1 }, [walk(0, -1)], 0.1), 0);
  assert.equal(sweepPedestrians(origin, car, [walk(-3, 0, 12)], 0.5), 0);
  assert.equal(sweepPedestrians(origin, { ...car, z: 8 }, [walk(0, 3)], 0), 0);
});

test("the full swept body hits multiple people even when the end pose is clear", () => {
  const people = [walk(-4, 0), walk(-8, 1), walk(-12, -1.3)];
  const reverse = { ...car, yaw: Math.PI / 2, speed: -16, x: -16 };
  assert.equal(sweepPedestrians(origin, reverse, people, 1), 2);
  assert.ok(people[0].vx < 0 && people[1].vx < 0 && people[1].vz > 0);
  assert.deepEqual(people[2], walk(-12, -1.3));
  const slower = walk(-4, 0);
  assert.equal(sweepPedestrians(origin, { ...reverse, speed: -4, x: -4 }, [slower], 1), 1);
  assert.ok(Math.abs(slower.vx) < Math.abs(people[0].vx));
});

test("one grounded recovery owns movement, resolves walls and prevents repeated hits", () => {
  const person = walk(0, 4);
  const moving = { ...car, z: 8 };
  const wall = (x, z, y) => {
    assert.ok(Number.isFinite(y));
    return { x, z: Math.min(z, 4.6) };
  };
  const slope = (x, z) => (z - 4) / 2;
  assert.equal(recoverPedestrian(person, 0.1, wall, slope), false);
  assert.equal(sweepPedestrians(origin, moving, [person], 0.5), 1);
  const impulse = person.vz;
  assert.equal(sweepPedestrians(origin, moving, [person], 0.5), 0);
  assert.equal(recoverPedestrian(person, 0, assert.fail, assert.fail), true);
  assert.equal(recoverPedestrian(person, 0.2, wall, slope), true);
  assert.ok(person.vz > 0 && person.vz < impulse);
  assert.ok(person.impactTilt > 1 && person.impactTilt < Math.PI / 2);
  assert.equal(person.z, 4.6);
  assert.equal(person.y, slope(person.x, person.z));
  assert.equal(sweepPedestrians(origin, moving, [person], 0.5), 0);
  assert.equal(recoverPedestrian(person, 2, wall, slope), true);
  assert.deepEqual([person.vx, person.vz, person.impactTilt], [0, 0, 0]);
  assert.equal(recoverPedestrian(person, 0.1, wall, slope), false);
  assert.equal(sweepPedestrians(origin, moving, [person], 0.5), 1);
});

test("slide distance is stable across frame rates", () => {
  function slide(dt) {
    const person = walk(0, 3);
    sweepPedestrians(origin, { ...car, z: 8 }, [person], 0.5);
    for (let i = 0; i < 2 / dt; i++) recoverPedestrian(person, dt, free, flat);
    return person.z;
  }
  assert.ok(Math.abs(slide(1 / 120) - slide(0.1)) < 1e-8);
});
