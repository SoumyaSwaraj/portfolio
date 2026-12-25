import * as THREE from "three";
import { L, surfaceMaterial } from "../engine/materials.js";
import { Shape } from "../engine/shape.js";
import { townSigns } from "../engine/signs.js";
import { buildHouse, IRON, OAK, OAK_DARK } from "../engine/architecture.js";
import { GUILD_PLOT, BIRD_PLOT } from "../streets.js";
export { GUILD_PLOT, BIRD_PLOT };

const WEAPONS = [
  { id: "sword", name: "Oak practice sword", blurb: "Balanced reach and a steady guard." },
  { id: "spear", name: "Ash spear", blurb: "Long reach, slower recovery." },
  { id: "staff", name: "Willow staff", blurb: "Quick taps and easy movement." },
  { id: "saber", name: "Guild saber and buckler", blurb: "Short blade, strongest block." },
  { id: "bow", name: "Yew hunting bow", blurb: "Ranged shots. Weak in a clinch." },
];

const RESIDENTS = [
  { id: "otto", name: "Otto", role: "Archivist", line: "A patient bout. I wait for the opening." },
  { id: "soren", name: "Soren", role: "Studio clerk", line: "I press forward. Guard if you can." },
  { id: "bram", name: "Bram", role: "Caretaker", line: "Steady feet. The square can wait a minute." },
  { id: "rhea", name: "Rhea", role: "Guild keeper", line: "Racks are open. Sparring is optional." },
];

const solid = geometry => {
  const m = new THREE.Mesh(geometry, surfaceMaterial());
  m.castShadow = m.receiveShadow = true;
  return m;
};

function groundY(host, x, z) {
  if (typeof host.groundHeight === "function") return host.groundHeight(x, z, 0) || 0;
  if (typeof host.sampleTerrain === "function") return host.sampleTerrain(x, z) || 0;
  return 0;
}

/** Practice arms leaning in a rack, blades up. */
function weaponRack(S) {
  S.use(L.oak, OAK, { ground: 0.5 });
  for (const c of [-1, 1]) S.box(c * 0.85, 0.62, 0, 0.08, 1.24, 0.1, { bevel: 0.01 }).box(c * 0.85, 0.05, 0.12, 0.1, 0.1, 0.56, { bevel: 0.01 });
  for (const y of [0.34, 1.1]) S.box(0, y, 0.04, 1.8, 0.07, 0.09, { bevel: 0.01 });
  for (let i = 0; i < 7; i++) {
    const x = -0.68 + i * 0.226, spear = i % 3 === 1, long = spear ? 2.1 : 1.1;
    S.push(x, 0.12, 0.2, 0, -0.14).use(L.oak, spear ? 0x8a7050 : 0x4a3524, { ground: 0 }).rod(0, 0, 0, 0, spear ? long : 0.24, 0, 0.016, 6);
    if (!spear) S.use(L.brass, 0x8f7440, { ground: 0 }).box(0, 0.25, 0, 0.2, 0.03, 0.04, { bevel: 0.008 });
    S.use(L.metal, 0xa9adb0, { ground: 0 }).box(0, spear ? long + 0.11 : 0.25 + long / 2, 0, spear ? 0.055 : 0.045, spear ? 0.26 : long, 0.008).pop();
  }
}
/** Straw butt on an easel with painted rings. */
function archeryTarget(S) {
  S.use(L.oak, OAK, { ground: 0.5 });
  for (const c of [-1, 1]) S.rod(c * 0.62, 0, 0.2, c * 0.2, 1.75, -0.08, 0.035, 5);
  S.rod(0, 0, -0.8, 0, 1.7, -0.1, 0.035, 5);
  S.push(0, 1.02, 0, 0, Math.PI / 2 - 0.15).use(L.oak, 0xb39a62, { ground: 0 }).drum(0, -0.12, 0, 0.62, 0.62, 0.2, 22, { bottom: true });
  [0xe6dfcf, 0x26282b, 0x3a5d78, 0x9a3329, 0xc9a13e].forEach((tint, i) => S.use(L.canvas, tint, { ground: 0 }).drum(0, 0.08 + i * 0.002, 0, 0.58 - i * 0.115, 0.58 - i * 0.115, 0.002, 22));
  S.pop();
}

function buildHall(host) {
  const group = new THREE.Group(), { x, z, w, d } = GUILD_PLOT, S = new Shape();
  group.name = "wg-guild-hall";
  group.position.set(x, groundY(host, x, z), z);
  const hall = buildHouse({ id: "guild", name: "Weapons Guild", kind: "inn", style: "timber", roof: "steep", palette: 2, cols: 3, rows: 3, floors: 2, w, d, h: 6.4, look: { closed: true, boxes: false } }, { signs: townSigns()?.rect });
  group.add(solid(hall.geometry));
  S.push(-3.6, 0, d / 2 + 0.55); weaponRack(S); S.pop();
  S.push(3.7, 0, d / 2 + 0.95, 0.2); archeryTarget(S); S.pop();
  S.use(L.metal, IRON, { ground: 0 }).rod(1.35, 2.75, d / 2, 1.35, 2.75, d / 2 + 0.2, 0.02, 5);
  group.add(solid(S.geometry()));
  group.userData.triangles = hall.triangles + S.triangles;
  townSigns()?.flush();
  return group;
}

