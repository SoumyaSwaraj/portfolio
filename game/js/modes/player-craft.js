// The player's aircraft: controls, model, sound, trails and chase camera around
// one flight model. Shared by the trials and every operation.
import { clamp } from "../engine/world-map.js";
import { createFlight, createChaseCamera, CRAFT } from "../engine/flight.js";
import { createAircraft } from "../engine/aircraft.js";

const pref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

/** Flight buttons common to all modes; armed adds the weapons. */
export function bindFlight(input, { armed = true, swap = false } = {}) {
  input.begin("flight", { lock: false });
  if (armed) {
    input.button("fire", "Fire", "fire", { keys: ["Space"], mouse: 0, pad: 7 });
    input.button("missile", "Missile", "a", { keys: ["KeyF"], mouse: 2, pad: 5 });
    input.button("bomb", "Bomb", "b", { keys: ["KeyB"], pad: 0 });
    input.button("flare", "Flares", "c", { keys: ["KeyX"], pad: 1 });
  }
  input.button("boost", "Boost", armed ? "e" : "fire", { keys: armed ? ["ShiftLeft", "ShiftRight"] : ["ShiftLeft", "ShiftRight", "Space"], pad: 6 });
  input.button("roll", "Roll", armed ? "d" : "b", { keys: ["KeyQ", "KeyE"], pad: 2 });
  input.button("back", "Behind", armed ? "f" : "c", { keys: ["KeyC"], pad: 11 });
  input.button("brake", "Slow", armed ? "top2" : "a", { keys: ["KeyZ"], pad: 4 });
  if (swap) input.button("swap", "On foot", "top1", { keys: ["KeyP"], pad: 3 });
}

