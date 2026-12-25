// "Skylark Trials": three ring courses, a pace plane to draft, and points for
// flying it with style. No weapons, no hurry unless you want the gold.
import * as THREE from "three";
import { RUNWAY, SEA_Y, heightAt } from "../engine/world-map.js";
import { TERRAIN, createStunts } from "../engine/flight.js";
import { createAircraft } from "../engine/aircraft.js";
import { createStacks, STACKS } from "./sea-stacks.js";
import { createPlayerCraft, bindFlight } from "./player-craft.js";

// Points are [x, z, metres above ground or sea]. Rings sit on a smooth curve through them.
export const COURSES = [
  { id: "coast", name: "Coast run", craft: "biplane", pace: 47, rings: 15, medals: [2600, 4200, 6200], text: "Runway, sea stacks, a skim along the beach and home.",
    path: [[226, 150, 26], [262, 280, 22], [190, 372, 12], [96, 352, 9], [18, 366, 15], [-78, 330, 9], [-190, 300, 24], [-300, 190, 30], [-330, 40, 34], [-268, -110, 44], [-150, -190, 58], [-20, -120, 60], [110, -120, 46], [214, -150, 34], [226, -40, 16]] },
  { id: "pass", name: "The mountain pass", craft: "biplane", pace: 49, rings: 17, medals: [3000, 4800, 7000], text: "Up the valley, through the saddle, down the far cliffs.",
    path: [[226, 150, 30], [150, 210, 34], [40, 130, 42], [-90, 90, 36], [-190, 40, 30], [-214, -70, 26], [-150, -170, 26], [-92, -232, 24], [-30, -262, 28], [40, -240, 20], [96, -286, 26], [60, -372, 16], [-80, -390, 12], [-230, -330, 18], [-150, -170, 60], [40, -60, 66], [190, -160, 40], [226, -30, 18]] },
  { id: "clouds", name: "Cloud tops", craft: "jet", pace: 108, rings: 14, medals: [2800, 4400, 6600], text: "The jet, a long climb, and a dive you will feel in your knees.",
    path: [[226, 200, 40], [320, 520, 90], [120, 860, 180], [-340, 900, 300], [-760, 560, 430], [-820, 20, 520], [-520, -520, 560], [40, -720, 430], [420, -560, 240], [560, -200, 90], [480, 180, 24], [250, 420, 14], [20, 330, 20], [120, 40, 70]] },
];

export function layCourse(course, height = heightAt) {
  const P = course.path.map(([x, z, h]) => [x, Math.max(height(x, z), SEA_Y) + h, z]), n = P.length, dense = [];
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < 24; k++) {
    const t = k / 24, a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n - 1, i + 2)], f = j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
    const x = f(0), z = f(2); dense.push([x, Math.max(f(1), Math.max(height(x, z), SEA_Y) + 9), z]);
  }
  dense.push(P[n - 1]);
  const at = [0]; for (let i = 1; i < dense.length; i++) at.push(at[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1], dense[i][2] - dense[i - 1][2]));
  const length = at[at.length - 1], sample = (s, out = {}) => { s = Math.max(0, Math.min(length - 0.01, s)); let lo = 0, hi = at.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; } const k = (s - at[lo]) / (at[hi] - at[lo] || 1), a = dense[lo], b = dense[hi], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; out.x = a[0] + (b[0] - a[0]) * k; out.y = a[1] + (b[1] - a[1]) * k; out.z = a[2] + (b[2] - a[2]) * k; out.dx = (b[0] - a[0]) / l; out.dy = (b[1] - a[1]) / l; out.dz = (b[2] - a[2]) / l; return out; };
  const rings = []; for (let i = 0; i < course.rings; i++) { const r = sample(length * (i + 0.4) / course.rings); rings.push({ ...r, r: course.craft === "jet" ? 17 : 12, done: 0 }); }
  return { length, sample, rings };
}
/** 1 passed inside, -1 passed outside, 0 not crossed. */
export function crossed(ring, x0, y0, z0, x1, y1, z1) {
  const a = (x0 - ring.x) * ring.dx + (y0 - ring.y) * ring.dy + (z0 - ring.z) * ring.dz, b = (x1 - ring.x) * ring.dx + (y1 - ring.y) * ring.dy + (z1 - ring.z) * ring.dz;
  if (a > 0 || b <= 0) return 0;
  const t = a / (a - b), d = Math.hypot(x0 + (x1 - x0) * t - ring.x, y0 + (y1 - y0) * t - ring.y, z0 + (z1 - z0) * t - ring.z);
  return d < ring.r ? 1 : d < ring.r * 7 ? -1 : 0;
}

