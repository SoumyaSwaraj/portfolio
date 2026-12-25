// Runs one battle from first radio call to results. Sky, beach and town
// operations are data for this file: the same player can fight on foot, man a gun
// or fly, and swap in the middle without the battle pausing.
import { SEA_Y, clamp, heightAt, surfaceAt, RUNWAY } from "../engine/world-map.js";
import { createStunts, CRAFT, TERRAIN } from "../engine/flight.js";
import { createAircraft } from "../engine/aircraft.js";
import { createBattle, createWaves, SCOUT, BOMBER, WALKER, LANDER, CARRIER, EMITTER, SHOT, BY, shotSpec, KINDS } from "./battle-sim.js";
import { createAllies, TEAMS } from "./allies.js";
import { createBattleView } from "./battle-view.js";
import { createPlayerCraft, bindFlight } from "./player-craft.js";

const TAU = Math.PI * 2, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
export const LOADOUT = {
  jet: { cannon: 0.055, damage: 11, missiles: 8, bombs: 6, flares: 4, missileTime: 5, bombTime: 7 },
  biplane: { cannon: 0.075, damage: 10, missiles: 4, bombs: 6, flares: 3, missileTime: 7, bombTime: 6 },
};
const NAMES = ["Scout down", "Diver down", "Bomber down", "Walker down", "Landing craft sunk", "Carrier down", "Emitter down"];
const pref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

