// Campaign and free play: what missions exist, what unlocks next, medals, and
// the occasional radio call. It never speaks up while the player is reading.
//
// createDirector(ctx) -> {
//   open()                          the Operations board
//   start(id, {difficulty, campaign, ...})   stop()      active -> running mode or null
//   register({id, title, place, text, start, stop, update, active}, {campaign?})   add another agent's mode to the board
//   update(dt), progress(), quiet(on), state() }
// ctx.reading() (optional) returns true while content is open; known dialogs are checked as well.
import { clamp } from "../engine/world-map.js";
import { createFlightSchool } from "./flight-school.js";
import { createSkyDefense, createCounterstrike } from "./sky-defense.js";
import { createBeachBattle } from "./beach-battle.js";
import { createBotInvasion } from "./bot-invasion.js";

const KEY = "swaraj-ops-v1", RANK = { "": 0, bronze: 1, silver: 2, gold: 3 };
/** The arc: learn to fly, the warning, the beach, the town, then the carrier over an island. */
export const STORY = [
  { id: "flight-school", call: ["Rhea, at the airfield", "The biplane is fuelled and the sky is empty. Come and learn her tricks while it lasts."], next: "Learn to fly" },
  { id: "sky-defense", call: ["Radio warning", "Unknown aircraft crossing the bay, a lot of them. We need every pilot we have."], next: "Scramble" },
  { id: "beach-battle", call: ["Coast watch", "They lost the sky, so they are coming by sea. Landing craft off the south beach."], next: "To the beach" },
  { id: "bot-invasion", call: ["Town bell", "Some of them got round us. Walkers on all three roads, and the lamps are not lit yet."], next: "Defend the town" },
  { id: "counterstrike", call: ["Control", "We found where they come from. One carrier left, and it is over somebody else's home."], next: "Counterstrike" },
];
/** Fair for a first try, firmer for someone collecting gold. Pure, for tests. */
export function difficultyFor(save, id, touch = false) {
  const m = save.missions[id] || {}, golds = Object.values(save.missions).filter(v => v.medal === "gold").length;
  return clamp(0.78 + 0.16 * (m.wins || 0) + 0.06 * golds - 0.14 * (m.streakLost || 0) - (touch ? 0.08 : 0), 0.55, 1.9);
}
/** Fold a result into the save. Returns {save, newBest, newMedal}. */
export function record(save, r) {
  const m = save.missions[r.id] ||= { best: 0, medal: "", wins: 0, plays: 0, streakLost: 0 }, newBest = r.won && r.score > m.best, newMedal = RANK[r.medal || ""] > RANK[m.medal || ""];
  m.plays++; if (r.won) { m.wins++; m.streakLost = 0; } else m.streakLost++;
  if (newBest) m.best = r.score; if (newMedal) m.medal = r.medal;
  const i = STORY.findIndex(s => s.id === r.id); if (r.won && i === save.chapter) save.chapter = Math.min(STORY.length, i + 1);
  save.total += r.score || 0;
  return { save, newBest, newMedal };
}
export const freshSave = () => ({ chapter: 0, missions: {}, total: 0, quiet: false });

