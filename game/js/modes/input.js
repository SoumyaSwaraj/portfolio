// One input surface for every mode: keyboard, mouse, touch and gamepad.
//
// createInput({canvas, root}) -> {
//   axes() -> {ix, iz}                      left stick / WASD; iz is -1 forwards
//   held(code), pressed(code)               raw keyboard codes; pressed is true for one frame
//   pointer {dx, dy, x, y, nx, ny, down, right, locked}   dx, dy also carry touch look and the right stick
//   button(id, label, slot, {keys, pad, icon, aim}) -> {held, pressed}    named action on every device
//   down(id), hit(id), badge(id, text, progress 0..1), enable(id, on), unbind(id)
//   begin(name, {lock}) , end()             a mode takes / releases the controls
//   update(dt) before the modes, flush() after them; touch, device ("keys" | "touch" | "pad"), rumble(strength, ms) }
//
// Touch slots: fire, a, b, c, d (right thumb, nearest first), e, f (left thumb, above the stick), top1, top2.
const ICONS = {
  fire: "M12 3v4M12 17v4M3 12h4M17 12h4M12 12h.01M12 6a6 6 0 1 0 0 12a6 6 0 0 0 0-12",
  missile: "M5 19l4-1 9-9c1.5-1.5 2-4 2-5-1 0-3.5.5-5 2l-9 9zM8 13l-3 .5M11 16l-.5 3",
  bomb: "M12 9c-3 0-5 3-5 6 0 2.5 2 5 5 6 3-1 5-3.5 5-6 0-3-2-6-5-6zM12 9V5M8 3h8l-1.5 3h-5z",
  flare: "M12 12L5 5M12 12l7-7M12 12v9M12 12l-9 3M12 12l9 3",
  boost: "M5 13l7-7 7 7M5 19l7-7 7 7",
  roll: "M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5",
  back: "M9 6L4 11l5 5M4 11h10a6 6 0 0 1 6 6v1",
  grenade: "M12 8a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM10 8V5h5l3 3M9 14h6",
  launcher: "M3 14l12-6 2 4-12 6zM15 8l4-3 2 4-4 3M8 16l1 4",
  reload: "M20 11a8 8 0 1 0-1 5M20 5v6h-6",
  jump: "M12 19V5M6 11l6-6 6 6",
  plane: "M12 3v18M12 8l9 5v2l-9-2-9 2v-2zM9 21h6",
  aim: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 12h.01",
  call: "M6 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 4 6a2 2 0 0 1 2-2",
  strike: "M12 3v12M7 10l5 5 5-5M4 21h16", use: "M8 12V6a2 2 0 0 1 4 0v5M12 11V9a2 2 0 0 1 4 0v3M16 12a2 2 0 0 1 4 0v3a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-3-5a1.5 1.5 0 0 1 3-1l1 1",
  swap: "M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4", brake: "M6 6h12v12H6z",
};
export function createInput({ canvas = document.getElementById("view"), root = document.body } = {}) {
  const keys = new Set(), fresh = new Set(), actions = new Map(), order = [];
  const coarse = matchMedia("(pointer: coarse)");
  const axes = { ix: 0, iz: 0 }, stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 }, look = { id: null, x: 0, y: 0 };
  const pointer = { dx: 0, dy: 0, x: 0, y: 0, nx: 0, ny: 0, down: false, right: false, locked: false };
  let mode = "", wantLock = false, pad = null, padX = 0, padY = 0;
  const layer = document.createElement("div"); layer.className = "ops-pad"; layer.hidden = true; layer.setAttribute("aria-label", "Game controls");
  layer.innerHTML = '<div class="ops-zone ops-zone-move"></div><div class="ops-zone ops-zone-look"></div><div class="ops-stick"><i></i></div>';
  root.append(layer);
  const [zoneMove, zoneLook, base] = layer.children, knob = base.firstChild;
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;

  const api = {
    axes: () => axes, pointer,
    held: code => keys.has(code), pressed: code => fresh.has(code),
    touch: coarse.matches && navigator.maxTouchPoints > 0, device: "keys", get mode() { return mode; },
    button(id, label, slot = "", { keys: codes = [], pad: index = -1, icon = id, aim = false, mouse = -1 } = {}) {
      let a = actions.get(id);
      if (!a) { a = { id, held: false, pressed: false, finger: false, was: false, on: true }; actions.set(id, a); order.push(a); }
      Object.assign(a, { label, slot, codes, index, mouse });
      if (slot) {
        a.el?.remove();
        const el = a.el = document.createElement("button");
        el.type = "button"; el.className = `ops-btn ops-${slot}`; el.dataset.id = id; el.setAttribute("aria-label", label);
        el.innerHTML = `${ICONS[icon] ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>` : ""}<span>${label}</span><b hidden></b>`;
        let last = null;
        el.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture?.(e.pointerId); a.finger = true; a.tap = true; last = aim ? [e.clientX, e.clientY] : null; api.device = "touch"; el.classList.add("is-down"); });
        // Dragging from the fire button keeps aiming, so one thumb does both.
        el.addEventListener("pointermove", e => { if (last && a.finger) { pointer.dx += (e.clientX - last[0]) * 1.25; pointer.dy += (e.clientY - last[1]) * 1.25; last[0] = e.clientX; last[1] = e.clientY; } });
        const up = () => { a.finger = false; last = null; el.classList.remove("is-down"); };
        el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("lostpointercapture", up);
        layer.append(el);
      }
      return a;
    },
    down: id => !!actions.get(id)?.held, hit: id => !!actions.get(id)?.pressed,
    enable(id, on) { const a = actions.get(id); if (a && a.on !== on) { a.on = on; a.el?.classList.toggle("is-off", !on); } },
    label(id, text) { const a = actions.get(id); if (a?.el && a.label !== text) { a.label = text; a.el.querySelector("span").textContent = text; a.el.setAttribute("aria-label", text); } },
    badge(id, text, progress = 1) {
      const el = actions.get(id)?.el; if (!el) return;
      const b = el.lastChild, value = text === null || text === undefined ? "" : String(text);
      if (b.textContent !== value) { b.textContent = value; b.hidden = !value; }
      const p = Math.round(progress * 40) / 40; if (el._p !== p) { el._p = p; el.style.setProperty("--p", p); el.classList.toggle("is-low", p < 1); }
    },
    unbind(id) { const a = actions.get(id); if (a) { a.el?.remove(); actions.delete(id); order.splice(order.indexOf(a), 1); } },
    /** A mode takes the controls. lock asks for pointer lock on desktop (mouse look). */
    begin(name, { lock = false } = {}) {
      mode = name; wantLock = lock; layer.hidden = !api.touch; layer.dataset.mode = name;
      pointer.nx = pointer.ny = 0; keys.clear(); fresh.clear();
      if (!lock && document.pointerLockElement) document.exitPointerLock();
    },
    end() { mode = ""; wantLock = false; layer.hidden = true; for (const a of [...order]) api.unbind(a.id); release(); if (document.pointerLockElement) document.exitPointerLock(); },
    setLock(on) { wantLock = on; if (!on && document.pointerLockElement) document.exitPointerLock(); else if (on) grab(); },
    rumble(strength = 0.5, ms = 90) {
      if (api.device === "pad") pad?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 }).catch?.(() => {});
      else if (api.touch && strength > 0.5) navigator.vibrate?.(Math.min(40, ms * 0.4));
    },
    update(dt = 1 / 60) {
      const k = c => keys.has(c) ? 1 : 0;
      let ix = k("KeyD") + k("ArrowRight") - k("KeyA") - k("ArrowLeft"), iz = k("KeyS") + k("ArrowDown") - k("KeyW") - k("ArrowUp");
      if (stick.id !== null) { ix += stick.x; iz += stick.y; }
      pad = null;
      if (mode) for (const p of navigator.getGamepads?.() || []) if (p?.connected && p.mapping === "standard") { pad = p; break; }
      if (pad) {
        const dz = v => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86, lx = dz(pad.axes[0]), ly = dz(pad.axes[1]);
        padX = dz(pad.axes[2]); padY = dz(pad.axes[3]);
        if (lx || ly || padX || padY) api.device = "pad";
        ix += lx; iz += ly; pointer.dx += padX * Math.abs(padX) * 1300 * dt; pointer.dy += padY * Math.abs(padY) * 900 * dt;
      }
      const l = Math.max(1, Math.hypot(ix, iz)); axes.ix = ix / l; axes.iz = iz / l;
      for (const a of order) {
        const key = a.codes.some(c => keys.has(c)), tap = a.codes.some(c => fresh.has(c)), button = pad && a.index >= 0 ? pad.buttons[a.index]?.value > 0.35 : false;
        if (button) api.device = "pad";
        const mouse = a.mouse === 0 ? pointer.down && !api.touch : a.mouse === 2 ? pointer.right : false;
        a.held = a.on && (key || button || mouse || a.finger || !!a.tap || tap);
        a.pressed = a.held && !a.was; a.was = a.held; a.tap = false;
      }
    },
    flush() { pointer.dx = pointer.dy = 0; fresh.clear(); },
    dispose() { api.end(); layer.remove(); ctl.abort(); },
  };
  function release() { keys.clear(); pointer.down = pointer.right = false; stick.id = look.id = null; stick.x = stick.y = 0; base.classList.remove("is-on"); for (const a of order) { a.finger = false; a.tap = false; } }
  function grab() { if (wantLock && !api.touch && mode && document.pointerLockElement !== canvas) { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* denied by the browser */ } } }

  const ctl = new AbortController(), on = (t, type, fn, opts) => t.addEventListener(type, fn, { signal: ctl.signal, ...opts });
  on(window, "keydown", e => { if (typing(e) || e.metaKey || e.ctrlKey) return; if (!e.repeat) fresh.add(e.code); keys.add(e.code); api.device = "keys"; if (mode && /^(Space|Arrow|Tab)/.test(e.code)) e.preventDefault(); });
  on(window, "keyup", e => keys.delete(e.code));
  on(window, "blur", release);
  on(document, "visibilitychange", () => { if (document.hidden) release(); });
  on(document, "pointerlockchange", () => { pointer.locked = document.pointerLockElement === canvas; });
  on(canvas, "pointerdown", e => { if (!mode || e.pointerType === "touch") return; grab(); if (e.button === 2) pointer.right = true; else pointer.down = true; });
  on(window, "pointerup", e => { if (e.pointerType === "touch") return; if (e.button === 2) pointer.right = false; else pointer.down = false; });
  on(canvas, "contextmenu", e => { if (mode) e.preventDefault(); });
  on(window, "pointermove", e => {
    if (e.pointerType === "touch" || !mode) return;
    api.device = "keys";
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (pointer.locked) {
      pointer.dx += e.movementX; pointer.dy += e.movementY;
      pointer.nx = Math.max(-1, Math.min(1, pointer.nx + e.movementX / 420)); pointer.ny = Math.max(-1, Math.min(1, pointer.ny + e.movementY / 420));
    } else {
      if (pointer.down) { pointer.dx += e.movementX; pointer.dy += e.movementY; }
      const r = canvas.getBoundingClientRect(), half = Math.min(r.width, r.height) / 2;
      pointer.nx = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / half)); pointer.ny = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / half));
    }
  });
  const REACH = 52;
  on(zoneMove, "pointerdown", e => {
    if (stick.id !== null) return;
    e.preventDefault(); stick.id = e.pointerId; zoneMove.setPointerCapture?.(e.pointerId); stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0; api.device = "touch";
    base.style.left = `${e.clientX}px`; base.style.top = `${e.clientY}px`; base.classList.add("is-on"); knob.style.transform = "";
  });
  on(zoneMove, "pointermove", e => {
    if (e.pointerId !== stick.id) return;
    let x = (e.clientX - stick.ox) / REACH, y = (e.clientY - stick.oy) / REACH; const l = Math.hypot(x, y);
    // The base trails a long drag so reversing direction is always quick.
    if (l > 1) { const over = (l - 1) * REACH / l; stick.ox += x * over; stick.oy += y * over; base.style.left = `${stick.ox}px`; base.style.top = `${stick.oy}px`; x /= l; y /= l; }
    knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
    const dead = v => Math.abs(v) < 0.08 ? 0 : v; stick.x = dead(x); stick.y = dead(y);
  });
  const endStick = e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; base.classList.remove("is-on"); base.style.left = base.style.top = ""; knob.style.transform = ""; } };
  on(zoneMove, "pointerup", endStick); on(zoneMove, "pointercancel", endStick); on(zoneMove, "lostpointercapture", endStick);
  on(zoneLook, "pointerdown", e => { e.preventDefault(); if (look.id !== null) return; look.id = e.pointerId; zoneLook.setPointerCapture?.(e.pointerId); look.x = e.clientX; look.y = e.clientY; api.device = "touch"; });
  on(zoneLook, "pointermove", e => { if (e.pointerId !== look.id) return; pointer.dx += (e.clientX - look.x) * 1.4; pointer.dy += (e.clientY - look.y) * 1.4; look.x = e.clientX; look.y = e.clientY; });
  const endLook = e => { if (e.pointerId === look.id) look.id = null; };
  on(zoneLook, "pointerup", endLook); on(zoneLook, "pointercancel", endLook); on(zoneLook, "lostpointercapture", endLook);
  on(coarse, "change", () => { api.touch = coarse.matches && navigator.maxTouchPoints > 0; if (mode) layer.hidden = !api.touch; });
  return api;
}
