// Rules of flight and battle, run without a browser: node --test game/tests/combat.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url).href;
registerHooks({ resolve(id, ctx, next) { return id === "three" ? { url: `${root}vendor/three/three.module.js`, shortCircuit: true } : id.startsWith("three/addons/") ? { url: `${root}vendor/three/addons/${id.slice(13)}`, shortCircuit: true } : next(id, ctx); } });
const { createFlight, createStunts, TERRAIN } = await import("../js/engine/flight.js");
const { createBattle, createWaves, SCOUT, KAMIKAZE, BOMBER, WALKER, LANDER, CARRIER, EMITTER, SHOT, BY } = await import("../js/modes/battle-sim.js");
const { createAllies } = await import("../js/modes/allies.js");
const { SKY, counterstrike } = await import("../js/modes/sky-defense.js");
const { BEACH_OP, shoreline } = await import("../js/modes/beach-battle.js");
const { TOWN_OP } = await import("../js/modes/bot-invasion.js");
const { COURSES, layCourse, crossed } = await import("../js/modes/flight-school.js");
const { STORY, difficultyFor, record, freshSave } = await import("../js/modes/director.js");
const { heightAt, SEA_Y } = await import("../js/engine/world-map.js");

const OPS = [SKY, BEACH_OP, TOWN_OP, counterstrike()];
const stick = o => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8, boost: false, brake: false, aim: null, assist: true, trick: 0, ...o });
function stage(def, { difficulty = 1, seed = 5, idle = false } = {}) {
  const b = createBattle({ world: TERRAIN, seed, difficulty, center: def.center, pace: def.craft === "jet" ? 1.5 : 1 }), f = def.setup(b, difficulty);
  const allies = createAllies(b, { height: TERRAIN.heightAt, ...f.allies, posts: f.posts }), waves = createWaves(b, def.waves(difficulty), { first: 4, rest: 6 });
  Object.assign(b.player, { x: f.foot.x, y: heightAt(f.foot.x, f.foot.z) + 1, z: f.foot.z, mode: idle ? "none" : "foot" });
  return { b, f, allies, waves };
}
const arena = o => createBattle({ world: TERRAIN, seed: 2, center: { x: 0, z: 0 }, ...o });
const events = b => { const out = []; b.drain(e => out.push({ ...e })); return out; };

test("every operation is well formed", () => {
  for (const def of OPS) {
    const { b, f } = stage(def), waves = def.waves(1);
    assert.ok(waves.length >= 3 && b.assets.some(a => a.core), `${def.id} has waves and something to defend`);
    assert.ok(f.posts.length >= 4 && Number.isFinite(f.foot.x + f.foot.z + f.air.y));
    for (const w of waves) for (const g of w.groups) { assert.ok(g.n > 0 && g.kind >= SCOUT && g.kind <= CARRIER); if (g.lane !== undefined) assert.ok(b.lanes[g.lane]); for (const l of g.lanes || []) assert.ok(b.lanes[l], `${def.id} lane ${l}`); }
  }
  for (const x of [-60, 0, 60]) assert.ok(Math.abs(heightAt(x, shoreline(x)) - SEA_Y) < 0.6, "landing lanes start at the waterline");
});

test("an idle player loses, a steady one wins", () => {
  const play = (def, dps) => {
    const { b, f, allies, waves } = stage(def, { difficulty: 0.9, idle: true }); let hit = 0;
    for (let i = 0; i < 30 * 700; i++) {
      allies.step(1 / 30); b.step(1 / 30); const e = waves.update(1 / 30); b.drain(() => {}); if (e === "won" || e === "lost") return e;
      if (dps && (hit += 1 / 30) > 0.5) { hit = 0; const k = b.nearest(f.foot.x, f.foot.z, 170, () => true); if (k >= 0) b.hit(k, dps / 2, BY.player); if (allies.ready()) allies.call("claude", f.hero.x, f.hero.z); }
    }
    return "time";
  };
  for (const def of [BEACH_OP, TOWN_OP]) { assert.equal(play(def, 0), "lost", `${def.id} idle`); assert.equal(play(def, 45), "won", `${def.id} played`); }
});

