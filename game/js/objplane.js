// The biplane the player can fly, standing on its wheels at the group origin.
import * as THREE from "three";
import { createAircraft } from "./engine/aircraft.js";

export async function loadPlane(_textureLoader, quality = { tier: "medium" }) {
  const air = createAircraft("biplane", { quality }), group = new THREE.Group(), { span: x, height: y, length: z } = air.size;
  air.root.position.y = air.ground;
  air.root.name = "plane-model";
  group.add(air.root);
  Object.assign(group.userData, {
    air, nose: { x: 0, z: 2.5 },
    bounds: { min: { x: -x / 2, y: 0, z: -z / 2 }, max: { x: x / 2, y, z: z / 2 }, size: { x, y, z } },
  });
  return group;
}
