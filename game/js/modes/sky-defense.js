// "Skyshield": keep the town and the airfield standing against five air raids.
import { RUNWAY, SEA_Y, heightAt, islandsNear } from "../engine/world-map.js";
import { createOperation } from "./operation.js";
import { SCOUT, KAMIKAZE, BOMBER, CARRIER, LANDER } from "./battle-sim.js";

export const SKY = {
  id: "sky-defense", title: "Skyshield", place: "Over the town and airfield", craft: "jet", start: "air", swap: false, center: { x: 40, z: 60 },
  text: "Five raids, one wing. Lock missiles, lead with the cannon, and break the carrier's shield.",
  intro: "Raiders are crossing the bay. Keep the town and the airfield standing.",
  radio: [["Control", "Skyshield One, you are the wing today. First contacts south of the beach."], ["Bram", "The whole square is looking up, you know. No pressure."]],
  victory: ["The sky is ours", "The carrier is in the sea and the bakery is still open."], defeat: ["The town took too much", "Patch up the aircraft. We go again."],
  waves: () => [
    { title: "Scouts over the bay", text: "Fast and light. Get behind them.", groups: [{ kind: SCOUT, n: 7, every: 0.9, x: 40, z: 720, y: 95, spread: 120 }] },
    { title: "Divers", text: "They aim to hit the rooftops. Take them high.", radio: ["Rhea", "Those ones scream when they dive. Shoot them before they scream."], groups: [{ kind: KAMIKAZE, n: 6, every: 1.6, x: -520, z: 420, y: 120, spread: 90 }, { kind: SCOUT, n: 5, at: 5, every: 1, x: -380, z: 620, y: 90, spread: 100 }] },
    { title: "Heavy bombers", text: "Missiles for the bombers. Flares for what they send back.", groups: [{ kind: BOMBER, n: 2, every: 6, x: 620, z: 480, y: 105, spread: 90 }, { kind: SCOUT, n: 6, at: 2, every: 0.8, x: 560, z: 560, y: 95, spread: 120 }] },
    { title: "Both sides at once", text: "Town first. The airfield can take a knock.", groups: [{ kind: BOMBER, n: 2, every: 8, x: -640, z: 160, y: 100, spread: 80 }, { kind: KAMIKAZE, n: 6, at: 3, every: 1.3, x: 640, z: -40, y: 130, spread: 120 }, { kind: SCOUT, n: 7, at: 6, every: 0.8, x: 60, z: 760, y: 95, spread: 160 }] },
    { title: "The carrier", text: "Shoot out the four emitters, then the hull.", rest: 14, radio: ["Control", "Big return south-west. That is what has been launching them."], groups: [{ kind: CARRIER, n: 1, scale: false, x: -210, z: 560, y: 125, spread: 0, yaw: 2.6 }, { kind: SCOUT, n: 5, at: 3, every: 1, x: -240, z: 600, y: 120, spread: 90 }, { kind: BOMBER, n: 1, at: 22, x: 520, z: 420, y: 105 }] },
  ],
  setup(battle) {
    battle.addAsset({ name: "Town Hall", x: 0, z: -36, r: 9, h: 7, max: 1100, core: true, value: 1.5, kind: "building" });
    battle.addAsset({ name: "Airfield", x: RUNWAY.x - 24, z: 24, r: 12, h: 5, max: 1000, value: 1.2, kind: "building" });
    battle.addAsset({ name: "Harbour homes", x: 30, z: 50, r: 10, h: 6, max: 800, value: 0.9, kind: "building" });
    return {
      air: { x: RUNWAY.x, y: 85, z: -60, yaw: -0.35 }, foot: { x: 206, z: 24, yaw: 0 }, hero: { x: 0, z: 84 }, supply: { x: RUNWAY.x, y: 34, z: RUNWAY.z },
      allies: { residents: 3, soldiers: 4, dome: { x: 0, z: -30, r: 40 }, from: [120, 950] },
      posts: [{ x: 8, z: 12, yaw: 0 }, { x: -9, z: 13, yaw: 0 }, { x: 22, z: 30, yaw: 0.2 }, { x: -24, z: 30, yaw: -0.2 }, { x: 206, z: 48, yaw: 0 }, { x: 204, z: 4, yaw: 0 }],
    };
  },
  exit: { x: 206, z: 24 },
};
export const createSkyDefense = ctx => createOperation(ctx, SKY);