test("ten minutes of heavy battle stay finite and inside the pools", () => {
  const { b, allies } = stage(BEACH_OP, { difficulty: 1.4 }); let faults = 0, peak = 0; const t0 = performance.now();
  for (const a of b.assets) a.hp = a.max = 1e9; b.player.max = b.player.hp = 1e9;
  for (let i = 0; i < 60 * 600; i++) {
    if (i % 20 === 0 && b.alive < 62) b.spawn([SCOUT, WALKER, KAMIKAZE, LANDER, BOMBER][(i / 20) % 5], { x: Math.sin(i) * 200, z: 420 + Math.cos(i) * 90, lane: i % 6 });
    if (i % 1800 === 0) { b.charge = 1; allies.call(i % 3600 ? "cloud" : "claude", 0, 230); }
    allies.step(1 / 60); b.step(1 / 60); b.drain(e => { if (e.type === "fault") faults++; }); peak = Math.max(peak, b.alive);
  }
  const ms = (performance.now() - t0) / 36000;
  for (const k of ["x", "y", "z", "vx", "vy", "vz", "yaw", "hp"]) for (let i = 0; i < b.E.max; i++) if (b.E.life[i]) assert.ok(Number.isFinite(b.E[k][i]), `${k}[${i}]`);
  assert.equal(faults, 0); assert.ok(peak >= 50, `peak ${peak}`); assert.ok(Number.isFinite(b.score + b.charge)); assert.ok(ms < 2, `${ms.toFixed(3)} ms a step`);
});

test("shots, blasts and armour", () => {
  const b = arena(), k = b.spawn(SCOUT, { x: 0, y: 90, z: 60 }); b.E.vx[k] = b.E.vz[k] = 0; const hp = b.E.hp[k];
  assert.equal(b.sweep(0, 90, 0, 0, 90, 120, 0), -1, "a query before the first step is safe and empty");
  b.step(1 / 60); const E = b.E;
  b.fire(SHOT.cannon, BY.player, E.x[k], E.y[k], E.z[k] - 20, 0, 0, 1, 0, 0, 0, -1, 9); for (let i = 0; i < 12; i++) b.step(1 / 60);
  assert.ok(E.hp[k] < hp || !E.life[k], "cannon round lands"); assert.ok(events(b).some(e => e.type === "hitmark"));
  const w = b.spawn(WALKER, { x: 40, z: 60 }); b.blast(E.x[w] + 3, E.y[w], E.z[w], 9, 400, BY.player); assert.notEqual(E.life[w], 1, "blast kills what it covers"); assert.ok(b.kills >= 1 && b.score > 0 && b.charge > 0);
});

test("a carrier is safe behind its emitters and its wreck sinks", () => {
  const b = arena(), E = b.E, c = b.spawn(CARRIER, { x: 0, y: 60, z: 620 }), full = E.hp[c];
  assert.ok(heightAt(0, 620) < SEA_Y - 2); assert.equal(b.hit(c, 500, BY.player), false); assert.equal(E.hp[c], full);
  for (let i = 0; i < E.max; i++) if (E.life[i] === 1 && E.kind[i] === EMITTER) b.hit(i, 1e6, BY.player);
  assert.equal(b.shielded(c), false); b.hit(c, 1e7, BY.player); assert.equal(E.life[c], 2);
  const seen = new Set(); let plunged = false; for (let i = 0; i < 60 * 40; i++) { b.step(1 / 60); seen.add(E.life[c]); b.drain(e => { if (e.type === "plunge") plunged = true; }); }
  assert.ok(plunged && seen.has(3), "falls, plunges, sinks"); assert.equal(E.life[c], 0); assert.equal(b.carrier, -1); assert.equal(b.alive, 0);
});

test("allies: charge, arrival, and the last blow left to the player", () => {
  for (const team of ["cloud", "claude"]) {
    const { b, allies, f } = stage(TOWN_OP); for (let i = 0; i < 26; i++) b.spawn(WALKER, { x: Math.sin(i * 2) * 28, z: 40 + i, lane: 0 });
    assert.equal(allies.ready(), false); b.charge = 1; assert.equal(allies.ready(), true); assert.ok(allies.call(team, f.hero.x, f.hero.z)); assert.ok(b.charge < 0.2);
    let low = 99; for (let i = 0; i < 60 * 45; i++) { allies.step(1 / 60); b.step(1 / 60); b.drain(() => {}); if (allies.heroes.phase) low = Math.min(low, b.alive); }
    assert.ok(low < 12, `${team} clears most, ${low} left`); assert.ok(low >= 1, `${team} leaves a finisher`); assert.ok(b.allyKills > 10);
  }
});

