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
