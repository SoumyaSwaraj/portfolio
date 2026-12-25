# Status

Paused on purpose. The playable build is `town.html?play=1`.

## In this version
Streamed islands and sea, physically based sky, weather and night, the rebuilt town, forest and wildlife, driving in town and country, free flight, personal flight, five missions, racing by car and boat, saves with export and import, an offline cache, four quality presets and a benchmark.

## Built but not connected
| Piece | Files | To resume |
| --- | --- | --- |
| Swimming | `js/engine/swim.js`, `tests/swim.test.mjs` | In `updateWalk`, when `swim.takes(player)`, call `swim.step` and use `swim.camera` |
| Caverns | `js/engine/caves*.js`, `cave-*.js`, `assets/depths/cave.bin`, `dev/depths.html` | Set `CAVES_OPEN = true` in `caves-map.js`, create caves in `engine/index.js`, update after the ocean, use `caveAt(x, y, z)?.floor` first in `floorAt` |
| Underwater view | `js/engine/underwater.js` | Create after the caves, update last |
| Dive mode, reef, wrecks | not started | `js/modes/dive.js`; the mission board loads it with `?dive=1` |
| Outfits and bodies | recipes in `tools/people` | Today every person shares one body with different skin, hair, clothes and height |

## Known faults
- No frame rate has been measured on a real graphics card. Run Settings, Benchmark on the target devices.
- Over budget in the square: Medium draws 1.46M triangles (budget 600k), High 1.92M (budget 1.5M). Low draws 266k (budget 250k). Thin plants and people first.
- No mission or race has been played to its end by hand, and Counterstrike has only been seen locked. Audio, gamepad and Ultra are untested.
- After some missions you are left at the mission site. The map opened from the south boardwalk shows open ground only.
- Isolated ground steps on two distant islands, near (223, -862) and (-2202, 261).
- Cars can slip around the ends of guard rails.
- `ripple()` and `wake()` have not been confirmed in the game itself.
