// "Last Light": walkers come up the three roads at dusk. The residents know their
// streets: they spot, repair, carry, ring the bell and shoot straight.
import { createOperation } from "./operation.js";
import { SCOUT, KAMIKAZE, BOMBER, WALKER } from "./battle-sim.js";

const SOUTH = [[0, 128], [0, 100], [0, 74], [0, 55], [0, 34], [2, 12]];
const WEST = [[-118, 74], [-96, 62], [-80, 38], [-56, 34], [-56, 27], [-22, 27], [-4, 14]];
const EAST = [[124, 48], [98, 36], [77, 21], [76, 1], [44, 0], [16, 0], [8, 4]];
export const TOWN_OP = {
  id: "bot-invasion", title: "Last Light", place: "Town streets", craft: "biplane", start: "foot", swap: false, center: { x: 0, z: 20 }, hour: 17.2, hours: [17.35, 17.6, 17.85, 18.15],
  text: "Three roads, one square and every neighbour you have ever talked to. Hold until the lamps are lit.",
  intro: "Walkers on all three roads. The town stands with you.",
  radio: [["Rhea", "Barricades are up. Bells are ready. Pick a street."], ["Otto", "I have catalogued them. They are all bad."]],
  victory: ["The lamps are lit", "Nobody lost a home tonight. Mira is baking for everyone."], defeat: ["The square has fallen", "The bell still works. Ring it and start again."],
  waves: () => [
    { title: "South road", text: "Watch the avenue.", groups: [{ kind: WALKER, n: 12, every: 1.6, x: 0, z: 142, spread: 8, lane: 0 }] },
    { title: "West road", text: "They are coming past the archive.", groups: [{ kind: WALKER, n: 10, every: 1.4, x: -126, z: 78, spread: 8, lane: 1 }, { kind: SCOUT, n: 4, at: 4, every: 1.2, x: -260, z: 180, y: 60, spread: 60 }] },
    { title: "Two roads", text: "Follow the bell.", radio: ["Nia", "East side is moving too! Two streets, one of you, all of us!"], groups: [{ kind: WALKER, n: 10, every: 1.5, x: 130, z: 50, spread: 8, lane: 2 }, { kind: WALKER, n: 9, at: 7, every: 1.4, x: 0, z: 142, spread: 8, lane: 0 }, { kind: KAMIKAZE, n: 3, at: 11, every: 2, x: 200, z: 260, y: 90, spread: 50 }] },
    { title: "Every street", text: "Fall back to the square if you must.", rest: 13, groups: [{ kind: WALKER, n: 12, every: 1.3, x: 0, z: 142, spread: 9, lane: 0 }, { kind: WALKER, n: 10, at: 3, every: 1.3, x: -126, z: 78, spread: 9, lane: 1 }, { kind: WALKER, n: 10, at: 6, every: 1.3, x: 130, z: 50, spread: 9, lane: 2 }, { kind: SCOUT, n: 5, at: 8, every: 1, x: 0, z: 320, y: 65, spread: 90 }, { kind: BOMBER, n: 1, at: 16, x: -300, z: 200, y: 75 }] },
  ],
  setup(battle) {
    battle.lanes.push(SOUTH, WEST, EAST);
    battle.addAsset({ name: "Town square", x: 0, z: 2, r: 5, h: 4, max: 900, core: true, value: 1.2, kind: "works" });
    battle.addAsset({ name: "South barricade", x: 0, z: 63, r: 4, h: 1.4, max: 520, value: 1.3, kind: "works" });
    battle.addAsset({ name: "West barricade", x: -48, z: 34, r: 4, h: 1.4, max: 520, value: 1.3, kind: "works" });
    battle.addAsset({ name: "East barricade", x: 64, z: 0, r: 4, h: 1.4, max: 520, value: 1.3, kind: "works" });
    battle.addAsset({ name: "Lantern Inn", x: 34, z: 46, r: 6.5, h: 6, max: 700, value: 0.7, kind: "building" });
    return {
      posts: [{ x: -2.6, z: 61, yaw: 0 }, { x: 2.8, z: 60, yaw: 0 }, { x: -46, z: 32, yaw: -1.57 }, { x: -46, z: 37, yaw: -1.57 }, { x: 61, z: -2.6, yaw: 1.57 }, { x: 61, z: 3, yaw: 1.57 }, { x: -3.8, z: 19, yaw: 0 }, { x: 4, z: 20, yaw: 0 }],
      guns: [{ x: 0, z: 26, yaw: 0 }], works: [{ type: "depot", x: 7, z: -5, yaw: 0.3 }],
      foot: { x: 0.4, z: 13, yaw: 0 }, air: { x: 0, y: 80, z: -60, yaw: 0 }, hero: { x: 0, z: 15 },
      allies: { residents: 8, soldiers: 3, depot: { x: 7, z: -5 }, bell: { x: 9, z: -8 }, dome: { x: 0, z: 6, r: 30 }, from: [40, 860] },
    };
  },
};
export const createBotInvasion = ctx => createOperation(ctx, TOWN_OP);