export function createDirector(ctx) {
  const modes = new Map(), order = []; let save = freshSave(), active = null, callT = 150, offer = null, finale = 0;
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.missions) save = { ...save, ...s }; } catch { /* private mode or first visit */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode */ } };
  // Built on first use: a portfolio visitor who never plays pays nothing.
  const lazy = (id, title, place, text, make) => { modes.set(id, { id, title, place, text, make, mode: null, story: STORY.some(s => s.id === id) }); order.push(id); };
  lazy("flight-school", "Skylark Trials", "Runway, coast and mountains", "Rings, sea stacks and stunts. Three courses, a pace plane to chase.", createFlightSchool);
  lazy("sky-defense", "Skyshield", "Over the town and airfield", "Five air raids and a carrier. Cannon, missiles, bombs and flares.", createSkyDefense);
  lazy("beach-battle", "Battle of Goa Beach", "South beach", "Hold the sand on foot, man the guns, or fly the bombing run yourself.", createBeachBattle);
  lazy("bot-invasion", "Last Light", "Town streets", "Walkers on three roads and every neighbour on your side.", createBotInvasion);
  lazy("counterstrike", "Counterstrike", "Across the water", "The last carrier, over an island that needs you.", createCounterstrike);
  // Built by another part of the game; it joins the board once its file is there.
  // The dive mode is unfinished: add ?dive=1 to try it once js/modes/dive.js exists.
  if (new URLSearchParams(globalThis.location?.search).has("dive")) import("./dive.js").then(m => { if (modes.has("dive")) return; lazy("dive", m.TITLE || "Under the bay", m.PLACE || "Reef, wrecks and caverns", m.TEXT || "Swim down, follow the light and see what the sea has been keeping.", m.createDive); }).catch(() => {});
  const reading = () => ctx.reading?.() || document.hidden || !!document.querySelector("#dialog:not(.hidden), #plain:not(.hidden), #desk:not(.hidden), #play:not(.hidden), #title:not(.hidden), .wg-root:not(.hidden), [aria-modal=true]:not(.hidden)");
  const free = () => !active && !offer && !reading() && (!ctx.getMode || /^(foot|walk|car|plane)?$/.test(ctx.getMode() || "")) && !ctx.busy?.();

  function start(id, opts = {}) {
    const m = modes.get(id); if (!m) return null;
    offer?.close(); offer = null; if (active) active.stop();
    m.mode ||= m.make(ctx); active = m.mode;
    const campaign = opts.campaign ?? STORY[save.chapter]?.id === id;
    m.mode.start({ ...opts, difficulty: opts.difficulty ?? difficultyFor(save, id, ctx.input?.touch), campaign, onDone: r => finish(r, campaign) });
    return m.mode;
  }
  function finish(r, campaign) {
    const before = save.chapter, { newBest, newMedal } = record(save, r); keep(); ctx.addScore?.(r.score, r.id);
    const note = newMedal ? "New medal for the hall." : newBest ? "Your best yet." : save.missions[r.id].best ? `Best so far ${save.missions[r.id].best.toLocaleString("en-GB")}.` : "";
    if (r.won && campaign && before !== save.chapter) {
      const next = STORY[save.chapter];
      if (!next) { finale = 24; return { note: "The island is safe. There is a party on the beach and you are the reason." }; }
      return { note, label: next.next, run: () => start(next.id, { campaign: true }) };
    }
    return { note };
  }
  function ring() {
    const beat = STORY[save.chapter] || STORY[1 + Math.floor(Math.random() * 4)];
    ctx.audio?.play("radio", { gain: 0.6 });
    offer = ctx.hud.offer({ title: beat.call[0], text: beat.call[1], accept: "Answer the call", decline: "Not now", onAccept: () => { offer = null; start(beat.id, { campaign: beat.id === STORY[save.chapter]?.id }); }, onDecline: () => { offer = null; callT = 420 + Math.random() * 240; } });
  }
  const api = {
    get active() { return active?.active ? active : null; }, modes, start,
    stop() { active?.stop(); active = null; },
    register(mode, { campaign = false } = {}) { modes.set(mode.id, { id: mode.id, title: mode.title, place: mode.place || "", text: mode.text || "", make: () => mode, mode, story: campaign }); if (!order.includes(mode.id)) order.push(mode.id); },
    open() {
      if (active?.active) return;
      const rows = order.map(id => { const m = modes.get(id), s = save.missions[id] || {}, i = STORY.findIndex(b => b.id === id); return { id, title: m.title, place: m.place, text: m.text, medal: s.medal, best: s.best, locked: id === "counterstrike" && save.chapter < 4 && !s.plays ? "Opens when the town is safe." : "", time: i === save.chapter ? "Next in the story" : "" }; });
      const golds = Object.values(save.missions).filter(m => m.medal).length;
      ctx.hud.board(rows, start, null, { progress: save.chapter >= STORY.length ? `Story complete, ${golds} medals` : `Chapter ${save.chapter + 1} of ${STORY.length}, ${golds} medals` });
    },
    update(dt) {
      if (active) { active.update(dt); if (!active.active) { active = null; callT = Math.max(callT, 300); } return; }
      if (finale > 0) {
        // Fireworks over the bay after the last mission, while the player walks home.
        finale -= dt; if (Math.random() < dt * 1.8 && ctx.fx) { const x = (Math.random() - 0.5) * 180, z = 300 + Math.random() * 60, y = 62 + Math.random() * 30, c = [[13, 9, 4], [5, 9, 13], [13, 5, 3], [6, 12, 6]][Math.floor(Math.random() * 4)]; for (let i = 0; i < 3; i++) ctx.fx.sparks(x, y, z, { count: 30, speed: 19, color: c, size: 0.14, life: 1.7 }); ctx.fx.glow(x, y, z, 30, ...c.map(v => v * 0.3)); ctx.audio?.play("boom", { x, y, z, gain: 0.4, rate: 1.7 }); }
      }
      if (save.quiet || !free()) return;
      if ((callT -= dt) <= 0) { callT = 500; ring(); }
    },
    quiet(on = !save.quiet) { save.quiet = on; keep(); if (on) offer?.close(); return save.quiet; },
    progress: () => save,
    reset() { save = freshSave(); keep(); },
    state: () => ({ active: active?.active ? active.id : null, chapter: save.chapter, callIn: callT, mode: active?.state?.() }),
  };
  return api;
}
