// The battle itself, free of rendering: enemies, projectiles, blasts, assets
// and waves in typed-array pools. Every operation shares it, so the player can
// go from the beach to the cockpit while the same fight carries on.
import { SEA_Y, clamp, rng, heightAt } from "../engine/world-map.js";
import { BUILDINGS } from "../streets.js";

export const KINDS = ["scout", "kamikaze", "bomber", "walker", "lander", "carrier", "emitter"];
export const [SCOUT, KAMIKAZE, BOMBER, WALKER, LANDER, CARRIER, EMITTER] = [0, 1, 2, 3, 4, 5, 6];
//            hit points, speed, hit radius, score, charge given, blast size
const SPEC = [
  { hp: 34, speed: 37, r: 2.1, score: 100, charge: 0.045, blast: 5 },
  { hp: 26, speed: 41, r: 2.0, score: 120, charge: 0.045, blast: 7 },
  { hp: 230, speed: 25, r: 5.2, score: 400, charge: 0.12, blast: 11 },
  { hp: 62, speed: 3.6, r: 1.7, score: 110, charge: 0.04, blast: 4.5 },
  { hp: 260, speed: 9.5, r: 6.5, score: 350, charge: 0.1, blast: 11 },
  { hp: 1500, speed: 8, r: 44, score: 5000, charge: 0.3, blast: 34 },
  { hp: 170, speed: 0, r: 6, score: 500, charge: 0.1, blast: 10 },
];
export const specOf = kind => SPEC[kind];
export const CARRIER_SCALE = 2.3;
// Shield emitters ride on the carrier hull (local x, y, z in metres).
const MOUNTS = [[-26, 8, 26], [26, 8, 26], [-26, 8, -28], [26, 8, -28]];

export const SHOT = { rifle: 0, cannon: 1, bolt: 2, missile: 3, rocket: 4, bomb: 5, grenade: 6, flare: 7, seeker: 8, shell: 9 };
//            speed, life, damage, blast radius, gravity, drag, turn rate
const SHOTS = [
  { speed: 420, life: 0.8, damage: 12, blast: 0, gravity: 0, turn: 0 },
  { speed: 480, life: 1.1, damage: 11, blast: 0, gravity: 0, turn: 0 },
  { speed: 96, life: 3.4, damage: 7, blast: 0, gravity: 0, turn: 0 },
  { speed: 60, life: 6.5, damage: 95, blast: 11, gravity: 0, turn: 2.7, top: 185 },
  { speed: 62, life: 4, damage: 85, blast: 9, gravity: 1.6, turn: 0, top: 120 },
  { speed: 0, life: 14, damage: 190, blast: 17, gravity: 9.81, turn: 0 },
  { speed: 21, life: 2.6, damage: 75, blast: 8.5, gravity: 9.81, turn: 0 },
  { speed: 12, life: 3.2, damage: 0, blast: 0, gravity: 3, turn: 0 },
  { speed: 45, life: 8, damage: 26, blast: 7, gravity: 0, turn: 1.15, top: 88 },
  { speed: 0, life: 12, damage: 34, blast: 9, gravity: 9.81, turn: 0 },
];
export const shotSpec = kind => SHOTS[kind];
export const BY = { player: 1, ally: 2, enemy: 0 };

/** Lazily filled height grid: bullets and drones ask for the ground thousands of times a second. */
export function createGround(world, cx, cz, size = 2400, cell = 4) {
  const n = Math.ceil(size / cell) + 1, data = new Float32Array(n * n).fill(NaN), ox = cx - size / 2, oz = cz - size / 2;
  const at = (i, k) => { const id = k * n + i; let v = data[id]; if (v !== v) v = data[id] = world.heightAt(ox + i * cell, oz + k * cell); return v; };
  return (x, z) => {
    const fx = (x - ox) / cell, fz = (z - oz) / cell, i = Math.floor(fx), k = Math.floor(fz);
    if (!(i >= 0 && k >= 0 && i < n - 1 && k < n - 1)) return world.heightAt(x, z);
    const u = fx - i, v = fz - k;
    return (at(i, k) * (1 - u) + at(i + 1, k) * u) * (1 - v) + (at(i, k + 1) * (1 - u) + at(i + 1, k + 1) * u) * v;
  };
}

