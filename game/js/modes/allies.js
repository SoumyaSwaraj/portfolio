// Friends in the fight. Residents and soldiers hold cover, spot, repair, carry
// ammunition and pick each other (and the player) up. Two hero teams answer the
// charged call: they clear most of the field, then leave the last blow to the player.
// Pure simulation: the view reads `units`, the sim reads them as battle.friends.
import { SEA_Y, clamp } from "../engine/world-map.js";
import { SCOUT, BOMBER, WALKER, LANDER, CARRIER, EMITTER, SHOT, BY, specOf } from "./battle-sim.js";

export const TEAMS = {
  cloud: {
    name: "AWS Defense Force", call: "Inbound. Scaling to meet demand.", done: "Demand met. Scaling down. The last one is yours.",
    squads: [
      { id: "ec2", name: "EC2", line: "EC2 on station. Heavy guns running.", role: "Heavy guns" },
      { id: "lambda", name: "Lambda", line: "Lambda invoked.", role: "Pop-up strikes" },
      { id: "s3", name: "S3 Shield", line: "S3 Shield up. Nothing gets lost in here.", role: "Protective dome" },
    ],
  },
  claude: {
    name: "Claude Super Team", call: "We're here. Let's think this through, quickly.", done: "That's the pattern broken. Finish it, you've got this.",
    squads: [
      { id: "opus", name: "Opus", line: "Opus: I see the whole board. Marking the chain.", role: "Strategist" },
      { id: "sonnet", name: "Sonnet", line: "Sonnet: one shot, one line.", role: "Precision ace" },
      { id: "haiku", name: "Haiku", line: "Haiku: in, out, done.", role: "Lightning scout" },
    ],
  },
};
const RESIDENTS = ["Mira", "Tomas", "Otto", "Rhea", "Bram", "Nia", "Soren", "Lea", "Pia", "Hugo", "Rafi"];
const SPOT = { 0: "scout, straight up", 1: "diver coming in", 2: "bomber overhead", 3: "walker on foot", 4: "landing craft", 5: "the carrier", 6: "shield emitter" };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * posts: [{x, z, yaw?}] cover positions; depot, bell: {x, z}; residents, soldiers: head counts;
 * dome: {x, z, r} what S3 Shield protects; from: [x, z] where hero craft come in.
 */