function buildLawn(host) {
  const group = new THREE.Group(), S = new Shape(), clay = new Shape();
  group.name = "wg-bird-lawn";
  group.position.set(BIRD_PLOT.x, groundY(host, BIRD_PLOT.x, BIRD_PLOT.z), BIRD_PLOT.z);
  // Launching line: two posts, a rail and low white boards around the lawn.
  S.use(L.oak, OAK, { ground: 0.5 });
  for (const c of [-1, 1]) S.box(c * 5.4, 1.1, -4.6, 0.18, 2.2, 0.18, { bevel: 0.02 });
  S.box(0, 2.15, -4.6, 11.1, 0.12, 0.12, { bevel: 0.015 });
  for (let i = 0; i < 9; i++) S.use(L.canvas, i % 2 ? 0x9a3329 : 0xe4dcc8, { ground: 0, sway: 0.3, seed: i * 9 }).quad([-4.7 + i * 1.1, 1.72, -4.6], [-4.3 + i * 1.1, 1.72, -4.6], [-4.2 + i * 1.1, 2.1, -4.6], [-4.8 + i * 1.1, 2.1, -4.6]).quad([-4.3 + i * 1.1, 1.72, -4.6], [-4.7 + i * 1.1, 1.72, -4.6], [-4.8 + i * 1.1, 2.1, -4.6], [-4.2 + i * 1.1, 2.1, -4.6]);
  for (const [ax, bx, z] of [[-6.6, 6.6, 5.6], [-6.6, 6.6, -5.6]]) for (let x = ax; x <= bx; x += 1.65) S.use(L.paint, 0xe2dccd, { ground: 0.7, dirt: 0.15 }).box(x, 0.24, z, 0.07, 0.48, 0.07);
  for (const z of [5.6, -5.6]) S.box(0, 0.42, z, 13.3, 0.06, 0.04);
  S.use(L.oak, OAK_DARK, { ground: 0.4 }).box(-4.6, 0.3, -3.6, 0.9, 0.6, 0.5, { bevel: 0.02 });
  group.add(solid(S.geometry()));
  clay.use(L.limestone, 0xc4622c, { ground: 0 }).lathe(0, 0, 0, [[0.03, 0], [0.2, 0.02], [0.27, 0.07], [0.24, 0.12], [0.02, 0.15]], 18);
  const disc = clay.geometry();
  group.userData.clays = [[-1.4, 1.7, 0.4], [1.6, 2.1, -0.8]].map(([x, y, z]) => { const m = solid(disc); m.position.set(x, y, z); m.rotation.set(0.35, 0, 0.2); m.userData.y = y; group.add(m); return m; });
  group.userData.triangles = S.triangles + clay.triangles * 2;
  return group;
}

function wallsForPlot() {
  const { x, z, w, d } = GUILD_PLOT;
  const hw = w / 2;
  const hd = d / 2;
  return [
    { minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z - hd + 0.42, minY: 0, maxY: 4.4 },
    { minX: x - hw, maxX: x - hw + 0.42, minZ: z - hd, maxZ: z + hd, minY: 0, maxY: 4.4 },
    { minX: x + hw - 0.42, maxX: x + hw, minZ: z - hd, maxZ: z + hd, minY: 0, maxY: 4.4 },
    { minX: x - hw, maxX: x + hw, minZ: z + hd - 0.42, maxZ: z + hd, minY: 0, maxY: 4.4 },
    ...[-5.4, 5.4].map(dx => ({
      minX: BIRD_PLOT.x + dx - 0.09, maxX: BIRD_PLOT.x + dx + 0.09,
      minZ: BIRD_PLOT.z - 4.69, maxZ: BIRD_PLOT.z - 4.51, minY: 0, maxY: 2.2,
    })),
  ];
}

