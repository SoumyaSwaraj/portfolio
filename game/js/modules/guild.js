import * as THREE from "three";
import { toon } from "../toon.js";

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

function mesh(geo, color, x, y, z, sx = 1, sy = 1, sz = 1) {
  const item = new THREE.Mesh(geo, toon({ color }));
  item.position.set(x, y, z);
  item.scale.set(sx, sy, sz);
  item.castShadow = false;
  item.receiveShadow = true;
  return item;
}

function countTriangles(root) {
  let n = 0;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geo = obj.geometry;
    if (geo.index) n += geo.index.count / 3;
    else if (geo.attributes.position) n += geo.attributes.position.count / 3;
  });
  return n;
}

function groundY(host, x, z) {
  if (typeof host.groundHeight === "function") return host.groundHeight(x, z, 0) || 0;
  if (typeof host.sampleTerrain === "function") return host.sampleTerrain(x, z) || 0;
  return 0;
}

function buildHall(host) {
  const group = new THREE.Group();
  group.name = "wg-guild-hall";
  const y = groundY(host, GUILD_PLOT.x, GUILD_PLOT.z);
  group.position.set(GUILD_PLOT.x, y, GUILD_PLOT.z);

  const box = new THREE.BoxGeometry(1, 1, 1);
  const roof = new THREE.ConeGeometry(1, 1, 4);
  group.add(mesh(box, 0xc4b49a, 0, 0.12, 0, 12, 0.24, 10));
  group.add(mesh(box, 0xe8dcc4, 0, 2.3, -4.7, 11.4, 4.2, 0.38));
  group.add(mesh(box, 0xe8dcc4, -5.7, 2.3, 0, 0.38, 4.2, 9.4));
  group.add(mesh(box, 0xe8dcc4, 5.7, 2.3, 0, 0.38, 4.2, 9.4));
  group.add(mesh(box, 0xe8dcc4, -3.5, 2.3, 4.7, 4.2, 4.2, 0.38));
  group.add(mesh(box, 0xe8dcc4, 3.5, 2.3, 4.7, 4.2, 4.2, 0.38));
  group.add(mesh(box, 0x6a4330, 0, 1.5, 4.72, 2.3, 3.0, 0.16));
  group.add(mesh(box, 0xe8dcc4, 0, 3.7, 4.7, 2.82, 1.42, 0.38));
  group.add(mesh(box, 0x50372b, 0, 3.09, 4.91, 3.24, 0.23, 0.42));
  const crest = mesh(box, 0xc9a86b, 0, 3.78, 4.96, 0.78, 0.78, 0.1);
  crest.rotation.z = Math.PI / 4;
  group.add(crest);
  for (const sign of [-1, 1]) {
    group.add(mesh(box, 0x50372b, sign * 1.28, 1.55, 4.81, 0.3, 3.1, 0.52));
    group.add(mesh(box, 0xc9a86b, sign * 0.21, 1.46, 4.85, 0.09, 0.42, 0.13));
    group.add(mesh(box, 0x51352a, sign * 3.4, 2.37, 4.96, 1.46, 1.62, 0.23));
    group.add(mesh(box, 0xf6d7a2, sign * 3.4, 2.37, 5.11, 1.19, 1.35, 0.12));
    group.add(mesh(box, 0x51352a, sign * 3.4, 2.37, 5.19, 0.11, 1.45, 0.1));
    group.add(mesh(box, 0x51352a, sign * 3.4, 2.55, 5.19, 1.22, 0.1, 0.1));
  }
  group.add(mesh(box, 0xb5523a, 0, 4.58, 0, 12.6, 0.32, 10.6));
  const cap = mesh(roof, 0xa34432, 0, 5.42, 0, 1, 1, 1);
  cap.scale.set(9.1, 2.2, 7.7);
  cap.rotation.y = Math.PI / 4;
  group.add(cap);
  group.add(mesh(box, 0x8a6230, -3.6, 1.3, -2.4, 0.18, 2.2, 2.6));
  group.add(mesh(box, 0x8a6230, 3.6, 1.3, -2.4, 0.18, 2.2, 2.6));
  group.add(mesh(box, 0xc9a86b, -3.6, 1.7, -2.4, 0.08, 1.5, 0.12));
  group.add(mesh(box, 0xc9a86b, 3.6, 1.7, -2.4, 0.08, 1.5, 0.12));
  group.userData.triangles = countTriangles(group);
  return group;
}

function buildLawn(host) {
  const group = new THREE.Group();
  group.name = "wg-bird-lawn";
  const y = groundY(host, BIRD_PLOT.x, BIRD_PLOT.z);
  group.position.set(BIRD_PLOT.x, y, BIRD_PLOT.z);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const clay = new THREE.SphereGeometry(0.28, 6, 5);
  group.add(mesh(box, 0x7f9a62, 0, 0.04, 0, 13.4, 0.08, 11.4));
  group.add(mesh(box, 0x6a4330, -5.4, 1.1, -4.6, 0.18, 2.2, 0.18));
  group.add(mesh(box, 0x6a4330, 5.4, 1.1, -4.6, 0.18, 2.2, 0.18));
  group.add(mesh(box, 0xc9a86b, 0, 2.15, -4.6, 11.0, 0.12, 0.12));
  const birdA = mesh(clay, 0xc46a3a, -1.4, 1.7, 0.4, 1.4, 0.8, 1);
  const birdB = mesh(clay, 0xd9844c, 1.6, 2.1, -0.8, 1.4, 0.8, 1);
  group.add(birdA, birdB);
  group.userData.triangles = countTriangles(group);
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
      lawn.children.forEach((child, i) => {
        if (i >= 4) child.position.y = 1.7 + (i - 4) * 0.4 + Math.sin(i + performance.now() * 0.002) * 0.12;
      });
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