const HASH = 1024, CELL = 26;
export function createBattle({ world = { heightAt }, seed = 1, difficulty = 1, max = 96, shots = 512, center = { x: 0, z: 100 }, pace = 1, walls = BUILDINGS } = {}) {
  const rand = rng(seed), ground = createGround(world, center.x, center.z);
  const F = () => new Float32Array(max);
  const E = {
    max, x: F(), y: F(), z: F(), vx: F(), vy: F(), vz: F(), yaw: F(), pitch: F(), roll: F(), hp: F(), full: F(),
    t: F(), cool: F(), phase: F(), flash: F(), mark: F(), tx: F(), ty: F(), tz: F(), ox: F(), oy: F(), oz: F(),
    kind: new Int8Array(max), state: new Int8Array(max), life: new Uint8Array(max), aim: new Int16Array(max), lane: new Int16Array(max),
    step: new Int16Array(max), load: new Int16Array(max), next: new Int16Array(max), gen: new Uint16Array(max), by: new Uint8Array(max),
  };
  const G = () => new Float32Array(shots);
  const P = {
    max: shots, x: G(), y: G(), z: G(), px: G(), py: G(), pz: G(), vx: G(), vy: G(), vz: G(), life: G(), age: G(), damage: G(),
    kind: new Int8Array(shots), on: new Uint8Array(shots), side: new Uint8Array(shots), target: new Int16Array(shots), gen: new Uint16Array(shots), serial: new Uint32Array(shots),
  };
  const heads = new Int16Array(HASH).fill(-1);
  const EVENTS = 512, ring = Array.from({ length: EVENTS }, () => ({ type: "", x: 0, y: 0, z: 0, a: 0, b: 0 }));
  let head = 0, tail = 0, cursor = 0, serial = 0;
  const player = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 1, r: 1, hp: 100, max: 100, mode: "none", alive: true, calm: 9, hurtX: 0, hurtZ: 0, armor: 1 };
  const b = {
    E, P, player, assets: [], friends: [], lanes: [], domes: [], ground, difficulty, pace, rand,
    time: 0, score: 0, kills: 0, allyKills: 0, shotsFired: 0, shotsHit: 0, charge: 0, alive: 0, flying: 0, carrier: -1, damageTaken: 0,
    autoFinish: true, mercy: false, // allies may wound but not kill
  };

  function emit(type, x, y, z, a = 0, c = 0) {
    const e = ring[head]; e.type = type; e.x = x; e.y = y; e.z = z; e.a = a; e.b = c;
    head = (head + 1) % EVENTS;
    if (head === tail) tail = (tail + 1) % EVENTS;
  }
  b.emit = emit;
  /** Hand every event since the last call to fn, oldest first. The object is reused. */
  b.drain = fn => { while (tail !== head) { const e = ring[tail]; tail = (tail + 1) % EVENTS; fn(e); } };

  // ---- targets --------------------------------------------------------
  // aim code: -1 player, 0..999 asset, 1000+ friend.
  function resolveAim(code) {
    if (code >= 1000) { const f = b.friends[code - 1000]; return f && f.active && f.hp > 0 ? f : null; }
    if (code >= 0) { const a = b.assets[code]; return a && a.hp > 0 ? a : null; }
    return player.alive && player.mode !== "none" ? player : null;
  }
  function chooseAim(i) {
    const kind = E.kind[i], x = E.x[i], z = E.z[i];
    const wantPlayer = kind === SCOUT ? (player.mode === "air" ? 0.34 : 0.22) : kind === KAMIKAZE ? 0.2 : kind === WALKER ? 0.3 : kind === LANDER ? 1 : 0;
    if (rand() < wantPlayer && player.alive && player.mode !== "none") {
      if (kind !== WALKER || Math.hypot(player.x - x, player.z - z) < 90) return -1;
    }
    if (kind === WALKER || (kind === SCOUT && rand() < 0.35)) {
      let best = -2, d = kind === WALKER ? 62 : 200;
      for (let k = 0; k < b.friends.length; k++) {
        const f = b.friends[k]; if (!f.active || f.hp <= 0 || f.air) continue;
        const e = Math.hypot(f.x - x, f.z - z) * (0.6 + rand() * 0.8); if (e < d) { d = e; best = 1000 + k; }
      }
      if (best > -2 && rand() < 0.6) return best;
    }
    let best = -1, score = Infinity;
    for (let k = 0; k < b.assets.length; k++) {
      const a = b.assets[k]; if (a.hp <= 0 || a.hidden) continue;
      const d = (Math.hypot(a.x - x, a.z - z) + 40) * (0.45 + rand()) / (a.value || 1);
      if (d < score) { score = d; best = k; }
    }
    return best;
  }

  // ---- spawning -------------------------------------------------------
  b.spawn = (kind, { x = 0, y, z = 0, yaw = 0, lane = -1, load = 5, hp } = {}) => {
    let i = -1;
    for (let k = 0; k < max; k++) if (!E.life[k]) { i = k; break; }
    // A full pool gives up a wreck that is already going under.
    if (i < 0) for (let k = 0; k < max; k++) if (E.life[k] === 3 && k !== b.carrier) { i = k; break; }
    if (i < 0) return -1;
    const s = SPEC[kind];
    E.kind[i] = kind; E.life[i] = 1; E.state[i] = 0; E.x[i] = x; E.z[i] = z;
    E.y[i] = y ?? (kind === WALKER ? ground(x, z) : kind === LANDER ? SEA_Y : Math.max(ground(x, z), SEA_Y) + 70);
    E.yaw[i] = yaw; E.pitch[i] = E.roll[i] = 0;
    const v = kind === WALKER || kind === EMITTER ? 0 : s.speed * 0.7;
    E.vx[i] = Math.sin(yaw) * v; E.vy[i] = 0; E.vz[i] = Math.cos(yaw) * v;
    const tough = kind === CARRIER || kind === EMITTER ? 0.75 + 0.25 * difficulty : 0.8 + 0.2 * difficulty;
    E.hp[i] = E.full[i] = (hp ?? s.hp) * tough;
    E.t[i] = 0; E.cool[i] = 1.2 + rand() * 2.4; E.phase[i] = rand() * Math.PI * 2; E.flash[i] = E.mark[i] = 0;
    E.lane[i] = lane; E.step[i] = 0; E.load[i] = load; E.gen[i]++; E.by[i] = 0;
    E.ox[i] = (rand() - 0.5) * 26; E.oy[i] = rand() * 22; E.oz[i] = (rand() - 0.5) * 26;
    E.aim[i] = -1;
    if (kind === CARRIER) {
      b.carrier = i;
      MOUNTS.forEach((_, m) => { const e = b.spawn(EMITTER, { x, y: E.y[i], z }); if (e >= 0) { E.lane[e] = i; E.step[e] = m; } });
    } else if (kind !== EMITTER) E.aim[i] = chooseAim(i);
    b.alive++;
    emit("spawn", x, E.y[i], z, kind, i);
    return i;
  };
  b.shielded = i => {
    if (E.kind[i] !== CARRIER) return false;
    for (let k = 0; k < max; k++) if (E.life[k] === 1 && E.kind[k] === EMITTER && E.lane[k] === i) return true;
    return false;
  };

  // ---- damage ---------------------------------------------------------
  b.hit = (i, damage, by = BY.player, x = E.x[i], y = E.y[i], z = E.z[i]) => {
    if (E.life[i] !== 1 || !(damage > 0)) return false;
    const kind = E.kind[i];
    if (kind === CARRIER) {
      if (b.shielded(i)) { emit("shield", x, y, z, i, 0); return false; }
      // Allies soften the carrier; the last blow belongs to the player.
      if (by === BY.ally && b.autoFinish) damage = Math.min(damage, Math.max(0, E.hp[i] - E.full[i] * 0.1));
    }
    if (E.mark[i] > 0) damage *= 1.35;
    if (by === BY.ally && b.mercy) damage = Math.min(damage, Math.max(0, E.hp[i] - E.full[i] * 0.12));
    E.hp[i] -= damage; E.flash[i] = 1; E.by[i] = by;
    if (by === BY.player) emit("hitmark", x, y, z, i, damage);
    if (E.hp[i] <= 0) kill(i, by);
    return true;
  };
  function kill(i, by) {
    const kind = E.kind[i], s = SPEC[kind];
    b.alive--;
    if (by === BY.player) { b.kills++; b.score += Math.round(s.score * (0.75 + 0.25 * difficulty)); b.charge = Math.min(1, b.charge + s.charge); }
    else if (by === BY.ally) { b.allyKills++; b.score += Math.round(s.score * 0.35); b.charge = Math.min(1, b.charge + s.charge * 0.3); }
    const high = E.y[i] - Math.max(ground(E.x[i], E.z[i]), SEA_Y) > 8;
    if (kind === CARRIER || (kind <= BOMBER && high && rand() < (kind === BOMBER ? 1 : 0.55))) {
      E.life[i] = 2; E.t[i] = 0; E.state[i] = 0;
      E.ox[i] = (rand() - 0.5) * 7; E.oy[i] = (rand() - 0.5) * 3; E.oz[i] = (rand() - 0.5) * 7;
      emit("wreck", E.x[i], E.y[i], E.z[i], kind, i);
    } else {
      // A holed landing craft goes down where it was hit.
      const afloat = kind === LANDER && ground(E.x[i], E.z[i]) < SEA_Y - 1.5; E.life[i] = afloat ? 3 : 0; if (afloat) { E.t[i] = 0; E.vy[i] = 0; }
      emit("explode", E.x[i], E.y[i], E.z[i], s.blast, kind);
    }
    emit("kill", E.x[i], E.y[i], E.z[i], kind, by);
    if (kind === CARRIER) for (let k = 0; k < max; k++) if (E.life[k] === 1 && E.kind[k] === EMITTER && E.lane[k] === i) { E.life[k] = 0; b.alive--; }
  }
  b.hurtPlayer = (damage, x, z) => {
    if (!player.alive || player.mode === "none") return;
    damage *= (0.62 + 0.38 * difficulty) * player.armor;
    player.hp -= damage; player.calm = 0; player.hurtX = x; player.hurtZ = z; b.damageTaken += damage;
    emit("hurt", x, player.y, z, damage, player.hp);
    if (player.hp <= 0) { player.hp = 0; player.alive = false; emit("down", player.x, player.y, player.z); }
  };
  b.hurtAsset = (k, damage) => {
    const a = b.assets[k]; if (!a || a.hp <= 0) return;
    a.hp = Math.max(0, a.hp - damage * (1 + 0.6 * difficulty)); a.flash = 1;
    b.charge = Math.min(1, b.charge + damage * 0.0004);
    if (a.hp <= 0) emit("lost", a.x, a.y, a.z, k, a.value || 1);
  };
  b.hurtFriend = (f, damage) => {
    if (!f.active || f.hp <= 0) return;
    f.hp -= damage * (0.7 + 0.3 * difficulty); f.calm = 0;
    if (f.hp <= 0) { f.hp = 0; emit("friendDown", f.x, f.y, f.z); }
  };
  /** Area damage with linear falloff. */
  b.blast = (x, y, z, radius, damage, by, loud = 1) => {
    if (loud) emit("explode", x, y, z, radius, by === BY.enemy ? -2 : -1);
    if (by !== BY.enemy) {
      for (let i = 0; i < max; i++) if (E.life[i] === 1) {
        const d = Math.max(0, Math.hypot(E.x[i] - x, E.y[i] - y, E.z[i] - z) - SPEC[E.kind[i]].r);
        if (d < radius) b.hit(i, damage * (1 - 0.7 * d / radius), by, x, y, z);
      }
    } else {
      const d = Math.hypot(player.x - x, player.y - y, player.z - z);
      if (d < radius + player.r) b.hurtPlayer(damage * (1 - 0.7 * Math.min(1, d / (radius + player.r))), x, z);
      for (const f of b.friends) if (f.active && !f.air && Math.hypot(f.x - x, f.y - y, f.z - z) < radius) b.hurtFriend(f, damage * 0.6);
      for (let k = 0; k < b.assets.length; k++) { const a = b.assets[k]; if (a.hp > 0 && Math.hypot(a.x - x, a.z - z) < radius + a.r) b.hurtAsset(k, damage); }
    }
  };

  // ---- projectiles ----------------------------------------------------
  /** Fire along a unit direction. (ivx, ivy, ivz) is the shooter's velocity. Returns the slot. */
  b.fire = (kind, by, x, y, z, dx, dy, dz, ivx = 0, ivy = 0, ivz = 0, target = -1, damage = SHOTS[kind].damage) => {
    const s = SHOTS[kind];
    let i = cursor;
    for (let k = 0; k < shots; k++, i = (i + 1) % shots) if (!P.on[i]) break;
    cursor = (i + 1) % shots;
    P.on[i] = 1; P.kind[i] = kind; P.side[i] = by; P.x[i] = P.px[i] = x; P.y[i] = P.py[i] = y; P.z[i] = P.pz[i] = z;
    P.vx[i] = dx * s.speed + ivx; P.vy[i] = dy * s.speed + ivy; P.vz[i] = dz * s.speed + ivz;
    P.life[i] = s.life; P.age[i] = 0; P.damage[i] = damage; P.target[i] = target; P.gen[i] = target >= 0 ? E.gen[target] : 0; P.serial[i] = ++serial;
    if (by === BY.player) b.shotsFired++;
    emit("shot", x, y, z, kind, i);
    return i;
  };
  function stop(i, type, a = 0) { P.on[i] = 0; emit(type, P.x[i], P.y[i], P.z[i], P.kind[i], a); }
  function burst(i) {
    const s = SHOTS[P.kind[i]];
    P.on[i] = 0;
    emit("burst", P.x[i], P.y[i], P.z[i], P.kind[i], i);
    b.blast(P.x[i], P.y[i], P.z[i], s.blast, P.damage[i], P.side[i]);
  }
  const wallAt = (x, y, z) => {
    if (y > 14 || x * x + z * z > 10500) return false;
    for (const w of walls) if (Math.abs(x - w.x) < w.w / 2 && Math.abs(z - w.z) < w.d / 2 && y < w.h) return true;
    return false;
  };
  b.wallAt = wallAt;

  function rebuildHash() {
    heads.fill(-1);
    for (let i = 0; i < max; i++) if (E.life[i] === 1) {
      const key = ((Math.imul(Math.floor(E.x[i] / CELL), 73856093) ^ Math.imul(Math.floor(E.z[i] / CELL), 19349663)) >>> 0) % HASH;
      E.next[i] = heads[key]; heads[key] = i;
    }
  }
  /** First enemy whose sphere the segment crosses, or -1. */
  function sweep(x0, y0, z0, x1, y1, z1, grow) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, l2 = dx * dx + dy * dy + dz * dz || 1e-6;
    let best = -1, bestT = 2;
    const test = i => {
      const r = SPEC[E.kind[i]].r + grow, t = clamp(((E.x[i] - x0) * dx + (E.y[i] - y0) * dy + (E.z[i] - z0) * dz) / l2, 0, 1);
      let ex = x0 + dx * t - E.x[i], ey = y0 + dy * t - E.y[i], ez = z0 + dz * t - E.z[i];
      if (E.kind[i] === CARRIER) {
        const s = Math.sin(E.yaw[i]), c = Math.cos(E.yaw[i]), lx = ex * c - ez * s, lz = ex * s + ez * c;
        ex = lx / 0.62; ey *= 2.6; ez = lz / 1.08;
      }
      if (ex * ex + ey * ey + ez * ez < r * r && t < bestT) { bestT = t; best = i; }
    };
    if (b.carrier >= 0 && E.life[b.carrier] === 1) {
      test(b.carrier);
      for (let i = 0; i < max; i++) if (E.life[i] === 1 && E.kind[i] === EMITTER) test(i);
    }
    const ax = Math.floor((Math.min(x0, x1) - 8) / CELL), bx = Math.floor((Math.max(x0, x1) + 8) / CELL);
    const az = Math.floor((Math.min(z0, z1) - 8) / CELL), bz = Math.floor((Math.max(z0, z1) + 8) / CELL);
    for (let cx = ax; cx <= bx; cx++) for (let cz = az; cz <= bz; cz++) {
      const key = ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) % HASH;
      for (let i = heads[key]; i >= 0; i = E.next[i]) if (E.kind[i] < CARRIER) test(i);
    }
    return best;
  }
  b.sweep = sweep;

  function steer(i, tx, ty, tz, turn, dt) {
    const v = Math.hypot(P.vx[i], P.vy[i], P.vz[i]) || 1, dx = tx - P.x[i], dy = ty - P.y[i], dz = tz - P.z[i], d = Math.hypot(dx, dy, dz) || 1;
    const top = SHOTS[P.kind[i]].top, nv = Math.min(top, v + top * 1.1 * dt);
    let hx = P.vx[i] / v, hy = P.vy[i] / v, hz = P.vz[i] / v;
    const dot = clamp((hx * dx + hy * dy + hz * dz) / d, -1, 1), angle = Math.acos(dot), k = angle > 1e-3 ? Math.min(1, turn * dt / angle) : 1;
    hx += (dx / d - hx) * k; hy += (dy / d - hy) * k; hz += (dz / d - hz) * k;
    const l = nv / (Math.hypot(hx, hy, hz) || 1);
    P.vx[i] = hx * l; P.vy[i] = hy * l; P.vz[i] = hz * l;
    return d;
  }
  function stepShots(dt) {
    for (let i = 0; i < shots; i++) if (P.on[i]) {
      const kind = P.kind[i], s = SHOTS[kind], hostile = P.side[i] === BY.enemy;
      P.age[i] += dt; P.life[i] -= dt;
      if (P.life[i] <= 0) { if (s.blast && kind !== SHOT.missile) burst(i); else stop(i, "fade"); continue; }
      if (kind === SHOT.missile) {
        const t = P.target[i];
        if (t >= 0 && E.life[t] === 1 && E.gen[t] === P.gen[i]) {
          const eta = Math.min(1.2, Math.hypot(E.x[t] - P.x[i], E.y[t] - P.y[i], E.z[t] - P.z[i]) / 150);
          const d = steer(i, E.x[t] + E.vx[t] * eta, E.y[t] + E.vy[t] * eta, E.z[t] + E.vz[t] * eta, P.age[i] < 0.18 ? 0.4 : s.turn * (1 + P.age[i] * 0.45), dt);
          if (d < SPEC[E.kind[t]].r + 3) { burst(i); if (P.side[i] === BY.player) b.shotsHit++; continue; }
        } else {
          // Lost its target: take the nearest thing in front.
          P.target[i] = nearestAhead(P.x[i], P.y[i], P.z[i], P.vx[i], P.vy[i], P.vz[i], 260, 0.75);
          if (P.target[i] >= 0) P.gen[i] = E.gen[P.target[i]];
          const v = Math.hypot(P.vx[i], P.vy[i], P.vz[i]) || 1, nv = Math.min(s.top, v + s.top * dt); P.vx[i] *= nv / v; P.vy[i] *= nv / v; P.vz[i] *= nv / v;
        }
      } else if (kind === SHOT.seeker) {
        let decoy = -1;
        for (let k = 0; k < shots; k++) if (P.on[k] && P.kind[k] === SHOT.flare && Math.hypot(P.x[k] - P.x[i], P.y[k] - P.y[i], P.z[k] - P.z[i]) < 130) { decoy = k; break; }
        if (decoy >= 0) { if (steer(i, P.x[decoy], P.y[decoy], P.z[decoy], 2.4, dt) < 6) { burst(i); continue; } }
        else if (player.alive && steer(i, player.x, player.y, player.z, s.turn, dt) < player.r + 3) { burst(i); continue; }
      } else if (kind === SHOT.rocket) {
        const v = Math.hypot(P.vx[i], P.vy[i], P.vz[i]) || 1, nv = Math.min(s.top, v + 160 * dt); P.vx[i] *= nv / v; P.vy[i] *= nv / v; P.vz[i] *= nv / v;
      }
      P.vy[i] -= s.gravity * dt;
      P.px[i] = P.x[i]; P.py[i] = P.y[i]; P.pz[i] = P.z[i];
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
      const x = P.x[i], y = P.y[i], z = P.z[i];
      if (!hostile && kind !== SHOT.flare) {
        const e = sweep(P.px[i], P.py[i], P.pz[i], x, y, z, kind === SHOT.cannon ? 0.9 : s.blast ? 0.6 : 0.25);
        if (e >= 0) {
          if (P.side[i] === BY.player) b.shotsHit++;
          if (s.blast) burst(i);
          else { b.hit(e, P.damage[i] * (kind === SHOT.rifle && E.kind[e] === LANDER ? 0.3 : 1), P.side[i], x, y, z); stop(i, "spark", e + 1); }
          continue;
        }
      } else if (hostile) {
        if (kind === SHOT.bolt) {
          let gone = false;
          for (const d of b.domes) if (d.on && inDome(d, x, y, z) && !inDome(d, P.px[i], P.py[i], P.pz[i])) { emit("dome", x, y, z, 0, 0); stop(i, "fade"); gone = true; break; }
          if (gone) continue;
          if (player.alive && player.mode !== "none" && Math.hypot(player.x - x, player.y - y, player.z - z) < player.r + 0.5) { b.hurtPlayer(P.damage[i], P.x[i] - P.vx[i], P.z[i] - P.vz[i]); stop(i, "spark"); continue; }
          for (const f of b.friends) if (f.active && f.hp > 0 && !f.air && Math.abs(f.x - x) < 1 && Math.abs(f.z - z) < 1 && Math.abs(f.y - y) < 1.4) { b.hurtFriend(f, P.damage[i]); stop(i, "spark"); gone = true; break; }
          if (gone) continue;
          for (let k = 0; k < b.assets.length; k++) { const a = b.assets[k]; if (a.hp > 0 && !a.hidden && y < a.y + a.h && Math.abs(a.x - x) < a.r && Math.abs(a.z - z) < a.r) { b.hurtAsset(k, P.damage[i]); stop(i, "spark"); gone = true; break; } }
          if (gone) continue;
        } else if (kind === SHOT.shell) {
          let gone = false;
          for (const d of b.domes) if (d.on && inDome(d, x, y, z)) { emit("dome", x, y, z, 1, 0); P.on[i] = 0; emit("explode", x, y, z, 5, -2); gone = true; break; }
          if (gone) continue;
        }
      }
      if (y < 170) {
        const h = ground(x, z), sea = h < SEA_Y;
        if (y <= (sea ? SEA_Y : h)) {
          P.y[i] = sea ? SEA_Y : h;
          if (kind === SHOT.grenade && P.age[i] < 1.5 && !sea) { P.y[i] += 0.12; P.vy[i] = Math.abs(P.vy[i]) * 0.32; P.vx[i] *= 0.45; P.vz[i] *= 0.45; continue; }
          if (s.blast) burst(i); else stop(i, sea ? "plop" : "dirt");
          continue;
        }
        if (wallAt(x, y, z)) { if (s.blast) burst(i); else stop(i, "dirt"); }
      }
    }
  }
  const inDome = (d, x, y, z) => (x - d.x) ** 2 + (y - d.y) ** 2 + (z - d.z) ** 2 < d.r * d.r;

  function nearestAhead(x, y, z, dx, dy, dz, range, cone) {
    const l = Math.hypot(dx, dy, dz) || 1; let best = -1, score = 1e9;
    for (let i = 0; i < max; i++) if (E.life[i] === 1 && !(E.kind[i] === CARRIER && b.shielded(i))) {
      const ex = E.x[i] - x, ey = E.y[i] - y, ez = E.z[i] - z, d = Math.hypot(ex, ey, ez) || 1;
      if (d - SPEC[E.kind[i]].r > range) continue;
      const c = (ex * dx + ey * dy + ez * dz) / (d * l); if (c < cone) continue;
      const v = d * (1.6 - c) * (1 + (1 - c) * 14); if (v < score) { score = v; best = i; }
    }
    return best;
  }
  /** Best target inside a cone (cosine) and range, used for lock-on and aim help. */
  b.nearestAhead = nearestAhead;
  b.nearest = (x, z, range, filter) => {
    let best = -1, d = range;
    for (let i = 0; i < max; i++) if (E.life[i] === 1 && (!filter || filter(E.kind[i], i))) { const e = Math.hypot(E.x[i] - x, E.z[i] - z); if (e < d) { d = e; best = i; } }
    return best;
  };

  // ---- enemy behaviour --------------------------------------------------
  function bolt(i, t, spread, speed = 96, dy = 0) {
    const eta = Math.hypot(t.x - E.x[i], t.z - E.z[i]) / speed, lead = t === player ? 0.75 : 0;
    const dx = t.x + (t.vx || 0) * eta * lead + (rand() - 0.5) * spread - E.x[i], dz = t.z + (t.vz || 0) * eta * lead + (rand() - 0.5) * spread - E.z[i];
    const ty = t.h ? t.y + t.h * 0.5 : t.y + (t.vy || 0) * eta * lead, ddy = ty + (rand() - 0.5) * spread * 0.6 - E.y[i] - dy, l = 1 / (Math.hypot(dx, ddy, dz) || 1);
    b.fire(SHOT.bolt, BY.enemy, E.x[i] + dx * l * 2, E.y[i] + dy + ddy * l * 2, E.z[i] + dz * l * 2, dx * l, ddy * l, dz * l);
  }
  function cruise(i, tx, ty, tz, speed, accel, dt) {
    const dx = tx - E.x[i], dy = ty - E.y[i], dz = tz - E.z[i], l = speed / (Math.hypot(dx, dy, dz) || 1);
    let ax = dx * l - E.vx[i], ay = dy * l - E.vy[i], az = dz * l - E.vz[i];
    const al = Math.hypot(ax, ay, az), k = Math.min(1, accel / (al * 1.6 || 1)) * 1.6;
    ax *= k; ay *= k; az *= k;
    E.vx[i] += ax * dt; E.vy[i] += ay * dt; E.vz[i] += az * dt;
    const side = (ax * Math.cos(E.yaw[i]) - az * Math.sin(E.yaw[i])) / 16; // + is towards the craft's left
    attitude(i, side, dt);
  }
  function attitude(i, side, dt) {
    const flat = Math.hypot(E.vx[i], E.vz[i]);
    if (flat > 1) {
      const d = Math.atan2(E.vx[i], E.vz[i]) - E.yaw[i];
      E.yaw[i] += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-6 * dt));
    }
    E.pitch[i] += (Math.atan2(E.vy[i], Math.max(flat, 4)) - E.pitch[i]) * (1 - Math.exp(-5 * dt));
    E.roll[i] += (clamp(-side, -1.1, 1.1) - E.roll[i]) * (1 - Math.exp(-4 * dt));
  }
  function separate(i, reach, force, dt) {
    const key = ((Math.imul(Math.floor(E.x[i] / CELL), 73856093) ^ Math.imul(Math.floor(E.z[i] / CELL), 19349663)) >>> 0) % HASH;
    for (let j = heads[key]; j >= 0; j = E.next[j]) if (j !== i) {
      const dx = E.x[i] - E.x[j], dy = E.y[i] - E.y[j], dz = E.z[i] - E.z[j], d = Math.hypot(dx, dy, dz);
      if (d < reach && d > 0.01) { const f = force * (1 - d / reach) / d * dt; E.vx[i] += dx * f; E.vy[i] += dy * f; E.vz[i] += dz * f; }
    }
  }
  function stepScout(i, dt) {
    let t = resolveAim(E.aim[i]);
    if (!t) { E.aim[i] = chooseAim(i); t = resolveAim(E.aim[i]); if (!t) t = b.assets[0] || player; }
    const speed = SPEC[SCOUT].speed * pace, dx = t.x - E.x[i], dz = t.z - E.z[i], d = Math.hypot(dx, dz);
    // Break away when the player lines up behind.
    if (player.mode === "air" && E.state[i] !== 2) {
      const ex = E.x[i] - player.x, ey = E.y[i] - player.y, ez = E.z[i] - player.z, e = Math.hypot(ex, ey, ez);
      if (e < 170 && (ex * player.fx + ey * player.fy + ez * player.fz) / e > 0.975 && E.t[i] > 2.5) { E.state[i] = 2; E.t[i] = 0; }
    }
    const w = E.phase[i] + b.time * 0.7;
    if (E.state[i] === 2) {
      const side = Math.sin(E.phase[i] * 7) > 0 ? 1 : -1, s = Math.sin(E.yaw[i]), c = Math.cos(E.yaw[i]);
      cruise(i, E.x[i] + (s + c * side * 1.1) * 60, E.y[i] + Math.sin(w * 3) * 34, E.z[i] + (c - s * side * 1.1) * 60, speed * 1.12, 34, dt);
      if (E.t[i] > 2.1) { E.state[i] = 0; E.t[i] = 0; }
    } else if (E.state[i] === 1) {
      const s = Math.sin(E.yaw[i]), c = Math.cos(E.yaw[i]);
      cruise(i, E.x[i] + s * 100 + E.ox[i], t.y + 46 + E.oy[i], E.z[i] + c * 100 + E.oz[i], speed, 15, dt);
      if (d > 230 || E.t[i] > 5) { E.state[i] = 0; E.t[i] = 0; if (rand() < 0.5) E.aim[i] = chooseAim(i); }
    } else {
      cruise(i, t.x + E.ox[i] + Math.sin(w) * 20, t.y + (t === player && player.mode === "air" ? Math.sin(w) * 10 : 16 + E.oy[i] * 0.6 + d * 0.13), t.z + E.oz[i] + Math.cos(w * 1.1) * 20, speed, 21, dt);
      if (d < 42) { E.state[i] = 1; E.t[i] = 0; }
      if (E.cool[i] <= 0 && d < 185 && (dx * Math.sin(E.yaw[i]) + dz * Math.cos(E.yaw[i])) / (d || 1) > 0.86) {
        bolt(i, t, 5 + d * 0.035);
        E.load[i]--;
        E.cool[i] = E.load[i] > 0 ? 0.15 : (2.2 + rand() * 2.2) / (0.7 + 0.3 * difficulty);
        if (E.load[i] <= 0) E.load[i] = 3;
      }
    }
    separate(i, 13, 70, dt);
  }
  function stepKamikaze(i, dt) {
    let t = resolveAim(E.aim[i]);
    if (!t) { E.aim[i] = chooseAim(i); t = resolveAim(E.aim[i]) || b.assets[0] || player; }
    const dx = t.x - E.x[i], dz = t.z - E.z[i], d = Math.hypot(dx, dz), ty = t.y + (t.h || 0) * 0.5, speed = SPEC[KAMIKAZE].speed * pace;
    if (E.state[i] === 0) {
      cruise(i, t.x + E.ox[i], ty + 52 + E.oy[i], t.z + E.oz[i], speed, 16, dt);
      if (d < 125) { E.state[i] = 1; E.t[i] = 0; emit("dive", E.x[i], E.y[i], E.z[i], i); }
      separate(i, 12, 60, dt);
    } else {
      const v = Math.min(speed * 1.75, speed * 0.8 + E.t[i] * 34);
      cruise(i, t.x, ty, t.z, v, 48, dt);
      const reach = t === player ? player.r + 3 : (t.r || 1) + 3;
      if (Math.hypot(dx, ty - E.y[i], dz) < reach || (t.h && d < t.r + 1.5 && E.y[i] < t.y + t.h)) {
        E.life[i] = 0; b.alive--;
        b.blast(E.x[i], E.y[i], E.z[i], 9, t === player ? 24 : 38, BY.enemy);
        return;
      }
      if (E.t[i] > 6) { E.state[i] = 0; E.t[i] = 0; }
    }
  }
  function stepBomber(i, dt) {
    let t = resolveAim(E.aim[i]);
    if (!t || t === player) { E.aim[i] = -1; for (let k = 0; k < b.assets.length; k++) if (b.assets[k].hp > 0 && (E.aim[i] < 0 || rand() < 0.4)) E.aim[i] = k; t = resolveAim(E.aim[i]) || b.assets[0] || player; }
    const speed = SPEC[BOMBER].speed * pace, dx = t.x - E.x[i], dz = t.z - E.z[i], d = Math.hypot(dx, dz);
    if (E.state[i] === 0) {
      cruise(i, t.x, t.y + 66 + E.oy[i] * 0.8, t.z, speed, 6, dt);
      if (d < 26) { E.state[i] = 1; E.t[i] = 0; }
    } else {
      cruise(i, E.x[i] + E.vx[i] * 8, t.y + 72 + E.oy[i] * 0.8, E.z[i] + E.vz[i] * 8, speed, 5, dt);
      if (E.t[i] > 7) { E.state[i] = 0; E.t[i] = 0; }
    }
    const fall = Math.sqrt(2 * Math.max(1, E.y[i] - t.y) / 9.81), px = E.x[i] + E.vx[i] * fall, pz = E.z[i] + E.vz[i] * fall;
    if (E.cool[i] <= 0 && Math.hypot(px - t.x, pz - t.z) < 20 + (t.r || 4)) {
      b.fire(SHOT.shell, BY.enemy, E.x[i], E.y[i] - 2, E.z[i], 0, 0, 0, E.vx[i], E.vy[i], E.vz[i]); E.cool[i] = 0.55;
    }
    // Turret and a slow seeker keep the player honest.
    E.tx[i] -= dt; E.ty[i] -= dt;
    const e = Math.hypot(player.x - E.x[i], player.y - E.y[i], player.z - E.z[i]);
    if (player.alive && player.mode !== "none") {
      if (E.tx[i] <= 0 && e < 230) { bolt(i, player, 9); E.load[i]--; E.tx[i] = E.load[i] % 4 ? 0.18 : 2.1; }
      if (E.ty[i] <= 0 && player.mode === "air" && e < 430 && e > 90) {
        const l = 1 / e; b.fire(SHOT.seeker, BY.enemy, E.x[i], E.y[i] + 2, E.z[i], (player.x - E.x[i]) * l, (player.y - E.y[i]) * l + 0.3, (player.z - E.z[i]) * l);
        E.ty[i] = 11 / (0.6 + 0.4 * difficulty); emit("inbound", E.x[i], E.y[i], E.z[i]);
      }
    }
    separate(i, 18, 30, dt);
  }
  function stepWalker(i, dt) {
    let t = resolveAim(E.aim[i]);
    if (!t || E.t[i] > 12) { E.aim[i] = chooseAim(i); E.t[i] = 0; t = resolveAim(E.aim[i]); if (!t) t = b.assets[0] || player; }
    const lane = b.lanes[E.lane[i]], near = Math.hypot(t.x - E.x[i], t.z - E.z[i]);
    let gx = t.x, gz = t.z;
    if (lane && E.step[i] < lane.length && near > 24) {
      [gx, gz] = lane[E.step[i]]; gx += E.ox[i] * 0.16; gz += E.oz[i] * 0.16;
      if (Math.hypot(gx - E.x[i], gz - E.z[i]) < 6) E.step[i]++;
    }
    const range = t.h ? 26 + (t.r || 0) : 34, los = near < range && E.y[i] > SEA_Y - 0.4 && (E.t[i] < 8 || near < 11); // eight seconds of fire, then on up the road
    const dx = gx - E.x[i], dz = gz - E.z[i], d = Math.hypot(dx, dz) || 1, wade = E.y[i] < SEA_Y + 0.2 ? 0.7 : 1;
    const speed = los ? 0 : SPEC[WALKER].speed * wade * (0.85 + 0.15 * difficulty), k = 1 - Math.exp(-4 * dt);
    const weave = Math.sin(b.time * 0.9 + E.phase[i]) * 0.35;
    E.vx[i] += ((dx / d + dz / d * weave) * speed - E.vx[i]) * k; E.vz[i] += ((dz / d - dx / d * weave) * speed - E.vz[i]) * k; E.vy[i] = 0;
    separate(i, 4.2, 26, dt); E.vy[i] = 0;
    const face = los ? Math.atan2(t.x - E.x[i], t.z - E.z[i]) : Math.atan2(E.vx[i], E.vz[i]), turn = face - E.yaw[i];
    E.yaw[i] += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -2.4 * dt, 2.4 * dt);
    let nx = E.x[i] + E.vx[i] * dt, nz = E.z[i] + E.vz[i] * dt;
    if (nx * nx + nz * nz < 10500) for (const w of walls) {
      const hx = w.w / 2 + 1.6, hz = w.d / 2 + 1.6, ax = nx - w.x, az = nz - w.z;
      if (Math.abs(ax) < hx && Math.abs(az) < hz) { if (hx - Math.abs(ax) < hz - Math.abs(az)) nx = w.x + Math.sign(ax || 1) * hx; else nz = w.z + Math.sign(az || 1) * hz; }
    }
    E.x[i] = nx; E.z[i] = nz; E.y[i] = ground(nx, nz) + 1.3;
    E.state[i] = los ? 1 : 0;
    if (los && E.cool[i] <= 0 && Math.abs(turn) < 0.5) {
      if (E.load[i] === 4) emit("charge", E.x[i], E.y[i] + 0.6, E.z[i], i);
      bolt(i, t, 1.2 + near * 0.05, 96, 0.5); E.load[i]--;
      E.cool[i] = E.load[i] > 0 ? 0.2 : (1.9 + rand() * 1.9) / (0.7 + 0.3 * difficulty);
      if (E.load[i] <= 0) E.load[i] = 4;
    }
  }
  function stepLander(i, dt) {
    if (E.state[i] === 0) {
      const lane = b.lanes[E.lane[i]], gx = lane ? lane[0][0] : center.x, gz = lane ? lane[0][1] : center.z;
      const dx = gx - E.x[i], dz = gz - E.z[i], d = Math.hypot(dx, dz) || 1, k = 1 - Math.exp(-0.8 * dt), v = SPEC[LANDER].speed * (d < 40 ? 0.6 : 1);
      E.vx[i] += (dx / d * v - E.vx[i]) * k; E.vz[i] += (dz / d * v - E.vz[i]) * k;
      E.x[i] += E.vx[i] * dt; E.z[i] += E.vz[i] * dt;
      const turn = Math.atan2(E.vx[i], E.vz[i]) - E.yaw[i]; E.yaw[i] += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
      E.y[i] = SEA_Y + 0.5 + Math.sin(b.time * 1.1 + E.phase[i]) * 0.25; E.pitch[i] = Math.sin(b.time * 0.9 + E.phase[i]) * 0.03 + 0.03;
      if (ground(E.x[i] + Math.sin(E.yaw[i]) * 7, E.z[i] + Math.cos(E.yaw[i]) * 7) > SEA_Y - 0.35 || d < 5) { E.state[i] = 1; E.t[i] = 0; E.vx[i] = E.vz[i] = 0; emit("ramp", E.x[i], E.y[i], E.z[i], i); }
    } else if (E.t[i] > 1.6 && E.load[i] > 0 && E.cool[i] <= 0) {
      const s = Math.sin(E.yaw[i]), c = Math.cos(E.yaw[i]);
      const w = b.spawn(WALKER, { x: E.x[i] + s * 9 + (rand() - 0.5) * 3, z: E.z[i] + c * 9 + (rand() - 0.5) * 3, yaw: E.yaw[i], lane: E.lane[i], load: 4 });
      if (w >= 0) { E.step[w] = 1; E.load[i]--; }
      E.cool[i] = 1.1;
    } else if (E.load[i] <= 0 && E.cool[i] <= 0) {
      const t = resolveAim(-1);
      if (t && Math.hypot(t.x - E.x[i], t.z - E.z[i]) < 120) bolt(i, t, 7, 96, 3);
      E.cool[i] = 0.9 + rand();
    }
  }
  function stepCarrier(i, dt) {
    const a = E.phase[i] + b.time * 0.018, cx = E.tx[i] || (E.tx[i] = E.x[i]), cz = E.tz[i] || (E.tz[i] = E.z[i]);
    const gx = cx + Math.sin(a * 2) * 60, gz = cz + Math.cos(a) * 40;
    E.vx[i] += (clamp((gx - E.x[i]) * 0.05, -8, 8) - E.vx[i]) * (1 - Math.exp(-0.4 * dt)); E.vz[i] += (clamp((gz - E.z[i]) * 0.05, -8, 8) - E.vz[i]) * (1 - Math.exp(-0.4 * dt));
    E.x[i] += E.vx[i] * dt; E.z[i] += E.vz[i] * dt; E.y[i] += Math.sin(b.time * 0.4) * 0.6 * dt;
    const turn = Math.atan2(center.x - E.x[i], center.z - E.z[i]) + 1.2 - E.yaw[i]; E.yaw[i] += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -0.06 * dt, 0.06 * dt);
    E.roll[i] = Math.sin(b.time * 0.3) * 0.02;
    const near = Math.hypot(player.x - E.x[i], player.y - E.y[i], player.z - E.z[i]);
    if (E.cool[i] <= 0) {
      E.cool[i] = 0.22 + (E.load[i]-- % 6 ? 0 : 2.4 / (0.6 + 0.4 * difficulty));
      if (player.alive && player.mode === "air" && near < 330) bolt(i, player, 14, 96, -9);
    }
    E.oy[i] -= dt;
    if (E.oy[i] <= 0) {
      E.oy[i] = 15 / (0.6 + 0.4 * difficulty);
      let drones = 0; for (let k = 0; k < max; k++) if (E.life[k] === 1 && E.kind[k] < BOMBER) drones++;
      if (drones < 7 && (b.sorties = (b.sorties || 0) + 1) < 9) { for (let k = 0; k < 3; k++) b.spawn(k === 2 ? KAMIKAZE : SCOUT, { x: E.x[i] + (k - 1) * 14, y: E.y[i] - 16, z: E.z[i], yaw: E.yaw[i] }); emit("launch", E.x[i], E.y[i], E.z[i]); }
      if (player.alive && player.mode === "air" && near < 600) { b.fire(SHOT.seeker, BY.enemy, E.x[i], E.y[i] + 14, E.z[i], 0, 1, 0); emit("inbound", E.x[i], E.y[i], E.z[i]); }
    }
  }
  function stepEmitter(i) {
    const c = E.lane[i], m = MOUNTS[E.step[i]], s = Math.sin(E.yaw[c]), k = Math.cos(E.yaw[c]);
    E.x[i] = E.x[c] + m[0] * k + m[2] * s; E.y[i] = E.y[c] + m[1]; E.z[i] = E.z[c] - m[0] * s + m[2] * k;
    E.vx[i] = E.vx[c]; E.vz[i] = E.vz[c]; E.yaw[i] = E.yaw[c];
  }
  function stepWreck(i, dt) {
    const big = E.kind[i] === CARRIER;
    E.vy[i] -= (big ? 2.1 : 9.81) * dt; E.vx[i] *= Math.exp(-0.25 * dt); E.vz[i] *= Math.exp(-0.25 * dt);
    E.x[i] += E.vx[i] * dt; E.y[i] += E.vy[i] * dt; E.z[i] += E.vz[i] * dt;
    if (big) { E.pitch[i] = Math.min(0.42, E.pitch[i] + 0.045 * dt); E.roll[i] += 0.05 * dt; } else { E.yaw[i] += E.ox[i] * dt; E.pitch[i] += E.oy[i] * dt; E.roll[i] += E.oz[i] * dt; }
    const step = big ? 0.42 : 9;
    if (E.t[i] > (E.state[i] + 1) * step) { E.state[i]++; emit("explode", E.x[i] + (rand() - 0.5) * 50, E.y[i] + (rand() - 0.5) * 12, E.z[i] + (rand() - 0.5) * 60, 9 + rand() * 9, -3); }
    const h = ground(E.x[i], E.z[i]), floor = Math.max(h, SEA_Y);
    if (E.y[i] < floor + (big ? -4 : 0.5) || E.t[i] > 20) {
      E.life[i] = h < SEA_Y - 1.5 ? 3 : 0; E.t[i] = 0; E.state[i] = 0;
      if (big && !E.life[i] && b.carrier === i) b.carrier = -1;
      emit(h < SEA_Y ? "plunge" : "crash", E.x[i], floor, E.z[i], SPEC[E.kind[i]].blast * 0.8, E.kind[i]);
    }
  }
  /** Under water: the wreck loses its way, settles and rolls until the seabed or the dark takes it. */
  function stepSunk(i, dt) {
    const big = E.kind[i] === CARRIER, k = Math.exp(-1.9 * dt), sink = big ? -3.4 : -1.7; E.vx[i] *= k; E.vz[i] *= k; E.vy[i] = sink + (E.vy[i] - sink) * k;
    E.x[i] += E.vx[i] * dt; E.y[i] += E.vy[i] * dt; E.z[i] += E.vz[i] * dt; const r = big ? 0.035 : 0.3; E.roll[i] += r * dt; E.pitch[i] += (0.5 - E.pitch[i]) * dt * (big ? 0.1 : 0.4);
    if (E.y[i] < ground(E.x[i], E.z[i]) - (big ? 6 : 0) || E.y[i] < SEA_Y - (big ? 34 : 16) || E.t[i] > 15) { E.life[i] = 0; if (b.carrier === i) b.carrier = -1; }
  }
  const STEP = [stepScout, stepKamikaze, stepBomber, stepWalker, stepLander, stepCarrier, stepEmitter];

  function tick(dt) {
    b.time += dt; b.flying = 0;
    rebuildHash();
    for (let i = 0; i < max; i++) {
      if (!E.life[i]) continue;
      E.t[i] += dt; E.flash[i] = Math.max(0, E.flash[i] - dt * 7); E.mark[i] = Math.max(0, E.mark[i] - dt);
      if (E.life[i] === 2) { stepWreck(i, dt); continue; }
      if (E.life[i] === 3) { stepSunk(i, dt); continue; }
      E.cool[i] -= dt;
      const kind = E.kind[i];
      STEP[kind](i, dt);
      if (kind <= BOMBER && E.life[i]) {
        b.flying++;
        E.x[i] += E.vx[i] * dt; E.y[i] += E.vy[i] * dt; E.z[i] += E.vz[i] * dt;
        const floor = Math.max(ground(E.x[i], E.z[i]), SEA_Y) + (kind === KAMIKAZE && E.state[i] ? 1 : 9);
        if (E.y[i] < floor) { E.y[i] = floor; E.vy[i] = Math.max(E.vy[i], 5); }
      }
      const floating = E.kind[i];
      if (!Number.isFinite(E.x[i] + E.y[i] + E.z[i] + E.vx[i] + E.vy[i] + E.vz[i] + E.yaw[i]) && E.life[i]) { if (E.life[i] === 1) b.alive--; E.life[i] = 0; emit("fault", 0, 0, 0, floating); }
    }
    stepShots(dt);
    for (const a of b.assets) a.flash = Math.max(0, (a.flash || 0) - dt * 3);
    player.calm += dt;
    if (player.alive && player.calm > 4.5) player.hp = Math.min(player.max, player.hp + 14 * dt);
    b.charge = Math.min(1, b.charge + dt / 260);
  }
  b.step = dt => {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    const n = Math.ceil(dt * 60 - 1e-4);
    for (let i = 0; i < n; i++) tick(dt / n);
  };

  /** Where a bomb released now would land (constant-impact point). */
  b.impact = (x, y, z, vx, vy, vz, out) => {
    for (let i = 0; i < 90; i++) {
      vy -= 9.81 * 0.1; x += vx * 0.1; y += vy * 0.1; z += vz * 0.1;
      const h = Math.max(ground(x, z), SEA_Y);
      if (y <= h) { out.x = x; out.y = h; out.z = z; return true; }
    }
    return false;
  };
  /** Lead point for a projectile of the given speed. */
  b.lead = (i, x, y, z, vx, vy, vz, speed, out) => {
    const rx = E.x[i] - x, ry = E.y[i] - y, rz = E.z[i] - z, wx = E.vx[i] - vx, wy = E.vy[i] - vy, wz = E.vz[i] - vz;
    const a = wx * wx + wy * wy + wz * wz - speed * speed, h = rx * wx + ry * wy + rz * wz, c = rx * rx + ry * ry + rz * rz, disc = h * h - a * c;
    const t = Math.abs(a) < 1e-3 || disc < 0 ? Math.sqrt(c) / speed : Math.max(0, (-h - Math.sqrt(disc)) / a);
    out.x = E.x[i] + wx * t; out.y = E.y[i] + wy * t; out.z = E.z[i] + wz * t;
    return t;
  };
  b.danger = () => {
    let worst = 0;
    for (const a of b.assets) if (a.core) worst = Math.max(worst, 1 - a.hp / a.max);
    return clamp(worst * 0.75 + b.alive / 70 + (player.alive ? (1 - player.hp / player.max) * 0.2 : 0.35), 0, 1);
  };
  b.addAsset = a => { const asset = { hp: a.max || 400, max: 400, r: 6, h: 6, y: ground(a.x, a.z), value: 1, flash: 0, ...a }; asset.hp = asset.max; b.assets.push(asset); return asset; };
  return b;
}