export function createGuild(host = {}) {
  const scene = host.scene || null;
  let hall = null;
  let lawn = null;
  let open = false;
  let rank = 0;
  let lastResult = null;
  let weaponId = "sword";
  let pendingEncounter = null;
  let root = null;
  let seenCombat = null;

  if (scene) {
    hall = buildHall(host);
    lawn = buildLawn(host);
    scene.add(hall);
    scene.add(lawn);
  }

  function lock(on) {
    host.setControlLock?.(!!on);
  }

  function ensureUi() {
    if (root || typeof document === "undefined") return;
    root = document.createElement("div");
    root.className = "wg-root wg-hall hidden";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Weapons Guild");
    root.innerHTML = `
      <div class="wg-sheet">
        <p class="wg-kicker">West yard · optional bouts</p>
        <h2 class="wg-title">Weapons Guild</h2>
        <p class="wg-note">Walk the racks, pick a practice weapon, and spar only if you want to. Clay birds wait on the east lawn.</p>
        <p class="wg-rank" data-wg="rank">Rank 0</p>
        <div class="wg-weapons" data-wg="weapons"></div>
        <div class="wg-residents" data-wg="residents"></div>
        <div class="wg-actions">
          <button type="button" class="wg-btn wg-btn-ghost" data-wg-act="leave">Leave the hall</button>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    const weapons = root.querySelector("[data-wg=weapons]");
    WEAPONS.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wg-card";
      btn.dataset.weapon = item.id;
      btn.innerHTML = `<strong>${item.name}</strong><span>${item.blurb}</span>`;
      weapons.appendChild(btn);
    });
    const residents = root.querySelector("[data-wg=residents]");
    RESIDENTS.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wg-card";
      btn.dataset.foe = item.id;
      btn.innerHTML = `<strong>${item.name}</strong><span>${item.role}. ${item.line}</span>`;
      residents.appendChild(btn);
    });
    root.addEventListener("click", onClick);
  }

  function paint() {
    if (!root) return;
    root.querySelector("[data-wg=rank]").textContent = `Rank ${rank} · ${WEAPONS.find((w) => w.id === weaponId)?.name}`;
    root.querySelectorAll("[data-weapon]").forEach((btn) => {
      btn.classList.toggle("is-on", btn.dataset.weapon === weaponId);
    });
  }

  function onClick(event) {
    const weapon = event.target.closest("[data-weapon]");
    if (weapon) {
      weaponId = weapon.dataset.weapon;
      paint();
      return;
    }
    const foe = event.target.closest("[data-foe]");
    if (foe) {
      pendingEncounter = `${foe.dataset.foe}:${weaponId}`;
      lastResult = "challenge";
      host.onEncounter?.(pendingEncounter);
      closeHall(false);
      return;
    }
    if (event.target.closest("[data-wg-act=leave]")) closeHall(true);
  }

  function openHall() {
    open = true;
    pendingEncounter = null;
    lastResult = lastResult || "entered";
    ensureUi();
    root?.classList.remove("hidden");
    lock(true);
    paint();
  }

  function closeHall(unlock) {
    open = false;
    root?.classList.add("hidden");
    if (unlock) lock(false);
    host.setPrompt?.("");
  }

  function update(dt, snapshot) {
    const snap = snapshot || host.getSnapshot?.() || {};
    const cam = host.camera;
    const focusX = cam?.position?.x ?? snap.x ?? 0;
    const focusZ = cam?.position?.z ?? snap.z ?? 0;
    if (hall) hall.visible = Math.hypot(focusX - GUILD_PLOT.x, focusZ - GUILD_PLOT.z) < 64;
    if (lawn) lawn.visible = Math.hypot(focusX - BIRD_PLOT.x, focusZ - BIRD_PLOT.z) < 64;
    if (lawn) {
      lawn.userData.clays.forEach((clay, i) => { clay.position.y = clay.userData.y + Math.sin(i + performance.now() * 0.002) * 0.12; });
    }
    const combat = host.getCombatState?.();
    if (combat?.result && combat.result !== seenCombat) {
      seenCombat = combat.result;
      lastResult = combat.result;
      if (combat.result === "win") rank += 1;
    }
    if (combat && !combat.result) seenCombat = null;
  }

  function interact(targetId) {
    const id = String(targetId || "");
    if (id === "guild-door" || id === "guild") {
      openHall();
      return;
    }
    if (id.startsWith("weapon-")) {
      weaponId = id.slice(7);
      if (!open) openHall();
      else paint();
      return;
    }
    if (id.startsWith("spar-")) {
      pendingEncounter = `${id.slice(5)}:${weaponId}`;
      lastResult = "challenge";
      host.onEncounter?.(pendingEncounter);
      closeHall(false);
    }
  }

  function close() {
    if (!open) return;
    lastResult = "quit";
    closeHall(true);
  }

  function dispose() {
    closeHall(true);
    if (hall) scene?.remove(hall);
    if (lawn) scene?.remove(lawn);
    root?.remove();
    root = null;
  }

  ensureUi();

  return {
    update,
    interact,
    close,
    isOpen() {
      return open;
    },
    state() {
      return {
        open,
        rank,
        lastResult,
        weaponId,
        pendingEncounter,
        hallTriangles: hall?.userData.triangles || 0,
        lawnTriangles: lawn?.userData.triangles || 0,
        walls: wallsForPlot(),
        door: GUILD_PLOT.door,
        birdEntry: BIRD_PLOT.entry,
      };
    },
    dispose,
  };
}
