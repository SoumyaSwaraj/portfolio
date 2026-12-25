import { still, clamp } from "./loop.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const root = document.documentElement;
const { gsap, ScrollTrigger, Lenis } = window;
const moves = !!(gsap && ScrollTrigger) && !still;
const phone = matchMedia("(max-width: 899px)");
const fine = matchMedia("(hover: hover) and (pointer: fine)");
const near = (el, fn, margin = "600px 0px") => {
  if (!el) return;
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); fn(); } }, { rootMargin: margin });
  io.observe(el);
};

if (gsap && ScrollTrigger) {
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true });
}

/* ---------- Scrolling: smoothed for a wheel, native for touch ---------- */
let lenis = null;
if (moves && Lenis && fine.matches) {
  lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1 });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
const barHeight = () => $(".bar").offsetHeight;
/* Layout position, so a sheet still being squared up does not skew it */
const offsetWithin = (el, box) => { let y = 0; for (let n = el; n && n !== box && box.contains(n); n = n.offsetParent) y += n.offsetTop; return y; };
/* A section that opens with a scene is entered where the scene has played */
const restAt = (el) => {
  const top = el.getBoundingClientRect().top + scrollY;
  const scene = moves && (el.id === "contact" || el.id === "architect-profile") ? el.firstElementChild : null;
  if (scene) return top + scene.offsetHeight - scene.firstElementChild.offsetHeight;
  if (el.id === "hero") return 0;
  if (el.classList.contains("case")) return top - barHeight() - 24;
  /* Land on the section, but never with its heading behind the header */
  const head = $("h2", el);
  return head ? Math.min(top + 4, top + offsetWithin(head, el) - barHeight() - 24) : top;
};
const goTo = (el, jump) => {
  const y = Math.max(0, restAt(el));
  if (lenis && !jump) lenis.scrollTo(y, { duration: 1.3, easing: (t) => 1 - Math.pow(1 - t, 4) });
  else scrollTo({ top: y, behavior: jump || still ? "instant" : "smooth" });
};
/* A popover, or a class where popovers are missing */
const menu = (() => {
  const el = $("#menu"), button = $(".bar-menu"), behind = [$(".skip"), $(".bar"), $("main"), $(".contact")];
  let open = false;
  const sync = (on) => {
    if (on === open) return;
    open = on;
    behind.forEach((n) => { n.inert = on; });
    root.style.overflow = on ? "hidden" : "";
    lenis?.[on ? "stop" : "start"]();
    if (on) $("a", el).focus();
  };
  if (typeof el.showPopover === "function") {
    el.addEventListener("beforetoggle", (e) => { if (e.newState === "closed") sync(false); });
    el.addEventListener("toggle", (e) => { if (e.newState === "open") sync(true); });
    return { close: () => { if (open) el.hidePopover(); } };
  }
  const set = (on) => { el.classList.toggle("is-open", on); sync(on); if (!on) button.focus({ preventScroll: true }); };
  button.addEventListener("click", () => set(true));
  $(".menu-close").addEventListener("click", () => set(false));
  addEventListener("keydown", (e) => { if (open && e.key === "Escape") set(false); });
  return { close: () => { if (open) set(false); } };
})();
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const el = document.getElementById(a.hash.slice(1));
  if (!el) return;
  e.preventDefault();
  menu.close();
  history.pushState(null, "", el.id === "hero" ? location.pathname : a.hash);
  goTo(el);
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.style.outline = "none";
  el.focus({ preventScroll: true });
});

