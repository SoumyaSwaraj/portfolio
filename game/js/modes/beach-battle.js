// "Battle of Goa Beach": landing craft, walkers and drones against a thin line of
// sandbags. Fight on foot, take a gun, or fly: it is one battle throughout.
import { SEA_Y, heightAt } from "../engine/world-map.js";
import { createOperation } from "./operation.js";
import { SCOUT, KAMIKAZE, BOMBER, WALKER, LANDER } from "./battle-sim.js";

/** z of the waterline on a north-south line through x. */
export function shoreline(x) { let z = 215; while (z < 420 && heightAt(x, z) > SEA_Y + 0.1) z += 1; return z; }
const LANES = [-66, -40, -14, 14, 40, 66];
export const BEACH_OP = {
  id: "beach-battle", title: "Battle of Goa Beach", place: "South beach", craft: "biplane", start: "foot", swap: true, center: { x: 0, z: 250 },
  text: "Hold the sand on foot, man the guns, or take the plane up for a bombing run in the middle of it.",
  intro: "They are coming ashore. Nothing gets past the boardwalk.",
  radio: [["Guard 1", "Landing craft on the horizon! Everyone behind the bags!"], ["Tomas", "I brought ammunition and soup. Mostly ammunition."]],
  victory: ["The beach holds", "The tide is taking what is left of them."], defeat: ["They took the boardwalk", "Fall back, regroup, try the plane sooner."],
  waves: () => {
    const sea = LANES.map(x => [x * 1.5, 432]);
    return [
      { title: "First boats", text: "Hit the ramps when they drop.", groups: [{ kind: LANDER, n: 3, every: 5, points: [sea[2], sea[3], sea[1]], spread: 14, yaw: Math.PI, lanes: [2, 3, 1], load: 5 }, { kind: SCOUT, n: 3, at: 9, every: 1.4, x: 0, z: 620, y: 70, spread: 80 }] },
      { title: "The whole width", text: "Launchers for the boats. Rifles for the walkers.", groups: [{ kind: LANDER, n: 5, every: 4, points: [sea[0], sea[5], sea[2]], spread: 20, yaw: Math.PI, lanes: [0, 5, 2], load: 5 }, { kind: SCOUT, n: 5, at: 10, every: 1.2, x: 120, z: 620, y: 75, spread: 90 }] },
      { title: "Air support, theirs", text: "Look up. A plane would help about now.", radio: ["Mira", "There is a perfectly good aeroplane by the road. Just saying."], groups: [{ kind: BOMBER, n: 1, at: 2, x: -80, z: 680, y: 80 }, { kind: KAMIKAZE, n: 4, at: 5, every: 1.6, x: -140, z: 640, y: 100, spread: 60 }, { kind: LANDER, n: 5, at: 3, every: 4.5, points: [sea[1], sea[4], sea[3]], spread: 14, yaw: Math.PI, lanes: [1, 4, 3], load: 5 }] },
      { title: "Everything they have", text: "Hold the boardwalk.", rest: 13, groups: [{ kind: LANDER, n: 8, every: 3.6, points: sea, spread: 16, yaw: Math.PI, lanes: [0, 1, 2, 3, 4, 5], load: 5 }, { kind: SCOUT, n: 6, at: 6, every: 1, x: 0, z: 660, y: 75, spread: 160 }, { kind: BOMBER, n: 1, at: 16, x: 140, z: 700, y: 85 }, { kind: KAMIKAZE, n: 4, at: 20, every: 1.5, x: 100, z: 640, y: 100, spread: 90 }] },
    ];
  },
  setup(battle) {
    const shore = LANES.map(shoreline), front = Math.min(...shore) - 32;
    battle.lanes.push(...LANES.map((x, i) => [[x, shore[i] + 1], [x * 0.92, shore[i] - 16], [x * 0.72, front + 4], [x * 0.35, 216], [x * 0.12, 206]]));
    const posts = [-54, -33, -12, 12, 33, 54].map((x, i) => ({ x, z: front - 6 + (i % 2) * 4, yaw: x * -0.004 }));
    battle.addAsset({ name: "Boardwalk command", x: 0, z: 208, r: 4.5, h: 4, max: 1000, core: true, value: 1.3, kind: "works" });
    battle.addAsset({ name: "West line", x: -34, z: front - 4, r: 5, h: 1.4, max: 620, value: 1.1, kind: "works" });
    battle.addAsset({ name: "East line", x: 34, z: front - 4, r: 5, h: 1.4, max: 620, value: 1.1, kind: "works" });
    const obstacles = []; for (let i = 0; i < 15; i++) { const x = -84 + i * 12 + Math.sin(i * 7) * 4; obstacles.push({ x, z: shoreline(x) - 7 - (i % 3) * 5 }); }
    return {
      posts, obstacles, guns: [{ x: -22, z: front - 9, yaw: 0 }, { x: 23, z: front - 9, yaw: 0 }], works: [{ type: "bunker", x: 0, z: 208, yaw: 0 }, { type: "depot", x: 9, z: 212, yaw: 0.4 }],
      foot: { x: 3, z: front - 14, yaw: 0 }, air: { x: 0, y: 80, z: 60, yaw: 0 }, scramble: { x: 30, y: 62, z: 90, yaw: 0 }, hero: { x: 0, z: front - 4 }, supply: { x: 0, y: 46, z: 150 },
      allies: { residents: 6, soldiers: 5, depot: { x: 8, z: 210 }, bell: { x: -6, z: 206 }, dome: { x: 0, z: front - 10, r: 34 }, from: [60, 900] },
    };
  },
};
export const createBeachBattle = ctx => createOperation(ctx, BEACH_OP);