/**
 * Wave runner. waves: [{title, text, groups: [{kind, n, at, every, x, z, y, spread, yaw, lane, lanes, load}], allies?}]
 * update(dt) -> "" | "wave" | "clear" | "won" | "lost".
 */
export function createWaves(battle, waves, { rest = 7, first = 4 } = {}) {
  const w = { index: -1, total: waves.length, timer: first, resting: true, pending: 0, done: false, lost: false, clock: 0, spec: null };
  let left = [];
  w.update = dt => {
    if (w.done) return "";
    w.clock += dt;
    if (battle.assets.some(a => a.core && a.hp <= 0)) { w.done = w.lost = true; return "lost"; }
    if (w.resting) {
      w.timer -= dt;
      if (w.timer > 0) return "";
      w.index++; w.resting = false; w.clock = 0; w.spec = waves[w.index];
      left = w.spec.groups.map(g => ({ g, n: g.scale === false ? g.n : Math.max(1, Math.round(g.n * (0.55 + 0.45 * battle.difficulty))), next: g.at || 0, i: 0 }));
      w.pending = left.reduce((n, l) => n + l.n, 0);
      return "wave";
    }
    for (const l of left) while (l.n > 0 && w.clock >= l.next) {
      const g = l.g, r = battle.rand, s = g.spread ?? 30, lane = g.lanes ? g.lanes[l.i % g.lanes.length] : g.lane ?? -1;
      const at = g.points ? g.points[l.i % g.points.length] : [g.x, g.z];
      const x = at[0] + (r() - 0.5) * s, z = at[1] + (r() - 0.5) * s;
      const id = battle.spawn(g.kind, { x, z, y: g.y === undefined ? undefined : g.y + (r() - 0.5) * Math.min(s, 24), yaw: g.yaw ?? Math.atan2(-x, -z), lane, load: g.load ?? (g.kind === WALKER ? 4 : g.kind === LANDER ? 5 : 3) });
      if (id < 0) break; // pool full: hold the rest back
      l.n--; l.i++; w.pending--; l.next += g.every ?? 0.6;
    }
    if (w.pending <= 0 && battle.alive <= 0) {
      if (w.index + 1 >= waves.length) { w.done = true; return "won"; }
      w.resting = true; w.timer = waves[w.index + 1].rest ?? rest;
      return "clear";
    }
    return "";
  };
  w.skipRest = () => { if (w.resting) w.timer = Math.min(w.timer, 0.1); };
  return w;
}
