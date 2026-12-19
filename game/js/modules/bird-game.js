const DURATION = 40;

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function drawBird(ctx, bird) {
  const flap = Math.sin(bird.wing) * 10;
  ctx.save();
  ctx.translate(bird.x, bird.y);
  ctx.scale(bird.vx < 0 ? -1 : 1, 1);
  ctx.fillStyle = "#c46a3a";
  ctx.strokeStyle = "#1a1424";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 18, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-4, -2);
  ctx.quadraticCurveTo(-22, -16 - flap, -30, -2);
  ctx.quadraticCurveTo(-16, 2, -4, 4);
  ctx.closePath();
  ctx.fillStyle = "#d9844c";
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2, 2);
  ctx.quadraticCurveTo(-18, 14 + flap, -28, 8);
  ctx.quadraticCurveTo(-14, 4, -2, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(16, -2);
  ctx.lineTo(28, 0);
  ctx.lineTo(16, 3);
  ctx.closePath();
  ctx.fillStyle = "#e4c98a";
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(8, -3, 2.1, 0, Math.PI * 2);
  ctx.fillStyle = "#1a1424";
  ctx.fill();
  ctx.restore();
}

export function createBirdGame(host = {}) {
  const touch = !!host.isTouch;
  let open = false;
  let phase = "idle";
  let result = null;
  let root = null;
  let canvas = null;
  let ctx = null;
  let time = DURATION;
  let score = 0;
  let hits = 0;
  let shots = 0;
  let combo = 0;
  let bestCombo = 0;
  let note = "";
  let birds = [];
  let spawnWait = 0.2;
  let nextId = 1;
  let aim = { x: 0.5, y: 0.42 };
  let aiming = false;
  let keys = new Set();

  function lock(on) {
    host.setControlLock?.(!!on);
  }

  function sizeCanvas() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(320, Math.floor(rect.width * dpr));
    canvas.height = Math.max(220, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureUi() {
    if (root || typeof document === "undefined") return;
    root = document.createElement("div");
    root.className = "wg-root wg-birds hidden";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Clay bird range");
    root.innerHTML = `
      <div class="wg-sheet wg-bird-sheet">
        <p class="wg-kicker">Bird lawn · clay range</p>
        <h2 class="wg-title">Moving clay birds</h2>
        <p class="wg-note" data-wg="note"></p>
        <div class="wg-bird-meta">
          <span data-wg="clock">40</span>
          <span data-wg="score">0</span>
          <span data-wg="combo">Combo 0</span>
        </div>
        <canvas class="wg-bird-canvas" data-wg="canvas" aria-label="Clay bird sky"></canvas>
        <div class="wg-actions" data-wg="live">
          <button type="button" class="wg-btn wg-btn-gold" data-wg-act="fire">Loose</button>
          <button type="button" class="wg-btn wg-btn-ghost" data-wg-act="leave">Leave</button>
        </div>
        <div class="wg-actions hidden" data-wg="done">
          <button type="button" class="wg-btn wg-btn-gold" data-wg-act="rematch">Rematch</button>
          <button type="button" class="wg-btn" data-wg-act="leave">Exit</button>
        </div>
        <p class="wg-help">${touch ? "Drag to aim, release or tap Loose." : "Move to aim, click or release to shoot. R rematch."}</p>
      </div>
    `;
    document.body.appendChild(root);
    canvas = root.querySelector("[data-wg=canvas]");
    ctx = canvas.getContext("2d");
    root.addEventListener("click", onButton);
    root.addEventListener("pointerdown", onPointer);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerup", onUp);
    root.addEventListener("pointercancel", () => { aiming = false; });
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", sizeCanvas);
  }

  function onKey(event) {
    if (!open) return;
    if (event.code === "KeyR") {
      event.preventDefault();
      keys.add(event.code);
      if (phase === "result") rematch();
    }
  }

  function localAim(event) {
    const rect = canvas.getBoundingClientRect();
    aim.x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    aim.y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
  }

  function onButton(event) {
    const act = event.target?.closest?.("[data-wg-act]")?.dataset?.wgAct;
    if (act === "leave") {
      close();
      return;
    }
    if (act === "rematch") {
      rematch();
      return;
    }
    if (act === "fire") {
      shoot();
    }
  }

  function onPointer(event) {
    if (event.target === canvas || canvas.contains(event.target)) {
      aiming = true;
      localAim(event);
      canvas.setPointerCapture?.(event.pointerId);
    }
  }

  function onMove(event) {
    if (!open || phase !== "play") return;
    if (event.target === canvas || aiming) localAim(event);
  }

  function onUp(event) {
    if (!open) return;
    if (aiming && phase === "play") {
      localAim(event);
      shoot();
    }
    aiming = false;
  }

  function spawn() {
    const fromLeft = Math.random() < 0.5;
    const rect = canvas?.getBoundingClientRect?.() || { width: 640, height: 320 };
    birds.push({
      id: nextId++,
      x: fromLeft ? -30 : rect.width + 30,
      y: 40 + Math.random() * (rect.height * 0.55),
      vx: (fromLeft ? 1 : -1) * (90 + Math.random() * 80 + (DURATION - time) * 1.4),
      vy: (Math.random() - 0.5) * 36,
      wing: Math.random() * Math.PI * 2,
      r: 22,
    });
  }

  function shoot() {
    if (phase !== "play" || !canvas) return;
    shots += 1;
    const rect = canvas.getBoundingClientRect();
    const ax = aim.x * rect.width;
    const ay = aim.y * rect.height;
    let hit = null;
    let best = Infinity;
    birds.forEach((bird) => {
      const d = Math.hypot(bird.x - ax, bird.y - ay);
      if (d < bird.r + 18 && d < best) {
        best = d;
        hit = bird;
      }
    });
    if (!hit) {
      combo = 0;
      note = "Clay dust. Miss.";
      paintHud();
      return;
    }
    birds = birds.filter((bird) => bird.id !== hit.id);
    hits += 1;
    combo += 1;
    bestCombo = Math.max(bestCombo, combo);
    const gain = 100 + (combo - 1) * 15;
    score += gain;
    note = combo > 1 ? `Hit. Combo ${combo}.` : "Clay bird down.";
    paintHud();
  }

  function paintHud() {
    if (!root) return;
    const set = (name, text) => {
      const el = root.querySelector(`[data-wg="${name}"]`);
      if (el) el.textContent = text;
    };
    set("note", note);
    set("clock", `${Math.ceil(time)}s`);
    set("score", `Score ${score}`);
    set("combo", `Combo ${combo}`);
    root.querySelector("[data-wg=live]")?.classList.toggle("hidden", phase !== "play");
    root.querySelector("[data-wg=done]")?.classList.toggle("hidden", phase !== "result");
  }

  function paintSky() {
    if (!ctx || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#8eafc2");
    sky.addColorStop(0.55, "#d5c7ad");
    sky.addColorStop(1, "#c9ae82");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#7a965f";
    ctx.fillRect(0, h * 0.78, w, h * 0.22);
    ctx.fillStyle = "#6a4330";
    ctx.fillRect(18, h * 0.78, 10, 28);
    ctx.fillRect(w - 28, h * 0.78, 10, 28);
    birds.forEach((bird) => drawBird(ctx, bird));
    const ax = aim.x * w;
    const ay = aim.y * h;
    ctx.strokeStyle = "#1a1424";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ax, ay, 12, 0, Math.PI * 2);
    ctx.moveTo(ax - 18, ay);
    ctx.lineTo(ax + 18, ay);
    ctx.moveTo(ax, ay - 18);
    ctx.lineTo(ax, ay + 18);
    ctx.stroke();
  }

  function finish() {
    phase = "result";
    result = score >= 600 ? "win" : score > 0 ? "draw" : "lose";
    note = `Time. Score ${score}. Hits ${hits}.`;
    if (result === "win") host.award?.("guild-birds", "clay-range");
    paintHud();
  }

  function begin() {
    open = true;
    phase = "play";
    result = null;
    time = DURATION;
    score = 0;
    hits = 0;
    shots = 0;
    combo = 0;
    bestCombo = 0;
    birds = [];
    spawnWait = 0.55;
    note = "Clay birds are up.";
    ensureUi();
    root?.classList.remove("hidden");
    sizeCanvas();
    spawn();
    lock(true);
    paintHud();
    paintSky();
  }

  function rematch() {
    begin();
  }

  function start() {
    begin();
  }

  function update(dt) {
    if (!open) return;
    if (phase !== "play") {
      paintHud();
      return;
    }
    const step = clamp(dt || 0.016, 0, 0.05);
    time = Math.max(0, time - step);
    spawnWait -= step;
    const rect = canvas?.getBoundingClientRect?.() || { width: 640, height: 320 };
    if (spawnWait <= 0 && birds.length < 6) {
      spawn();
      spawnWait = Math.max(0.38, 0.9 - (DURATION - time) * 0.01);
    }
    birds.forEach((bird) => {
      bird.wing += step * 10;
      bird.x += bird.vx * step;
      bird.y += bird.vy * step + Math.sin(bird.wing * 0.3) * 8 * step;
    });
    birds = birds.filter((bird) => bird.x > -50 && bird.x < rect.width + 50 && bird.y > 10 && bird.y < rect.height - 20);
    if (time <= 0) finish();
    paintHud();
    paintSky();
  }

  function close() {
    if (!open) return;
    if (phase === "play") result = "quit";
    phase = result ? "result" : "idle";
    open = false;
    aiming = false;
    root?.classList.add("hidden");
    lock(false);
    host.setPrompt?.("");
  }

  function dispose() {
    close();
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", sizeCanvas);
    }
    root?.remove();
    root = null;
    canvas = null;
    ctx = null;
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
        score,
        hits,
        shots,
        combo,
        bestCombo,
        time,
        note,
        birds: birds.map((bird) => ({ id: bird.id, x: bird.x, y: bird.y })),
      };
    },
    close,
    dispose,
  };
}
