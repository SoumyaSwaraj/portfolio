// Reef Run: a buoy slalom around the south beach and its coves, in a speedboat
// or on a jet ski, with two floating ramps on the way home.
//
// createBoatRace(ctx) -> {id, title, start(opts), stop(), update(dt), active, state()}
//   start({type: "reef" | "sprint", level, boat: "jetski" | "speedboat", onExit}); without a type the menu opens.
import * as THREE from "three";
import { heightAt as mapHeight, SEA_Y } from "../engine/world-map.js";
import { U } from "../engine/env.js";
import { Kit, clamp, lerp, smooth } from "../engine/car-kit.js";
import { createSkin } from "../engine/car-paint.js";
import { createBoat, createBoatPhysics, createWake, createSpray, BOATS } from "../engine/boats.js";
import { buildTrack, createProgress, createNitro, standings, formatTime, angleDiff, DIFFICULTY } from "./race-core.js";
import { createRaceHud } from "./race-hud.js";

// Course: [x, z, side]. side 1 passes with the buoy on the left, -1 on the right, 0 is only a point on the line.
const COURSE = [[70, 338, 0], [22, 330, 1], [-22, 352, -1], [-66, 330, 1], [-110, 350, -1], [-152, 322, 1], [-196, 330, 0], [-232, 296, 1], [-262, 318, 1], [-240, 356, 1], [-180, 384, 0], [-110, 392, 0], [-40, 384, 0], [30, 390, 0], [100, 380, 0], [168, 356, 0], [206, 318, 1], [226, 288, 0], [252, 302, 1], [238, 346, 1], [180, 330, -1], [128, 346, 1]];
const RAMPS = [[-75, 389.5], [66, 386]];
const BOAT = { jetski: { name: "Jet ski", text: "Turns on a coin and leaps off every wave." }, speedboat: { name: "Reef Runner", text: "Heavier, faster on the straights, steady in chop." } };
const TUNE = { jetski: { top: 29, turn: 1.75 }, speedboat: { top: 27, turn: 1.4 } };
const TEXT = { reef: { title: "Reef Run", text: "Four rivals, two laps of the slalom." }, sprint: { title: "Reef Sprint", text: "Alone against the clock." } };
const LEVEL = { easy: 0.8, normal: 0.9, hard: 0.99 }, RIVALS = [["speedboat", 0x1d4a6e, "Inês"], ["jetski", 0xc23a1c, "Marek"], ["jetski", 0x1f6b52, "Aiko"], ["speedboat", 0xd9a12c, "Leila"]];
const KEY = "swaraj-boats-v1", UP = new THREE.Vector3(0, 1, 0), BUOY = 1.1;

/** The course line: passes each buoy on its proper side with a little room. Exported for tests. */
export function buildCourse() {
  const n = COURSE.length, at = i => COURSE[(i + n) % n], base = COURSE.map(([x, z, side], i) => { const a = at(i - 1), b = at(i + 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; return [x - tz * side * 5.5, z + tx * side * 5.5]; });
  const pts = []; let s = 0;
  for (let i = 0; i < n; i++) { const [a, b, c, d] = [-1, 0, 1, 2].map(k => base[(i + k + n) % n]); for (let j = 0; j < 12; j++) { const t = j / 12, f = k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3), p = { x: f(0), z: f(1), s }, q = pts[pts.length - 1]; if (q) s = p.s = q.s + Math.hypot(p.x - q.x, p.z - q.z); pts.push(p); } }
  const first = pts[0], last = pts[pts.length - 1], track = buildTrack({ points: pts, length: s + Math.hypot(first.x - last.x, first.z - last.z), half: 9 }, 4);
  const buoys = COURSE.filter(c => c[2]).map(([x, z, side]) => { let best = 1e9, i = 0; track.points.forEach((p, k) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; i = k; } }); return { x, z, side, i, s: track.points[i].s, bob: x * 0.37 }; });
  const ramps = RAMPS.map(([x, z]) => { let best = 1e9, p = null; for (const q of track.points) { const d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < best) { best = d; p = q; } } return { x: p.x, z: p.z, fx: p.tx, fz: p.tz }; });
  return { track, buoys: buoys.sort((a, b) => a.s - b.s), ramps };
}
/** Which side of a buoy a boat passed: 1 when the buoy was on its left. */
export const passedSide = (b, track, x, z) => { const p = track.points[b.i]; return (b.x - x) * p.lx + (b.z - z) * p.lz > 0 ? 1 : -1; };
const RW = 2.7, RL = 4.6, RH = 1.5;
/** Height of a ramp deck above still water, or 0 outside it. */
export function rampHeight(r, x, z) { const dx = x - r.x, dz = z - r.z, a = dx * r.fx + dz * r.fz, b = Math.abs(dx * r.fz - dz * r.fx); return b > RW || a < -RL || a > RL ? 0 : 0.02 + RH * ((a + RL) / (2 * RL)) ** 1.25; }

