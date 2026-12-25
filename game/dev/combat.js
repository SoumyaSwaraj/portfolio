// Harness: ?mode=sky-defense | beach-battle | bot-invasion | flight-school | board, plus &q=low..ultra &real=0 &size=WxH
import { createStage } from "./combat-stage.js";
import { createFx } from "../js/engine/fx.js";
import { createAudio } from "../js/engine/audio.js";
import { createHud } from "../js/modes/hud.js";
import { createInput } from "../js/modes/input.js";
import { createDirector } from "../js/modes/director.js";
import { env, U } from "../js/engine/env.js";

const q = new URLSearchParams(location.search), size = q.get("size") ? q.get("size").split("x").map(Number) : [innerWidth, innerHeight];
const stage = await createStage({ real: q.get("real") !== "0", size });
const { scene, quality, camera, renderer } = stage;
const fx = createFx({ scene, quality, ocean: stage.parts.ocean }), audio = createAudio(), input = createInput({}), hud = createHud({ camera, input, quality });
let people = null;
if (q.get("people") !== "0") try { const m = await import("../js/engine/people.js"), api = await m.loadPeople({ quality }); people = m.createPerson ? { createPerson: m.createPerson } : api; } catch (e) { stage.errors.push(`people: ${e.message}`); }
const player = { x: 0, y: 0, z: 20, yaw: 0 };
const ctx = { scene, camera, renderer, quality, env, sky: stage.parts.sky, world: stage.world, ocean: stage.parts.ocean, fx, audio, people, input, hud, player, setMode() {} };
const director = createDirector(ctx);
const H = window.H = {
  stage, fx, audio, hud, input, ctx, director, U, cost: { sim: [], gpu: [] }, auto: q.get("auto") !== "0",
  frame(dt = 1 / 60, draw = true) {
    const t0 = performance.now();
    input.update(dt); director.update(dt); fx.update(dt); hud.update(dt); audio.listener(camera); audio.update(dt, { night: U.uNight.value }); input.flush();
    const t1 = performance.now(); if (draw) stage.render(dt); H.cost.sim.push(t1 - t0); H.cost.gpu.push(performance.now() - t1);
  },
  run(seconds, hz = 60) { for (let i = 0; i < seconds * hz; i++) H.frame(1 / hz, false); },
  info: () => ({ ...renderer.info.render, ...renderer.info.memory, programs: renderer.info.programs.length }),
};
// A stand-in player for tests: flies at the nearest enemy, or aims at it on foot, and fires.
const bot = H.bot = { on: q.get("bot") === "1", t: 0, sent: new Set() }, down = input.down, hit = input.hit;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
input.down = id => bot.on && bot.held?.has(id) || down(id); input.hit = id => bot.on && bot.sent.has(id) || hit(id);
ctx.autopilot = (I, s) => {
  const op = director.active?.op, run = director.active?.run; if (!bot.on) return; let x, y, z;
  if (run) { const r = run.lane.rings[run.next]; if (!r) return; x = r.x; y = r.y; z = r.z; } else {
    const B = op.battle, E = B.E, k = B.nearest(s.x, s.z, 2500, () => true); if (k < 0) { x = 0; y = 110; z = 200; } else { x = E.x[k] + E.vx[k]; y = E.y[k] + E.vy[k]; z = E.z[k] + E.vz[k]; const d = Math.hypot(x - s.x, y - s.y, z - s.z); if (d < 110) bot.away = 2.4; if (E.kind[k] >= 3) y += d * 0.12 + 12; } }
  bot.away = Math.max(0, (bot.away || 0) - 1 / 60); let dx = x - s.x, dy = y - s.y, dz = z - s.z; if (bot.away > 0) { dx = s.fx + s.rx * 0.8; dy = 0.35; dz = s.fz + s.rz * 0.8; } if (s.agl < 32 && !run) dy = Math.abs(dy) + 40;
  const l = Math.hypot(dx, dy, dz) || 1; I.aim = { x: dx / l, y: dy / l, z: dz / l }; I.pitch = I.roll = 0; I.throttle = 0.85; if (s.grounded) { I.aim = null; I.throttle = 1; I.pitch = s.speed > 30 ? 0.6 : 0; }
};
const plain = H.frame; H.frame = (dt, draw) => {
  const op = director.active?.op; bot.t += dt || 1 / 60; bot.sent.clear(); bot.held = new Set();
  if (bot.on && op) {
    const B = op.battle, E = B.E, near = (bot.t % 1.2) < (dt || 1 / 60);
    if (op.mode === "air") { const s = op.craft.state; if (B.nearestAhead(s.x, s.y, s.z, s.fx, s.fy, s.fz, 420, 0.985) >= 0) bot.held.add("fire"); if (near && op.craft.lockT.some(v => v >= 1)) bot.sent.add("missile"); if (op.missileWarn && near) bot.sent.add("flare"); const g = B.nearest(s.x + s.vx * 2, s.z + s.vz * 2, 26, k => k === 3 || k === 4); if (g >= 0) bot.held.add("bomb"); }
    else { const f = op.foot, c = camera.position, k = B.nearest(f.x, f.z, 190, () => true); if (k >= 0) { const dx = E.x[k] - c.x, dy = E.y[k] - c.y, dz = E.z[k] - c.z; f.yaw += wrap(Math.atan2(dx, dz) - f.yaw) * 0.16; f.pitch += (Math.atan2(dy, Math.hypot(dx, dz)) - f.pitch) * 0.16; bot.held.add("fire"); if (near && Math.random() < 0.25) bot.sent.add(E.kind[k] === 4 ? "rocket" : "grenade"); if (op.foot.strike >= 1 && B.alive > 8 && near) bot.sent.add("strike"); } }
    if (bot.call && op.allies.ready()) director.active.call(bot.call);
  }
  plain(dt, draw);
};
const mode = q.get("mode");
if (mode === "board") director.open(); else if (mode) director.start(mode, { difficulty: Number(q.get("difficulty") || 1) });
if (stage.parts.terrain) await stage.settle(camera.position.x, camera.position.z);
for (let i = 0; !fx.ready && i < 200; i++) await new Promise(r => setTimeout(r, 50));
H.ready = true;
if (H.auto) { let last = performance.now(); (function loop(now) { requestAnimationFrame(loop); if (!H.auto) return; H.frame(Math.min(0.05, Math.max(0.001, (now - last) / 1000))); last = now; })(last); }
