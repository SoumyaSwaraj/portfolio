const WEAPONS = {
  sword: { id: "sword", name: "Oak practice sword", reach: 18, damage: 12, windup: 0.16, recover: 0.28, guard: 0.62 },
  spear: { id: "spear", name: "Ash spear", reach: 26, damage: 14, windup: 0.22, recover: 0.36, guard: 0.46 },
  staff: { id: "staff", name: "Willow staff", reach: 20, damage: 9, windup: 0.12, recover: 0.2, guard: 0.54 },
  saber: { id: "saber", name: "Guild saber", reach: 16, damage: 11, windup: 0.14, recover: 0.24, guard: 0.74 },
  bow: { id: "bow", name: "Yew hunting bow", reach: 42, damage: 10, windup: 0.24, recover: 0.4, guard: 0.26 },
};

const FOES = {
  otto: { id: "otto", name: "Otto", role: "Archivist", hp: 96, pace: 22, aggression: 0.42, guard: 0.52, back: 0.3, weapon: "spear", tell: "Otto waits, then thrusts." },
  soren: { id: "soren", name: "Soren", role: "Studio clerk", hp: 92, pace: 28, aggression: 0.78, guard: 0.22, back: 0.24, weapon: "spear", tell: "Soren presses the line." },
  bram: { id: "bram", name: "Bram", role: "Caretaker", hp: 108, pace: 24, aggression: 0.5, guard: 0.46, back: 0.28, weapon: "staff", tell: "Bram keeps a steady guard." },
  rhea: { id: "rhea", name: "Rhea", role: "Guild keeper", hp: 112, pace: 26, aggression: 0.58, guard: 0.5, back: 0.34, weapon: "saber", tell: "Rhea watches your feet." },
};

function weaponOf(id) {
  return WEAPONS[id] || WEAPONS.sword;
}

function foeOf(id) {
  return FOES[id] || FOES.otto;
}