export function createFlightSchool(ctx) {
  const { scene, camera, quality, hud, input, fx, audio } = ctx; let run = null;
  function hoops(rings) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 8; const g = c.getContext("2d"); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#e9e5db" : "#b3321d"; g.fillRect(i * 32, 0, 32, 8); }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.repeat.x = 3;
    const mesh = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.045, 10, quality.tier === "low" ? 40 : 72), new THREE.MeshStandardMaterial({ map, roughness: 0.5 }), rings.length), o = new THREE.Object3D();
    rings.forEach((r, i) => { o.position.set(r.x, r.y, r.z); o.lookAt(r.x + r.dx, r.y + r.dy, r.z + r.dz); o.scale.setScalar(r.r); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, new THREE.Color(1, 1, 1)); });
    mesh.computeBoundingSphere(); mesh.castShadow = true; return mesh;
  }
  const near = [];
  function start({ course = 0, difficulty = 1, onDone = null } = {}) {
    if (run) stop();
    const spec = COURSES[course] || COURSES[0], world = { ...TERRAIN, ...(ctx.world || {}) }, lane = layCourse(spec, world.heightAt), group = new THREE.Group(), craft = createPlayerCraft(ctx, spec.craft), wake = { x: 0, y: -900, z: 0, dx: 0, dy: 0, dz: 1 };
    const outer = world.colliders; world.colliders = (x, z, r) => { near.length = 0; for (const [sx, sz, sr, sh] of STACKS) if (Math.abs(sx - x) < sr + 4 && Math.abs(sz - z) < sr + 4) near.push({ x: sx, z: sz, r: sr * 0.8, top: SEA_Y + sh }); const more = outer?.(x, z, r); if (more) near.push(...more); return near; };
    world.wakes = [wake];
    const mesh = hoops(lane.rings); group.add(mesh, ...(spec.id === "coast" ? [createStacks(quality)] : [])); scene.add(group);
    const pacer = createAircraft(spec.craft, { quality }); scene.add(pacer.root);
    craft.place({ x: RUNWAY.x, z: RUNWAY.z - 118, yaw: 0, grounded: true }, world);
    run = { spec, course, difficulty, onDone, world, lane, group, mesh, craft, wake, pacer, paceS: -1, t: 0, live: false, next: 0, hit: 0, missed: 0, score: 0, over: 0, stunts: createStunts(), px: 0, py: 0, pz: 0, at: {}, hp: 1, sound: audio?.loop(spec.craft), trail: fx.trail("contrail") };
    run.px = craft.state.x; run.py = craft.state.y; run.pz = craft.state.z;
    ctx.setMode?.("operation", "flight-school"); ctx.player?.setVisible?.(false); fx.prewarm?.(ctx.renderer, camera);
    bindFlight(input, { armed: false }); hud.show(true); hud.reset(); hud.score(0); hud.crosshair({ kind: "plane", x: 0, y: 0 });
    hud.banner("Skylark Trials", `${spec.name}. ${spec.text}`, 5200);
    hud.message("Rhea", input.touch ? "Hold the stick up and she'll lift off by herself." : "Full power, and point at the sky with the mouse when she feels light.", 5600);
    audio?.music("calm"); audio?.prepare?.(["ring", "award", "deny", "thud", "splash", "crunch", "fanfare"]); api.active = true; return api;
  }
  const colour = new THREE.Color(), nose = { x: 0, y: 0 };
  function praise(a) { if (!a) return; run.score += a.points; hud.popup(a.name, a.points, a.combo); audio?.play("award", { gain: 0.35, rate: 0.9 + a.combo * 0.08 }); }
  function update(raw) {
    if (!run || (hud.panelOpen && !run.over)) return;
    const dt = Math.min(raw, 0.1), r = run, s = r.craft.state, { rings } = r.lane;
    r.craft.update(dt, { world: r.world, wear: 1 - s.hp, follow: true });
    for (const e of r.craft.flight.events) {
      if (e.type === "takeoff") { r.live = true; r.paceS = Math.max(0, 40); hud.message("Rhea", "And we're flying. Tuck in behind me for a tow.", 3600); }
      else if (e.type === "skip") { fx.splash(e.x, SEA_Y, e.z, 3.4); audio?.play("splash", { gain: 0.6 }); praise(r.stunts.event("skip")); }
      else if (e.type === "touchdown") { audio?.play("thud", { gain: 0.7 }); if (r.live && !r.over) praise(r.stunts.event("touchdown", e.value)); if (r.next >= rings.length) end(); }
      else if (e.type === "graze") { fx.sparks(e.x, e.y - 1, e.z, { count: 16, speed: 14 }); audio?.play("crunch", { gain: 0.7 }); r.craft.chase.shake(0.6); hud.damage(0, 0.4); }
      else if (e.type === "destroyed" || e.type === "ditch") { if (e.type === "ditch") fx.splash(e.x, SEA_Y, e.z, 9); else fx.explosion(e.x, e.y, e.z, { size: 8 }); audio?.play(e.type === "ditch" ? "splash" : "boom", { gain: 1 }); r.back = 2; hud.banner("Walked away from it", "Setting you back at the last ring.", 2400); }
    }
    r.craft.flight.events.length = 0;
    if (r.back > 0 && (r.back -= dt) <= 0) { const k = rings[Math.max(0, r.next - 1)]; r.craft.place({ x: k.x, y: k.y, z: k.z, yaw: Math.atan2(k.dx, k.dz), pitch: Math.asin(k.dy) }, r.world); r.score = Math.max(0, r.score - 200); r.px = k.x; r.py = k.y; r.pz = k.z; r.craft.clearSmoke(); }
    praise(r.stunts.update(dt, s, r.world));
    if (r.live && !r.over) {
      r.t += dt;
      const ring = rings[r.next];
      if (ring) {
        const c = crossed(ring, r.px, r.py, r.pz, s.x, s.y, s.z);
        if (c) {
          ring.done = c; r.next++;
          if (c > 0) { r.hit++; r.craft.flight.state.boost = Math.min(1, s.boost + 0.3); const k = 1 + 6 / s.speed; r.craft.flight.state.vx *= k; r.craft.flight.state.vz *= k; praise(r.stunts.event("ring")); audio?.play("ring", { gain: 0.55, rate: 0.9 + (r.next % 6) * 0.06 }); fx.sparks(ring.x, ring.y, ring.z, { count: 20, speed: 12, color: [9, 6.5, 2.4], size: 0.06, life: 0.9 }); }
          else { r.missed++; r.t += 3; hud.popup("Missed, 3 seconds"); audio?.play("deny", { gain: 0.35 }); }
          if (r.next >= rings.length) { hud.banner("Course complete", "Land on the runway for a bonus, or take the bow in the air.", 4200); r.home = 26; audio?.play("fanfare", { gain: 0.7 }); }
        }
      } else if ((r.home -= dt) <= 0) end();
      // Pace plane: a little faster when you are close, waits when you fall behind.
      let mine = 0, best = 1e9; const step = r.lane.length / 160; for (let i = Math.max(0, Math.floor((r.mine || 0) / step) - 4), k = 0; k < 16; k++, i++) { const q = r.lane.sample(i * step, r.at), d = Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z); if (d < best) { best = d; mine = i * step; } } r.mine = mine;
      const gap = r.paceS - mine; r.paceS += r.spec.pace * (gap > 210 ? 0.55 : gap < 60 ? 1.22 : 1) * dt;
      const q = r.lane.sample(r.paceS % r.lane.length, r.at); r.wake.x = q.x; r.wake.y = q.y; r.wake.z = q.z; r.wake.dx = q.dx; r.wake.dy = q.dy; r.wake.dz = q.dz;
      const yaw = Math.atan2(q.dx, q.dz), turn = Math.atan2(Math.sin(yaw - (r.py0 ?? yaw)), Math.cos(yaw - (r.py0 ?? yaw))) / Math.max(dt, 1e-3); r.py0 = yaw; r.roll = (r.roll || 0) + (Math.max(-1.1, Math.min(1.1, -turn * 1.4)) - (r.roll || 0)) * (1 - Math.exp(-2.5 * dt));
      r.pacer.root.position.set(q.x, q.y, q.z); r.pacer.root.rotation.set(-Math.asin(q.dy), yaw, r.roll, "YXZ"); r.pacer.set({ throttle: 0.8, speed: r.spec.pace, roll: r.roll, gear: 0, dt }); r.sound?.set({ x: q.x, y: q.y, z: q.z, rpm: 0.75, speed: r.spec.pace, gain: 0.9, dt }); r.trail.push(q.x, q.y, q.z, 0.7);
      if (s.slip > 0.5) for (let i = 0; i < 2; i++) { const k = (Math.random() - 0.5) * 14, u = (Math.random() - 0.3) * 9; fx.streak(s.x + s.rx * k + s.ux * u + s.fx * 9, s.y + s.ry * k + s.uy * u + s.fy * 9, s.z + s.rz * k + s.uz * u + s.fz * 9, s.fx, s.fy, s.fz, 7, 0.03, 0.9, 0.95, 1); }
    } else if (!r.live) { r.pacer.root.position.set(RUNWAY.x + 7, RUNWAY.y + r.pacer.ground || RUNWAY.y + 1.3, RUNWAY.z - 96); r.pacer.root.rotation.set(0, 0, 0); r.pacer.set({ throttle: 0.4, speed: 0, gear: 1, dt }); }
    r.px = s.x; r.py = s.y; r.pz = s.z;
    rings.forEach((k, i) => { const w = i === r.next ? 1 : 0; if (k.look !== w + k.done * 10) { k.look = w + k.done * 10; r.mesh.setColorAt(i, k.done > 0 ? colour.setRGB(0.4, 0.85, 0.35) : k.done < 0 ? colour.setRGB(0.3, 0.3, 0.3) : w ? colour.setRGB(2.6, 2.1, 1.1) : colour.setRGB(1, 1, 1)); r.mesh.instanceColor.needsUpdate = true; } });
    const ring = rings[r.next], n = r.craft.nose(hud.el.clientWidth, hud.el.clientHeight, nose);
    hud.crosshair({ kind: n ? "plane" : "none", x: nose.x, y: nose.y, heat: 0 }); hud.marker("ring", ring || (r.over ? null : { x: RUNWAY.x, y: RUNWAY.y + 4, z: RUNWAY.z }), ring ? "" : "Land", "goal");
    hud.vitals({ hp: s.hp, extra: s.boost, extraLabel: "Boost" }); hud.stats([["Speed", Math.round(s.speed * 3.6)], ["Alt", Math.max(0, Math.round(s.agl))], ["G", s.g.toFixed(1)]]); hud.score(r.score);
    const clock = `${Math.floor(r.t / 60)}:${(r.t % 60).toFixed(1).padStart(4, "0")}`; if (!r.over) hud.objective(!r.live ? "Take off to the south" : ring ? `Ring ${r.next + 1} of ${rings.length}` : "Bring her home", r.live ? (s.stall > 0.4 ? "Stall. Nose down, add power" : clock) : "");
    let c = 0; const B = hud.blips; for (let i = r.next; i < Math.min(rings.length, r.next + 5); i++) { B[c * 4] = rings[i].x; B[c * 4 + 1] = rings[i].z; B[c * 4 + 2] = 4; B[c * 4 + 3] = 0; c++; } B[c * 4] = r.wake.x; B[c * 4 + 1] = r.wake.z; B[c * 4 + 2] = 3; c++; r.dial ||= {}; r.dial.x = s.x; r.dial.z = s.z; r.dial.yaw = s.yaw; hud.radar(r.dial, r.spec.craft === "jet" ? 900 : 480, c);
    if (r.over && (r.over += dt) > 3.4 && !r.shown) { r.shown = true; results(); }
    if (input.pressed("Escape") && !r.over) hud.results({ title: "Paused", sub: `Skylark Trials, ${r.spec.name}`, rows: [["Score", r.score.toLocaleString("en-GB")]], actions: [{ label: "Resume", primary: true }, { label: "Restart course", run: () => start({ course: r.course, onDone: r.onDone }) }, { label: "Leave", run: stop }] });
  }
  function end() {
    if (run.over) return; const r = run, par = r.lane.length / r.spec.pace; r.over = 0.01; const bonus = Math.max(0, Math.round((par * 1.35 - r.t) * 40)); r.score += bonus; r.bonus = bonus;
    const [b, s, g] = r.spec.medals; r.medal = r.score >= g ? "gold" : r.score >= s ? "silver" : r.score >= b ? "bronze" : ""; audio?.music("triumph"); audio?.play("fanfare", { gain: 1 }); hud.banner(r.medal === "gold" ? "Magnificent flying" : r.medal ? "Lovely flying" : "Down in one piece", "", 3000);
  }
  function results() {
    const r = run, next = r.onDone?.({ id: "flight-school", won: true, medal: r.medal, score: r.score, time: r.t, course: r.spec.id }) || {}, more = COURSES[r.course + 1];
    hud.results({ title: r.spec.name, sub: "Skylark Trials", medal: r.medal, best: next.note || "", rows: [["Score", r.score.toLocaleString("en-GB")], ["Rings", `${r.hit} of ${r.lane.rings.length}`], ["Time bonus", r.bonus], ["Tricks", r.stunts.state.count], ["Best trick", r.stunts.state.best]],
      actions: [...(next.label ? [{ label: next.label, primary: true, run: () => { stop(); next.run(); } }] : []), ...(more ? [{ label: `Fly ${more.name}`, primary: !next.label, run: () => start({ course: r.course + 1, onDone: r.onDone }) }] : []), { label: "Fly it again", primary: !next.label && !more, run: () => start({ course: r.course, onDone: r.onDone }) }, { label: "Back to town", run: stop }] });
  }
  function stop() {
    if (!run) return; const r = run; run = null; api.active = false; r.craft.dispose(); r.pacer.dispose(); r.sound?.stop(); r.trail.end(); r.group.removeFromParent(); r.group.traverse(o => { o.geometry?.dispose(); if (o.isInstancedMesh) { o.material.map?.dispose(); o.material.dispose(); } });
    hud.reset(); hud.show(false); input.end(); audio?.music("off"); camera.up.set(0, 1, 0); camera.fov = 60; camera.updateProjectionMatrix();
    const p = ctx.player; if (p) { p.x = RUNWAY.x - 18; p.z = RUNWAY.z + 14; p.y = heightAt(p.x, p.z); p.setVisible?.(true); } ctx.setMode?.("foot"); api.onStop?.();
  }
  const api = { id: "flight-school", title: "Skylark Trials", place: "Runway, coast and mountains", text: "Rings through sea stacks and the mountain pass. Style counts double when the ground is close.", active: false, start, stop, update, get run() { return run; }, state: () => run ? { t: run.t, next: run.next, score: run.score, live: run.live, speed: run.craft.state.speed, y: run.craft.state.y } : { active: false } };
  return api;
}