export function createOperation(ctx, def) {
  const { scene, camera, quality, hud, input, fx, audio } = ctx, reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let op = null, serial = 0;
  const ray = { x: 0, y: 0, z: 0 }, lead = { x: 0, y: 0, z: 0 }, impact = { x: 0, y: 0, z: 0 }, nose = { x: 0, y: 0 };

  function start({ difficulty = 1, onDone = null, campaign = false } = {}) {
    if (op) stop();
    const world = { ...TERRAIN, ...(ctx.world || {}) }, battle = createBattle({ world, seed: ++serial * 7919 + 13, difficulty, center: def.center || { x: 0, z: 120 }, pace: def.craft === "jet" ? 1.5 : 1 });
    const field = def.setup(battle, difficulty), allies = createAllies(battle, { height: world.heightAt, ...field.allies, posts: field.posts || [] });
    op = {
      battle, field, allies, world, waves: createWaves(battle, def.waves(difficulty), { first: def.firstWave ?? 6, rest: def.rest ?? 9 }), t: 0, over: "", overT: 0, lives: 0, onDone, campaign, difficulty,
      view: createBattleView({ scene, camera, quality, fx, audio, people: ctx.people, battle, allies, posts: field.posts || [], obstacles: field.obstacles || [], guns: field.guns || [], works: field.works || [], height: world.heightAt, onEvent }),
      mode: "", stunts: createStunts(), film: null, slow: 1, music: "", radioT: 0, stats: { missiles: 0 }, gun: null, respawnT: 0, damageHint: 0, crossHeat: 0,
      foot: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, grounded: true, ads: 0, recoil: 0, spread: 0, cool: 0, mag: 30, ammo: 150, reload: 0, rockets: 4, grenades: 5, rocketCool: 0, nadeCool: 0, strike: 1, stride: 0, fireT: 0, px: 0, py: 0, pz: 0, dist: 3 },
      craft: null,
    };
    if (def.hour !== undefined && ctx.sky?.setHour) { op.hour = ctx.env?.hour; ctx.sky.setHour(def.hour); }
    ctx.setMode?.("operation", def.id); ctx.player?.setVisible?.(false);
    hud.show(true); hud.reset(); hud.score(0);
    fx.prewarm?.(ctx.renderer, camera);
    audio?.prepare?.(["boom", "cannon", "rifle", "bolt", "missile", "whistle", "splash", "clang", "crunch", "thud", "power", "zap", "dash", "lance", "warn", "lock", "locked", "bell", "fanfare", "award", "shutter"]);
    enter(def.start || "foot", true);
    hud.banner(def.title, def.intro, 5200);
    for (const [i, line] of (def.radio || []).entries()) { const run = op; setTimeout(() => op === run && !hud.panelOpen && hud.message(...line, 4600), 900 + i * 3800); }
    api.active = true; mood("tense");
    return api;
  }

  // ---- switching between foot, gun and cockpit --------------------------------
  function bindFoot() {
    input.begin("foot", { lock: true });
    input.button("fire", "Fire", "fire", { mouse: 0, keys: ["KeyJ"], pad: 7, aim: true });
    input.button("aim", "Aim", "a", { mouse: 2, keys: ["KeyV"], pad: 6 });
    input.button("rocket", "Launcher", "b", { keys: ["Digit3", "KeyF"], pad: 5, icon: "launcher" });
    input.button("grenade", "Grenade", "c", { keys: ["KeyG"], pad: 4 });
    input.button("jump", "Jump", "d", { keys: ["Space"], pad: 0 });
    input.button("sprint", "Sprint", "e", { keys: ["ShiftLeft", "ShiftRight"], pad: 10, icon: "boost" });
    input.button("reload", "Reload", "f", { keys: ["KeyR"], pad: 2 });
    input.button("strike", "Air strike", "top2", { keys: ["KeyT"], pad: 13 });
    input.button("use", "Use", "", { keys: ["KeyE"], pad: 1 });
    if (def.swap) input.button("swap", "Fly", "top1", { keys: ["KeyP"], pad: 3, icon: "plane" });
  }
  function enter(mode, first = false) {
    const { battle, foot, world } = op, p = battle.player, f = op.field;
    if (mode === "air") {
      if (!op.craft) {
        const kind = def.craft || "biplane", l = LOADOUT[kind];
        op.craft = Object.assign(createPlayerCraft(ctx, kind), { load: l, cool: 0, heat: 0, hot: false, missiles: l.missiles, bombs: l.bombs, flares: l.flares, missileT: 0, bombT: 0, locks: [], lockGen: [], lockT: [], side: 0, warnT: 0, bombCool: 0 });
      }
      const c = op.craft; c.show(true);
      if (first && f.air?.grounded) c.place({ x: RUNWAY.x, z: RUNWAY.z - 110, yaw: 0, grounded: true }, world);
      else if (first || !f.scramble) { const a = f.air || { x: 0, z: 0, y: 90, yaw: 0 }; c.place({ x: a.x, y: a.y, z: a.z, yaw: a.yaw, speed: CRAFT[c.kind].cruise }, world); }
      else { const a = f.scramble; c.place({ x: a.x, y: a.y, z: a.z, yaw: a.yaw, speed: CRAFT[c.kind].cruise * 1.1 }, world); }
      if (op.body) op.body.root.visible = false;
      p.mode = "air"; p.r = c.kind === "jet" ? 3.6 : 3.1; p.armor = 0.75; bindFlight(input, { swap: def.swap }); hud.crosshair({ kind: "plane" });
    } else {
      if (op.craft) { op.craft.show(false); hud.lockCount = 0; hud.pip(null); hud.marker("impact", null); }
      const s = f.foot; if (first || mode === "foot" && op.mode === "air") { foot.x = s.x; foot.z = s.z; foot.y = world.heightAt(s.x, s.z); foot.yaw = s.yaw; foot.pitch = 0; foot.vx = foot.vy = foot.vz = 0; }
      if (!op.body) { let b = null; try { b = ctx.people?.createPerson({ look: "hero", height: 1.8, armed: true }); } catch { /* stand-in below */ } op.body = b || op.view.mannequin(0x34404a); op.view.group.add(op.body.root); }
      op.body.root.visible = true; camera.up.set(0, 1, 0); p.mode = "foot"; p.r = 0.75; p.armor = 1; p.vx = p.vy = p.vz = 0; bindFoot(); hud.crosshair({ kind: "gun", x: 0, y: 0 });
    }
    op.mode = mode; op.gun = null;
    if (!first) { hud.message("Control", mode === "air" ? "You have the aircraft. The beach is still under fire." : "Boots on the ground. Give them a hand.", 2600); audio?.play("confirm"); }
  }

  // ---- flight -----------------------------------------------------------------
  function stepAir(dt) {
    const { battle, craft: c, world } = op, { flight, state: s } = c, p = battle.player;
    c.update(dt, { world, wear: 1 - p.hp / p.max, shake: op.view.takeShake(), follow: !op.film });
    for (const e of flight.events) airEvent(e);
    flight.events.length = 0;
    const award = op.stunts.update(dt, s, world); if (award) praise(award);
    p.x = s.x; p.y = s.y; p.z = s.z; p.vx = s.vx; p.vy = s.vy; p.vz = s.vz; p.fx = s.fx; p.fy = s.fy; p.fz = s.fz;
    if (p.alive) arms(dt); else { if (s.alive) flight.damage(2); }

    supply(dt);
    // The battle has edges: a warning first, then Control turns the aircraft round.
    const c0 = def.center || { x: 0, z: 0 }, far = Math.hypot(s.x - c0.x, s.z - c0.z); op.hint = far > 1300 ? "You are leaving the battle. Turn back" : "";
    if (far > 1900 && s.alive) { c.place({ x: c0.x + (s.x - c0.x) * 0.55, y: Math.max(s.y, 90), z: c0.z + (s.z - c0.z) * 0.55, yaw: Math.atan2(c0.x - s.x, c0.z - s.z), speed: s.speed }, world); hud.message("Control", "Turning you round. The fight is this way.", 3000); }
  }
  function airEvent(e) {
    const p = op.battle.player, c = op.craft;
    if (e.type === "graze") { op.battle.hurtPlayer(e.value * 70, e.x, e.z); fx.sparks(e.x, e.y - 1, e.z, { count: 16, speed: 14 }); audio?.play("crunch", { gain: 0.8 }); c.chase.shake(0.6); }
    else if (e.type === "destroyed" || e.type === "ditch") { if (p.alive) { p.hp = 0; p.alive = false; op.battle.emit("down", e.x, e.y, e.z); } if (e.type === "ditch") { fx.splash(e.x, SEA_Y, e.z, 9); audio?.play("splash", { gain: 1.2 }); } else { fx.explosion(e.x, e.y, e.z, { size: 9 }); audio?.play("boom", { gain: 1 }); } }
    else if (e.type === "skip") { fx.splash(e.x, SEA_Y, e.z, 3.4); audio?.play("splash", { gain: 0.6 }); praise(op.stunts.event("skip")); c.chase.shake(0.25); }
    else if (e.type === "touchdown") { audio?.play("thud", { gain: 0.7 }); const a = op.stunts.event("touchdown", e.value); if (a) praise(a); }
    else if (e.type === "takeoff") hud.popup("Airborne");
  }
  function praise(a) { const n = Math.round(a.points * 0.3); op.battle.score += n; hud.popup(a.name, n, a.combo); audio?.play("award", { gain: 0.35, rate: 0.9 + a.combo * 0.08 }); }

  function arms(dt) {
    const { battle, craft: c } = op, s = c.flight.state, E = battle.E, l = c.load, assist = input.device === "touch" ? 0.09 : input.device === "pad" ? 0.075 : 0.055;
    // Lock-on: the seeker works through targets near the nose, nearest to centre first.
    const best = s.grounded ? -1 : battle.nearestAhead(s.x, s.y, s.z, s.fx, s.fy, s.fz, 760, 0.9), room = Math.min(4, Math.max(1, c.missiles));
    for (let i = c.locks.length - 1; i >= 0; i--) {
      const t = c.locks[i], dx = E.x[t] - s.x, dy = E.y[t] - s.y, dz = E.z[t] - s.z, d = Math.hypot(dx, dy, dz) || 1;
      if (E.life[t] !== 1 || E.gen[t] !== c.lockGen[i] || d > 860 || (dx * s.fx + dy * s.fy + dz * s.fz) / d < 0.82 || (E.kind[t] === CARRIER && battle.shielded(t))) { c.locks.splice(i, 1); c.lockGen.splice(i, 1); c.lockT.splice(i, 1); continue; }
      const was = c.lockT[i]; c.lockT[i] = Math.min(1, was + dt / 0.75); if (was < 1 && c.lockT[i] >= 1) audio?.play("locked", { gain: 0.3 });
    }
    if (best >= 0 && c.missiles > 0 && !c.locks.includes(best) && c.locks.length < room && (c.locks.length === 0 || c.lockT[c.locks.length - 1] >= 1)) { c.locks.push(best); c.lockGen.push(E.gen[best]); c.lockT.push(0); audio?.play("lock", { gain: 0.22 }); }
    hud.lockCount = Math.min(12, c.locks.length); c.locks.forEach((t, i) => { const o = i * 5, L = hud.locks; L[o] = E.x[t]; L[o + 1] = E.y[t]; L[o + 2] = E.z[t]; L[o + 3] = c.lockT[i]; L[o + 4] = Math.hypot(E.x[t] - s.x, E.y[t] - s.y, E.z[t] - s.z); });

    // Cannon with a lead pip; rounds bend to the pip when the nose is close enough.
    const near = battle.nearestAhead(s.x, s.y, s.z, s.fx, s.fy, s.fz, 520, 0.93); let dx = s.fx, dy = s.fy, dz = s.fz, on = 0;
    if (near >= 0) { battle.lead(near, s.x, s.y, s.z, s.vx, s.vy, s.vz, shotSpec(SHOT.cannon).speed, lead); const lx = lead.x - s.x, ly = lead.y - s.y, lz = lead.z - s.z, d = Math.hypot(lx, ly, lz) || 1, off = Math.acos(clamp((lx * dx + ly * dy + lz * dz) / d, -1, 1)); if (off < assist + 8 / d) { dx = lx / d; dy = ly / d; dz = lz / d; on = 1; } hud.pip(lead, on); } else hud.pip(null);
    c.cool -= dt; c.heat = Math.max(0, c.heat - dt * (c.hot ? 0.42 : 0.3)); if (c.hot && c.heat < 0.2) c.hot = false;
    if (input.down("fire") && !c.hot && !s.grounded) {
      while (c.cool <= 0) {
        c.cool += l.cannon; c.side ^= 1; const m = c.model.muzzles[c.side % c.model.muzzles.length].matrixWorld.elements, j = 0.004, r = battle.rand;
        battle.fire(SHOT.cannon, BY.player, m[12], m[13], m[14], dx + (r() - 0.5) * j, dy + (r() - 0.5) * j, dz + (r() - 0.5) * j, s.vx, s.vy, s.vz, -1, l.damage); c.heat += l.cannon * 0.42; c.chase.shake(0.012);
      }
      if (c.heat >= 1) { c.hot = true; audio?.play("deny", { gain: 0.4 }); }
    } else c.cool = Math.max(c.cool, 0);
    if (input.hit("missile")) {
      let k = c.lockT.findIndex(v => v >= 1);
      if (c.missiles > 0) {
        const t = k >= 0 ? c.locks[k] : -1, h = c.model.hardpoints[c.missiles % c.model.hardpoints.length].matrixWorld.elements;
        battle.fire(SHOT.missile, BY.player, h[12], h[13], h[14], s.fx, s.fy, s.fz, s.vx, s.vy - 3, s.vz, t); c.missiles--; op.stats.missiles++; if (k >= 0) { c.locks.push(...c.locks.splice(k, 1)); c.lockGen.push(...c.lockGen.splice(k, 1)); c.lockT.splice(k, 1); c.lockT.push(0.35); } input.rumble(0.5, 90);
      } else audio?.play("deny", { gain: 0.4 });
    }
    c.bombCool -= dt;
    if (input.down("bomb") && c.bombCool <= 0 && c.bombs > 0 && !s.grounded) { battle.fire(SHOT.bomb, BY.player, s.x - s.ux * 2, s.y - s.uy * 2, s.z - s.uz * 2, 0, 0, 0, s.vx, s.vy, s.vz); c.bombs--; c.bombCool = 0.28; }
    if (input.hit("flare") && c.flares > 0) { c.flares--; for (let i = -2; i <= 2; i++) battle.fire(SHOT.flare, BY.player, s.x, s.y - 1, s.z, s.rx * i * 0.5, s.ry * i * 0.5 - 0.6, s.rz * i * 0.5, s.vx * 0.55, s.vy * 0.55, s.vz * 0.55); }
    if (c.missiles < l.missiles && (c.missileT += dt) > l.missileTime) { c.missileT = 0; c.missiles++; }
    if (c.bombs < l.bombs && (c.bombT += dt) > l.bombTime) { c.bombT = 0; c.bombs++; }
    // Bombsight: shown when low or nose-down over ground targets.
    const sight = c.bombs > 0 && s.agl < 260 && !s.grounded && battle.nearest(s.x + s.vx * 3, s.z + s.vz * 3, 300, k => k === WALKER || k === LANDER) >= 0 && battle.impact(s.x, s.y - 2, s.z, s.vx, s.vy, s.vz, impact);
    hud.marker("impact", sight ? impact : null, "", "danger");
    // Incoming seeker warning, faster as it closes.
    let close = 1e9; const P = battle.P; for (let i = 0; i < P.max; i++) if (P.on[i] && P.kind[i] === SHOT.seeker) close = Math.min(close, Math.hypot(P.x[i] - s.x, P.y[i] - s.y, P.z[i] - s.z));
    c.warnT -= dt; if (close < 420 && c.warnT <= 0) { c.warnT = clamp(close / 420, 0.16, 0.8); audio?.play("warn", { gain: 0.35 }); } hud.marker("seeker", null); op.missileWarn = close < 420;
    input.badge("missile", c.missiles, c.missiles ? 1 : c.missileT / l.missileTime); input.badge("bomb", c.bombs, c.bombs ? 1 : c.bombT / l.bombTime); input.badge("flare", c.flares); input.badge("fire", null, c.hot ? 1 - c.heat : 1); input.badge("boost", null, s.boost); input.enable("missile", c.missiles > 0);
  }
  /** Rearm by rolling out on a strip or flying through the supply marker. */
  function supply(dt) {
    const { craft: c, battle, field } = op, s = c.flight.state, l = c.load, ring = field.supply; if (!ring) return;
    const low = c.missiles + c.bombs < 4 || c.flares === 0 || battle.player.hp < 60, d = Math.hypot(s.x - ring.x, s.y - ring.y, s.z - ring.z), parked = s.grounded && s.speed < 14;
    op.supplyT = Math.max(0, (op.supplyT || 0) - dt); const ready = op.supplyT <= 0;
    hud.marker("supply", low && ready ? ring : null, "Rearm", "supply");
    if (ready) { const a = op.t * 1.4; for (let i = 0; i < 6; i++) { const k = a + i / 6 * TAU; fx.glow(ring.x + Math.cos(k) * 16, ring.y + Math.sin(k) * 16, ring.z, 2.4, 1.2, 2.2, 0.8); } }
    if ((ready && d < 21) || parked && ready) { c.missiles = l.missiles; c.bombs = l.bombs; c.flares = l.flares; c.heat = 0; battle.player.hp = battle.player.max; c.flight.repair(1); op.supplyT = 24; hud.popup("Rearmed and repaired"); audio?.play("confirm", { gain: 0.7 }); }
  }

  // ---- on foot ------------------------------------------------------------------
  function aimRay(yaw, pitch) {
    const cp = Math.cos(pitch), dx = Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = Math.cos(yaw) * cp, cam = camera.position, { battle } = op, skip = op.foot.dist + 0.4; let t = skip, x = 0, y = 0, z = 0, px = cam.x + dx * skip, py = cam.y + dy * skip, pz = cam.z + dz * skip;
    for (let i = 0; i < 34; i++) { t += 4 + t * 0.06; x = cam.x + dx * t; y = cam.y + dy * t; z = cam.z + dz * t; const e = battle.sweep(px, py, pz, x, y, z, 0.2); if (e >= 0) { const E = battle.E, d = Math.hypot(E.x[e] - cam.x, E.y[e] - cam.y, E.z[e] - cam.z); ray.x = cam.x + dx * d; ray.y = cam.y + dy * d; ray.z = cam.z + dz * d; return e; } if (y < battle.ground(x, z) || battle.wallAt(x, y, z)) break; px = x; py = y; pz = z; if (t > 420) break; }
    ray.x = x; ray.y = y; ray.z = z; return -1;
  }
  function stepFoot(dt) {
    const { battle, foot: f, world } = op, p = battle.player, axes = input.axes(), ptr = input.pointer, E = battle.E, alive = p.alive, gun = op.gun;
    f.ads = damp(f.ads, input.down("aim") && alive ? 1 : 0, 12, dt);
    const touch = input.device === "touch", sens = (touch ? 0.0042 : input.device === "pad" ? 0.0026 : 0.0022) * (1 - 0.45 * f.ads);
    const on = aimRay(f.yaw, f.pitch), drag = on >= 0 && input.device !== "keys" ? 0.55 : 1;
    f.yaw -= ptr.dx * sens * drag; f.pitch = clamp(f.pitch - ptr.dy * sens * drag * (pref("swaraj-invert-look", "") === "on" ? -1 : 1), -1.1, 1.25);
    if (input.device !== "keys" && alive && (input.down("fire") || f.ads > 0.4)) { // thumbs get a gentle pull to the target
      const t = battle.nearestAhead(camera.position.x, camera.position.y, camera.position.z, Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch), 150, 0.985);
      if (t >= 0) { const dx = E.x[t] - camera.position.x, dy = E.y[t] - camera.position.y, dz = E.z[t] - camera.position.z, k = 1 - Math.exp(-3.4 * dt); f.yaw += wrap(Math.atan2(dx, dz) - f.yaw) * k; f.pitch += (Math.atan2(dy, Math.hypot(dx, dz)) - f.pitch) * k; }
    }
    // Movement: quick to start, a little slide to stop, slower while aiming or wading.
    const sprint = input.down("sprint") && axes.iz < -0.3 && !input.down("fire"), wade = f.y < SEA_Y + 0.1, top = !alive || gun ? 0 : (sprint ? 7.4 : 4.9) * (1 - 0.5 * f.ads) * (wade ? 0.55 : 1), sn = Math.sin(f.yaw), cs = Math.cos(f.yaw);
    const wx = (-sn * axes.iz - cs * axes.ix) * top, wz = (-cs * axes.iz + sn * axes.ix) * top, k = 1 - Math.exp(-(f.grounded ? 11 : 2.5) * dt);
    f.vx += (wx - f.vx) * k; f.vz += (wz - f.vz) * k; f.vy -= 16 * dt;
    let nx = f.x + f.vx * dt, nz = f.z + f.vz * dt; if (battle.wallAt(nx, f.y + 1, nz)) { if (!battle.wallAt(nx, f.y + 1, f.z)) nz = f.z; else if (!battle.wallAt(f.x, f.y + 1, nz)) nx = f.x; else { nx = f.x; nz = f.z; } }
    const fixed = world.resolveCircle?.(nx, nz, 0.4, f.y + 0.9); if (fixed) { nx = fixed.x; nz = fixed.z; }
    const h = world.heightAt(nx, nz); if (h - f.y > 1.1 && f.grounded || h < SEA_Y - 1.3) { nx = f.x; nz = f.z; f.vx *= 0.2; f.vz *= 0.2; }
    f.x = nx; f.z = nz; f.y += f.vy * dt; const floor = Math.max(world.heightAt(nx, nz), SEA_Y - 1.3); if (f.y <= floor + (f.grounded ? 0.35 : 0)) { if (!f.grounded && f.vy < -7) audio?.play("thud", { gain: 0.3 }); f.y = floor; f.vy = 0; f.grounded = true; } else f.grounded = false;
    if (input.hit("jump") && f.grounded && alive && !gun) { f.vy = 5.6; f.grounded = false; f.y += 0.36; }
    const pace = Math.hypot(f.vx, f.vz); if (f.grounded && pace > 0.8) { f.stride += pace * dt; if (f.stride > (sprint ? 1.7 : 1.15)) { f.stride = 0; const m = surfaceAt(f.x, f.z); audio?.step(wade ? "water" : m, pace); if (m === "sand" && !wade && pace > 3) fx.dust(f.x, f.y + 0.05, f.z, { size: 0.25, alpha: 0.22, life: 0.7 }); } }
    p.x = f.x; p.y = f.y + 1.1; p.z = f.z; p.vx = f.vx; p.vy = f.vy; p.vz = f.vz; p.fx = Math.sin(f.yaw) * Math.cos(f.pitch); p.fy = Math.sin(f.pitch); p.fz = Math.cos(f.yaw) * Math.cos(f.pitch);

    // Camera over the right shoulder, pulled in by walls and ground.
    const cp = Math.cos(f.pitch), fx3 = sn * cp, fy3 = Math.sin(f.pitch), fz3 = cs * cp, side = (0.62 - 0.14 * f.ads) * (camera.aspect < 0.9 ? 0.75 : 1), up = gun ? 1.75 : alive ? 1.62 : 0.9, back = gun ? 2.1 : 3.1 - 1.55 * f.ads;
    const ox = f.x - cs * side, oy = f.y + up, oz = f.z + sn * side; let d = 0.3; for (; d < back; d += 0.2) { const x = ox - fx3 * d, y = oy - fy3 * d, z = oz - fz3 * d; if (battle.wallAt(x, y, z) || y < battle.ground(x, z) + 0.22) break; }
    f.dist = Math.min(damp(f.dist, back, 6, dt), d); const shake = op.view.takeShake(); op.trauma = Math.max(0, Math.max(op.trauma || 0, shake) - dt * 1.6); if (shake > 0.25) input.rumble(shake, 110);
    const j = reduced ? 0 : op.trauma ** 2 * 0.22, T = op.t * 38; f.recoil = damp(f.recoil, 0, 9, dt);
    if (!op.film) {
      camera.position.set(ox - fx3 * f.dist + Math.sin(T) * j, Math.max(oy - fy3 * f.dist + Math.sin(T * 1.3 + 2) * j, world.heightAt(ox - fx3 * f.dist, oz - fz3 * f.dist) + 0.2), oz - fz3 * f.dist + Math.cos(T * 0.9) * j); camera.up.set(0, 1, 0);
      const e = f.pitch + f.recoil; camera.lookAt(camera.position.x + sn * Math.cos(e), camera.position.y + Math.sin(e), camera.position.z + cs * Math.cos(e));
      const fov = (camera.aspect < 0.9 ? 70 : 58) - 17 * f.ads + (sprint && !reduced ? 5 : 0); if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = damp(camera.fov, fov, 12, dt); camera.updateProjectionMatrix(); } camera.updateMatrixWorld();
    }
    if (alive) shootFoot(dt, on, sprint); mountedGun();
    const b = op.body, aiming = f.fireT > 0 || f.ads > 0.3 || gun, face = aiming || pace < 0.3 ? f.yaw : Math.atan2(f.vx, f.vz); f.face = (f.face ?? f.yaw) + wrap(face - (f.face ?? f.yaw)) * (1 - Math.exp(-12 * dt));
    Object.assign(op.pose ||= {}, { x: f.x, y: f.y, z: f.z, yaw: f.face, vx: f.vx, vz: f.vz, vy: f.vy, grounded: f.grounded, action: !alive ? "fall" : f.throwT > 0 ? "throw" : f.fireT > 0.12 ? "fire" : aiming ? "aim" : "idle", aimYaw: wrap(f.yaw - f.face), aimPitch: f.pitch, speed: pace }); b.pose(op.pose, dt); if (!b.armed && alive && f.throwT <= 0 && aiming) op.view.hold(f.x, f.y, f.z, f.yaw, f.pitch, 1.15);
    f.throwT = Math.max(0, (f.throwT || 0) - dt);
  }
  function shootFoot(dt, on, sprint) {
    const { battle, foot: f, gun } = op, r = battle.rand; f.cool -= dt; f.fireT = Math.max(0, f.fireT - dt); f.rocketCool -= dt; f.nadeCool -= dt; f.spread = damp(f.spread, f.ads > 0.5 ? 0.06 : 0.22 + Math.hypot(f.vx, f.vz) * 0.03, 8, dt); f.strike = Math.min(1, f.strike + dt / 42);
    const mx = f.x - Math.cos(f.yaw) * 0.16 + Math.sin(f.yaw) * 0.85, my = f.y + 1.42 + f.pitch * 0.5, mz = f.z + Math.sin(f.yaw) * 0.16 + Math.cos(f.yaw) * 0.85;
    let dx = ray.x - mx, dy = ray.y - my, dz = ray.z - mz; const l = 1 / (Math.hypot(dx, dy, dz) || 1); dx *= l; dy *= l; dz *= l;
    if (f.reload > 0) { f.reload -= dt; if (f.reload <= 0) { const n = Math.min(30 - f.mag, f.ammo); f.mag += n; f.ammo -= n; audio?.play("shutter", { gain: 0.5 }); } }
    const want = input.down("fire") && !sprint;
    if (gun) {
      gun.heat = Math.max(0, (gun.heat || 0) - dt * 0.32); if (gun.hot && gun.heat < 0.25) gun.hot = false;
      if (want && !gun.hot && f.cool <= 0) { f.cool = 0.07; gun.heat += 0.028; if (gun.heat >= 1) gun.hot = true; battle.fire(SHOT.cannon, BY.player, mx, my, mz, dx + (r() - 0.5) * 0.012, dy + (r() - 0.5) * 0.012, dz + (r() - 0.5) * 0.012, 0, 0, 0, -1, 17); f.recoil += 0.003; f.fireT = 0.2; op.trauma = Math.max(op.trauma || 0, 0.24); }
    } else if (want && f.reload <= 0 && f.cool <= 0) {
      if (f.mag > 0) { f.cool = 0.1; f.mag--; const s = f.spread * 0.07; battle.fire(SHOT.rifle, BY.player, mx, my, mz, dx + (r() - 0.5) * s, dy + (r() - 0.5) * s, dz + (r() - 0.5) * s, 0, 0, 0, -1, 14); f.recoil += 0.0045; f.pitch += 0.0016; f.yaw += (r() - 0.5) * 0.0022; f.spread = Math.min(1, f.spread + 0.07); f.fireT = 0.28; input.rumble(0.25, 40); }
      else if (input.hit("fire")) audio?.play("tick", { gain: 0.4 });
    }
    if (f.reload <= 0 && f.mag < 30 && f.ammo > 0 && (input.hit("reload") || (f.mag === 0 && f.cool < -0.15))) { f.reload = 1.5; audio?.play("shutter", { gain: 0.6, rate: 0.8 }); }
    if (input.hit("rocket") && f.rockets > 0 && f.rocketCool <= 0) { f.rockets--; f.rocketCool = 0.9; battle.fire(SHOT.rocket, BY.player, mx, my + 0.15, mz, dx, dy, dz); f.recoil += 0.03; f.fireT = 0.4; op.trauma = Math.max(op.trauma || 0, 0.35); }
    if (input.hit("grenade") && f.grenades > 0 && f.nadeCool <= 0) { f.grenades--; f.nadeCool = 0.7; f.throwT = 0.45; const y = Math.sin(f.pitch + 0.32), c = Math.cos(f.pitch + 0.32); battle.fire(SHOT.grenade, BY.player, f.x + Math.sin(f.yaw) * 0.5, f.y + 1.7, f.z + Math.cos(f.yaw) * 0.5, Math.sin(f.yaw) * c, y, Math.cos(f.yaw) * c, f.vx, 0, f.vz); }
    if (input.hit("strike")) { if (f.strike >= 1) { f.strike = 0; strike(ray.x, ray.z); } else audio?.play("deny", { gain: 0.4 }); }
    battle.player.low = f.ammo < 60 || f.rockets < 1;
    input.badge("fire", gun ? null : f.mag, gun ? 1 - gun.heat : f.reload > 0 ? 1 - f.reload / 1.5 : 1); input.badge("rocket", f.rockets); input.badge("grenade", f.grenades); input.badge("strike", null, f.strike); input.enable("rocket", f.rockets > 0); input.enable("grenade", f.grenades > 0);
    hud.crosshair({ spread: f.spread, heat: gun ? gun.heat : 0 });
  }
  /** A pair of jets lays a stick of bombs across the marked spot, square to the player's view. */
  function strike(x, z) {
    const f = op.foot, a = f.yaw + Math.PI / 2, dx = Math.sin(a), dz = Math.cos(a), y = Math.max(op.battle.ground(x, z), SEA_Y);
    hud.message("Skyshield Two", "Marked. Heads down, ordnance in three.", 2800); audio?.play("radio", { gain: 0.6 }); fx.smoke(x, y + 1, z, { size: 1.4, count: 3, life: 4, tint: [0.85, 0.25, 0.16], alpha: 0.7, rise: 2.4 });
    op.raids ||= []; op.raids.push({ t: -2.6, x: x - dx * 330, z: z - dz * 330, y: y + 52, dx, dz, n: 0, tx: x, tz: z, model: null });
  }
  function stepRaids(dt) {
    if (!op.raids) return;
    for (let i = op.raids.length - 1; i >= 0; i--) {
      const r = op.raids[i]; r.t += dt; if (r.t < 0) continue;
      if (!r.model) { r.model = createAircraft("jet", { quality }); scene.add(r.model.root); r.sound = audio?.loop("jet"); r.trails = [fx.trail("contrail"), fx.trail("contrail")]; r.model.root.rotation.set(0, Math.atan2(r.dx, r.dz), 0); }
      const V = 150, s = r.t * V, x = r.x + r.dx * s, z = r.z + r.dz * s, y = r.y + Math.max(0, s - 430) ** 1.4 * 0.02; r.model.root.position.set(x, y, z); r.model.set({ throttle: 1, speed: V, gear: 0, dt }); r.sound?.set({ x, y, z, rpm: 1, boost: 1, speed: V, gain: 1.6, dt });
      r.trails.forEach((t, k) => { const w = k ? 4.2 : -4.2; t.push(x - r.dz * w, y, z + r.dx * w); });
      const fall = Math.sqrt(2 * 50 / 9.81) * V, at = 330 - fall + (r.n - 2.5) * 11; if (r.n < 6 && s > at) { op.battle.fire(SHOT.bomb, BY.player, x, y - 2, z, 0, 0, 0, r.dx * V, 0, r.dz * V); r.n++; }
      if (r.t > 7) { r.sound?.stop(0.6); r.trails.forEach(t => t.end()); r.model.dispose(); op.raids.splice(i, 1); }
    }
  }
  function mountedGun() {
    const { foot: f, field } = op; let near = null;
    if (!op.gun) for (const g of field.guns || []) if (Math.hypot(g.x - f.x, g.z - f.z) < 2.6) near = g;
    if (op.gun) { op.view.mounts[(field.guns || []).indexOf(op.gun)].rotation.y = f.yaw; if (input.hit("use") || input.hit("jump")) { op.gun = null; hud.crosshair({ heat: 0 }); } }
    else if (near && op.battle.player.alive) { op.hint = input.device === "touch" ? "Hold still to man the gun" : "E to man the gun"; op.near = (op.near || 0) + (Math.hypot(f.vx, f.vz) < 0.4 ? 1 : -op.near); if (input.hit("use") || input.device === "touch" && op.near > 45) { op.gun = near; f.x = near.x - Math.sin(near.yaw || 0) * 0.95; f.z = near.z - Math.cos(near.yaw || 0) * 0.95; f.vx = f.vz = 0; op.near = 0; audio?.play("shutter", { gain: 0.6 }); } }
    else { op.hint = ""; op.near = 0; }
  }

  // ---- story, HUD, outcome ----------------------------------------------------------
  function mood(name) { if (op && op.music !== name) { op.music = name; audio?.music(name); } }
  const camYaw = () => { const m = camera.matrixWorld.elements; return Math.atan2(-m[8], -m[10]); };
  function onEvent(e) {
    if (!op) return; const { battle, allies } = op, p = battle.player;
    switch (e.type) {
      case "hitmark": hud.hitmark(false); break;
      case "kill": if (e.b === BY.player) { hud.hitmark(true); hud.popup(NAMES[e.a], [100, 120, 400, 110, 350, 5000, 500][e.a]); audio?.play("tick", { gain: 0.35, rate: 1.4 }); } if (e.a === CARRIER) { op.slowT = 1.6; hud.message("Control", "Carrier is going down! All stations, she's going down!", 5000); } break;
      case "hurt": { const a = Math.atan2(e.x - p.x, e.z - p.z); hud.damage(wrap(camYaw() - a), clamp(e.a / 26, 0.2, 0.8)); audio?.play("thud", { gain: 0.5 }); if (op.craft && op.mode === "air") op.craft.chase.shake(0.3); else op.trauma = Math.max(op.trauma || 0, 0.3); break; }
      case "down": op.lives++; op.respawnT = op.mode === "air" ? 2.6 : 9; mood("tense"); if (op.mode !== "air") hud.banner("You are down", "Hold on, someone is coming.", 3000); break;
      case "revive": hud.message(allies.units[e.a]?.name || "Guard", "Up you get. They're not done and neither are we.", 3200); audio?.play("confirm"); break;
      case "resupply": { const f = op.foot; f.ammo = 150; f.rockets = 4; f.grenades = 5; hud.popup("Ammunition delivered"); hud.message(allies.units[e.a]?.name || "Runner", "Fresh magazines, and two for luck.", 2800); break; }
      case "spot": if (op.t - op.radioT > 18) { op.radioT = op.t; hud.message(allies.units[e.b]?.name || "Spotter", [`Marked: ${allies.phrase(battle.E.kind[e.a])}.`, `Eyes on a ${allies.phrase(battle.E.kind[e.a])}. It's yours.`, `There, ${allies.phrase(battle.E.kind[e.a])}. Hit it now.`][Math.floor(op.t) % 3], 2400); } break;
      case "lost": { const a = battle.assets[e.a]; hud.message("Control", `We've lost ${a.name}.`, 3800); audio?.play("crunch", { x: e.x, y: e.y, z: e.z, gain: 1 }); battle.emit("explode", e.x, e.y + 2, e.z, 11, -2); break; }
      case "hero": { const T = TEAMS[e.a ? "claude" : "cloud"]; if (!e.b) { hud.banner(T.name, T.squads.map(s => s.name).join(", "), 4200); hud.message(T.name, T.call, 4600); audio?.play("fanfare", { gain: 0.9 }); mood("triumph"); op.cue = { t: e.a ? 1.9 : 2.7, kind: e.a ? "claude" : "cloud" }; } break; }
      case "squad": { const T = TEAMS[e.a ? "claude" : "cloud"], s = T.squads[e.b]; hud.message(s.name, s.line.replace(`${s.name}: `, ""), 2800); break; }
      case "handover": { const T = TEAMS[e.b ? "claude" : "cloud"]; hud.message(T.name, T.done, 4600); if (e.a >= 0) op.finisher = { i: e.a, gen: battle.E.gen[e.a] }; break; }
      case "heroout": mood("tense"); break;
      case "inbound": hud.message("Warning", "Missile inbound. Flares!", 1800); break;
    }
    def.onEvent?.(e, op, hud);
  }
  /** Short arrival shot. The battle slows, the player cannot be hurt, any fire press skips it. */
  function film(kind) {
    if (reduced) return; const h = op.allies.heroes, y = Math.max(op.battle.ground(h.shipX, h.shipZ), SEA_Y);
    op.film = { t: 0, len: kind === "cloud" ? 4.8 : 4.4, kind, x: h.shipX, y, z: h.shipZ, a: Math.atan2(camera.position.x - h.shipX, camera.position.z - h.shipZ) }; hud.letterbox(true);
  }
  function stepFilm(dt) {
    const m = op.film; if (!m) return false; m.t += dt;
    const u = op.allies.units.find(o => o.active && o.craft), k = m.t / m.len, a = m.a + 0.35 - k * 0.5, r = 25 + 7 * k; camera.up.set(0, 1, 0);
    const x = m.x + Math.sin(a) * r, z = m.z + Math.cos(a) * r; camera.position.set(x, Math.max(op.world.heightAt(x, z), SEA_Y) + 2 + k * 3, z); if (u) camera.lookAt(m.x + (u.x - m.x) * 0.8, m.y + (u.y - m.y) * 0.85, m.z + (u.z - m.z) * 0.8); if (camera.fov !== 52) { camera.fov = 52; camera.updateProjectionMatrix(); } camera.updateMatrixWorld();
    if (k >= 1 || (m.t > 0.5 && (input.hit("fire") || input.pressed("Escape")))) { op.film = null; hud.letterbox(false); op.craft?.chase.reset(); return false; }
    return true;
  }
  function callTeam(team, auto = false) {
    const { allies, battle, field } = op, h = field.hero || field.foot; if (op.over || !allies.ready() && !auto) return false;
    if (auto) battle.charge = 1; return allies.call(team, h.x, h.z, auto);
  }
  function paint(dt) {
    const { battle, waves, field, foot: f, craft: c } = op, p = battle.player, E = battle.E, air = op.mode === "air", s = air ? c.flight.state : null;
    hud.vitals({ hp: p.hp / p.max, extra: air ? s.boost : null, extraLabel: "Boost" });
    if (air) hud.stats([["Speed", `${Math.round(s.speed * 3.6)}`], ["Alt", `${Math.max(0, Math.round(s.agl))}`], ...(input.touch ? [] : [["Missiles", c.missiles], ["Bombs", c.bombs], ["Flares", c.flares]])]); else hud.stats(op.gun ? [["Gun", op.gun.hot ? "Hot" : "Ready"]] : [["Rifle", `${f.mag}/${f.ammo}`], ...(input.touch ? [] : [["Launcher", f.rockets], ["Grenades", f.grenades]]), ["Strike", f.strike >= 1 ? "Ready" : `${Math.round(f.strike * 100)}%`]]);
    hud.score(battle.score); battle.assets.forEach((a, i) => { if (!a.hidden && a.bar !== false) { hud.bar(`a${i}`, a.name, a.hp / a.max, "ally"); hud.marker(`a${i}`, a.hp > 0 && a.hp < a.max * 0.6 && a.flash > 0 ? (a.top ||= { x: a.x, y: a.y + a.h + 3, z: a.z }) : null, a.name, "ally"); } });
    const cr = battle.carrier; if (cr >= 0 && E.life[cr] === 1) { let n = 0, hp = 0; for (let i = 0; i < E.max; i++) if (E.life[i] === 1 && E.kind[i] === EMITTER) { n++; hp += E.hp[i] / E.full[i]; } hud.bar("boss", n ? `Carrier shield, ${n} emitters` : "Carrier", n ? hp / 4 : E.hp[cr] / E.full[cr], "boss"); } else hud.hide("boss");
    if (op.finisher) { const { i, gen } = op.finisher; if (E.life[i] === 1 && E.gen[i] === gen) hud.marker("finish", op.fin ||= { x: 0, y: 0, z: 0 }, "Finish it", "boss"), Object.assign(op.fin, { x: E.x[i], y: E.y[i] + 4, z: E.z[i] }); else { hud.marker("finish", null); op.finisher = null; } }
    // The last few enemies are always pointed out, so nobody hunts an empty sky.
    if (battle.alive > 0 && battle.alive <= 3 && waves.pending <= 0 && !op.finisher) { let k = 0; for (let i = 0; i < E.max && k < 3; i++) if (E.life[i] === 1 && E.kind[i] < CARRIER) { const m = (op.last ||= [{}, {}, {}])[k]; m.x = E.x[i]; m.y = E.y[i] + 2; m.z = E.z[i]; hud.marker(`last${k++}`, m, "", "enemy"); } for (; k < 3; k++) hud.marker(`last${k}`, null); } else if (op.last) for (let k = 0; k < 3; k++) hud.marker(`last${k}`, null);
    let n = 0; const B = hud.blips; for (let i = 0; i < E.max && n < 100; i++) if (E.life[i] === 1) { const o = n++ * 4; B[o] = E.x[i]; B[o + 1] = E.z[i]; B[o + 2] = E.kind[i] >= CARRIER ? 2 : E.kind[i] >= WALKER ? 1 : 0; B[o + 3] = E.y[i] - p.y; } for (const a of battle.assets) if (a.hp > 0 && !a.hidden && n < 118) { const o = n++ * 4; B[o] = a.x; B[o + 1] = a.z; B[o + 2] = 3; B[o + 3] = 0; }
    op.dial ||= { x: 0, z: 0, yaw: 0 }; op.dial.x = p.x; op.dial.z = p.z; op.dial.yaw = air ? s.yaw : f.yaw; hud.radar(op.dial, air ? 620 : 170, n);
    if (air && !op.film) { const n = c.nose(hud.el.clientWidth, hud.el.clientHeight, nose); hud.crosshair({ kind: n ? "plane" : "none", x: nose.x, y: nose.y, heat: c.heat }); }
    hud.meter(op.over || op.allies.heroes.phase ? null : battle.charge, op.allies.ready(), callTeam);
    const left = battle.alive + waves.pending; hud.objective(op.over ? "" : waves.resting ? waves.index < 0 ? "Get ready" : "Breather. Repair and rearm" : waves.spec?.title || def.title, op.over ? "" : op.hint ? op.hint : waves.resting ? `Next attack in ${Math.max(1, Math.ceil(waves.timer))}` : `Wave ${waves.index + 1} of ${waves.total}, ${left} left`);
  }
  function finish(result) {
    const { battle, waves } = op; op.over = result; op.overT = 0; hud.reset(); hud.score(battle.score); op.film = null;
    for (const a of battle.assets) if (result === "won" && a.hp > 0) battle.score += Math.round(400 * a.hp / a.max);
    if (result === "won") { mood("triumph"); audio?.play("fanfare", { gain: 1 }); hud.banner(def.victory?.[0] || "They're beaten", def.victory?.[1] || "Every light in town is still on.", 5000); for (const u of op.allies.units) if (u.active && !u.craft) u.action = "cheer"; }
    else { mood("calm"); hud.banner(def.defeat?.[0] || "The line broke", def.defeat?.[1] || "Regroup and go again.", 4500); }
    op.summary = summary(result, waves);
  }
  function summary(result, waves) {
    const { battle } = op, health = battle.assets.filter(a => a.max && !a.hidden).reduce((n, a, _, all) => n + a.hp / a.max / all.length, 0), hit = battle.shotsFired ? battle.shotsHit / battle.shotsFired : 0;
    const medal = result !== "won" ? "" : health > 0.72 && op.lives === 0 ? "gold" : health > 0.42 && op.lives < 3 ? "silver" : "bronze";
    return { id: def.id, won: result === "won", medal, score: Math.round(battle.score), time: op.t, health, accuracy: Math.min(1, hit), kills: battle.kills, helped: battle.allyKills, lives: op.lives, wave: waves.index + 1 };
  }
  function results() {
    const r = op.summary, done = op.onDone, clock = `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, "0")}`, d = op.difficulty;
    if (document.pointerLockElement) document.exitPointerLock();
    const next = done?.(r) || {};
    hud.results({
      title: r.won ? def.victory?.[0] || "Operation complete" : def.defeat?.[0] || "Operation failed", sub: `${def.title}, ${def.place}`, medal: r.medal, best: next.note || "",
      rows: [["Score", r.score.toLocaleString("en-GB")], ["Machines stopped", `${r.kills} by you, ${r.helped} by friends`], ["Accuracy", `${Math.round(r.accuracy * 100)}%`], ["Defences left", `${Math.round(r.health * 100)}%`], ["Time", clock]],
      actions: [...(next.label ? [{ label: next.label, primary: true, run: () => { stop(); next.run(); } }] : []), { label: r.won ? "Play again" : "Try again", primary: !next.label, run: () => start({ difficulty: d, onDone: done }) }, { label: "Back to town", run: () => stop() }],
    });
  }

  function update(rawDt) {
    if (!op || (hud.panelOpen && !op.over)) return;
    let dt = Math.min(rawDt, 0.1); op.t += op.over ? 0 : dt;
    const { battle, allies, waves } = op, filming = stepFilm(dt);
    // Slow motion for the big moments only; it also gives the arrival shot room.
    op.slowT = Math.max(0, (op.slowT || 0) - dt); const slow = reduced ? 1 : filming ? 0.72 : op.slowT > 0 ? 0.35 : 1; op.slow = damp(op.slow, slow, 7, dt); const st = dt * op.slow;
    const hp = battle.player.hp;
    // The camera turns to the newcomers as they come over the drop point, not before.
    if (op.cue && (op.cue.t -= st) <= 0) { const c = op.cue; op.cue = null; if (battle.player.alive) film(c.kind); }
    if (op.mode === "air") stepAir(st); else stepFoot(st);
    allies.step(st); battle.step(st); if (filming) battle.player.hp = Math.max(battle.player.hp, hp); stepRaids(st);
    if (!op.over) {
      const w = waves.update(st);
      if (w === "wave") { const hr = def.hours?.[waves.index]; if (hr !== undefined) ctx.sky?.setHour?.(hr); hud.banner(waves.spec.title, waves.spec.text || "", 3600); audio?.play("warn", { gain: 0.3, rate: 0.7 }); allies.ring(); mood("tense"); if (waves.spec.radio) hud.message(...waves.spec.radio, 4600); }
      else if (w === "clear") { hud.banner("Wave clear", "Repair, reload, breathe.", 2600); audio?.play("confirm", { gain: 0.8 }); battle.player.hp = battle.player.max; mood("calm"); }
      else if (w) finish(w);
      if (input.pressed("Digit1")) callTeam("cloud"); else if (input.pressed("Digit2")) callTeam("claude");
      // Help comes unasked once, when things look worst.
      op.dangerT = battle.danger() > 0.74 ? (op.dangerT || 0) + dt : 0; if (op.dangerT > 3 && !allies.heroes.phase && !op.rescued) { op.rescued = true; callTeam(battle.rand() < 0.5 ? "cloud" : "claude", true); }
      if (!battle.player.alive && (op.respawnT -= dt) <= 0) { battle.player.alive = true; battle.player.hp = battle.player.max; battle.player.calm = 0; battle.score = Math.max(0, battle.score - 250); if (op.mode === "air") { fx.explosion(battle.player.x, battle.player.y, battle.player.z, { size: 8 }); const c = op.craft; c.clearSmoke(); c.missiles = c.load.missiles; c.bombs = c.load.bombs; c.flares = c.load.flares; const a = op.field.air; c.place({ x: a.x, y: Math.max(a.y, 80), z: a.z, yaw: a.yaw }, op.world); hud.message("Control", "Reserve aircraft is yours. Bring this one back.", 3000); } else { const f = op.field.foot; op.foot.x = f.x; op.foot.z = f.z; } }
      if (def.swap && input.hit("swap") && battle.player.alive && !filming) enter(op.mode === "air" ? "foot" : "air");
      if (input.pressed("Escape")) hud.panelOpen ? hud.closePanel() : pause();
      if (op && !op.over) paint(dt);
    } else {
      op.overT += dt; hud.objective(""); hud.meter(null);
      if (op.over === "won" && op.overT < 6 && Math.random() < dt * 2.4) { const h = op.field.hero || op.field.foot, x = h.x + (Math.random() - 0.5) * 90, z = h.z + (Math.random() - 0.5) * 60, y = Math.max(heightAt(h.x, h.z), 0) + 48 + Math.random() * 24, c = [[13, 9, 4], [5, 9, 13], [13, 5, 3], [6, 12, 6]][Math.floor(Math.random() * 4)]; for (let i = 0; i < 3; i++) fx.sparks(x, y, z, { count: 26, speed: 17, color: c, size: 0.13, life: 1.5 }); fx.glow(x, y, z, 26, ...c.map(v => v * 0.3)); audio?.play("boom", { x, y, z, gain: 0.35, rate: 1.7 }); }
      if (op.overT > 4.6 && !op.shown) { op.shown = true; results(); }
    }
    if (op) { op.view.update(st); op.view.finish(); def.tick?.(st, op, hud); }
  }
  function pause() { if (document.pointerLockElement) document.exitPointerLock(); hud.results({ title: "Paused", sub: def.title, rows: [["Score", Math.round(op.battle.score).toLocaleString("en-GB")], ["Wave", `${Math.max(1, op.waves.index + 1)} of ${op.waves.total}`]], actions: [{ label: "Resume", primary: true }, { label: "Leave operation", run: () => stop() }] }); }
  function stop() {
    if (!op) return; const o = op; op = null; api.active = false;
    o.craft?.dispose(); for (const r of o.raids || []) { r.sound?.stop(); r.trails?.forEach(t => t.end()); r.model?.dispose(); }
    o.body?.dispose?.(); o.view.dispose(); hud.reset(); hud.show(false); hud.meter(null); input.end(); audio?.music("off"); camera.up.set(0, 1, 0); camera.fov = 60; camera.updateProjectionMatrix();
    if (o.hour !== undefined) ctx.sky.setHour(o.hour);
    const p = ctx.player; if (p) { const f = def.exit || o.foot; p.x = f.x || p.x; p.z = f.z || p.z; p.y = heightAt(p.x, p.z); p.setVisible?.(true); }
    ctx.setMode?.("foot"); api.onStop?.(o.summary);
  }
  const api = {
    id: def.id, title: def.title, place: def.place, text: def.text, active: false, start, stop, update, enter: m => op && enter(m), call: callTeam,
    get paused() { return hud.panelOpen; }, get op() { return op; },
    state: () => op ? { mode: op.mode, t: op.t, over: op.over, wave: op.waves.index, alive: op.battle.alive, score: op.battle.score, kills: op.battle.kills, ally: op.battle.allyKills, charge: op.battle.charge, hero: op.allies.heroes.phase, hp: op.battle.player.hp, assets: op.battle.assets.map(a => Math.round(a.hp)), view: op.view.state() } : { active: false },
  };
  return api;
}
export { KINDS, SCOUT, BOMBER };
