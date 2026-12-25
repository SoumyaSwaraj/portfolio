// Coastal Grand Prix: three events on the island circuit.
//   grandprix  rivals, three laps         trial  alone against the clock and a ghost
//   drones     outrun a swarm of scout drones that strafe the road
//
// createRace(ctx) -> {id, title, start(opts), stop(), update(dt), active, state()}
//   start({type, level: "easy" | "normal" | "hard", car, laps, onExit}); without a type the event menu opens on the grid.
import * as THREE from "three";
import { heightAt as mapHeight, surfaceAt as mapSurface, roadAt, CIRCUIT, SEA_Y } from "../engine/world-map.js";
import { U } from "../engine/env.js";
import { createCar } from "../engine/cars.js";
import { createSwarmMesh, createAircraft } from "../engine/aircraft.js";
import { createCarPhysics, collideCars, CAR_TUNING } from "../driving.js";
import { buildTrack, findCorners, placeRails, hitRails, createProgress, createDriver, createNitro, createGhost, speedProfile, slipstream, standings, formatTime, angleDiff, roadCrown, DIFFICULTY } from "./race-core.js";
import { createDressing, createSkids, createGuide } from "./race-props.js";
import { createRaceHud } from "./race-hud.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
export const RACE_CARS = {
  alpine: { name: "Alpine Tourer", text: "Light, honest and happy to slide.", color: null }, rally: { name: "Forest Rally", text: "Four-wheel drive. Forgives gravel and mistakes.", color: null },
  gt: { name: "Cascais GT", text: "Planted and quick everywhere.", color: 0x0f4a78 }, hyper: { name: "Meridian", text: "Enormous downforce. Brake late, turn early.", color: null },
};
const RIVALS = [["gt", 0x8a1410, "Inês"], ["hyper", 0xd8d4c8, "Marek"], ["rally", 0x1c4c8c, "Aiko"], ["gt", 0x1d5a34, "Tomás"], ["hyper", 0xd98a12, "Leila"], ["gt", 0x23252a, "Oskar"], ["rally", 0xe4e0d4, "Nadia"]];
const TEXT = {
  grandprix: { title: "Coastal Grand Prix", text: "Seven rivals, three laps of the island." }, trial: { title: "Time Trial", text: "Empty road. Beat your ghost." }, drones: { title: "Outrun the Drones", text: "Two laps under fire. Slide to charge nitro, burn it to knock them down." },
};
const KEY = "swaraj-race-v1", UP = new THREE.Vector3(0, 1, 0);