export function createBoatRace(ctx) {
  const { scene, camera, quality, input, audio, fx, ocean } = ctx, ground = ctx.world?.heightAt || mapHeight, low = () => quality?.tier === "low";
  let store; try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { store = {}; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode */ } };
  let course = null, phase = "off", time = 0, opts = {}, choice = null, boats = [], me = null, hud = null, set = null, nitro = createNitro(), engine = null, steer = 0, lampOut = 0, lit = 0, place = 0, shake = 0, next = 0, penalty = 0, slow = 1, result = null, drops = null, sprayT = 0, wasFov = 60, camYaw = 0, zoom = 60, bestAtStart = Infinity, hiddenPlayer = null;
  const eye = new THREE.Vector3(), q = new THREE.Quaternion(), qt = new THREE.Quaternion(), e3 = new THREE.Euler(0, 0, 0, "YXZ"), m4 = new THREE.Matrix4(), p3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), sea = { heightAt(x, z) { const y = ocean?.heightAt ? ocean.heightAt(x, z) : SEA_Y; for (const r of course.ramps) { const h = rampHeight(r, x, z); if (h) return Math.max(y, r.y + h); } return y; } }, water = (x, z) => (ocean?.heightAt ? ocean.heightAt(x, z) : SEA_Y);

  function dress() {
    const group = new THREE.Group(), skin = createSkin({ quality, swarm: true }), k = new Kit(low() ? 0.5 : 1); skin.dirt = 0.2;
    // Inflatable race mark: tall cylinder with a soft shoulder, collar and tether ring.
    k.use({ c: 0xffffff, r: 0.42 }).lathe([[0, -0.5], [0.72, -0.48], [0.84, -0.34], [0.8, 0.4], [0.76, 1.3], [0.66, 1.66], [0.42, 1.82], [0, 1.86]], 28); k.use({ c: 0x20262b, r: 0.6 }).lathe([[0.8, 0.52], [0.84, 0.55], [0.84, 0.78], [0.79, 0.81]], 28); k.at(0, 1.88, 0, k => k.lathe([[0.1, -0.02], [0.13, 0], [0.1, 0.02], [0.07, 0], [0.1, -0.02]], 14));
    const g = k.geometry({ ao: false }), n = course.buoys.length, blank = c => { c.setAttribute("aAnim", new THREE.BufferAttribute(new Float32Array(c.attributes.position.count * 4), 4)); return c; }; blank(g).setAttribute("aState", new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    const marks = new THREE.InstancedMesh(g, skin.solid, n), color = new THREE.Color(); course.buoys.forEach((b, i) => marks.setColorAt(i, color.set(b.side > 0 ? 0xf0440c : 0xf5b80e))); marks.frustumCulled = false; marks.castShadow = true; marks.name = "reef-buoys";
    const r = new Kit(low() ? 0.5 : 1), lift = z => 0.02 + RH * ((z + RL) / (2 * RL)) ** 1.25;
    r.use({ c: 0xd9d4c6, r: 0.62 }).surface((u, w, o) => { const z = lerp(-RL, RL, w); return o.set((u * 2 - 1) * RW, lift(z), z); }, 10, 22, { face: [0, 1, 0] });
    for (const s of [-1, 1]) { r.use({ c: 0xe04a10, r: 0.5 }).surface((u, w, o) => { const z = lerp(-RL, RL, w); return o.set(s * (RW - 0.28 * u), lift(z) + 0.012, z); }, 1, 22, { face: [0, 1, 0] }); r.use({ c: 0x25405a, r: 0.55 }).surface((u, w, o) => { const z = lerp(-RL, RL, w); return o.set(s * RW, lerp(-0.45, lift(z), u), z); }, 2, 22, { face: [s, 0, 0] }); }
    r.use({ c: 0x25405a, r: 0.55 }).surface((u, w, o) => o.set((u * 2 - 1) * RW, lerp(-0.45, lift(RL), w), RL), 4, 2, { face: [0, 0, 1] }); r.use({ c: 0xe04a10, r: 0.5 }); for (let i = 0; i < 3; i++) for (const s of [-1, 1]) r.surface((u, w, o) => { const x = s * u * 1.5, z = -2.6 + i * 2 + w * 0.42 - u * 0.9; return o.set(x, lift(z) + 0.014, z); }, 3, 1, { face: [0, 1, 0] });
    const rg = blank(r.geometry({ ao: false })); rg.setAttribute("aState", new THREE.InstancedBufferAttribute(new Float32Array(course.ramps.length * 4), 4)); const ramps = new THREE.InstancedMesh(rg, skin.solid, course.ramps.length); ramps.frustumCulled = false; ramps.castShadow = true; ramps.name = "reef-ramps";
    const shape = new THREE.Shape([[0, 0.55], [0.9, -0.1], [0.38, -0.1], [0.38, -0.75], [-0.38, -0.75], [-0.38, -0.1], [-0.9, -0.1]].map(([x, y]) => new THREE.Vector2(x, y))), arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.25), side: THREE.DoubleSide, fog: false })); arrow.name = "reef-arrow";
    group.add(marks, ramps, arrow); scene.add(group);
    return { group, update() {
      course.buoys.forEach((b, i) => { const y = water(b.x, b.z), t = U.uTime.value; e3.set(Math.sin(t * 1.1 + b.bob) * 0.09 + (b.knock || 0), 0, Math.cos(t * 0.9 + b.bob) * 0.09); marks.setMatrixAt(i, m4.compose(p3.set(b.x, y + 0.05, b.z), q.setFromEuler(e3), one)); }); marks.instanceMatrix.needsUpdate = true;
      course.ramps.forEach((r, i) => { const a = water(r.x - r.fx * 3, r.z - r.fz * 3), b = water(r.x + r.fx * 3, r.z + r.fz * 3); r.y = lerp(r.y ?? SEA_Y, (a + b) / 2, 0.08); e3.set(0, Math.atan2(r.fx, r.fz), 0); ramps.setMatrixAt(i, m4.compose(p3.set(r.x, r.y, r.z), q.setFromEuler(e3), one)); }); ramps.instanceMatrix.needsUpdate = true;
      const b = course.buoys[next]; arrow.visible = !!b && (phase === "race" || phase === "lights");
      if (b) { // Points to the side the boat should pass, seen from the player.
        const p = course.track.points[b.i]; arrow.position.set(b.x, water(b.x, b.z) + 3.3 + Math.sin(U.uTime.value * 3) * 0.15, b.z); arrow.quaternion.setFromRotationMatrix(m4.makeBasis(p3.set(p.lx, 0, p.lz), UP, v.set(-p.tx, 0, -p.tz))); arrow.quaternion.multiply(qt.setFromAxisAngle(v.set(0, 0, 1), b.side > 0 ? Math.PI / 2 : -Math.PI / 2)); }
    }, dispose() { group.removeFromParent(); for (const m of group.children) { m.geometry.dispose(); m.dispose?.(); } arrow.material.dispose(); skin.dispose(); } };
  }

  function addBoat(kind, color, name, slot) {
    const view = createBoat(kind, { quality, color }), body = createBoatPhysics(sea, kind, { groundAt: ground }), wake = createWake({ length: name === "You" ? 56 : 26 }), progress = createProgress(course.track, 2), i = -(3 + Math.floor(slot / 2) * 3), p = course.track.at(i), side = slot % 2 ? -4 : 4;
    body.place(p.x + p.lx * side, p.z + p.lz * side, Math.atan2(p.tx, p.tz)); progress.place(body.x, body.z); scene.add(view.root, wake.mesh);
    const e = { kind, name, view, car: body, wake, progress, slot, lane: side * 0.5, input: { throttle: 0, brake: 0, steer: 0, nitro: false }, skill: 1, setting: { dt: 0, steer: 0, throttle: 0 }, stuck: 0 }; boats.push(e); pose(e, 0); return e;
  }
  function pose(e, dt) { const p = e.car.pose; e.view.root.position.set(p.x, p.y, p.z); e.view.root.rotation.set(p.pitch, p.yaw, p.roll); e.setting.dt = dt; e.setting.steer = e.car.steer; e.setting.throttle = e.car.throttle; e.view.set(e.setting); e.wake.push(p.x - Math.sin(p.yaw) * 1.6, p.z - Math.cos(p.yaw) * 1.6, p.yaw, e.car.air > 0.1 ? 0 : e.car.speed, dt, water); }
  function clear() { for (const e of boats) { e.view.dispose(); e.wake.dispose(); } boats = []; me = null; }
  function grid() {
    clear(); const n = opts.type === "reef" ? (low() ? 3 : 4) : 0; RIVALS.slice(0, n).forEach(([kind, color, name], i) => { addBoat(kind, color, name, i).skill = LEVEL[opts.level] - i * 0.015; });
    me = addBoat(opts.boat, null, "You", n); nitro = createNitro(0.3); steer = 0; next = 0; penalty = 0; slow = 1; place = boats.length; bestAtStart = store[`${opts.type}:${opts.boat}`]?.lap ?? Infinity; camYaw = me.car.yaw; eye.set(1e9, 0, 0);
  }
  const go = p => { phase = p; time = 0; };
  function begin() { hud.closePanel(); hud.race(opts.type, 2); grid(); go("intro"); hud.intro(true); lit = 0; audio?.music?.("calm"); hud.call(TEXT[opts.type].title, "Follow the arrows around each buoy", 3400); hud.hint(input?.touch ? "Skim a buoy to fill the nitro" : "Skim a buoy to fill the nitro, Shift burns it"); }
  function menu() {
    const show = () => { opts.type = "sprint"; opts.boat = choice.boat; grid(); }; go("menu"); show();
    hud.menu({ title: "Reef racing", unit: "boat", events: TEXT, cars: BOAT, levels: DIFFICULTY, tuning: TUNE, choice, records: store, onChange(c) { const again = c.boat !== choice.boat; choice = c; if (again) show(); }, onStart() { Object.assign(opts, choice); store.choice = choice; save(); begin(); }, onClose: exit });
  }
  function exit() { const back = opts.onExit; api.stop(); back?.(); }

  function drive(dt) {
    const a = input?.axes?.() || { ix: 0, iz: 0 }, touch = !!input?.touch && input.device !== "keys" && input.device !== "pad", i = me.input; let want = -a.ix; if (touch) want = Math.sign(want) * Math.abs(want) ** 1.3;
    steer += clamp(want - steer, -5 * dt, 5 * dt); const stop = input?.down?.("reef-brake") || a.iz > 0.7; i.steer = steer; i.throttle = touch ? (stop ? 0 : 1) : clamp(-a.iz, 0, 1); i.brake = stop ? 1 : 0;
    nitro.active = !!(input?.down?.("reef-nitro") || input?.held?.("ShiftLeft")) && nitro.level > (nitro.active ? 0 : 0.08); nitro.level = clamp(nitro.level + (nitro.active ? -0.26 : 0.012 + (me.car.air > 0.2 ? 0.1 : 0)) * dt, 0, 1); i.nitro = nitro.active;
  }
  function pilot(e, dt) {
    const { track } = course, c = e.car, w = e.progress.where, ahead = Math.round((9 + Math.max(0, c.speed) * 0.75) / track.step), p = track.at(w.i + ahead); let lane = e.lane;
    for (const o of boats) if (o !== e) { const d = o.progress.dist - e.progress.dist; if (d > -2 && d < 14 && Math.abs(o.progress.where.side - w.side) < 3) lane += o.progress.where.side > w.side ? -3 : 3; }
    lane = clamp(lane, -3.4, 4); const angle = angleDiff(Math.atan2(p.x + p.lx * lane - c.x, p.z + p.lz * lane - c.z), c.yaw), gap = e.progress.dist - (me?.progress.dist ?? 0), bend = Math.abs(track.at(w.i + ahead + 2).k) * Math.max(8, c.speed) * 0.55;
    e.input.steer = clamp(angle * 2.4, -1, 1); e.input.throttle = clamp((e === me ? 0.7 : e.skill - clamp(gap / 160, -0.12, 0.14)) - Math.abs(angle) * 0.35 - Math.max(0, bend - 0.6) * 0.4, 0.3, 1); e.input.brake = 0; e.input.nitro = gap < -80 && Math.abs(angle) < 0.12;
  }
  const HOLD = { throttle: 0, brake: 0, steer: 0, nitro: false };
  function simulate(dt) {
    const running = phase !== "intro" && phase !== "lights" && phase !== "menu";
    if (phase === "race") drive(dt); else if (running) pilot(me, dt);
    for (const e of boats) {
      if (running && e !== me) pilot(e, dt); const c = e.car; c.step(dt, running ? e.input : HOLD); if (!running) { c.vx *= 0.9; c.vz *= 0.9; }
      for (const b of course.buoys) { const dx = c.x - b.x, dz = c.z - b.z, d = Math.hypot(dx, dz), r = BUOY + c.size.width * 0.45; if (d < r && d > 1e-3) { const vn = (c.vx * dx + c.vz * dz) / d; c.x += dx / d * (r - d); c.z += dz / d * (r - d); if (vn < 0) { c.vx -= dx / d * vn * 1.3; c.vz -= dz / d * vn * 1.3; b.knock = 0.5; if (e === me && vn < -2) { shake = 0.6; audio?.play?.("thud", { gain: 0.7 }); fx?.splash?.(b.x, SEA_Y, b.z, 1); } } } if (b.knock) b.knock = b.knock < 0.01 ? 0 : b.knock * (1 - dt * 0.4); }
      if (c.landing > 0.12) { fx?.splash?.(c.x, water(c.x, c.z), c.z, 0.8 + c.landing * 2); if (e === me) { shake = Math.max(shake, c.landing); audio?.play?.("splash", { gain: 0.3 + c.landing * 0.6 }); input?.rumble?.(c.landing, 100); } }
      if (!running) continue;
      const event = e.progress.update(c.x, c.z, c.vx, c.vz, dt); e.stuck = Math.abs(c.speed) < 1.5 || e.progress.where.dist > 70 ? e.stuck + dt : 0; if (e.stuck > (e === me ? 9 : 4) && !e.progress.finished) rescue(e);
      if (e === me && phase === "race") { gates(); if (event === "finish") finish(); else if (event) { audio?.play?.("confirm"); hud.call("Final lap", formatTime(me.progress.lastLap), 2000); next = 0; } }
    }
    for (let i = 0; i < boats.length; i++) for (let j = i + 1; j < boats.length; j++) {
      const a = boats[i].car, b = boats[j].car, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, r = (a.size.length + b.size.length) * 0.27; if (d > r) continue;
      const nx = dx / d, nz = dz / d, o = (r - d) / 2, vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz; a.x -= nx * o; a.z -= nz * o; b.x += nx * o; b.z += nz * o; if (vn < 0) { a.vx += nx * vn * 0.6; a.vz += nz * vn * 0.6; b.vx -= nx * vn * 0.6; b.vz -= nz * vn * 0.6; if (vn < -1.5 && (boats[i] === me || boats[j] === me)) { shake = Math.max(shake, 0.4); audio?.play?.("thud", { gain: 0.5 }); } }
    }
  }
  function gates() {
    const b = course.buoys[next]; if (!b) return; const along = me.progress.dist - me.progress.lap * course.track.length, c = me.car;
    if (along < b.s + 1.5) return;
    const near = Math.hypot(c.x - b.x, c.z - b.z);
    if (passedSide(b, course.track, c.x, c.z) === b.side && near < 34) { if (near < 5.2) { nitro.level = Math.min(1, nitro.level + 0.22); hud.pop("Close shave", "+60"); ctx.addScore?.(60); } audio?.play?.("tick", { gain: 0.5 }); }
    else { penalty += 3; hud.pop("Missed buoy", "3 s penalty"); audio?.play?.("lock", { gain: 0.5 }); }
    next++;
  }
  function rescue(e) { const p = course.track.at(e.progress.where.i); e.car.place(p.x, p.z, Math.atan2(p.tx, p.tz), 5); e.stuck = 0; if (e === me) { steer = 0; hud.fade(); camYaw = e.car.yaw; eye.set(1e9, 0, 0); } }
  function finish() {
    me.progress.finishTime += penalty; const order = standings(boats), rank = order.indexOf(me) + 1, best = Math.min(...me.progress.laps), key = `${opts.type}:${opts.boat}`, rec = store[key] ||= {}, record = !(rec.lap <= best); if (record) rec.lap = best; if (opts.type === "reef") rec.place = Math.min(rec.place || 99, rank); save();
    const points = opts.type === "reef" ? [800, 550, 400, 250, 150][rank - 1] : record ? 400 : 100; ctx.addScore?.(points); result = { rank, best, record, points, total: me.progress.finishTime, penalty };
    go("photo"); slow = 0.25; hud.flash(); audio?.play?.("shutter"); audio?.play?.(rank === 1 ? "fanfare" : "confirm"); audio?.music?.(rank === 1 ? "triumph" : "calm"); hud.film(true, opts.type === "sprint" ? "Run complete" : rank === 1 ? "Winner" : `Place ${rank}`);
  }
  const table = () => opts.type === "sprint" ? me.progress.laps.map((t, i) => ({ place: i + 1, name: `Lap ${i + 1}`, me: t === result.best, time: formatTime(t) })) : standings(boats).map((e, i) => ({ place: i + 1, name: e.name, me: e === me, time: e.progress.finished ? formatTime(e.progress.finishTime) : "running" }));
  function results() { go("results"); hud.film(false); const r = result; hud.results({ title: opts.type === "sprint" ? (r.record ? "New lap record" : "Good run") : r.rank === 1 ? "You won" : `Place ${r.rank}`, sub: `${TEXT[opts.type].title}, ${BOAT[opts.boat].name}`, medal: opts.type === "sprint" ? (r.record ? "gold" : "") : ["gold", "silver", "bronze"][r.rank - 1] || "", rows: [["Total time", formatTime(r.total)], ["Best lap", formatTime(r.best)], ["Penalties", r.penalty ? `+${r.penalty} s` : "None"], ["Points", `+${r.points}`]], record: r.record, table: table(), onAgain: begin, onMenu() { hud.race(null); menu(); }, onExit: exit }); }

  function aim(x, y, z, tx, ty, tz, fov) { camera.position.set(x, Math.max(y, water(x, z) + 0.55, ground(x, z) + 0.6), z); camera.up.copy(UP); camera.lookAt(tx, ty, tz); if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); } }
  function chase(dt) {
    const c = me.car, p = c.pose; camYaw += angleDiff(p.yaw, camYaw) * (1 - Math.exp(-4.2 * dt)); shake = Math.max(0, shake - dt * 2.2); const f = Math.sin(camYaw), g = Math.cos(camYaw), d = (c.kind === "jetski" ? 5 : 8.2) + c.nitro, h = c.kind === "jetski" ? 2 : 2.9, t = U.uTime.value, j = shake * 0.12 + c.nitro * 0.02;
    const x = p.x - f * d, z = p.z - g * d, y = p.y + h; if (Math.abs(eye.x - x) > 30) eye.set(x, y, z); eye.set(x, eye.y + (y - eye.y) * (1 - Math.exp(-3.6 * dt)), z); zoom += ((58 + smooth(5, 30, c.speed) * 12 + c.nitro * 6) * (camera.aspect < 0.8 ? 1.2 : 1) - zoom) * (1 - Math.exp(-3 * dt));
    aim(eye.x + Math.sin(t * 43) * j, eye.y + Math.sin(t * 57) * j, eye.z, p.x + f * 5, p.y + 0.9, p.z + g * 5, zoom); camera.rotateZ(-c.roll * 0.12);
  }
  function spray(e) {
    const c = e.car, f = Math.sin(c.yaw), g = Math.cos(c.yaw), d = Math.hypot(c.x - camera.position.x, c.z - camera.position.z); if (c.wash < 0.2 || d > 110) return;
    const L = c.size.length, w = c.size.width * 0.46, k = Math.min(1.3, c.wash), y = water(c.x, c.z) + 0.05, big = L > 5 ? 1.5 : 1;
    // Sheets thrown off both chines, stronger on the inside of a turn, and the jet behind.
    for (const s of [-1, 1]) { const z = L * (0.1 - Math.random() * 0.22), out = 2.2 + 2 * k + Math.max(0, c.yawRate * s) * 2.4; drops.burst(c.x + f * z + g * w * s, y, c.z + g * z - f * w * s, c.vx * 0.45 + g * s * out, 1.5 + k * 1.5 + Math.random(), c.vz * 0.45 - f * s * out, (0.26 + k * 0.24) * big, 0.55 + Math.random() * 0.3); }
    if (c.throttle > 0.2) drops.burst(c.x - f * L * 0.5, y + 0.1, c.z - g * L * 0.5, c.vx * 0.55 - f * 4, 2.2 + c.throttle * 1.4 + c.nitro * 3 + Math.random(), c.vz * 0.55 - g * 4, (0.3 + c.throttle * 0.2 + c.nitro * 0.25) * big, 0.6 + Math.random() * 0.35);
  }

  const api = {
    id: "boat-race", title: "Reef Run", get active() { return phase !== "off"; },
    start(o = {}) {
      if (phase !== "off") api.stop();
      course ??= buildCourse(); opts = { level: "normal", boat: "jetski", ...o }; choice = { type: o.type || "reef", level: opts.level, boat: opts.boat, ...(o.type ? {} : store.choice) }; if (!BOATS[choice.boat]) choice.boat = "jetski"; for (const r of course.ramps) r.y = SEA_Y;
      set = dress(); drops = createSpray({ count: low() ? 110 : 260 }); scene.add(drops.mesh); hud ??= createRaceHud({ track: course.track, input, root: ctx.root }); hud.show(true); ctx.hud?.show?.(false); wasFov = camera.fov; hiddenPlayer = ctx.player?.mesh || null; if (hiddenPlayer) hiddenPlayer.visible = false;
      input?.begin?.("boat"); input?.button?.("reef-nitro", "Nitro", "fire", { keys: ["ShiftLeft", "ShiftRight"], pad: 0, icon: "boost" }); input?.button?.("reef-brake", "Reverse", "a", { pad: 6, icon: "brake" }); input?.button?.("reef-reset", "Reset", "top2", { keys: ["KeyR"], pad: 2, icon: "back" }); engine ??= audio?.loop?.("car");
      if (o.type) begin(); else menu();
    },
    stop() { if (phase === "off") return; phase = "off"; clear(); set.dispose(); set = null; drops.dispose(); drops = null; hud.closePanel(); hud.film(false); hud.show(false); input?.end?.(); engine?.stop?.(0.3); engine = null; audio?.music?.("off"); if (hiddenPlayer) hiddenPlayer.visible = true; camera.fov = wasFov; camera.up.copy(UP); camera.updateProjectionMatrix(); },
    update(dt) {
      if (phase === "off") return; dt = Math.min(dt, 0.1); time += dt; if (phase === "photo" && time > 1.2) slow = Math.min(1, slow + dt); const step = dt * slow;
      if (input?.pressed?.("Escape") && !hud.panelOpen) { exit(); return; }
      simulate(step); for (const e of boats) pose(e, step); set.update(); sprayT -= dt; if (sprayT <= 0) { boats.forEach(spray); sprayT = low() ? 0.075 : 0.036; }
      const c = me.car; engine?.set?.({ rpm: c.rpm * 0.8, load: c.throttle, speed: Math.abs(c.speed), skid: 0, gain: phase === "menu" ? 0.1 : 0.7 });
      if (phase === "menu") { const a = c.yaw + 0.8 + Math.sin(U.uTime.value * 0.15) * 0.3, r = c.kind === "jetski" ? 6.5 : 10.5, w = camera.aspect < 0.9 ? 0 : r * -0.22; aim(c.x + Math.sin(a) * r, c.y + 1.7, c.z + Math.cos(a) * r, c.x + Math.cos(a) * w, c.y + (camera.aspect < 0.9 ? -1.5 : 0.4), c.z - Math.sin(a) * w, 38); return; }
      if (phase === "intro") { const k = smooth(0, 4.2, time), a = c.yaw + lerp(1.1, Math.PI, k), r = lerp(11, 6, k); aim(c.x + Math.sin(a) * r, c.y + lerp(2.4, 2, k), c.z + Math.cos(a) * r, c.x, c.y + 0.8, c.z, 52); if (time > 4.2 || (time > 0.6 && (input?.hit?.("reef-nitro") || input?.pressed?.("Enter")))) { go("lights"); hud.intro(false); eye.set(1e9, 0, 0); camYaw = c.yaw; lampOut = 3.6 + Math.random() * 0.8; } }
      else if (phase === "lights") { chase(dt); const n = Math.min(5, Math.floor(time / 0.6)); if (n > lit) { lit = n; hud.lights(n); audio?.play?.("tick", { gain: 0.8 }); } if (time > lampOut) { go("race"); hud.lights(6); audio?.play?.("power"); audio?.music?.("tense"); } }
      else if (phase === "race") { if (input?.hit?.("reef-reset")) rescue(me); chase(dt); }
      else if (phase === "photo") { const p = course.track.at(0); aim(p.x + p.lx * 10 + p.tx * 6, SEA_Y + 1.6, p.z + p.lz * 10 + p.tz * 6, c.x, c.y + 0.6, c.z, 42); if (time > 3) results(); }
      else { const a = c.yaw + 2.5; aim(c.x + Math.sin(a) * 9, c.y + 2.6, c.z + Math.cos(a) * 9, c.x, c.y + 0.7, c.z, 50); if (opts.type === "reef" && Math.floor(time * 2) !== Math.floor((time - dt) * 2)) hud.table(table()); }
      const order = standings(boats), rank = order.indexOf(me) + 1, p = me.progress; if (phase === "race" && rank !== place) { if (rank < place && time > 3) hud.pop(`Up to ${rank}`, "+50"); place = rank; }
      hud.wrong(p.wrong > 1.2); hud.update({ dt, speed: c.speed, gear: c.speed < -0.5 ? "R" : "", rpm: c.rpm, nitro: nitro.level, active: nitro.active, from: "", rank, count: boats.length, lap: Math.min(2, p.lap + 1), laps: 2, time: p.time, lapTime: p.lapTime, best: Math.min(p.best, bestAtStart), armour: -1, order, me, cars: boats, marks: phase === "race" ? markers : null });
    },
    state: () => ({ phase, type: opts.type, boat: opts.boat, place, lap: me?.progress.lap, next, penalty, speed: me?.car.speed, boats: boats.map(e => ({ name: e.name, dist: Math.round(e.progress.dist), finished: e.progress.finished })) }),
    get debug() { return { boats, me, course, go, nitro }; },
  };
  const markers = dot => { const b = course.buoys[next]; if (b) dot(b.x, b.z, 10, b.side > 0 ? "#ff6a3c" : "#ffc24a"); };
  return api;
}
