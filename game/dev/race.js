// Racing harness: ?mode=race|boat &type=grandprix|trial|drones|reef|sprint &level= &car= &q=low..ultra &real=0 &size=WxH &auto=0 &veg=1 &roads=0
import { createStage } from "./combat-stage.js";
import { createFx } from "../js/engine/fx.js";
import { createAudio } from "../js/engine/audio.js";
import { createInput } from "../js/modes/input.js";
import { createRace } from "../js/modes/race.js";
import { createBoatRace } from "../js/modes/boat-race.js";
import { U, env } from "../js/engine/env.js";

const q = new URLSearchParams(location.search), size = q.get("size") ? q.get("size").split("x").map(Number) : [innerWidth, innerHeight];
if (q.has("hour")) env.hour = Number(q.get("hour"));
const born = performance.now(), mark = n => { marks[n] = Math.round(performance.now() - born); }, marks = {};
const stage = await createStage({ real: q.get("real") !== "0", size }), { scene, quality, camera, renderer } = stage, extra = []; mark("stage");
const optional = async (name, make) => { try { extra.push(await make()); } catch (e) { stage.errors.push(`${name}: ${e.message}`); } };
if (q.get("roads") !== "0" && q.get("real") !== "0") await optional("roads", async () => (await import("../js/engine/roads.js")).createRoads({ scene, quality }));
if (q.get("veg") === "1") await optional("vegetation", async () => { const m = await import("../js/engine/vegetation.js"); return (m.createVegetation || m.loadVegetation)({ scene, quality, renderer }); });
const fx = createFx({ scene, quality, ocean: stage.parts.ocean }), audio = createAudio(), input = createInput({});
let score = 0;
const ctx = { scene, camera, renderer, quality, env, world: stage.world, ocean: stage.parts.ocean, fx, audio, people: null, input, addScore(n) { score += n; }, say(who, text) { console.info(who, text); } };
const race = createRace(ctx), boat = createBoatRace(ctx), mode = q.get("mode") === "boat" ? boat : race;
const H = window.H = {
  stage, ctx, race, boat, mode, U, env, cost: { sim: [], gpu: [] }, auto: q.get("auto") !== "0", get score() { return score; },
  frame(dt = 1 / 60, draw = true) {
    const t0 = performance.now();
    input.update(dt); mode.update(dt); if (!draw) U.uTime.value += dt; fx.update(dt); if (draw) audio.listener(camera); input.flush(); const t1 = performance.now();
    if (draw) { for (const e of extra) e?.update?.(e.group && e.update.length < 2 ? camera : dt, camera); stage.render(dt); }
    H.cost.sim.push(t1 - t0); H.cost.gpu.push(performance.now() - t1);
  },
  run(seconds, hz = 60, each = null) { for (let i = 0; i < seconds * hz; i++) { each?.(i / hz); H.frame(1 / hz, false); } },
  /** Drive the player with the built-in line follower, for tests and screenshots. */
  pilot(on = true) { const d = mode.debug, me = d.me, old = me.car.step; if (!on || me.piloted) return; me.piloted = true; if (mode === race) me.car.step = (dt, i) => { if (race.state().phase === "race") Object.assign(i, me.autopilot.control(dt, me.progress, d.cars), { tow: i.tow }); return old(dt, i); }; },
  async settle() { mode.update(1 / 60); camera.updateMatrixWorld(); if (stage.parts.terrain) await stage.settle(camera.position.x, camera.position.z); if (stage.parts.ocean?.ready) await Promise.race([stage.parts.ocean.ready(), new Promise(r => setTimeout(r, 6000))]); },
  info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ...renderer.info.memory, programs: renderer.info.programs.length, errors: stage.errors }),
};
mode.start({ type: q.get("type") || undefined, level: q.get("level") || "normal", ...(q.get("car") ? { car: q.get("car"), boat: q.get("car") } : {}), onExit() { console.info("left the race"); } });
mark("start"); await H.settle(); mark("settled");
for (let i = 0; !fx.ready && i < 200; i++) await new Promise(r => setTimeout(r, 50));
mark("fx"); H.marks = marks; H.ready = true;
if (H.auto) { let last = performance.now(); (function loop(now) { requestAnimationFrame(loop); if (!H.auto) return; H.frame(Math.min(0.05, Math.max(0.001, (now - last) / 1000))); last = now; })(last); }