function parseEncounter(encounterId) {
  const raw = String(encounterId || "otto");
  const [foeId, weaponId] = raw.split(":");
  return { foe: foeOf(foeId), weapon: weaponOf(weaponId) };
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function makeFighter(hp, weapon, x) {
  return {
    x,
    hp,
    maxHp: hp,
    stamina: 100,
    weapon,
    action: "idle",
    t: 0,
    cool: 0,
    inv: 0,
    hit: false,
  };
}

export function createCombat(host = {}) {
  const touch = !!host.isTouch;
  let open = false;
  let phase = "idle";
  let result = null;
  let encounterId = null;
  let note = "";
  let time = 0;
  let player = null;
  let foe = null;
  let foeSpec = null;
  let keys = new Set();
  let hold = { strike: false, guard: false, back: false };
  let root = null;
  let rafNote = 0;

  function lock(on) {
    host.setControlLock?.(!!on);
  }

  function ensureUi() {
    if (root || typeof document === "undefined") return;
    root = document.createElement("div");
    root.className = "wg-root wg-combat hidden";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Guild sparring");
    root.innerHTML = `
      <div class="wg-sheet wg-combat-sheet">
        <p class="wg-kicker">Weapons Guild · optional bout</p>
        <h2 class="wg-title" data-wg="foe">Sparring</h2>
        <p class="wg-note" data-wg="note"></p>
        <div class="wg-bars">
          <div><span>You</span><i data-wg="php"></i><em data-wg="pst"></em></div>
          <div><span data-wg="fname">Foe</span><i data-wg="fhp"></i><em data-wg="fst"></em></div>
        </div>
        <div class="wg-arena" data-wg="arena">
          <div class="wg-fighter wg-you" data-wg="you"><b></b><span>You</span></div>
          <div class="wg-fighter wg-foe" data-wg="foeBody"><b></b><span data-wg="foeName">Otto</span></div>
          <div class="wg-tell hidden" data-wg="tell">!</div>
        </div>
        <p class="wg-clock" data-wg="clock">75</p>
        <div class="wg-actions" data-wg="live">
          <button type="button" class="wg-btn wg-btn-gold" data-wg-act="strike">Strike</button>
          <button type="button" class="wg-btn" data-wg-act="guard">Guard</button>
          <button type="button" class="wg-btn" data-wg-act="back">Back</button>
          <button type="button" class="wg-btn wg-btn-ghost" data-wg-act="leave">Leave</button>
        </div>
        <div class="wg-actions hidden" data-wg="done">
          <button type="button" class="wg-btn wg-btn-gold" data-wg-act="rematch">Rematch</button>
          <button type="button" class="wg-btn" data-wg-act="leave">Exit</button>
        </div>
        <p class="wg-help">${touch ? "Strike, Guard, Back." : "J strike · K guard · L step back"}</p>
      </div>
    `;
    document.body.appendChild(root);
    // Dismiss only after the activation click: hiding on pointerdown lets a
    // phone send its synthesized click to the town's Act button underneath.
    root.addEventListener("click", (event) => {
      const act = event.target.closest("[data-wg-act]")?.dataset.wgAct;
      if (act === "leave") close();
      if (act === "rematch") rematch();
    });
    root.addEventListener("pointerdown", onPointer);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
  }

  function onKey(event) {
    if (!open) return;
    if (event.code === "KeyJ" || event.code === "KeyK" || event.code === "KeyL" || event.code === "KeyR") {
      event.preventDefault();
    }
    keys.add(event.code);
    if (phase === "result" && event.code === "KeyR") rematch();
  }

  function onKeyUp(event) {
    keys.delete(event.code);
  }

  function onPointer(event) {
    const act = event.target?.closest?.("[data-wg-act]")?.dataset?.wgAct;
    if (!act || act === "leave" || act === "rematch") return;
    event.preventDefault();
    event.target.setPointerCapture?.(event.pointerId);
    if (act === "strike") hold.strike = true;
    if (act === "guard") hold.guard = true;
    if (act === "back") hold.back = true;
  }

  function onPointerUp() {
    // A fast tap can finish between frames; strike and back are consumed
    // once by update(), whereas guard is held for the pointer duration.
    hold.guard = false;
  }

  function paint() {
    if (!root) return;
    const set = (name, text) => {
      const el = root.querySelector(`[data-wg="${name}"]`);
      if (el) el.textContent = text;
    };
    const bar = (name, value) => {
      const el = root.querySelector(`[data-wg="${name}"]`);
      if (el) el.style.transform = `scaleX(${clamp(value, 0, 1)})`;
    };
    set("foe", foeSpec ? `${foeSpec.name} · ${foeSpec.role}` : "Sparring");
    set("fname", foeSpec?.name || "Foe");
    set("foeName", foeSpec?.name || "Foe");
    set("note", note);
    set("clock", String(Math.ceil(time)));
    if (player && foe) {
      bar("php", player.hp / player.maxHp);
      bar("pst", player.stamina / 100);
      bar("fhp", foe.hp / foe.maxHp);
      bar("fst", foe.stamina / 100);
      const you = root.querySelector("[data-wg=you]");
      const body = root.querySelector("[data-wg=foeBody]");
      if (you) you.style.left = `${player.x}%`;
      if (body) body.style.left = `${foe.x}%`;
      you?.classList.toggle("is-guard", player.action === "guard");
      you?.classList.toggle("is-back", player.action === "back");
      you?.classList.toggle("is-strike", player.action === "strike" || player.action === "windup");
      body?.classList.toggle("is-guard", foe.action === "guard");
      body?.classList.toggle("is-back", foe.action === "back");
      body?.classList.toggle("is-strike", foe.action === "strike" || foe.action === "windup");
      const tell = root.querySelector("[data-wg=tell]");
      if (tell) {
        tell.classList.toggle("hidden", foe.action !== "windup");
        tell.style.left = `${foe.x}%`;
      }
    }
    root.querySelector("[data-wg=live]")?.classList.toggle("hidden", phase !== "fight");
    root.querySelector("[data-wg=done]")?.classList.toggle("hidden", phase !== "result");
  }

  function spend(who, cost) {
    if (who.stamina < cost) return false;
    who.stamina -= cost;
    return true;
  }

  function startStrike(who) {
    if (who.action !== "idle" && who.action !== "guard") return;
    if (who.cool > 0) return;
    if (!spend(who, 14)) return;
    who.action = "windup";
    who.t = who.weapon.windup;
    who.hit = false;
    const toward = who === player ? 1 : -1;
    who.x = clamp(who.x + toward * 3.2, 12, 88);
  }

  function startBack(who, dir) {
    if (who.action === "back") return;
    if (!spend(who, 16)) return;
    who.action = "back";
    who.t = 0.28;
    who.inv = 0.24;
    who.x = clamp(who.x + dir * 6, 12, 88);
  }

  function land(attacker, defender, label) {
    if (attacker.hit) return;
    attacker.hit = true;
    const gap = Math.abs(attacker.x - defender.x);
    if (gap > attacker.weapon.reach) {
      note = `${label} misses.`;
      return;
    }
    if (defender.inv > 0 || defender.action === "back") {
      note = `${defender === player ? "You" : foeSpec.name} step clear.`;
      return;
    }
    let damage = attacker.weapon.damage;
    if (defender.action === "guard") {
      damage = Math.max(1, Math.round(damage * (1 - defender.weapon.guard)));
      note = `${defender === player ? "You" : foeSpec.name} guard.`;
    } else {
      note = `${label} hits for ${damage}.`;
      defender.action = "hurt";
      defender.t = 0.2;
    }
    defender.hp = Math.max(0, defender.hp - damage);
  }

  function tickWho(who, other, dt, label) {
    who.inv = Math.max(0, who.inv - dt);
    who.cool = Math.max(0, who.cool - dt);
    if (who.action === "guard") who.stamina = Math.max(0, who.stamina - 16 * dt);
    else who.stamina = Math.min(100, who.stamina + 20 * dt);
    if (who.action === "guard" && who.stamina <= 0) who.action = "idle";
    if (who.t > 0) {
      who.t -= dt;
      if (who.t <= 0) {
        if (who.action === "windup") {
          who.action = "strike";
          who.t = 0.12;
          land(who, other, label);
        } else if (who.action === "strike") {
          who.cool = who.weapon.recover;
          who.action = "idle";
        } else {
          who.action = "idle";
        }
      } else if (who.action === "strike") {
        land(who, other, label);
      }
    }
  }

  function finish(kind, text) {
    phase = "result";
    result = kind;
    note = text;
    lock(true);
    if (kind === "win") host.award?.("guild-spar", foeSpec.id);
    paint();
  }

  function checkEnd() {
    if (phase !== "fight") return;
    if (foe.hp <= 0) finish("win", `You win the bout with ${foeSpec.name}.`);
    else if (player.hp <= 0) finish("lose", `${foeSpec.name} wins the bout.`);
    else if (time <= 0) {
      if (player.hp > foe.hp) finish("win", `Time. You held the stronger guard.`);
      else if (foe.hp > player.hp) finish("lose", `Time. ${foeSpec.name} held the stronger guard.`);
      else finish("draw", "Time. The bout is a draw.");
    }
  }

  function begin(id) {
    hold.strike = hold.guard = hold.back = false;
    const parsed = parseEncounter(id);
    encounterId = id || "otto";
    foeSpec = parsed.foe;
    player = makeFighter(100, parsed.weapon, 44);
    foe = makeFighter(foeSpec.hp, weaponOf(foeSpec.weapon), 56);
    time = 75;
    phase = "fight";
    result = null;
    note = `${foeSpec.name} takes the yard. ${foeSpec.tell}`;
    open = true;
    ensureUi();
    root?.classList.remove("hidden");
    lock(true);
    paint();
  }

  function rematch() {
    if (!encounterId) return;
    begin(encounterId);
  }

  function close() {
    if (!open) return;
    if (phase === "fight") result = "quit";
    phase = result ? "result" : "idle";
    open = false;
    hold.strike = hold.guard = hold.back = false;
    keys.clear();
    root?.classList.add("hidden");
    lock(false);
    host.setPrompt?.("");
  }

  function start(id) {
    begin(id);
  }

  function update(dt, snapshot) {
    if (!open || phase !== "fight" || !player || !foe) {
      if (open) paint();
      return;
    }
    if (snapshot?.inputBlocked && snapshot?.mode && snapshot.mode !== "walk") {
      /* host still owns vehicles; combat remains overlay */
    }
    const step = clamp(dt || 0.016, 0, 0.05);
    time = Math.max(0, time - step);
    const wantGuard = hold.guard || keys.has("KeyK");
    const wantStrike = hold.strike || keys.has("KeyJ");
    const wantBack = hold.back || keys.has("KeyL");
    hold.strike = false;
    hold.back = false;
    if (wantBack) startBack(player, -1);
    else if (wantStrike) startStrike(player);
    if (wantGuard && (player.action === "idle" || player.action === "guard") && player.stamina > 0) player.action = "guard";
    else if (!wantGuard && player.action === "guard") player.action = "idle";
    if (player.action === "idle") {
      if (keys.has("KeyA") || keys.has("ArrowLeft")) player.x -= 28 * step;
      if (keys.has("KeyD") || keys.has("ArrowRight")) player.x += 28 * step;
    }
    player.x = clamp(player.x, 12, 88);

    const gap = foe.x - player.x;
    if (foe.action === "idle") {
      if (player.action === "windup" && gap < player.weapon.reach + 6) {
        const roll = Math.random();
        if (roll < foeSpec.back) startBack(foe, 1);
        else if (roll < foeSpec.back + foeSpec.guard) foe.action = "guard";
      } else if (gap > foe.weapon.reach - 1) {
        foe.x -= foeSpec.pace * step;
      } else if (foe.cool <= 0 && Math.random() < foeSpec.aggression * step * 3.2) {
        startStrike(foe);
      } else if (gap < 12) {
        foe.x += 16 * step;
      }
    } else if (foe.action === "guard" && player.action !== "windup" && player.action !== "strike") {
      if (Math.random() < step * 2.1) foe.action = "idle";
    }
    foe.x = clamp(foe.x, 12, 88);
    if (Math.abs(foe.x - player.x) < 10) {
      player.x -= 0.4;
      foe.x += 0.4;
    }
    tickWho(player, foe, step, "You");
    tickWho(foe, player, step, foeSpec.name);
    checkEnd();
    rafNote += step;
    paint();
  }

  function dispose() {
    close();
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    }
    root?.remove();
    root = null;
  }

  ensureUi();

  return {
    start,
    update,
    isOpen() {
      return open;
    },
    state() {
      return {
        open,
        phase,
        result,
        encounterId,
        note,
        time,
        playerHp: player?.hp ?? null,
        foeHp: foe?.hp ?? null,
        playerX: player?.x ?? null,
        foeX: foe?.x ?? null,
        playerAction: player?.action ?? null,
        foe: foeSpec?.name ?? null,
        weapon: player?.weapon?.id ?? null,
      };
    },
    close,
    dispose,
  };
}