/* ---------- Header: which section, which paper ---------- */
const bar = $(".bar"), mark = $(".bar-mark"), here = $(".bar-here");
const links = $$(".bar-nav a, .menu a");
const names = { philosophy: "Philosophy", pillars: "Pillars", projects: "Work", record: "Record", about: "Story", contact: "Contact" };
let current = null;
const setCurrent = (id) => {
  if (id === current) return;
  current = id;
  links.forEach((a) => (a.hash === `#${id}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  here.textContent = names[id] || "Menu";
  placeMark();
};
const placeMark = () => {
  const a = $(".bar-nav [aria-current]");
  mark.style.transform = a ? `translateX(${a.offsetLeft + 14}px) scaleX(${(a.offsetWidth - 28) / 100})` : mark.style.transform.replace(/scaleX\([^)]*\)/, "scaleX(0)");
};
addEventListener("resize", placeMark);
document.fonts?.ready.then(placeMark);
const spy = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) setCurrent(e.target.dataset.at || ""); }), { rootMargin: "-45% 0px -54% 0px" });
$$("main > section, .contact").forEach((el) => {
  el.dataset.at = names[el.id] ? el.id : el.id === "human" ? "about" : "";
  spy.observe(el);
});

/* Tones change exactly as a surface passes under the header. Scenes that
   turn from one to the other say so through `turn`. */
const surfaces = $$("[data-tone]:not(.bar)").map((el) => ({ el, tone: el.dataset.tone, end: el.dataset.toneEnd, turned: false, clear: false, top: 0, bottom: 0 }));
const surface = (el) => surfaces.find((s) => s.el === el);
let line = 32;
const measureSurfaces = () => { line = barHeight() / 2; surfaces.forEach((s) => { const r = s.el.getBoundingClientRect(); s.top = r.top + scrollY; s.bottom = s.top + r.height; }); toneNow(); };
const toneNow = () => {
  const y = scrollY + line;
  let hit = null;
  for (const s of surfaces) if (y >= s.top + (s.late || 0) && y < s.bottom + 1) hit = s;
  if (!hit) return;
  const tone = hit.turned && hit.end ? hit.end : hit.tone;
  if (bar.dataset.tone !== tone) bar.dataset.tone = tone;
  bar.toggleAttribute("data-clear", hit.clear);
};
new ResizeObserver(measureSurfaces).observe(document.body);
addEventListener("scroll", toneNow, { passive: true });

/* ---------- Booking ---------- */
{
  const dialog = $("#booking-modal");
  const note = $(".book-alt"), status = $(".book-alt p"), waiting = status.textContent;
  let loaded = false, timer = 0;
  const tell = (text) => { clearTimeout(timer); status.textContent = text; note.classList.add("is-late"); };
  const fail = () => {
    tell("The calendar could not load here.");
    loaded = false;                     /* the next opening tries again */
    delete window.Cal;
    $("#my-cal-inline-soumya").replaceChildren();
  };
  const load = () => {
    if (loaded) return;
    loaded = true;
    status.textContent = waiting;
    note.classList.remove("is-late");
    timer = setTimeout(tell, 5000, "The calendar is taking longer than it should.");
    const queue = (api, args) => api.q.push(args);
    window.Cal = window.Cal || function (...args) {
      const cal = window.Cal;
      if (!cal.loaded) {
        cal.ns = {}; cal.q = cal.q || [];
        const script = document.createElement("script");
        script.onerror = () => { script.remove(); fail(); };
        script.src = "https://app.cal.com/embed/embed.js";
        document.head.append(script);
        cal.loaded = true;
      }
      if (args[0] === "init") {
        const api = function (...a) { queue(api, a); };
        api.q = api.q || [];
        if (typeof args[1] === "string") { cal.ns[args[1]] = cal.ns[args[1]] || api; queue(cal.ns[args[1]], args); queue(cal, ["initNamespace", args[1]]); }
        else queue(cal, args);
        return;
      }
      queue(cal, args);
    };
    window.Cal("init", "soumya", { origin: "https://app.cal.com" });
    window.Cal.ns.soumya("inline", { elementOrSelector: "#my-cal-inline-soumya", config: { layout: "month_view", useSlotsViewOnSmallScreen: "true" }, calLink: "evergrow/soumya" });
    window.Cal.ns.soumya("ui", { cssVarsPerTheme: { light: { "cal-brand": "#292929" }, dark: { "cal-brand": "#D5B473" } }, hideEventTypeDetails: false, layout: "month_view" });
    window.Cal.ns.soumya("on", { action: "linkReady", callback: () => { clearTimeout(timer); dialog.classList.add("is-ready"); } });
  };
  if (dialog.showModal) {
    document.addEventListener("click", (e) => {
      const a = e.target.closest("[data-book]");
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      dialog.showModal();
      root.style.overflow = "hidden";
      lenis?.stop();
      load();
    });
    dialog.addEventListener("close", () => { root.style.overflow = ""; lenis?.start(); });
    dialog.addEventListener("click", (e) => { if (e.target === dialog || e.target.closest(".book-close")) dialog.close(); });
  }
}

/* ---------- Drawings, each loaded as it comes near ---------- */
const hero = $("#hero");
let tower = null;
import("./tower.js").then((m) => {
  tower = m.tower($(".tower"));
  if (!tower || still) return;
  if (!gsap || root.classList.contains("seen")) { tower.build = 1; return; }
  gsap.to(tower, { build: 1, duration: 1.2, ease: "power2.inOut" });
}).catch(() => {});

near($(".flow"), () => import("./flow.js").then((m) => m.flow($(".flow"))));
let model = null, wanted = -1;
near($(".record"), () => import("./city.js").then((m) => { model = m.city($(".city")); model.select(moves ? wanted : 8); }));

if (fine.matches && !still) {
  const lines = $$(".crosshair i"), cross = $(".crosshair");
  hero.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    cross.classList.add("is-on");
    lines[0].style.transform = `translateX(${e.clientX}px)`;
    lines[1].style.transform = `translateY(${e.pageY}px)`;
  }, { passive: true });
  hero.addEventListener("pointerleave", () => cross.classList.remove("is-on"));
}

/* A link straight to a section. The browser makes its own jump at some point
   while the page loads, so land again after each change of height until the
   visitor takes over. */
let landing = location.hash.length > 1 && performance.getEntriesByType("navigation")[0]?.type !== "reload";
const arrive = () => {
  const el = landing && document.getElementById(location.hash.slice(1));
  if (el) goTo(el, true);
};
if (landing) {
  const stop = () => { landing = false; grown.disconnect(); };
  const grown = new ResizeObserver(arrive);
  grown.observe(document.body);
  ["wheel", "touchstart", "pointerdown", "keydown"].forEach((t) => addEventListener(t, stop, { once: true, passive: true }));
  const settle = () => { arrive(); setTimeout(arrive, 150); setTimeout(() => { arrive(); stop(); }, 1200); };
  if (document.readyState === "complete") settle(); else addEventListener("load", settle);
}

if (moves) motion();
else {
  /* Without the closing scene the contact sheet is simply night */
  surface($(".contact")).tone = "night";
  measureSurfaces();
}

/* ---------- Motion ---------- */
function motion() {
  root.classList.add("motion");
  const scrub = (trigger, start, end, vars = {}) => ({ trigger, start, end, scrub: true, invalidateOnRefresh: true, ...vars });

  /* Headlines set line by line; figures, rules and photographs draw once */
  const split = (el) => {
    const walk = (node) => [...node.childNodes].forEach((n) => {
      if (n.nodeType === 1) return walk(n);
      if (n.nodeType !== 3 || !n.data.trim()) return;
      const out = document.createDocumentFragment();
      /* Punctuation right after an italic word stays on that word's line */
      const tail = n.previousSibling?.nodeType === 1 && n.data.match(/^[.,?]+/);
      const last = tail && $$(".w > span", n.previousSibling).pop();
      if (last) {
        const dot = document.createElement("span");
        dot.className = "pt"; dot.textContent = tail[0]; last.append(dot);
        n.data = n.data.slice(tail[0].length);
      }
      n.data.split(/(\s+)/).forEach((part) => {
        if (!part.trim()) return void (part && out.append(" "));
        const w = document.createElement("span"), i = document.createElement("span");
        w.className = "w"; i.textContent = part; w.append(i); out.append(w);
      });
      n.replaceWith(out);
    });
    walk(el);
  };
  const heads = $$(".title");
  heads.forEach(split);
  const lineUp = () => heads.map((h) => [h, $$(".w", h).map((w) => w.offsetTop)]).forEach(([h, tops]) => {
    const rows = [...new Set(tops.map((t) => Math.round(t / 12)))].sort((a, b) => a - b);
    $$(".w", h).forEach((w, i) => w.style.setProperty("--l", rows.indexOf(Math.round(tops[i] / 12))));
  });
  lineUp();

  const count = (el) => {
    const to = +el.dataset.count, places = (el.dataset.count.split(".")[1] || "").length, o = { v: to * 0.5 };
    gsap.to(o, { v: to, duration: 1.7, ease: "expo.out", onUpdate: () => { el.textContent = o.v.toFixed(places); } });
  };
  const enter = new IntersectionObserver((list) => list.forEach((e) => {
    if (!e.isIntersecting) return;
    enter.unobserve(e.target);
    e.target.classList.add("is-in");
    $$("[data-count]", e.target).forEach(count);
  }), { rootMargin: "0px 0px -14% 0px", threshold: 0.12 });
  [...heads, ...$$(".principles li, .pillar, .dim-row > div, .nums, .case-fig, .photo, .sign")].forEach((el) => { if (!el.closest(".door, .shut")) enter.observe(el); });

  /* Hero: the tower pulls apart into its three levels as the sheet leaves */
  gsap.timeline({ scrollTrigger: scrub(hero, "top top", "bottom top", { onUpdate: (s) => { if (tower) tower.exit = s.progress; } }) });

  /* 1. Paper to night: one line becomes a door, and the door opens */
  const css = (el, n) => getComputedStyle(el).getPropertyValue(n);
  const frame = (el) => {
    const w = innerWidth, num = (n) => parseFloat(css(el, n)), ax = num("--axis"), dw = num("--door-w");
    return { l: ax - dw / 2, r: ax + dw / 2, t: num("--door-top"), b: num("--door-base"), w, inset: `inset(${num("--door-top")}% ${100 - ax - dw / 2}% ${100 - num("--door-base")}% ${ax - dw / 2}%)` };
  };
  /* A scene is over when its stage lets go, whatever the address bar does */
  const letsGo = (scene) => () => `bottom ${scene.firstElementChild.offsetHeight}px`;
  const door = $(".door"), pen = $(".door-stage .door-draw path"), room = $(".door-room"), leaf = $(".door-leaf");
  const drawDoor = (box, line) => {
    const f = frame(box), h = box.offsetHeight, X = (p) => (p / 100) * f.w, Yy = (p) => (p / 100) * h;
    line.setAttribute("d", `M0 ${Yy(f.b)}H${X(f.l)}V${Yy(f.t)}H${X(f.r)}V${Yy(f.b)}H${f.w}`);
    const len = Math.ceil(line.getTotalLength());
    line.style.strokeDasharray = len;
    return len;
  };
  gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: scrub(door, "top 80%", letsGo(door), { onUpdate: (s) => { const S = surface($(".intro")); S.clear = s.progress < 0.62; S.turned = false; S.tone = s.progress > 0.93 ? "night" : "paper"; } }) })
    .fromTo(pen, { strokeDashoffset: () => drawDoor($(".door-stage"), pen) }, { strokeDashoffset: 0, duration: 0.42, ease: "power1.inOut" }, 0)
    .fromTo(leaf, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.04 }, 0.4)
    .fromTo(leaf, { rotationY: 0, transformPerspective: 1400 }, { rotationY: -86, duration: 0.24, ease: "power1.inOut" }, 0.46)
    .to(leaf, { autoAlpha: 0, duration: 0.03 }, 0.69)
    .fromTo(room, { clipPath: () => frame(door).inset, autoAlpha: 0 }, { autoAlpha: 1, duration: 0.01 }, 0.45)
    .fromTo(room, { clipPath: () => frame(door).inset }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.34, ease: "power2.inOut", immediateRender: false }, 0.64)
    .fromTo(".portrait", { scale: 0.8 }, { scale: 1, duration: 0.5, ease: "power1.out" }, 0.46)
    .fromTo(".door-copy .lede", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.08 }, 0.9)
    .call(() => $(".door-copy .title").classList.toggle("is-in", gsap.getProperty(room, "opacity") > 0.5), null, 0.8);

  /* 2. The line falls out of that room and into the platform */
  gsap.fromTo(".axis", { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: scrub(".axis", "top 92%", "bottom 55%") });

  /* 3. Night to paper: the question, then an elevation rises over it */
  const rise = $(".rise"), blocks = $$(".rise-blocks i"), word = $(".rise-q em");
  const heights = [0.3, 0.12, 0.42, 0.2, 0, 0.34, 0.08, 0.46, 0.24];
  gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: scrub(rise, "top 85%", letsGo(rise), { onUpdate: (s) => { const S = surface(rise); S.clear = s.progress < 0.5; S.turned = s.progress > 0.74; } }) })
    .fromTo(word, { "--wg": 250 }, { "--wg": 760, duration: 0.55 }, 0.05)
    .fromTo(".rise-ground", { scaleX: 0 }, { scaleX: 1, duration: 0.35, ease: "power1.inOut" }, 0.18)
    .fromTo(".rise-blocks", { "--w": 1 }, { "--w": 0, duration: 0.1 }, 0.82)
    .set({}, {}, 1)
    .add(blocks.map((b, i) => gsap.fromTo(b, { yPercent: 101 }, { yPercent: 0, duration: 0.3, ease: "power1.inOut", delay: heights[i] * 0.33 })), 0.33);

  /* 4. Paper on paper: the next sheet is laid down and squared up */
  gsap.fromTo(".sheet", { rotation: () => (phone.matches ? 3 : 4.2), x: () => innerWidth * 0.05, y: 60 }, { rotation: 0, x: 0, y: 0, ease: "power1.out", scrollTrigger: scrub(".pillars", "top bottom", "top 12%") });

  /* 5. A long shadow crosses the sheet, and the numbers hang on one line */
  const across = () => (phone.matches ? "scaleY" : "scaleX");
  const dims = surface($(".dims"));
  gsap.fromTo(".dim-line", { [across()]: 0 }, { [across()]: 1, ease: "none", scrollTrigger: scrub(".dims-in", "top 92%", () => (phone.matches ? "bottom 60%" : "top 38%")) });
  gsap.fromTo(".dim-drop", { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: scrub(".dims-in", "top 45%", () => "bottom top") });

  /* 6. That line turns down into the rail of the case files */
  gsap.fromTo(".wi-rail i", { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: scrub(".work-index", "top 60%", "bottom 60%") });
  const files = $$(".work-index a");
  $$(".case").forEach((c, i) => ScrollTrigger.create({ trigger: c, start: "top 55%", end: "bottom 55%", onToggle: (s) => { if (s.isActive) files[i].setAttribute("aria-current", "true"); else files[i].removeAttribute("aria-current"); } }));

  /* The working set travels only when the visitor does */
  gsap.fromTo(".stack-run", { x: () => innerWidth * 0.55 }, { x: () => innerWidth * 0.4 - $(".stack-run").offsetWidth, ease: "none", scrollTrigger: scrub(".stack", "top bottom", "bottom top") });

  /* 7. Night to paper: a roll is drawn across the board */
  const record = $(".record"), rec = surface(record);
  gsap.timeline({ defaults: { ease: "power1.inOut" }, scrollTrigger: scrub(record, "top 96%", "top 8%") })
    .fromTo(".roll", { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }, 0)
    .fromTo(".roll-edge", { x: 0 }, { x: () => innerWidth + 60 }, 0);
  const rows = $$(".launches li");
  const choose = (i) => { wanted = i; rows.forEach((r, j) => r.classList.toggle("is-on", j === i)); model?.select(i); };
  const mm = gsap.matchMedia();
  mm.add("(min-width: 900px) and (min-height: 640px)", () => {
    choose(0);
    ScrollTrigger.create({ trigger: ".roll", start: "top top", end: "bottom bottom", onUpdate: (s) => { choose(Math.min(8, Math.floor(clamp(s.progress * 1.06) * 9))); model?.turn(s.progress); } });
  });
  mm.add("(max-width: 899px), (max-height: 639px)", () => {
    rows.forEach((r, i) => ScrollTrigger.create({ trigger: r, start: "top 72%", onEnter: () => choose(i), onEnterBack: () => choose(i), onLeaveBack: () => i && choose(i - 1) }));
    ScrollTrigger.create({ trigger: ".launches", start: "top bottom", end: "bottom top", onUpdate: (s) => model?.turn(s.progress) });
  });

  /* 8. Paper to night: the same nine buildings, and their windows come on */
  const dusk = $(".dusk"), lit = $$(".skyline .lit");
  gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: scrub(dusk, "top 4%", letsGo(dusk), { onUpdate: (s) => { surface(dusk).turned = s.progress > 0.06; } }) })
    /* Night comes down like a blind: every word stays ink on paper or cream on night */
    .fromTo(".dusk-night", { clipPath: "inset(0% 0% 100% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.55 }, 0.03)
    .fromTo(lit, { opacity: 0 }, { opacity: 0.92, duration: 0.05, stagger: 0.06 }, 0.62);

  /* The rail runs through the story; the year keeps up with the reader */
  gsap.fromTo(".eras-rail i", { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: scrub(".eras", "top 60%", "bottom 60%") });
  const reel = $(".year-reel");
  $$(".eras > li:not(.eras-rail)").forEach((li, i) => ScrollTrigger.create({ trigger: li, start: "top 60%", onEnter: () => { li.classList.add("is-on"); reel.style.transform = `translateY(${-i}em)`; }, onLeaveBack: () => { li.classList.remove("is-on"); reel.style.transform = `translateY(${-Math.max(0, i - 1)}em)`; } }));

  /* 9. Night to paper: the rail runs out into hills */
  [["1", 34], ["2", 58], ["3", 84]].forEach(([n, y]) => gsap.fromTo(`.hill-${n}`, { yPercent: y }, { yPercent: 0, ease: "none", scrollTrigger: scrub(".hills", "top bottom", "top 22%") }));
  $$(".photo img").forEach((img) => gsap.fromTo(img, { yPercent: -5 }, { yPercent: 5, ease: "none", scrollTrigger: scrub(img.closest(".photo"), "top bottom", "bottom top") }));

  /* 10. Paper to night: the sheet closes down to a lit doorway */
  const shut = $(".shut"), contact = surface($(".contact")), pen2 = $(".shut-paper path");
  /* The same door is drawn again on the last sheet as it arrives */
  gsap.fromTo(pen2, { strokeDashoffset: () => drawDoor($(".shut-stage"), pen2) }, { strokeDashoffset: 0, ease: "none", scrollTrigger: scrub(shut, "top 78%", "top 6%") });
  gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: scrub(shut, "top 4%", letsGo(shut), { onUpdate: (s) => { contact.turned = s.progress > 0.03; } }) })
    .fromTo(".shut-paper", { clipPath: "inset(0% 0% 0% 0%)" }, { clipPath: () => frame($(".shut-stage")).inset, duration: 0.74, ease: "power2.inOut" }, 0.02)
    .set(".shut-paper", { autoAlpha: 0 }, 0.77)
    .fromTo(".shut-spill", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, 0.74)
    .fromTo(".shut-copy > :not(h2)", { opacity: 0 }, { opacity: 1, duration: 0.12, stagger: 0.04 }, 0.78);
  /* Tabbing in from above must not land on something still covered */
  shut.addEventListener("focusin", () => { if (shut.getBoundingClientRect().bottom > shut.firstElementChild.offsetHeight + 4) goTo($(".contact"), true); });
  ScrollTrigger.create({ trigger: shut, start: "top -28%", onEnter: () => $(".shut .title").classList.add("is-in") });

  ScrollTrigger.addEventListener("refresh", () => {
    dims.late = $(".dims").offsetTop && (phone.matches ? 0.18 : 0.34) * innerHeight * 0.5;
    rec.late = 0;
    measureSurfaces();
  });
  document.fonts?.ready.then(() => { lineUp(); ScrollTrigger.refresh(); arrive(); });
  /* Opening a case file changes the page's height below it */
  document.addEventListener("toggle", (e) => { if (e.target.matches?.(".more")) setTimeout(() => ScrollTrigger.refresh(), 600); }, true);
}