test("the battle does not depend on frame rate", () => {
  const run = hz => { const { b, allies, waves } = stage(TOWN_OP, { idle: true }); for (let i = 0; i < 60 * hz; i++) { allies.step(1 / hz); b.step(1 / hz); waves.update(1 / hz); b.drain(() => {}); } return b.alive + b.allyKills; };
  const [a, c] = [run(30), run(120)]; assert.ok(Math.abs(a - c) <= 3, `${a} against ${c} spawned`);
  const fly = hz => { const f = createFlight("jet"); f.place({ x: 0, y: 200, z: 0, yaw: 0, speed: 100 }, TERRAIN); for (let i = 0; i < 8 * hz; i++) f.step(1 / hz, stick({ roll: i < hz * 2 ? 0.6 : 0, pitch: 0.2 }), TERRAIN); return f.state; };
  const p = fly(30), q = fly(144); assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 40, `${Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z).toFixed(1)} m apart after 900 m`);
});

test("flight: take-off, banked turn, stall, sea", () => {
  for (const kind of ["biplane", "jet"]) {
    const f = createFlight(kind), s = f.state; f.place({ x: 226, z: -100, yaw: 0, grounded: true }, TERRAIN);
    for (let i = 0; i < 60 * 9; i++) f.step(1 / 60, stick({ throttle: 1, pitch: s.speed > 28 ? 0.5 : 0 }), TERRAIN); assert.ok(!s.grounded && s.agl > 8 && s.alive, `${kind} climbs out`);
    f.place({ x: 0, y: 260, z: 0, yaw: 0, speed: kind === "jet" ? 110 : 45 }, TERRAIN); const yaw = s.yaw; for (let i = 0; i < 90; i++) f.step(1 / 60, stick({ roll: 1, pitch: 0.4 }), TERRAIN); assert.ok(Math.sin(s.yaw - yaw) < -0.1, "right stick turns right");
    f.place({ x: 0, y: 500, z: 900, yaw: 0, pitch: 0.9, speed: 16 }, TERRAIN); let stall = 0; for (let i = 0; i < 180; i++) { f.step(1 / 60, stick({ throttle: 0, pitch: 1, assist: false }), TERRAIN); stall = Math.max(stall, s.stall); } assert.ok(stall > 0.4, `${kind} stalls`);
    f.place({ x: 0, y: 60, z: 900, yaw: 0, pitch: -1.2, speed: 60 }, TERRAIN); for (let i = 0; i < 300 && s.alive; i++) f.step(1 / 60, stick({ pitch: -1, assist: false }), TERRAIN); assert.equal(s.alive, false, "a dive into the sea ends the flight");
  }
  const st = createStunts(); assert.ok(st.event("ring").points > 0); assert.equal(typeof st.state.count, "number");
});

test("trial courses keep clear of the ground and count their rings", () => {
  for (const c of COURSES) { const l = layCourse(c); assert.equal(l.rings.length, c.rings); for (const r of l.rings) { assert.ok(r.y - Math.max(heightAt(r.x, r.z), SEA_Y) >= 6, `${c.id} ring at ${r.x | 0}, ${r.z | 0}`); assert.ok(Math.abs(Math.hypot(r.dx, r.dy, r.dz) - 1) < 1e-6); } }
  const r = { x: 0, y: 50, z: 0, dx: 0, dy: 0, dz: 1, r: 12 }; assert.equal(crossed(r, 3, 50, -5, 3, 50, 5), 1); assert.equal(crossed(r, 30, 50, -5, 30, 50, 5), -1); assert.equal(crossed(r, 0, 50, 5, 0, 50, -5), 0);
});

test("campaign: chapters open in order, medals only improve, losses ease the next try", () => {
  const save = freshSave(); assert.equal(record(save, { id: "beach-battle", won: true, score: 900, medal: "silver" }).save.chapter, 0, "out of order wins do not skip the story");
  for (const s of STORY) record(save, { id: s.id, won: true, score: 1000, medal: "bronze" }); assert.equal(save.chapter, STORY.length); assert.equal(save.missions["beach-battle"].medal, "silver");
  const a = freshSave(), before = difficultyFor(a, "sky-defense"); record(a, { id: "sky-defense", won: false, score: 0 }); assert.ok(difficultyFor(a, "sky-defense") < before); for (let i = 0; i < 30; i++) record(a, { id: "sky-defense", won: true, score: 1 }); assert.ok(difficultyFor(a, "sky-defense") <= 1.9);
});
