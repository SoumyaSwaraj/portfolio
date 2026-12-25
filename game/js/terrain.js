// Ground queries for vehicles and walkers. The shape itself lives in
// engine/world-map.js and is drawn by engine/terrain.js.
import { heightAt } from "./engine/world-map.js";
export { HILLS } from "./engine/world-map.js";
export { HILL_ROADS } from "./streets.js";

export const sampleTerrain = heightAt;

/** Rise over run along a heading, measured across one wheelbase. */
export function terrainGrade(x, z, yaw) {
  const step = 1.1, dx = Math.sin(yaw) * step, dz = Math.cos(yaw) * step;
  return (heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz)) / (step * 2);
}