export function createAllies(battle, { posts = [], depot = null, bell = null, residents = 4, soldiers = 3, dome = null, from = [0, 900], height = battle.ground } = {}) {
  const { E, rand } = battle, units = battle.friends;
  units.length = 0;
  const make = () => {
    const u = { active: false, team: "", id: "", name: "", role: "", craft: "", air: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, hp: 100, max: 100, action: "idle", aimYaw: 0, aimPitch: 0, target: -1, gen: 0, cool: 0, t: 0, state: "hold", post: -1, load: false, job: null, speed: 0, grounded: true, calm: 9, r: 0.8, n: 0, seed: rand() };
    units.push(u); return u;
  };
  const crew = Array.from({ length: 24 }, make);
  const taken = new Array(posts.length).fill(false);
  const h = { team: "", phase: "", t: 0, start: 0, quota: 0, finisher: -1, uses: 0, auto: false, ship: null, shipX: 0, shipZ: 0, tick: 0, spoke: 0 };
  let boost = 0, spotCool = 3, revive = 0, medic = null;

  function put(u, team, name, role, x, z) {
    Object.assign(u, { active: true, team, id: "", name, role, craft: "", air: false, x, z, y: height(x, z), vx: 0, vy: 0, vz: 0, yaw: Math.PI, pitch: 0, roll: 0, hp: team === "soldier" ? 130 : 100, max: team === "soldier" ? 130 : 100, action: "idle", target: -1, cool: rand() * 2, t: 0, state: "hold", post: -1, load: false, grounded: true, calm: 9, speed: 0 });
    return u;
  }
  const residentRoles = ["repair", "runner", "spotter", "bell", "rifle", "medic", "rifle", "repair"];
  function muster() {
    for (let i = 0; i < residents; i++) { const p = posts[(i * 2) % Math.max(1, posts.length)] || { x: 0, z: 0 }; put(crew[i], "resident", RESIDENTS[i % RESIDENTS.length], residentRoles[i % residentRoles.length], p.x + rand() * 4 - 2, p.z + rand() * 4 - 2); }
    for (let i = 0; i < soldiers; i++) { const p = posts[(i * 2 + 1) % Math.max(1, posts.length)] || { x: 0, z: 0 }; put(crew[residents + i], "soldier", `Guard ${i + 1}`, i === soldiers - 1 && soldiers > 2 ? "medic" : "rifle", p.x + rand() * 4 - 2, p.z + rand() * 4 - 2); }
  }
  muster();

  // ---- movement and aim ---------------------------------------------------
  function go(u, x, z, speed, dt, stop = 0.8) {
    const dx = x - u.x, dz = z - u.z, d = Math.hypot(dx, dz), k = 1 - Math.exp(-7 * dt), v = d > stop ? Math.min(speed, d * 2.5) : 0;
    u.vx += (dx / (d || 1) * v - u.vx) * k; u.vz += (dz / (d || 1) * v - u.vz) * k;
    let nx = u.x + u.vx * dt, nz = u.z + u.vz * dt;
    if (battle.wallAt(nx, u.y + 1, nz)) { // slide round the corner that is closer to the goal
      if (!battle.wallAt(u.x + Math.sign(dx || 1) * speed * dt, u.y + 1, u.z)) { nx = u.x + Math.sign(dx || 1) * speed * dt; nz = u.z; }
      else if (!battle.wallAt(u.x, u.y + 1, u.z + Math.sign(dz || 1) * speed * dt)) { nx = u.x; nz = u.z + Math.sign(dz || 1) * speed * dt; }
      else { nx = u.x - dz / (d || 1) * speed * dt; nz = u.z + dx / (d || 1) * speed * dt; }
    }
    u.x = nx; u.z = nz; u.y = Math.max(height(nx, nz), SEA_Y - 0.6);
    u.speed = Math.hypot(u.vx, u.vz);
    if (u.speed > 0.4) u.yaw += wrap(Math.atan2(u.vx, u.vz) - u.yaw) * (1 - Math.exp(-9 * dt));
    return d <= stop + 0.4;
  }
  function look(u, x, y, z, dt) {
    const yaw = Math.atan2(x - u.x, z - u.z);
    u.yaw += wrap(yaw - u.yaw) * (1 - Math.exp(-8 * dt)); u.aimYaw = yaw;
    u.aimPitch = Math.atan2(y - u.y - 1.4, Math.hypot(x - u.x, z - u.z));
  }
  const valid = u => u.target >= 0 && E.life[u.target] === 1 && E.gen[u.target] === u.gen;
  function acquire(u, range) {
    let best = -1, score = 1e9;
    for (let i = 0; i < E.max; i++) if (E.life[i] === 1 && E.kind[i] < CARRIER) {
      const d = Math.hypot(E.x[i] - u.x, E.y[i] - u.y, E.z[i] - u.z); if (d > range) continue;
      const v = d * (E.mark[i] > 0 ? 0.6 : 1) * (E.kind[i] === WALKER ? 0.75 : 1) * (0.9 + 0.2 * u.seed); if (v < score) { score = v; best = i; }
    }
    u.target = best; if (best >= 0) u.gen = E.gen[best];
    return best;
  }
  const lead = { x: 0, y: 0, z: 0 };
  function shoot(u, spread, damage, kind = SHOT.rifle) {
    const i = u.target, y = u.y + 1.4;
    battle.lead(i, u.x, y, u.z, 0, 0, 0, 420, lead);
    const dx = lead.x - u.x + (rand() - 0.5) * spread, dy = lead.y - y + (rand() - 0.5) * spread, dz = lead.z - u.z + (rand() - 0.5) * spread, l = 1 / (Math.hypot(dx, dy, dz) || 1);
    battle.fire(kind, BY.ally, u.x + dx * l * 0.9, y + dy * l * 0.9, u.z + dz * l * 0.9, dx * l, dy * l, dz * l, 0, 0, 0, -1, damage);
    u.action = "fire"; u.n++;
  }
  function combat(u, dt, range, rate, burst, spread, damage) {
    u.cool -= dt;
    if (!valid(u) || (u.n === 0 && u.cool < -1.5)) acquire(u, range);
    if (u.target < 0) { if (u.cool < 0) u.action = "idle"; return false; }
    look(u, E.x[u.target], E.y[u.target], E.z[u.target], dt);
    if (u.cool <= 0) {
      if (Math.hypot(E.x[u.target] - u.x, E.z[u.target] - u.z) > range) { u.target = -1; return false; }
      shoot(u, spread, damage * (u.team === "cloud" ? 1 : 0.7));
      if (u.n >= burst) { u.n = 0; u.cool = (1.1 + rand() * 1.4) / (1 + boost); } else u.cool = rate;
    } else if (u.cool > 0.2) u.action = "aim";
    return true;
  }
  function takePost(u) {
    let best = -1, d = 1e9;
    const foe = battle.nearest(u.x, u.z, 160, k => k === WALKER || k === LANDER);
    for (let i = 0; i < posts.length; i++) if (!taken[i] || u.post === i) {
      const p = posts[i], e = Math.hypot(p.x - u.x, p.z - u.z) + (foe >= 0 ? Math.abs(Math.hypot(E.x[foe] - p.x, E.z[foe] - p.z) - 38) * 0.8 : 0);
      if (e < d) { d = e; best = i; }
    }
    if (best !== u.post) { if (u.post >= 0) taken[u.post] = false; u.post = best; if (best >= 0) taken[best] = true; }
  }

  // ---- residents and soldiers ----------------------------------------------
  function stepCrew(u, dt) {
    u.t += dt; u.calm += dt;
    if (u.hp <= 0) {
      if (u.state !== "down") { u.state = "down"; u.t = 0; u.action = "fall"; u.vx = u.vz = u.speed = 0; if (medic === u) medic = null; }
      if (u.t > 16) { u.hp = u.max * 0.6; u.state = "hold"; u.action = "idle"; battle.emit("revived", u.x, u.y, u.z, units.indexOf(u)); }
      return;
    }
    if (u.calm > 5) u.hp = Math.min(u.max, u.hp + 9 * dt);
    const p = battle.player;
    // Someone goes to a fallen player, always the closest free pair of hands.
    if (medic === u) {
      if (p.alive || p.mode === "air") { medic = null; revive = 0; }
      else if (go(u, p.x, p.z, 6.4, dt, 1.4)) { u.action = "point"; revive += dt; if (revive > 2.2) { p.alive = true; p.hp = p.max * 0.6; p.calm = 0; revive = 0; medic = null; battle.emit("revive", p.x, p.y, p.z, units.indexOf(u)); } }
      else u.action = "idle";
      return;
    }
    if (u.job && u.job.hp <= 0 && u.role !== "repair") u.job = null;
    if (u.role === "medic") {
      const hurt = crew.find(o => o !== u && o.active && o.state === "down" && Math.hypot(o.x - u.x, o.z - u.z) < 70);
      if (hurt) { if (go(u, hurt.x, hurt.z, 5.6, dt, 1.2)) { u.action = "point"; u.n += dt; if (u.n > 1.8) { u.n = 0; hurt.hp = hurt.max * 0.8; hurt.state = "hold"; hurt.action = "idle"; battle.emit("revived", hurt.x, hurt.y, hurt.z, units.indexOf(hurt)); } } else u.action = "idle"; return; }
    }
    if (u.role === "repair") {
      let job = null, worst = 0.85;
      for (const a of battle.assets) if (a.max && !a.hidden && a.hp / a.max < worst && Math.hypot(a.x - u.x, a.z - u.z) < 90) { worst = a.hp / a.max; job = a; }
      if (job) {
        const a = Math.atan2(u.x - job.x, u.z - job.z), r = job.r + 1.6;
        if (go(u, job.x + Math.sin(a) * r, job.z + Math.cos(a) * r, 5, dt, 1.2)) {
          look(u, job.x, job.y + 1, job.z, dt); u.action = "throw"; job.hp = Math.min(job.max, Math.max(job.hp, 1) + (8 + 6 * boost) * dt);
          u.n += dt; if (u.n > 0.55) { u.n = 0; battle.emit("repair", job.x + (u.x - job.x) * 0.6, u.y + 1, job.z + (u.z - job.z) * 0.6); }
        } else u.action = "idle";
        return;
      }
    }
    if (u.role === "runner" && depot && p.mode === "foot" && p.alive && (p.low || u.load)) {
      if (!u.load) { if (go(u, depot.x, depot.z, 6.2, dt, 1.5)) u.load = true; }
      else if (go(u, p.x, p.z, 6.2, dt, 2)) { u.load = false; p.low = false; battle.emit("resupply", u.x, u.y + 1, u.z, units.indexOf(u)); }
      u.action = "idle"; return;
    }
    if (u.role === "bell" && bell && u.state === "bell") {
      if (go(u, bell.x, bell.z, 5.8, dt, 1.4)) { u.action = "wave"; if (u.t > 0.9) { u.t = 0; if (++u.n > 5) { u.n = 0; u.state = "hold"; } else battle.emit("bell", bell.x, height(bell.x, bell.z) + 3, bell.z); boost = 0.5; } }
      return;
    }
    const near = battle.nearest(u.x, u.z, 9, k => k === WALKER);
    if (near >= 0 && u.state !== "fallback") { u.state = "fallback"; u.t = 0; }
    if (u.state === "fallback") {
      if (near < 0 || u.t > 3) u.state = "hold";
      else { go(u, u.x * 2 - E.x[near], u.z * 2 - E.z[near], 5.4, dt); u.action = "idle"; return; }
    }
    if (u.post < 0 || u.t > 14) { takePost(u); u.t = 0; }
    const post = posts[u.post];
    if (post && !go(u, post.x + (u.seed - 0.5) * 2.4, post.z + (u.seed - 0.5) * 1.6, 5.2, dt, 1.4)) { u.action = "idle"; u.cool -= dt; return; }
    u.vx *= Math.exp(-9 * dt); u.vz *= Math.exp(-9 * dt);
    const pro = u.team === "soldier";
    if (!combat(u, dt, pro ? 95 : 72, pro ? 0.12 : 0.26, pro ? 5 : 3, pro ? 4 : 6, pro ? 3.4 : 2.6) && post?.yaw !== undefined) u.yaw += wrap(post.yaw - u.yaw) * (1 - Math.exp(-3 * dt));
  }

  // ---- heroes --------------------------------------------------------------
  const free = () => crew.find(u => !u.active) || crew[23];
  function drop(squad, x, z, alt) {
    const u = free();
    put(u, h.team, squad.name, squad.id, x, z);
    u.id = squad.id; u.hp = u.max = 900; u.y = alt; u.vy = h.team === "claude" ? -46 : -9; u.grounded = false; u.state = "drop"; u.action = h.team === "claude" ? "fly" : "fall"; u.cool = 0.4; u.air = true;
    return u;
  }
  function craft(kind, x, y, z) { const u = free(); put(u, h.team, "", "craft", x, z); u.craft = kind; u.air = true; u.y = y; u.grounded = false; u.hp = u.max = 9999; return u; }
  /** Bring in a hero team at a point worth defending. Returns false when one is already here. */
  function call(team, x, z, auto = false) {
    if (h.phase || !TEAMS[team]) return false;
    Object.assign(h, { team, phase: "inbound", t: 0, start: battle.alive, quota: 0, finisher: -1, uses: h.uses + 1, auto, shipX: x, shipZ: z, tick: 0, spoke: 0 });
    battle.charge = 0;
    const d = Math.hypot(from[0] - x, from[1] - z) || 1, ux = (from[0] - x) / d, uz = (from[1] - z) / d, ground = Math.max(height(x, z), SEA_Y);
    if (team === "cloud") h.ship = craft("gunship", x + ux * 330, ground + 70, z + uz * 330);
    else for (let i = 0; i < 3; i++) { const c = craft("interceptor", x + ux * 620 + (i - 1) * 26 * -uz, ground + 80 + (i === 1 ? 6 : 0), z + uz * 620 + (i - 1) * 26 * ux); c.n = i; c.yaw = Math.atan2(-ux, -uz); }
    battle.emit("hero", x, ground, z, team === "cloud" ? 0 : 1, 0);
    return true;
  }
  const reserve = () => Math.max(1, Math.ceil(Math.max(h.start, h.quota) * 0.18));
  const may = () => battle.alive > reserve();
  function strongest(x, z, range) {
    let best = -1, v = 0;
    for (let i = 0; i < E.max; i++) if (E.life[i] === 1 && !(E.kind[i] === CARRIER && battle.shielded(i))) {
      const d = Math.hypot(E.x[i] - x, E.z[i] - z); if (d > range) continue;
      const s = (specOf(E.kind[i]).score + E.hp[i]) / (60 + d) * (E.mark[i] > 0 ? 1.4 : 1); if (s > v) { v = s; best = i; }
    }
    return best;
  }
  function land(u, dt) {
    u.vy -= (h.team === "claude" ? 0 : 6) * dt; u.y += u.vy * dt;
    const g = Math.max(height(u.x, u.z), SEA_Y);
    if (h.team === "cloud" && u.y - g < 7) u.vy = Math.max(u.vy, -3.4); // rope slows the last metres
    if (u.y <= g) { u.y = g; u.vy = 0; u.grounded = true; u.air = false; u.state = "hold"; u.t = 0; battle.emit("heroland", u.x, g, u.z, h.team === "claude" ? 1 : 0, units.indexOf(u)); if (h.team === "claude") battle.blast(u.x, g, u.z, 8, 60, BY.ally, 0); }
  }
  function stepHero(u, dt) {
    u.t += dt; u.cool -= dt;
    if (u.state === "drop") return land(u, dt);
    if (h.phase !== "fight") { u.action = "cheer"; u.vx = u.vz = u.speed = 0; return; }
    const p = battle.player;
    if (u.id === "ec2") {
      if (!valid(u)) acquire(u, 210);
      if (u.target < 0) { u.action = "idle"; return; }
      look(u, E.x[u.target], E.y[u.target], E.z[u.target], dt);
      if (Math.hypot(E.x[u.target] - u.x, E.z[u.target] - u.z) > 70) go(u, E.x[u.target], E.z[u.target], 4, dt, 50); else u.vx = u.vz = u.speed = 0;
      if (u.cool <= 0 && may()) { shoot(u, 1.5, 17, SHOT.cannon); u.cool = 0.085; if (u.n > 26) { u.n = 0; u.cool = 0.7; } }
      u.action = u.cool < 0.2 ? "fire" : "aim";
    } else if (u.id === "lambda") {
      // Invoked, runs once, gone: appears beside a cluster, strikes and scales to zero.
      if (u.state === "strike") { u.action = "fire"; if (u.t > 0.75) { battle.emit("popout", u.x, u.y + 1, u.z); u.state = "idle"; u.y = -900; u.cool = 1.15 + rand() * 0.7; u.air = true; } return; }
      if (u.cool <= 0 && may()) {
        let best = -1, crowd = 0;
        for (let i = 0; i < E.max; i++) if (E.life[i] === 1 && E.kind[i] < CARRIER) { let n = 1; for (let k = 0; k < E.max; k++) if (k !== i && E.life[k] === 1 && Math.hypot(E.x[k] - E.x[i], E.y[k] - E.y[i], E.z[k] - E.z[i]) < 13) n++; if (n > crowd) { crowd = n; best = i; } }
        if (best < 0) { u.cool = 0.4; return; }
        const x = E.x[best], y = E.y[best], z = E.z[best], a = rand() * 6.28;
        u.x = x + Math.cos(a) * 5; u.z = z + Math.sin(a) * 5; const g = Math.max(height(u.x, u.z), SEA_Y); u.y = y - g > 6 ? y - 1 : g; u.grounded = y - g <= 6;
        look(u, x, y, z, 1); u.yaw = u.aimYaw; u.state = "strike"; u.t = 0; u.vx = u.vz = 0;
        battle.emit("popup", u.x, u.y + 1, u.z, units.indexOf(u)); battle.blast(x, y, z, 10, 130, BY.ally);
      } else if (u.state !== "strike") u.y = -900;
    } else if (u.id === "s3") {
      const d = dome || { x: h.shipX, z: h.shipZ, r: 24 };
      if (go(u, d.x + 3, d.z + 3, 6, dt, 2)) {
        u.action = "wave";
        if (!battle.domes[0]) battle.domes[0] = { x: 0, y: 0, z: 0, r: 0, on: false };
        const s = battle.domes[0]; if (!s.on) battle.emit("domeup", d.x, height(d.x, d.z), d.z, d.r);
        s.x = d.x; s.y = height(d.x, d.z); s.z = d.z; s.r = d.r; s.on = true;
        for (const a of battle.assets) if (a.hp > 0 && Math.hypot(a.x - d.x, a.z - d.z) < d.r + a.r) a.hp = Math.min(a.max, a.hp + 12 * dt);
      }
    } else if (u.id === "opus") {
      go(u, p.mode === "foot" ? p.x + 5 : h.shipX, p.mode === "foot" ? p.z + 4 : h.shipZ, 5, dt, 6);
      u.action = u.cool > 1.6 ? "point" : "aim";
      if (u.links?.length) {
        u.linkT -= dt;
        while (u.links.length && u.linkT <= 0) { const i = u.links.shift(); u.linkT += 0.13; if (E.life[i] === 1) { battle.emit("link", u.lx, u.ly, u.lz, i, 0); u.lx = E.x[i]; u.ly = E.y[i]; u.lz = E.z[i]; if (may() || E.kind[i] === EMITTER) { battle.hit(i, E.kind[i] === BOMBER || E.kind[i] === LANDER ? 170 : 110, BY.ally); battle.emit("explode", u.lx, u.ly, u.lz, 3.5, -2); } } }
      } else if (u.cool <= 0) {
        const links = []; let x = u.x, y = u.y, z = u.z;
        for (let n = 0; n < 6; n++) { let best = -1, d = n ? 130 : 330; for (let i = 0; i < E.max; i++) if (E.life[i] === 1 && !links.includes(i) && !(E.kind[i] === CARRIER && battle.shielded(i))) { const e = Math.hypot(E.x[i] - x, E.y[i] - y, E.z[i] - z); if (e < d) { d = e; best = i; } } if (best < 0) break; links.push(best); E.mark[best] = 6; x = E.x[best]; y = E.y[best]; z = E.z[best]; }
        if (links.length) { look(u, E.x[links[0]], E.y[links[0]], E.z[links[0]], 1); battle.emit("chain", u.x, u.y + 1.6, u.z, links.length); u.lx = u.x; u.ly = u.y + 1.6; u.lz = u.z; }
        u.links = links; u.linkT = 0.7; u.cool = 2.7;
      }
    } else if (u.id === "sonnet") {
      const i = strongest(u.x, u.z, 420);
      if (i < 0) { u.action = "idle"; return; }
      look(u, E.x[i], E.y[i], E.z[i], dt); u.action = "aim"; u.vx = u.vz = u.speed = 0;
      if (u.cool <= 0 && (may() || E.kind[i] === EMITTER || E.kind[i] === CARRIER)) { battle.emit("lance", u.x, u.y + 1.45, u.z, i, units.indexOf(u)); battle.hit(i, 235, BY.ally); u.cool = 1.05; u.action = "fire"; }
    } else if (u.id === "haiku") {
      if (!valid(u)) { u.target = battle.nearest(u.x, u.z, 160, k => k === WALKER || k === SCOUT || k === LANDER); if (u.target >= 0) u.gen = E.gen[u.target]; }
      if (u.target < 0) { u.action = "cheer"; return; }
      const i = u.target, dx = E.x[i] - u.x, dy = E.y[i] - u.y - 1, dz = E.z[i] - u.z, d = Math.hypot(dx, dy, dz) || 1, v = Math.min(52, d * 9 + 8);
      const k = 1 - Math.exp(-10 * dt); u.vx += (dx / d * v - u.vx) * k; u.vy += (dy / d * v - u.vy) * k; u.vz += (dz / d * v - u.vz) * k;
      u.x += u.vx * dt; u.y = Math.max(u.y + u.vy * dt, Math.max(height(u.x, u.z), SEA_Y)); u.z += u.vz * dt; u.yaw = Math.atan2(dx, dz); u.grounded = false; u.speed = v; u.action = "fly";
      if (d < 4.5 && u.cool <= 0) { if (may()) battle.hit(i, 80, BY.ally); battle.emit("slash", E.x[i], E.y[i], E.z[i], i); u.cool = 0.16; u.target = -1; for (let j = 0; j < E.max; j++) if (E.life[j] === 1 && Math.hypot(E.x[j] - u.x, E.z[j] - u.z) < 130) E.mark[j] = Math.max(E.mark[j], 2); }
    }
  }
  function stepCraft(u, dt) {
    u.t += dt; u.cool -= dt;
    let gx, gy, gz, speed;
    const ground = Math.max(height(h.shipX, h.shipZ), SEA_Y);
    if (u.craft === "gunship") {
      const a = u.t * 0.24;
      if (h.phase === "inbound") { gx = h.shipX; gz = h.shipZ; gy = ground + 21; const d = Math.hypot(gx - u.x, gz - u.z); speed = clamp(d * 0.85, 3, 85); }
      else if (h.phase === "out") { gx = from[0]; gz = from[1]; gy = ground + 140; speed = 60; }
      else { gx = h.shipX + Math.sin(a) * 62; gz = h.shipZ + Math.cos(a) * 62; gy = ground + 40; speed = 17; }
    } else {
      const a = u.t * 0.85 + u.n * 2.1, r = 190 + u.n * 25;
      if (h.phase === "out") { gx = -from[0]; gz = -from[1] * 2; gy = ground + 260; speed = 170; }
      else if (u.t < 5.2) { gx = u.x + Math.sin(u.yaw) * 300; gz = u.z + Math.cos(u.yaw) * 300; gy = ground + 46 + u.n * 5; speed = 165; }
      else { gx = h.shipX + Math.sin(a) * r; gz = h.shipZ + Math.cos(a) * r * 0.8; gy = ground + 75 + Math.sin(a * 1.7) * 30; speed = 125; }
    }
    const dx = gx - u.x, dy = gy - u.y, dz = gz - u.z, d = Math.hypot(dx, dy, dz) || 1, k = 1 - Math.exp(-(u.craft === "gunship" ? 1.6 : 1.9) * dt);
    const ox = u.vx, oz = u.vz;
    u.vx += (dx / d * speed - u.vx) * k; u.vy += (dy / d * speed - u.vy) * k; u.vz += (dz / d * speed - u.vz) * k;
    u.x += u.vx * dt; u.y += u.vy * dt; u.z += u.vz * dt;
    const v = Math.hypot(u.vx, u.vz), ship = u.craft === "gunship";
    if (v > 2) u.yaw += wrap(Math.atan2(u.vx, u.vz) - u.yaw) * (1 - Math.exp(-(ship ? 1.4 : 5) * dt));
    const side = ((u.vx - ox) * Math.cos(u.yaw) - (u.vz - oz) * Math.sin(u.yaw)) / Math.max(dt, 1e-3);
    u.roll += (clamp(-side * (ship ? 0.03 : 0.022), -1.2, 1.2) - u.roll) * (1 - Math.exp(-3 * dt));
    u.pitch += ((ship ? clamp(-v * 0.004, -0.25, 0.1) : Math.atan2(u.vy, Math.max(v, 10))) - u.pitch) * (1 - Math.exp(-3 * dt));
    if (h.phase !== "out" && u.cool <= 0 && may()) {
      if (!valid(u)) acquire(u, 260);
      if (u.target >= 0) { shoot(u, 5, 13, SHOT.cannon); u.cool = 0.075; if (u.n % 30 === 0) u.cool = 0.9; if (!ship && u.n % 45 === 1) battle.fire(SHOT.missile, BY.ally, u.x, u.y - 1, u.z, Math.sin(u.yaw), -0.1, Math.cos(u.yaw), u.vx, u.vy, u.vz, u.target); }
      else u.cool = 0.4;
    }
  }
  function stepHeroes(dt) {
    if (!h.phase) return;
    h.t += dt;
    h.quota = Math.max(h.quota, battle.alive);
    const squads = TEAMS[h.team].squads;
    if (h.phase === "inbound" && h.t > (h.team === "cloud" ? 5.4 : 3.6)) {
      h.phase = "fight"; h.t = 0;
      const y = Math.max(height(h.shipX, h.shipZ), SEA_Y);
      if (h.team === "cloud") [[0, 3, 2], [0, -4, 1], [1, 2, -4], [1, -2, -3], [2, 0, 0]].forEach(([s, x, z]) => drop(squads[s], h.shipX + x, h.shipZ + z, h.ship.y - 2));
      else squads.forEach((s, i) => drop(s, h.shipX + (i - 1) * 7, h.shipZ + (i % 2) * 5, y + 85 + i * 22));
      battle.emit("hero", h.shipX, y, h.shipZ, h.team === "cloud" ? 0 : 1, 1);
    } else if (h.phase === "fight") {
      if (h.spoke < 3 && h.t > 1.6 + h.spoke * 2.6) battle.emit("squad", h.shipX, 0, h.shipZ, h.team === "cloud" ? 0 : 1, h.spoke++);
      if ((h.t > 9 && !may()) || h.t > 27) {
        h.phase = "handover"; h.t = 0;
        h.finisher = strongest(battle.player.x, battle.player.z, 2000);
        if (h.finisher >= 0) E.mark[h.finisher] = 25;
        battle.emit("handover", h.shipX, 0, h.shipZ, h.finisher, h.team === "cloud" ? 0 : 1);
      }
    } else if (h.phase === "handover" && h.t > 4) {
      h.phase = "out"; h.t = 0;
      for (const u of crew) if (u.active && u.team === h.team && !u.craft) { battle.emit("popout", u.x, u.y + 1, u.z); u.active = false; }
      if (battle.domes[0]) battle.domes[0].on = false;
    } else if (h.phase === "out" && h.t > 8) { for (const u of crew) if (u.active && u.team === h.team) u.active = false; h.phase = ""; h.ship = null; battle.emit("heroout", 0, 0, 0); }
  }

  return {
    units, heroes: h, call,
    get boost() { return boost; },
    ring() { const u = crew.find(o => o.active && o.role === "bell" && o.hp > 0); if (u && bell) { u.state = "bell"; u.t = 0; u.n = 0; } },
    ready: () => battle.charge >= 1 && !h.phase,
    /** Sentence for a spotted enemy kind. */
    phrase: kind => SPOT[kind] || "contact",
    step(dt) {
      if (!(dt > 0)) return;
      dt = Math.min(dt, 0.1);
      boost = Math.max(0, boost - dt * 0.03);
      const p = battle.player;
      if (!p.alive && p.mode !== "air" && !medic) { let d = 140; for (const u of crew) if (u.active && !u.craft && u.hp > 0 && (u.team === "resident" || u.team === "soldier")) { const e = Math.hypot(u.x - p.x, u.z - p.z); if (e < d) { d = e; medic = u; } } revive = 0; }
      spotCool -= dt;
      if (spotCool <= 0) {
        spotCool = 6.5;
        const u = crew.find(o => o.active && o.role === "spotter" && o.hp > 0), i = u ? strongest(u.x, u.z, 260) : -1;
        if (i >= 0) { E.mark[i] = 7; u.action = "point"; u.cool = 1.2; battle.emit("spot", E.x[i], E.y[i], E.z[i], i, units.indexOf(u)); }
      }
      for (const u of crew) if (u.active) { if (u.craft) stepCraft(u, dt); else if (TEAMS[u.team]) stepHero(u, dt); else stepCrew(u, dt); }
      stepHeroes(dt);
      battle.mercy = (h.phase === "fight" || h.phase === "handover") && !may();
    },
  };
}
