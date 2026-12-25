import test from "node:test";
import assert from "node:assert/strict";
import { parseSave, safeValue } from "../js/engine/save.js";

const file = (records, extra = {}) => JSON.stringify({ format: "world-of-swaraj-save", version: 1, savedAt: 5, records, ...extra });

test("a save round-trips its own records", () => {
  const save = parseSave(file({ "swaraj-passport-v1": '{"stamps":{"mira":{"at":1}}}', "swaraj-sound": "off" }));
  assert.deepEqual(Object.keys(save.records), ["swaraj-passport-v1", "swaraj-sound"]);
  assert.equal(save.savedAt, 5);
});
test("foreign keys and device settings are ignored", () => {
  assert.deepEqual(parseSave(file({ token: "1", "swaraj-quality-v1": "ultra", "swaraj-backup": "{}" })).records, {});
});
test("markup, wrong files and future versions are refused", () => {
  assert.throws(() => parseSave(file({ "swaraj-residents-v1": '{"mira":{"line":"<img src=x onerror=alert(1)>"}}' })), /never write/);
  assert.throws(() => parseSave("{}"), /not a World of Swaraj save/);
  assert.throws(() => parseSave("nope"), /not a World of Swaraj save/);
  assert.throws(() => parseSave(file({}, { version: 99 })), /newer version/);
  assert.equal(safeValue(JSON.parse('{"__proto__":{"a":1}}')), false);
});
test("only real images survive as posters", () => {
  assert.equal(parseSave(file({}, { poster: { dataUrl: "data:text/html;base64,AAAA" } })).poster, null);
  assert.equal(parseSave(file({}, { poster: { dataUrl: "data:image/svg+xml;base64,AAAA" } })).poster, null);
  assert.ok(parseSave(file({}, { poster: { name: "a.png", dataUrl: "data:image/png;base64,AAAA" } })).poster);
});

function browser() {
  const data = new Map(); let left = Infinity;
  globalThis.localStorage = { get length() { return data.size; }, key: i => [...data.keys()][i], getItem: k => data.get(k) ?? null, removeItem: k => data.delete(k),
    setItem(k, v) { if (left-- <= 0) throw new Error("full"); data.set(k, String(v)); } };
  globalThis.addEventListener = () => {}; globalThis.document = { addEventListener() {} };
  let reloads = 0; globalThis.location = { reload: () => { reloads++; } };
  return { data, reloads: () => reloads, allow: n => { left = n; } };
}
test("import replaces progress, keeps the wall poster restorable and is not overwritten by autosave", async () => {
  const b = browser(), { createSave } = await import("../js/engine/save.js?a");
  const save = createSave({ capture: () => ({ x: 1, z: 1 }), summary: () => ({}) });
  b.data.set("swaraj-poster-v1", '{"name":"old"}'); b.data.set("swaraj-passport-v1", '{"stamps":{}}');
  const next = parseSave(file({ "swaraj-session-v1": '{"x":9,"z":9}' }));
  const done = save.apply(next); save.flush(); await done; save.flush();
  assert.equal(JSON.parse(b.data.get("swaraj-session-v1")).x, 9);
  assert.equal(b.data.has("swaraj-poster-v1"), false);
  assert.equal((await save.backup()).poster.name, "old");
  assert.equal(b.reloads(), 1);
});
test("when storage fails, progress stays as it was and the page does not reload", async () => {
  const b = browser(), { createSave } = await import("../js/engine/save.js?b");
  const save = createSave({ capture: () => null, summary: () => ({}) });
  b.data.set("swaraj-passport-v1", '{"stamps":{"mira":{}}}'); b.allow(0);
  await assert.rejects(save.reset(), /left as it was/);
  b.allow(1); const real = localStorage.setItem; localStorage.setItem = (k, v) => { try { real(k, v); } catch (e) { b.allow(Infinity); throw e; } };
  await assert.rejects(save.apply(parseSave(file({ "swaraj-residents-v1": "{}" }))), /left as it was/);
  assert.equal(b.data.has("swaraj-residents-v1"), false);
  assert.equal(b.data.get("swaraj-passport-v1"), '{"stamps":{"mira":{}}}');
  assert.equal(b.reloads(), 0);
});