// "Counterstrike": take the fight to the carrier over the nearest settled island.
function isle() {
  let best = null, d = 1e9;
  for (const i of islandsNear(0, 0, 1500)) { const e = Math.hypot(i.x, i.z) - (i.pads.length ? 250 : 0); if (e < d) { d = e; best = i; } }
  return best;
}
export function counterstrike() {
  const home = isle(), pad = home.pads[0] || { x: home.x, z: home.z }, l = Math.hypot(home.x, home.z), ux = home.x / l, uz = home.z / l, far = [home.x + ux * 330, home.z + uz * 330], shore = [];
  // Landing lanes from open water to the houses, wherever the beach happens to be.
  for (let k = 0; k < 3; k++) { const a = Math.atan2(ux, uz) + (k - 1) * 0.6; let r = home.radius * 1.9; while (r > 20 && heightAt(home.x + Math.sin(a) * r, home.z + Math.cos(a) * r) < SEA_Y) r -= 3; shore.push([[home.x + Math.sin(a) * r, home.z + Math.cos(a) * r], [home.x + Math.sin(a) * r * 0.75, home.z + Math.cos(a) * r * 0.75], [pad.x, pad.z]]); }
  const boats = shore.map((s, k) => { const a = Math.atan2(ux, uz) + (k - 1) * 0.6; return [s[0][0] + Math.sin(a) * 210, s[0][1] + Math.cos(a) * 210]; });
  return {
    id: "counterstrike", title: "Counterstrike", place: `${home.name}, across the water`, craft: "jet", start: "air", swap: false, center: { x: home.x, z: home.z },
    text: `Their last carrier is sitting over ${home.name}. Bomb the beachhead, then bring it down.`,
    intro: `${home.name} is calling for help. This is where it ends.`, radio: [["Control", "All wings, we are done defending. Go and get them."], ["Pia", "I drove the fuel truck. You are very welcome."]],
    victory: ["It is over", "Come home. The whole town is on the beach."], defeat: ["They still hold the island", "Refuel. We are not leaving anyone out there."],
    waves: () => [
      { title: "The beachhead", text: "Bombs for the boats. Watch your height.", groups: [{ kind: LANDER, n: 3, every: 3, points: boats, spread: 10, lanes: [0, 1, 2], load: 4 }, { kind: SCOUT, n: 5, at: 2, every: 1, x: far[0], z: far[1], y: 100, spread: 110 }] },
      { title: "Their escort", text: "Clear a path to the carrier.", groups: [{ kind: BOMBER, n: 3, every: 6, x: far[0], z: far[1], y: 115, spread: 140 }, { kind: KAMIKAZE, n: 6, at: 3, every: 1.2, x: far[0] + 80, z: far[1], y: 140, spread: 140 }, { kind: SCOUT, n: 6, at: 7, every: 0.9, x: far[0] - 90, z: far[1], y: 100, spread: 140 }] },
      { title: "The last carrier", text: "Emitters first. Then everything you have.", rest: 12, groups: [{ kind: CARRIER, n: 1, scale: false, x: home.x + ux * 210, z: home.z + uz * 210, y: Math.max(130, home.peak + 70), spread: 0, yaw: Math.atan2(-ux, -uz) + 1 }, { kind: SCOUT, n: 7, at: 3, every: 1, x: far[0], z: far[1], y: 120, spread: 160 }, { kind: BOMBER, n: 2, at: 20, every: 9, x: far[0], z: far[1], y: 115, spread: 120 }] },
    ],
    setup(battle) {
      battle.lanes.push(...shore);
      battle.addAsset({ name: `${home.name} homes`, x: pad.x, z: pad.z, r: 8, h: 6, max: 1300, core: true, value: 1.2, kind: "building" });
      const y = Math.max(90, home.peak * 0.6 + 40);
      return { air: { x: home.x - ux * 420, z: home.z - uz * 420, y, yaw: Math.atan2(ux, uz) }, foot: { x: pad.x + 6, z: pad.z + 6, yaw: Math.atan2(ux, uz) }, hero: { x: pad.x, z: pad.z }, supply: { x: home.x - ux * 270, y: 60, z: home.z - uz * 270 },
        posts: [[7, 3], [-7, 4], [2, 9], [-3, -9]].map(([x, z]) => ({ x: pad.x + x, z: pad.z + z, yaw: Math.atan2(ux, uz) })), allies: { residents: 3, soldiers: 2, dome: { x: pad.x, z: pad.z, r: 26 }, from: [far[0], far[1]] } };
    },
    exit: { x: 208, z: 24 },
  };
}
export const createCounterstrike = ctx => createOperation(ctx, counterstrike());