export function createPlayerCraft(ctx, kind) {
  const { scene, camera, quality, input, fx, audio } = ctx, reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const flight = createFlight(kind), s = flight.state, model = createAircraft(kind, { quality }), chase = createChaseCamera(camera, CRAFT[kind]), spec = CRAFT[kind];
  const I = { pitch: 0, roll: 0, yaw: 0, throttle: 0.7, boost: false, brake: false, aim: null, assist: true, trick: 0 }, aim = { x: 0, y: 0, z: 1 };
  const tips = [fx.trail("vapour"), fx.trail("vapour")];
  let tail = null, sound = audio?.loop(kind), throttle = 0.75;
  scene.add(model.root);

  function read(dt) {
    const axes = input.axes(), ptr = input.pointer, keys = input.device === "keys"; let roll = 0, pitch = 0;
    if (keys) {
      roll = (input.held("KeyD") || input.held("ArrowRight") ? 1 : 0) - (input.held("KeyA") || input.held("ArrowLeft") ? 1 : 0);
      pitch = (input.held("ArrowUp") ? 1 : 0) - (input.held("ArrowDown") ? 1 : 0);
      throttle = clamp(throttle + ((input.held("KeyW") ? 1 : 0) - (input.held("KeyS") ? 1 : 0)) * dt * 0.7, 0, 1);
    } else { roll = axes.ix; pitch = -axes.iz; throttle += ((s.grounded ? 1 : 0.8) - throttle) * Math.min(1, dt * 2); }
    if (pref("swaraj-invert", "") === "on") pitch = -pitch;
    I.roll = roll; I.pitch = pitch; I.boost = input.down("boost"); I.brake = input.down("brake"); I.throttle = I.brake ? Math.min(throttle, 0.1) : throttle;
    I.trick = input.hit("roll") ? (keys ? (input.held("KeyQ") ? -1 : 1) : roll < 0 ? -1 : 1) : 0;
    // The aircraft flies towards the mouse; keys take over the moment they are used.
    I.aim = null;
    if (keys && !roll && !pitch && !s.grounded && !I.trick && !input.down("back")) {
      const m = camera.matrixWorld.elements, dead = v => Math.abs(v) < 0.05 ? 0 : v - Math.sign(v) * 0.05, nx = dead(ptr.nx) * 0.85, ny = -dead(ptr.ny) * 0.7;
      if (nx || ny) { const ax = -m[8] + m[0] * nx + m[4] * ny, ay = -m[9] + m[1] * nx + m[5] * ny, az = -m[10] + m[2] * nx + m[6] * ny, l = Math.hypot(ax, ay, az); aim.x = ax / l; aim.y = ay / l; aim.z = az / l; I.aim = aim; }
    }
  }
  function draw(dt, wear) {
    model.root.position.set(s.x, s.y, s.z); model.root.quaternion.set(s.qx, s.qy, s.qz, s.qw);
    model.set({ throttle: s.boosting ? 1 : s.power * 0.85, pitch: s.pitchIn, roll: s.rollIn, yaw: s.yawIn, gear: s.gear, damage: s.alive ? wear * 0.8 : 1, speed: s.speed, dt }); model.root.updateMatrixWorld();
    sound?.set({ gain: s.alive ? 0.62 : 0.2, rpm: s.rpm, load: s.power, boost: s.boosting ? 1 : 0, speed: s.speed });
    // Wingtip vapour when pulling hard, smoke when hurt, exhaust heat, spray and dust close to the surface.
    const pull = clamp((Math.abs(s.g) - 2.4) / 2.5, 0, 1), half = spec.span / 2;
    for (let i = 0; i < 2; i++) { const k = i ? half : -half; if (pull > 0.05) tips[i].push(s.x + s.rx * k, s.y + s.ry * k, s.z + s.rz * k, pull); else if (tips[i].n > 0) { tips[i].end(); tips[i] = fx.trail("vapour"); } }
    if (wear > 0.5 || !s.alive) { tail ||= fx.trail("damage"); tail.push(s.x - s.fx * 3, s.y - s.fy * 3, s.z - s.fz * 3, clamp((wear - 0.4) * 1.6, 0, 1)); } else if (tail) { tail.end(); tail = null; }
    if (s.boosting || kind === "jet") for (const ex of model.exhausts) { const e = ex.matrixWorld.elements, k = s.boosting ? 1 : 0.25; fx.glow(e[12] - s.fx * 0.5, e[13] - s.fy * 0.5, e[14] - s.fz * 0.5, 1.3 * k + 0.5, 7 * k, 4 * k, 2.6 * k); if (s.boosting && kind === "jet") fx.streak(e[12] - s.fx * 0.2, e[13] - s.fy * 0.2, e[14] - s.fz * 0.2, s.fx, s.fy, s.fz, 4.2, 0.42, 5, 3, 3.6); }
    if (s.agl < 9 && s.speed > 20 && !s.grounded && Math.random() < dt * 34) fx.dust(s.x - s.vx * 0.08, s.ground + 0.2, s.z - s.vz * 0.08, { size: 1.4, tint: s.overSea ? [0.95, 1, 1.04] : null, vx: s.vx * 0.12, vz: s.vz * 0.12, vy: s.overSea ? 2.4 : 1, alpha: 0.3 });
  }
  return {
    kind, spec, flight, state: s, model, chase, input: I,
    place(o, world) { flight.place(o, world); throttle = 0.75; chase.reset(); },
    show(on) { model.root.visible = on; if (on) sound ||= audio?.loop(kind); else { sound?.stop(0.5); sound = null; } },
    /** One frame: controls, physics, model, sound. The camera follows when follow is true. */
    update(dt, { world, wear = 0, shake = 0, follow = true }) {
      read(dt); ctx.autopilot?.(I, s); flight.step(dt, I, world); draw(dt, wear);
      if (shake) { chase.shake(shake); input.rumble(shake, 120); }
      if (follow) { chase.update(dt, s, { lookBack: input.down("back"), reduced, world }); camera.updateMatrixWorld(); }
    },
    clearSmoke() { tail?.end(); tail = null; },
    /** Screen offset of the point the nose is pointing at, or null when out of view. */
    nose(width, height, out) {
      const L = camera.matrixWorldInverse.elements, q = camera.projectionMatrix.elements, x = s.x + s.fx * 420, y = s.y + s.fy * 420, z = s.z + s.fz * 420, vz = L[2] * x + L[6] * y + L[10] * z + L[14];
      if (vz > -1 || input.down("back")) return null;
      out.x = q[0] * (L[0] * x + L[4] * y + L[8] * z + L[12]) / -vz * width / 2; out.y = -q[5] * (L[1] * x + L[5] * y + L[9] * z + L[13]) / -vz * height / 2; return out;
    },
    dispose() { sound?.stop(0.4); for (const t of tips) t.end(); tail?.end(); model.dispose(); },
  };
}