export function createRace(ctx) {
  const { scene, camera, quality, input, audio, fx } = ctx, tier = () => quality?.tier || "high";
  const heightAt = ctx.world?.heightAt || mapHeight, surfaceAt = ctx.world?.surfaceAt || mapSurface;
  let store; try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { store = {}; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode or full */ } };
  let track = null, corners, rails, dressing = null, skids, guide, hud = null, free;
  let phase = "off", time = 0, opts = {}, cars = [], bodies = [], me = null, ghost = null, recorder = createGhost(), crowd = [], swarm = null, choice = null;
  let nitro = createNitro(), steer = 0, throttle = 0, brake = 0, view = 0, zoom = 60, shake = 0, tow = 0, slow = 1, lampOut = 0, lit = 0, engine = null, others = [], smokeT = 0, wrongShown = false, place = 0, bestAtStart = Infinity, combo = 0, passT = 0, hitT = 0, offT = 0, tableT = 0, hiddenCar = null, wasFov = 60;
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), v = new THREE.Vector3(), v2 = new THREE.Vector3(), camYaw = { v: 0 }, shot = { t: 0 };
  const recordKey = () => `${opts.type}:${opts.car}`;

  function prepare() {
    if (track) return;
    track = buildTrack(CIRCUIT, 3, heightAt); corners = findCorners(track);
    free = (x, z) => { const h = roadAt(x, z, 0.8); return !h || h.road.id === CIRCUIT.id; };
    rails = placeRails(track, corners, heightAt, free);
  }

  function addCar(kind, color, name, slot, driver) {
    const view = createCar(kind, { quality, color }), body = createCarPhysics({ heightAt, surfaceAt, colliders: driver ? null : ctx.world?.colliders }, kind, { wet: U.uWet.value, assist: 1 }), progress = createProgress(track, opts.laps);
    const d = -(6.2 + slot * 7) / track.step, i = Math.floor(d), p = track.at(i), side = slot % 2 ? -2.1 : 2.1, t = d - i;
    body.place(p.x + p.tx * t * track.step + p.lx * side, p.z + p.tz * t * track.step + p.lz * side, Math.atan2(p.tx, p.tz)); progress.place(body.x, body.z);
    scene.add(view.root);
    const e = { kind, name, view, car: body, progress, slot, driver, input: { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, tow: 0 }, rail: 0, stuck: 0, armour: 1, drop: 0, wheelY: [0, 0, 0, 0], wheelSpeed: [0, 0, 0, 0], sound: 0, setting: { dt: 0, speed: 0, steer: 0, braking: false, reverse: false, throttle: 0, pitch: 0, roll: 0, heave: 0, wheelY: null, wheelSpeed: null } };
    e.setting.wheelY = e.wheelY; e.setting.wheelSpeed = e.wheelSpeed;
    cars.push(e); bodies.push(body); pose(e, 0); return e;
  }
  function pose(e, dt) {
    const { view, car, setting } = e, p = car.pose, w = car.wheels;
    // The root sits on the road plane; the body leans inside it.
    e.lift = roadCrown(e.progress.where.side, track.half); view.root.position.set(p.x, p.y + e.lift, p.z); view.root.rotation.set(0, p.yaw, 0);
    for (let i = 0; i < 4; i++) { const h = view.wheels[i]; e.wheelY[i] = clamp(p.travel[i], -0.11, 0.08) - p.pitch * h.z + p.roll * h.x; e.wheelSpeed[i] = i > 1 && e.input.handbrake ? 0 : car.speed * (1 + w[i].spin * 0.8); }
    setting.dt = dt; setting.speed = car.speed; setting.steer = car.steer; setting.braking = car.braking; setting.reverse = car.speed < -0.4; setting.throttle = car.throttle; setting.pitch = p.pitch; setting.roll = p.roll; setting.heave = 0;
    view.set(setting);
  }

  // ---- set-up ------------------------------------------------------------
  function clearCars() { for (const e of cars) e.view.dispose(); cars = []; bodies = []; me = null; ghost?.view.dispose(); ghost = null; for (const c of crowd) c.root?.removeFromParent(), c.dispose?.(); crowd = []; swarm?.dispose(); swarm = null; for (const s of others) s.loop?.stop?.(0.2); others = []; }
  function grid() {
    clearCars(); dressing.reset(); skids.clear();
    const rivals = opts.type === "grandprix" ? (tier() === "low" ? 5 : 7) : opts.type === "drones" ? 3 : 0, D = DIFFICULTY[opts.level];
    for (let i = 0; i < rivals; i++) {
      const [kind, color, name] = RIVALS[i], e = addCar(kind, color, name, i, true);
      e.driver = createDriver(track, e.car, { skill: D.skill - (opts.type === "drones" ? 0.06 : 0) - (i % 4) * 0.014, nerve: 0.3 + (i * 0.37) % 0.6, errors: D.errors, seed: i * 3 + 5 });
    }
    me = addCar(opts.car, RACE_CARS[opts.car].color, "You", rivals, null); me.autopilot = createDriver(track, me.car, { skill: 0.72, errors: 0 });
    profile = speedProfile(track, CAR_TUNING[opts.car], { grip: 0.95 });
    nitro = createNitro(opts.type === "drones" ? 0.5 : 0.3); steer = throttle = brake = 0; combo = passT = 0; slow = 1; place = cars.length;
    const best = store[recordKey()]; bestAtStart = best?.lap ?? Infinity;
    if (opts.type === "trial" && best?.ghost?.length > 60) { ghost = { view: ghostCar(best.kind || opts.car), data: best.ghost }; scene.add(ghost.view.root); }
    if (opts.type === "drones") swarm = createHunters();
    gatherCrowd(); camYaw.v = me.car.yaw;
  }
  let profile = null;
  function ghostCar(kind) {
    const c = createCar(kind, { quality }), m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {}, vertexShader: "varying float vF; void main() { vec4 p = vec4(position, 1.0); vec3 n = normal;\n#ifdef USE_INSTANCING\np = instanceMatrix * p; n = mat3(instanceMatrix) * n;\n#endif\nvec4 q = modelViewMatrix * p; n = normalize(normalMatrix * n); vF = pow(1.0 - abs(dot(n, normalize(q.xyz))), 2.0); gl_Position = projectionMatrix * q; }", fragmentShader: "varying float vF; void main() { gl_FragColor = vec4(vec3(0.35, 0.75, 1.1) * (0.06 + vF * 0.9), 1.0); }" });
    c.root.traverse(o => { if (o.isMesh) { if (o === c.blob || o === c.beam || o.material === c.skin.glass) o.visible = false; else { o.material = m; o.castShadow = false; } } }); c.beam.material.visible = false;
    const old = c.dispose; c.dispose = () => { m.dispose(); old(); }; return c;
  }
  function gatherCrowd() {
    if (!ctx.people?.createPerson) return;
    const looks = ctx.people.looks || ["hero"], n = Math.min(quality?.settings?.crowd ?? 8, 12);
    for (let i = 0; i < n; i++) try {
      const s = i % 2 ? -1 : 1, p = track.at(-1 - Math.floor(i / 2) * 1.5 | 0), o = s * (track.half + 2.6 + (i % 3) * 0.7), x = p.x + p.lx * o + p.tx * (i % 5) * 0.5, z = p.z + p.lz * o + p.tz * (i % 5) * 0.5;
      const person = ctx.people.createPerson({ look: looks[i % looks.length] }); scene.add(person.root); crowd.push(Object.assign(person, { at: { x, y: heightAt(x, z), z, yaw: Math.atan2(-p.lx * s, -p.lz * s), vx: 0, vz: 0, grounded: true, action: "cheer" } }));
    } catch { return; }
  }

  // ---- drones ------------------------------------------------------------
  function createHunters() {
    const n = tier() === "low" ? 7 : 11, mesh = createSwarmMesh("scout", n, { quality }), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), p = new THREE.Vector3(), info = { scale: 1.55, damage: 0, flash: 0, speed: 1 };
    const list = Array.from({ length: n }, (_, i) => ({ i, state: "wait", t: 1.5 + i * 0.9, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, phase: i * 2.4, target: null, ax: 0, az: 0, bx: 0, bz: 0, spin: 0, yaw: 0 }));
    let downed = 0, wing = null, wingT = 0; scene.add(mesh);
    const spawn = d => { const at = me.progress.where.i, p = track.at(at - 30 - Math.floor(Math.random() * 14)); d.x = p.x + (Math.random() - 0.5) * 26; d.z = p.z + (Math.random() - 0.5) * 26; d.y = heightAt(d.x, d.z) + 22; d.vx = me.car.vx; d.vz = me.car.vz; d.vy = 0; d.state = "chase"; d.t = 1.5 + Math.random() * 3; };
    const kill = (d, byMe) => { d.state = "fall"; d.t = 0; d.spin = 6 + Math.random() * 6; d.vy = 2; downed++; fx?.sparks?.(d.x, d.y, d.z, { count: 14, speed: 9, nx: 0, ny: 1, nz: 0 }); audio?.play?.("zap", { x: d.x, y: d.y, z: d.z, gain: 0.8 }); if (byMe) { hud.pop("Drone down", "+150"); ctx.addScore?.(150); } };
    const strike = (d, k) => {
      const x = lerp(d.ax, d.bx, k), z = lerp(d.az, d.bz, k), y = heightAt(x, z), dx = x - d.x, dy = y - d.y, dz = z - d.z, l = Math.hypot(dx, dy, dz);
      fx?.tracer?.(d.x, d.y - 0.15, d.z, dx / l, dy / l, dz / l, Math.min(l, 9), 0.05, 6, 1.4, 0.5); fx?.sparks?.(x, y + 0.05, z, { count: 3, speed: 5, nx: 0, ny: 1, nz: 0 }); fx?.dust?.(x, y + 0.1, z, { size: 0.5 });
      audio?.play?.("rifle", { x: d.x, y: d.y, z: d.z, gain: 0.35, rate: 1.4 });
      for (const c of cars) if (Math.hypot(c.car.x - x, c.car.z - z) < 1.75 && c.drop <= 0) { c.drop = 0.5; c.armour = Math.max(0, c.armour - (c === me ? 0.09 : 0.05)); c.view.skin.damage = (1 - c.armour) * 0.5; if (c === me) { shake = Math.max(shake, 0.5); hitT = 0.4; input?.rumble?.(0.6, 90); audio?.play?.("clang", { gain: 0.6 }); } else c.car.yawRate += 0.9 * (d.i % 2 ? 1 : -1); }
    };
    return {
      get downed() { return downed; }, list, mesh,
      update(dt) {
        const lap = me.progress.dist / track.length, busy = Math.min(n, 4 + Math.floor(lap * 4));
        for (const d of list) {
          d.t -= dt;
          if (d.state === "wait") { if (d.t <= 0 && d.i < busy && phase === "race") spawn(d); else { mesh.hide(d.i); continue; } }
          else if (d.state === "fall") { d.t += dt * 2; d.vy -= 9.8 * dt; d.x += d.vx * dt; d.z += d.vz * dt; d.y += d.vy * dt; d.phase += d.spin * dt; const y = heightAt(d.x, d.z); if (d.y < Math.max(y, SEA_Y) + 0.1) { fx?.explosion?.(d.x, y + 0.4, d.z, { size: 1.1, surface: "dirt" }); audio?.play?.("boom", { x: d.x, y, z: d.z, gain: 0.5, rate: 1.5 }); d.state = "wait"; d.t = 5 + Math.random() * 5; mesh.hide(d.i); continue; } }
          else {
            if (!d.target || d.target.progress.finished) d.target = cars[Math.random() < 0.7 ? cars.length - 1 : Math.floor(Math.random() * cars.length)];
            // Drones after the player hold station ahead of the car, where they can be seen.
            const c = d.target.car, swing = d.phase + time * 0.7, lead = d.target === me ? (d.state === "chase" ? 19 : 15) : -11, f = Math.sin(c.yaw), g = Math.cos(c.yaw), side = Math.sin(swing) * 8;
            const wx = c.x + f * lead + g * side, wz = c.z + g * lead - f * side, wy = Math.max(heightAt(d.x, d.z), c.y) + 5.2 + Math.sin(swing * 1.7) * 1.4;
            const k = 5.2, u = 4.1; d.vx += ((wx - d.x) * k + (c.vx - d.vx) * u) * dt; d.vy += ((wy - d.y) * k - d.vy * u) * dt; d.vz += ((wz - d.z) * k + (c.vz - d.vz) * u) * dt;
            const s = Math.hypot(d.vx, d.vz), cap = 58; if (s > cap) { d.vx *= cap / s; d.vz *= cap / s; }
            d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
            const near = Math.hypot(d.x - c.x, d.z - c.z);
            if (d.state === "chase" && d.t <= 0 && near < 30 && phase === "race" && list.filter(o => o.state === "aim" || o.state === "fire").length < 2 + (opts.level === "hard")) {
              // The burst walks along the road where the car will be; steering or braking dodges it.
              d.state = "aim"; d.t = 0.95; const ahead = 1.15, drift = (Math.random() - 0.5) * 3; d.ax = c.x + c.vx * ahead - f * 5 + g * drift; d.az = c.z + c.vz * ahead - g * 5 - f * drift; d.bx = d.ax + c.vx * 0.75; d.bz = d.az + c.vz * 0.75; if (d.target === me) audio?.play?.("lock", { gain: 0.35 });
            } else if (d.state === "aim") { const l = v.set(d.ax - d.x, heightAt(d.ax, d.az) - d.y, d.az - d.z).length(); v.divideScalar(l); fx?.streak?.(d.x, d.y - 0.1, d.z, v.x, v.y, v.z, l, 0.025, 3, 0.15, 0.08); fx?.glow?.(d.ax, heightAt(d.ax, d.az) + 0.15, d.az, 1.1, 1.8, 0.12, 0.06); if (d.t <= 0) { d.state = "fire"; d.t = 0.7; d.shots = 0; } }
            else if (d.state === "fire") { const k = Math.floor((0.7 - d.t) / 0.07); while (d.shots <= k && d.shots < 10) strike(d, d.shots++ / 9); if (d.t <= 0) { d.state = "chase"; d.t = (opts.level === "easy" ? 4.5 : 2.8) + Math.random() * 2.5; } }
            if (nitro.active && Math.hypot(d.x - me.car.x, d.z - me.car.z) < 27 && Math.random() < dt * 1.5) kill(d, true);
          }
          e.set(d.state === "fall" ? d.phase : clamp(0.02 * Math.hypot(d.vx, d.vz), 0, 0.5), d.target === me && d.state !== "fall" ? Math.atan2(me.car.x - d.x, me.car.z - d.z) : Math.atan2(d.vx, d.vz), d.state === "fall" ? d.phase * 0.7 : Math.sin(d.phase + time * 2) * 0.15); info.damage = d.state === "fall" ? 0.8 : 0; info.flash = d.state === "aim" ? 0.8 : 0;
          mesh.set(d.i, p.set(d.x, d.y, d.z), q.setFromEuler(e), info);
        }
        mesh.commit();
        // Halfway round, a friendly interceptor sweeps the pack.
        if (!wing && me.progress.dist > track.length * 0.8) { wing = createAircraft("interceptor", { quality }); scene.add(wing.root); wingT = 0; ctx.say?.("Harbour wing", "Heads down. Clearing the drones off your tail."); hud.call("Air support", "Friendly interceptor inbound"); audio?.play?.("jet", { gain: 0.5 }); }
        if (wing && wingT < 7) {
          wingT += dt; const c = me.car, f = Math.sin(c.yaw), g = Math.cos(c.yaw), s = lerp(-190, 260, wingT / 7), side = 14 * Math.sin(wingT * 0.8), was = v.copy(wing.root.position), x = c.x + f * s + g * side, z = c.z + g * s - f * side;
          wing.root.position.set(lerp(was.x || x, x, 0.2), 0, lerp(was.z || z, z, 0.2)); wing.root.position.y = heightAt(wing.root.position.x, wing.root.position.z) + 17 + (wingT > 5 ? (wingT - 5) ** 2 * 14 : 0); wing.root.rotation.set(wingT > 5 ? -0.3 : 0.02, c.yaw, -Math.cos(wingT * 0.8) * 0.4, "YXZ"); wing.set({ throttle: 1, speed: 70, dt, gear: 0 });
          for (const d of list) if ((d.state === "chase" || d.state === "aim") && Math.random() < dt * 0.9) { const w = wing.root.position; v2.set(d.x - w.x, d.y - w.y, d.z - w.z); const l = v2.length(); v2.divideScalar(l); if (l < 90) { for (let j = 0; j < 3; j++) fx?.tracer?.(w.x + v2.x * j * 6, w.y + v2.y * j * 6, w.z + v2.z * j * 6, v2.x, v2.y, v2.z, 8, 0.07, 1.2, 3, 5); audio?.play?.("cannon", { x: w.x, y: w.y, z: w.z, gain: 0.6 }); kill(d, false); } }
          if (wingT >= 7) wing.root.visible = false;
        }
      },
      dispose() { mesh.dispose(); wing?.dispose(); },
    };
  }

  // ---- phases ------------------------------------------------------------
  function go(next) { phase = next; time = 0; }
  function begin() {
    hud.closePanel(); hud.race(opts.type, opts.laps); grid(); go("intro"); hud.intro(true); lit = 0; dressing.lights(0); wrongShown = false; guide.mesh.visible = false;
    if (ctx.hud?.show) ctx.hud.show(false);
    engine ??= audio?.loop?.("car"); while (others.length < Math.min(2, cars.length - 1)) others.push({ loop: audio?.loop?.("car"), e: null });
    audio?.music?.("calm"); hud.call(TEXT[opts.type].title, opts.type === "trial" ? (isFinite(bestAtStart) ? `Best lap ${formatTime(bestAtStart)}` : "Set the first time") : `${opts.laps} laps. ${DIFFICULTY[opts.level].label} grid`, 3600);
    if (opts.type !== "drones" && !input?.touch) hud.hint("Space slides, Shift burns nitro, C changes the camera, R resets"); else if (opts.type === "drones") hud.hint("Red light on the road means incoming fire. Nitro shakes drones off.");
  }
  function menu() {
    go("menu"); opts.type ??= "grandprix"; preview();
    hud.menu({ events: TEXT, cars: RACE_CARS, levels: DIFFICULTY, tuning: CAR_TUNING, choice, records: store, onChange(c) { const again = c.car !== choice.car; choice = c; if (again) preview(); }, onStart() { Object.assign(opts, choice, { laps: choice.type === "drones" ? 2 : 3 }); store.choice = choice; save(); begin(); }, onClose: exit });
  }
  function preview() { opts.car = choice.car; opts.laps = 3; const keep = opts.type; opts.type = "trial"; clearCars(); dressing.reset(); skids.clear(); me = addCar(choice.car, RACE_CARS[choice.car].color, "You", 0, null); opts.type = keep; profile = null; }

  function finish(e) {
    if (e !== me) return;
    const order = standings(cars), rank = order.indexOf(me) + 1, close = cars.some(o => o !== me && Math.abs(o.progress.dist - me.progress.dist) < 9);
    go("photo"); slow = 0.16; shot.t = 0; shot.close = close; hud.flash(); audio?.play?.("shutter"); audio?.play?.(rank === 1 || opts.type !== "grandprix" ? "fanfare" : "confirm"); audio?.music?.(rank === 1 ? "triumph" : "calm");
    hud.film(true, opts.type === "grandprix" ? (close ? "Photo finish" : rank === 1 ? "Winner" : `${ordinal(rank)} place`) : opts.type === "drones" ? "You made it" : "Session complete");
    const best = Math.min(...me.progress.laps), rec = store[recordKey()] ||= {}, record = !(rec.lap <= best);
    if (record) { rec.lap = best; rec.kind = opts.car; if (opts.type === "trial" && bestGhost.length) rec.ghost = bestGhost; }
    const total = me.progress.finishTime, fastest = !(rec.total <= total); if (fastest) rec.total = total; if (opts.type === "grandprix") rec.place = Math.min(rec.place || 99, rank);
    save(); result = { rank, best, total, record, order, drones: swarm?.downed || 0 };
    const points = opts.type === "grandprix" ? [1000, 700, 500, 300, 200, 100, 50, 50][rank - 1] : opts.type === "drones" ? 600 + Math.round(me.armour * 400) : record ? 500 : 100; ctx.addScore?.(points); result.points = points;
  }
  let result = null, bestGhost = [];
  const ordinal = n => `${n}${["th", "st", "nd", "rd"][n % 10 < 4 && ~~(n / 10) !== 1 ? n % 10 : 0]}`;
  function fail() { go("results"); slow = 1; hud.film(false); audio?.play?.("crunch"); fx?.explosion?.(me.car.x, me.car.y + 0.6, me.car.z, { size: 2.2, surface: "asphalt" }); result = { failed: true, rank: cars.length, best: me.progress.best, total: me.progress.time, order: standings(cars), drones: swarm.downed, points: 0 }; hud.results(resultView()); }
  function resultView() {
    const r = result, gp = opts.type === "grandprix", lead = r.order[0];
    return {
      title: r.failed ? "Shot off the road" : gp ? (r.rank === 1 ? "You won" : `${ordinal(r.rank)} place`) : opts.type === "drones" ? "Escaped" : r.record ? "New lap record" : "Good session", sub: `${TEXT[opts.type].title}, ${RACE_CARS[opts.car].name}`, medal: r.failed ? "" : gp ? ["gold", "silver", "bronze"][r.rank - 1] || "" : opts.type === "drones" ? (me.armour > 0.7 ? "gold" : me.armour > 0.35 ? "silver" : "bronze") : r.record ? "gold" : "",
      rows: [["Total time", formatTime(r.total)], ["Best lap", formatTime(r.best)], ...(opts.type === "drones" ? [["Drones downed", String(r.drones)], ["Armour left", `${Math.round(me.armour * 100)}%`]] : []), ...(r.points ? [["Points", `+${r.points}`]] : [])], record: r.record && !r.failed,
      table: gp ? r.order.map((e, i) => ({ place: i + 1, name: e.name, me: e === me, time: !e.progress.finished ? "running" : i ? `+${(e.progress.finishTime - lead.progress.finishTime).toFixed(2)}` : formatTime(e.progress.finishTime) })) : r.laps || me.progress.laps.map((t, i) => ({ place: i + 1, name: `Lap ${i + 1}`, me: t === r.best, time: formatTime(t) })),
      onAgain: begin, onMenu: () => { hud.race(null); menu(); }, onExit: exit,
    };
  }
  function exit() { const back = opts.onExit; api.stop(); back?.(); }

  // ---- control -----------------------------------------------------------
  function readInput(dt) {
    const i = me.input, a = input?.axes?.() || { ix: 0, iz: 0 }, touch = !!input?.touch && input.device !== "keys" && input.device !== "pad", v = Math.max(0, me.car.speed);
    let want = -a.ix; if (touch || input?.device === "pad") want = Math.sign(want) * Math.abs(want) ** 1.45;
    if (touch || opts.level === "easy") {
      // A light hand on the wheel: aims the nose down the road when the driver is not steering hard.
      const p = track.at(me.progress.where.i + 2 + Math.round(v * 0.45 / track.step)), e = angleDiff(Math.atan2(p.x + p.lx * me.progress.where.side * 0.7 - me.car.x, p.z + p.lz * me.progress.where.side * 0.7 - me.car.z), me.car.yaw);
      if (Math.abs(e) < 0.9) want = clamp(want + clamp(e * 1.5, -0.42, 0.42) * (1 - Math.abs(want) * 0.7) * Math.min(1, v / 8) * (touch ? 1 : 0.6), -1, 1);
    }
    const rate = Math.abs(want) < Math.abs(steer) || want * steer < 0 ? 7.5 : lerp(5.5, 3.1, clamp(v / 45, 0, 1)); steer += clamp(want - steer, -rate * dt, rate * dt);
    const go = touch ? (input.down?.("race-brake") || a.iz > 0.72 ? 0 : 1) : clamp(-a.iz, 0, 1) || (input?.down?.("race-gas") ? 1 : 0), stop = touch ? (input.down?.("race-brake") || a.iz > 0.72 ? 1 : 0) : clamp(a.iz, 0, 1) || (input?.down?.("race-brake") ? 1 : 0);
    throttle += clamp(go - throttle, -9 * dt, 6 * dt); brake += clamp(stop - brake, -9 * dt, 7 * dt);
    i.steer = steer; i.throttle = throttle; i.brake = brake; i.handbrake = !!(input?.down?.("race-drift") || input?.held?.("Space")); i.tow = tow;
    i.nitro = nitro.update(dt, !!(input?.down?.("race-nitro") || input?.held?.("ShiftLeft") || input?.held?.("ShiftRight")), me.car, tow);
  }
  function rescue(e) { const { where } = e.progress, p = track.at(where.i); let side = p.o; for (const o of cars) if (o !== e && Math.hypot(o.car.x - p.x - p.lx * side, o.car.z - p.z - p.lz * side) < 4) side = -Math.sign(o.progress.where.side || 1) * 3; e.car.place(p.x + p.lx * side, p.z + p.lz * side, Math.atan2(p.tx, p.tz), e.driver ? 8 : 5); e.stuck = 0; if (e === me) { steer = 0; hud.fade(); camYaw.v = e.car.yaw; eye.set(1e9, 0, 0); } }

  function bindControls() {
    if (!input?.button) return;
    input.begin?.("race");
    input.button("race-nitro", "Nitro", "fire", { keys: ["ShiftLeft", "ShiftRight"], pad: 0, icon: "boost" }); input.button("race-brake", "Brake", "a", { pad: 6, icon: "brake" }); input.button("race-drift", "Drift", "b", { keys: ["Space"], pad: 1, icon: "roll" });
    input.button("race-gas", "Throttle", "", { pad: 7 }); input.button("race-view", "Camera", "top1", { keys: ["KeyC"], pad: 3, icon: "swap" }); input.button("race-reset", "Reset", "top2", { keys: ["KeyR"], pad: 2, icon: "back" });
  }

  // ---- effects -----------------------------------------------------------
  function effects(e, k) {
    const { car, view } = e, far = Math.hypot(car.x - camera.position.x, car.z - camera.position.z), f = Math.sin(car.yaw), g = Math.cos(car.yaw);
    if (far > 110) return;
    for (let i = 2; i < 4; i++) { const w = car.wheels[i], h = view.wheels[i], x = car.x + h.x * g + h.z * f, z = car.z - h.x * f + h.z * g; if (k < 8) skids.lay(k * 2 + i - 2, x, w.h + e.lift + 0.012, z, w.contact && car.loose < 0.4 ? Math.max(w.slip - 0.25, car.braking && car.speed > 14 ? 0.1 : 0) : 0); }
    if (smokeT > 0 || !fx || far > 80) return;
    const slip = Math.max(car.wheels[2].slip, car.wheels[3].slip), h = view.wheels[2 + (Math.random() * 2 | 0)], x = car.x + h.x * g + h.z * f, z = car.z - h.x * f + h.z * g, y = car.y + 0.12;
    if (car.loose > 0.35 && Math.abs(car.speed) > 5) fx.dust(x, y, z, { size: 0.7 + car.speed * 0.03, vx: car.vx * 0.3, vy: 0.9, vz: car.vz * 0.3 });
    else if (slip > 0.42 && Math.abs(car.speed) + car.throttle * 6 > 4) fx.smoke(x, y, z, { size: 0.55 + slip * 0.8, life: 1 + slip, tint: [0.86, 0.87, 0.89], alpha: 0.16 + slip * 0.24, vx: car.vx * 0.22, vy: 0.7, vz: car.vz * 0.22, rise: 0.5, count: 1 });
    if (U.uWet.value > 0.3 && car.speed > 9) fx.smoke(x, y, z, { size: 0.9, life: 0.7, tint: [0.75, 0.8, 0.84], alpha: 0.13 * U.uWet.value, vx: car.vx * 0.5, vy: 1.4, vz: car.vz * 0.5, rise: 0, count: 1 });
    if (car.nitro > 0.3) for (const o of view.exhausts) { o.getWorldPosition(v); fx.glow(v.x - f * 0.18, v.y, v.z - g * 0.18, 0.5 + Math.random() * 0.25, 1.4, 2.2, 6); fx.muzzle?.(v.x, v.y, v.z, -f, 0.02, -g, 0.42); }
  }
  const onProp = (kind, speed, x, y, z) => { audio?.play?.(kind === "cone" ? "thud" : kind === "tyres" ? "thud" : "crunch", { x, y, z, gain: clamp(speed / 14, 0.15, 0.9), rate: kind === "cone" ? 1.8 : 0.9 }); if (kind !== "cone") fx?.dust?.(x, y, z, { size: 0.8 }); };

  function sounds(dt) {
    const c = me.car; engine?.set?.({ rpm: c.rpm, load: c.throttle, speed: Math.abs(c.speed), skid: clamp(c.slip - 0.3 + c.drift, 0, 1) * (c.loose < 0.5 ? 1 : 0.2), gain: phase === "menu" ? 0.12 : 0.85 });
    if (!others.length) return;
    // The two closest rivals get an engine voice.
    let a = null, b = null, da = 1e9, db = 1e9; for (const e of cars) if (e !== me) { const d = (e.car.x - c.x) ** 2 + (e.car.z - c.z) ** 2; if (d < da) { b = a; db = da; a = e; da = d; } else if (d < db) { b = e; db = d; } }
    [a, b].forEach((e, i) => { const s = others[i]; if (!s?.loop?.set || !e) return; s.loop.set({ rpm: e.car.rpm, load: e.car.throttle, speed: Math.abs(e.car.speed), skid: clamp(e.car.slip - 0.4, 0, 1), x: e.car.x, y: e.car.y + 0.5, z: e.car.z, gain: 0.7 }); });
  }

  // ---- cameras -----------------------------------------------------------
  function ground(p, clear = 0.7) { const y = Math.max(heightAt(p.x, p.z), SEA_Y) + clear; if (p.y < y) p.y = y; }
  function aim(px, py, pz, tx, ty, tz, fov) { camera.position.set(px, py, pz); ground(camera.position, 0.35); camera.up.copy(UP); camera.lookAt(tx, ty, tz); if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); } }
  function chase(dt) {
    const c = me.car, p = c.pose, back = input?.held?.("KeyB"), speed = Math.hypot(c.vx, c.vz), head = speed > 4 ? p.yaw + clamp(angleDiff(Math.atan2(c.vx, c.vz), p.yaw), -0.5, 0.5) * 0.55 : p.yaw;
    camYaw.v += angleDiff(head, camYaw.v) * (1 - Math.exp(-(c.speed < -1 ? 2 : 7.5) * dt)); const yaw = camYaw.v + (back ? Math.PI : 0), f = Math.sin(yaw), g = Math.cos(yaw);
    shake = Math.max(0, shake - dt * 2.4); const rough = clamp(c.loose * speed / 50 + shake * 0.7 + c.nitro * 0.09 + (speed / 60) ** 3 * 0.05, 0, 0.5), n = U.uTime.value, jx = Math.sin(n * 41) * Math.sin(n * 17.3) * rough * 0.13, jy = Math.sin(n * 53.7) * Math.cos(n * 23.1) * rough * 0.13;
    const portrait = camera.aspect < 0.8 ? 1.22 : 1; zoom += ((56 + clamp(speed / 62, 0, 1) * 13 + c.nitro * 7) * portrait - zoom) * (1 - Math.exp(-3.4 * dt));
    if (view === 2 && !back) { const L = me.view.size.length, h = me.view.size.height; const F = Math.sin(p.yaw), G = Math.cos(p.yaw), z0 = L * 0.1; aim(p.x + F * z0 + jx * 0.4, p.y + h * 0.98 + 0.06 - Math.sin(p.pitch) * z0 + jy * 0.4, p.z + G * z0, p.x + F * 30, p.y + h * 0.5 - Math.sin(p.pitch) * 30, p.z + G * 30, zoom + 4); camera.rotateZ(-p.roll * 0.6); return; }
    const d = (view === 1 ? 8.1 : 5.7) + c.nitro * 0.7 - clamp((c.throttle - c.brake) * -0.5, 0, 0.5), h = view === 1 ? 2.75 : 1.72, tx = p.x - f * d, tz = p.z - g * d, ty = p.y + h + clamp(-p.pitch, -0.12, 0.12) * -d * 0.7;
    if (Math.abs(eye.x - tx) > 30) eye.set(tx, ty, tz); eye.x = tx; eye.z = tz; eye.y += (ty - eye.y) * (1 - Math.exp(-9 * dt)); ground(eye, 0.75);
    aim(eye.x + jx * g, eye.y + jy, eye.z - jx * f, p.x + f * 5.5, p.y + 0.95 - p.pitch * 2, p.z + g * 5.5, zoom);
  }
  function sweep(dt) {
    const p0 = track.at(0), D = 6.6, t = time / D, c = me.car;
    if (t < 0.5) { const k = ease(t / 0.5), s = lerp(26, -30, k), side = lerp(-3.2, 4.2, k), x = p0.x + p0.tx * s + p0.lx * side, z = p0.z + p0.tz * s + p0.lz * side; aim(x, heightAt(x, z) + lerp(5.6, 1.15, k), z, p0.x - p0.tx * lerp(8, 45, k), p0.y + 0.7, p0.z - p0.tz * lerp(8, 45, k), lerp(52, 42, k)); }
    else { const k = ease((t - 0.5) / 0.5), a = c.yaw + lerp(2.5, Math.PI, k) , r = lerp(6.2, 5.7, k); aim(c.x + Math.sin(a) * r, c.y + lerp(0.65, 1.72, k), c.z + Math.cos(a) * r, c.x + Math.sin(c.yaw) * lerp(0, 5.5, k), c.y + lerp(0.6, 0.95, k), c.z + Math.cos(c.yaw) * lerp(0, 5.5, k), lerp(40, 56, k)); camYaw.v = c.yaw; eye.set(1e9, 0, 0); zoom = 56; }
    if (time > D) return true; return time > 0.7 && !!(input?.pressed?.("Enter") || input?.pressed?.("Space") || input?.hit?.("race-nitro"));
  }
  function finishShot() { const p = track.at(0), s = track.half + 1.0, c = me.car, k = clamp(time / 1.6, 0, 1), x = p.x + p.lx * s + p.tx * 5.5, z = p.z + p.lz * s + p.tz * 5.5; aim(x, heightAt(x, z) + 0.8, z, c.pose.x, c.pose.y + 0.6, c.pose.z, lerp(46, 34, k)); }
  function orbit(dt) { const c = me.car.pose, a = c.yaw + 0.62 + Math.sin(U.uTime.value * 0.13) * 0.45, r = camera.aspect < 0.9 ? 8.4 : 6.1, shift = camera.aspect < 0.9 ? 0 : -1.35, sx = Math.cos(a) * shift, sz = -Math.sin(a) * shift; aim(c.x + Math.sin(a) * r, c.y + 1.25, c.z + Math.cos(a) * r, c.x + sx, c.y + (camera.aspect < 0.9 ? -0.9 : 0.55), c.z + sz, 38); }

  // ---- frame -------------------------------------------------------------
  function simulate(dt) {
    const running = phase === "race" || phase === "photo" || phase === "results", mine = me.progress.dist;
    tow = phase === "race" ? slipstream(me.car, bodies) : 0;
    if (phase === "race") readInput(dt); else { nitro.active = false; me.input.nitro = false; }
    for (const e of cars) {
      if (e.drop > 0) e.drop -= dt;
      if (e === me) { if (phase === "photo" || phase === "results") { if (result?.failed) Object.assign(me.input, { throttle: 0, brake: 0.6, steer: 0, handbrake: false }); else { me.autopilot.control(dt, me.progress, cars); Object.assign(me.input, me.autopilot.input); } } else if (!running) { me.input.throttle = 0; me.input.brake = 0; } }
      else if (running) { const i = e.driver.control(dt, e.progress, cars, e.progress.dist - mine, DIFFICULTY[opts.level].band); if (e.progress.finished) { i.throttle *= 0.45; i.nitro = false; } if (e.armour < 0.5) i.throttle *= 0.9; Object.assign(e.input, i); }
      if (running) e.car.step(dt, e.input); else { e.car.step(dt, HOLD); e.car.vx *= 0.8; e.car.vz *= 0.8; if (phase === "lights") e.car.rpm = Math.max(e.car.rpm, 0.42 + 0.14 * Math.sin(time * 6 + e.slot)); }
    }
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) { const hit = collideCars(cars[i].car, cars[j].car); if (hit > 1.2) knock(cars[i], cars[j], hit); }
    for (const e of cars) {
      const c = e.car, h = hitRails(c, track, e.progress.where, rails); if (h > 1.4) { if (fx && Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < 90) fx.sparks(c.hitX, c.y + 0.5, c.hitZ, { count: Math.min(16, 3 + h * 2), speed: 4 + h, nx: 0, ny: 0.6, nz: 0 }); if (e === me) thump(h, "clang"); }
      if (e === me && c.landing > 0.25) thump(c.landing * 5, "thud");
      dressing.kick(c, e.progress.where.i, onProp);
      if (!running) continue;
      const event = e.progress.update(c.x, c.z, c.vx, c.vz, dt);
      e.stuck = (Math.abs(c.speed) < 2 && phase !== "results") || e.progress.where.dist > 22 || c.y < SEA_Y - 0.4 ? e.stuck + dt : 0; if (e.stuck > (e === me ? (e.progress.where.dist > 22 || c.y < SEA_Y - 0.4 ? 1.6 : 1e9) : 3.2) && !e.progress.finished) rescue(e);
      if (event && phase === "race") lapEvent(e, event);
    }
  }
  const HOLD = { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false };
  function knock(a, b, hit) { const c = a === me || b === me ? me.car : a.car; if (fx && Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < 80) fx.sparks(c.hitX, c.y + 0.5, c.hitZ, { count: 8, speed: 5, nx: 0, ny: 0.5, nz: 0 }); if (a === me || b === me) thump(hit, "crunch"); }
  function thump(force, name) { if (hitT > 0) return; hitT = 0.18; shake = Math.max(shake, clamp(force / 9, 0, 1)); audio?.play?.(name, { gain: clamp(force / 9, 0.15, 1) }); input?.rumble?.(clamp(force / 10, 0.2, 1), 110); }
  function lapEvent(e, event) {
    if (e !== me) return;
    const p = me.progress;
    if (opts.type === "trial") { if (p.newBest && !(p.best > bestAtStart)) { bestGhost = recorder.take(); if (ghost) ghost.data = bestGhost; bestAtStart = p.best; } else if (p.newBest && !isFinite(bestAtStart)) { bestGhost = recorder.take(); bestAtStart = p.best; } recorder.begin(); }
    if (event === "finish") { finish(e); return; }
    audio?.play?.("confirm"); hud.call(p.lap === opts.laps - 1 ? "Final lap" : `Lap ${p.lap + 1}`, `${formatTime(p.lastLap)}${p.newBest && p.lap > 1 ? ", your best yet" : ""}`, 2200);
  }

  function raceHud(dt) {
    const p = me.progress, order = standings(cars), rank = order.indexOf(me) + 1;
    if (phase === "race" && rank !== place) { passT = 0.5; if (rank < place && time > 4) { hud.pop(`Up to ${ordinal(rank)}`, "+50"); ctx.addScore?.(50); nitro.level = Math.min(1, nitro.level + 0.06); } place = rank; }
    const wrong = p.wrong > 0.9; if (wrong !== wrongShown) { wrongShown = wrong; hud.wrong(wrong); }
    offT = p.off > 3 ? offT + dt : 0; if (offT > 1.5) { offT = -9; hud.hint(input?.touch ? "Off the road? Tap Reset." : "Off the road? Press R to reset."); }
    if (me.car.drift > 0.08) { combo += dt; hud.drift(combo, me.car.drift); } else if (combo > 0) { if (combo > 1.1) { const pts = Math.round(combo * 40); hud.pop("Drift", `+${pts}`); ctx.addScore?.(pts); } combo = 0; hud.drift(0, 0); }
    hud.update({ dt, speed: me.car.speed, gear: me.car.speed < -0.5 ? "R" : me.car.gear, rpm: me.car.rpm, nitro: nitro.level, active: nitro.active, from: nitro.from, tow, rank, count: cars.length, lap: Math.min(opts.laps, p.lap + 1), laps: opts.laps, time: p.time, lapTime: p.lapTime, best: Math.min(p.best, bestAtStart), armour: opts.type === "drones" ? me.armour : -1, drones: swarm?.downed || 0, order, me, cars, hurt: hitT > 0 && opts.type === "drones", ghost, list: swarm?.list });
  }

  const player = createGhost();
  const rowsT = dt => { tableT -= dt; if (tableT > 0) return false; tableT = 0.5; return true; };
  function orbitDrive(dt) { const c = me.car.pose, a = c.yaw + Math.PI + 0.5 + Math.sin(time * 0.2) * 0.5; aim(c.x + Math.sin(a) * 7.2, c.y + 2.6, c.z + Math.cos(a) * 7.2, c.x, c.y + 0.7, c.z, 50); }

  const api = {
    id: "race", title: "Coastal Grand Prix", get active() { return phase !== "off"; },
    start(o = {}) {
      if (phase !== "off") api.stop();
      prepare(); opts = { level: "normal", car: "gt", laps: o.type === "drones" ? 2 : 3, ...o }; choice = { type: o.type || "grandprix", car: opts.car, level: opts.level, ...(o.type ? {} : store.choice) }; if (!RACE_CARS[choice.car]) choice.car = "gt";
      dressing = createDressing({ quality, track, corners, rails, heightAt, free }); skids = createSkids({ size: tier() === "low" ? 260 : 700 }); guide = createGuide(track, heightAt); scene.add(dressing.group, skids.mesh, guide.mesh); guide.mesh.visible = false;
      hud ??= createRaceHud({ track, input, root: ctx.root }); hud.show(true); hiddenCar = ctx.car?.mesh || ctx.car?.root || null; if (hiddenCar) hiddenCar.visible = false; wasFov = camera.fov; view = store.view || 0; bindControls();
      if (o.type) begin(); else menu();
    },
    stop() {
      if (phase === "off") return;
      phase = "off"; clearCars(); dressing.dispose(); skids.dispose(); guide.dispose(); dressing = null; hud.closePanel(); hud.film(false); hud.show(false); input?.end?.(); engine?.stop?.(0.3); engine = null; audio?.music?.("off"); if (hiddenCar) hiddenCar.visible = true; if (ctx.hud?.show) ctx.hud.show(false); camera.fov = wasFov; camera.up.copy(UP); camera.updateProjectionMatrix();
    },
    update(dt) {
      if (phase === "off") return;
      dt = Math.min(dt, 0.1); time += dt; smokeT = smokeT > 0 ? smokeT - dt : 0; hitT = Math.max(0, hitT - dt);
      if (phase === "menu") { me.car.step(dt, HOLD); me.car.vx = me.car.vz = 0; pose(me, dt); orbit(dt); dressing.update(dt, camera); sounds(dt); hud.update(null); return; }
      if (input?.pressed?.("Escape") && !hud.panelOpen) { exit(); return; }
      if (phase === "photo") slow = time > 1.5 ? Math.min(1, slow + dt * 0.9) : 0.16;
      const step = dt * slow; simulate(step);
      for (const e of cars) pose(e, step);
      for (let i = 0; i < cars.length; i++) effects(cars[i], cars.length - 1 - i);
      if (smokeT <= 0) smokeT = tier() === "low" ? 0.075 : 0.035;
      swarm?.update(step);
      if (phase === "intro") { if (sweep(dt)) { go("lights"); hud.intro(false); lampOut = 5 * 0.62 + 0.55 + Math.random() * 0.8; } }
      else if (phase === "lights") {
        chase(dt); const n = Math.min(5, Math.floor(time / 0.62)); if (n > lit) { lit = n; dressing.lights(n); hud.lights(n); audio?.play?.("tick", { gain: 0.8 }); }
        if (time > lampOut) { go("race"); dressing.lights(0, true); hud.lights(6); audio?.play?.("power", { gain: 0.8 }); audio?.music?.("tense"); recorder.begin(); if (opts.level !== "hard") guide.mesh.visible = true; }
      } else if (phase === "race") {
        if (input?.hit?.("race-view") || (!input?.button && input?.pressed?.("KeyC"))) { view = (view + 1) % 3; store.view = view; save(); eye.set(1e9, 0, 0); }
        if (input?.hit?.("race-reset") && time > 1) rescue(me);
        if (opts.type === "trial") recorder.record(dt, me.car.pose);
        if (ghost) { const g = player.at(ghost.data, me.progress.lapTime); ghost.view.root.position.set(g[0], g[1], g[2]); ghost.view.root.rotation.set(0, g[3], 0); ghost.view.set({ dt, speed: me.car.speed, pitch: g[4], roll: g[5] }); }
        if (opts.type === "drones" && me.armour <= 0) { fail(); return; }
        chase(dt); if (guide.mesh.visible) guide.update(me.progress.where.i, me.car.speed, profile);
        if (tow > 0.3 && fx && smokeT <= 0.036 && Math.random() < 0.5) { const f = Math.sin(me.car.yaw), g = Math.cos(me.car.yaw), s = (Math.random() - 0.5) * 3; fx.streak(me.car.x + f * 3 + g * s, me.car.y + 0.5 + Math.random(), me.car.z + g * 3 - f * s, -f, 0, -g, 2.4, 0.012, 0.8, 0.85, 0.9); }
      } else if (phase === "photo") { finishShot(); if (time > 3.4) { go("results"); hud.film(false); hud.results(resultView()); } }
      else if (phase === "results") { orbitDrive(dt); if (rowsT(dt) && opts.type === "grandprix" && !result.failed) { result.order = standings(cars); hud.table(resultView().table); } }
      raceHud(dt); skids.update(); dressing.update(step, camera); sounds(dt);
      if (crowd.length && me.progress.where.i > -1) { const p = track.at(0), near = Math.hypot(camera.position.x - p.x, camera.position.z - p.z) < 95; for (const c of crowd) { c.root.visible = near; if (near) c.pose(c.at, dt); } }
    },
    state: () => ({ phase, type: opts.type, level: opts.level, car: opts.car, place, lap: me?.progress.lap, laps: opts.laps, time: me?.progress.time, speed: me?.car.speed, nitro: nitro.level, armour: me?.armour, finished: !!me?.progress.finished, dressing: dressing?.state(), cars: cars.map(e => ({ name: e.name, kind: e.kind, dist: Math.round(e.progress.dist), finished: e.progress.finished })) }),
    /** For tests and the harness. */
    get debug() { return { cars, me, track, rails, dressing, nitro, go, corners, swarm }; },
  };
  return api;
}
