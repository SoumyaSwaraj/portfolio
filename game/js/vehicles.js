// The player's own car and plane, wrapped so the town code can drive them:
// the car from engine/cars.js, the plane from engine/aircraft.js.
import * as THREE from "three";
import { createCar } from "./engine/cars.js";
import { steeringWheel } from "./engine/car-body.js";
import { Kit } from "./engine/car-kit.js";

const DIAL_DARK = "#17181a";

export async function loadAlpineCar(_loader, mobile = false, quality = null) {
  return buildAlpineTourer(undefined, quality || { tier: mobile ? "low" : "medium" });
}

export function buildAlpineTourer(color, quality = { tier: "medium" }) {
  const car = createCar("alpine", { quality, color }), group = car.root, { width: x, height: y, length: z } = car.size;
  Object.assign(group.userData, {
    alpine: true, hero: true, car, body: car.lod, contact: car.blob, wheels: car.wheels, wheelSpin: 0, wheelRadius: car.wheelRadius, cabinView: false,
    eye: car.eye.position, size: { x, y, z }, bounds: { min: { x: -x / 2, y: 0, z: -z / 2 }, max: { x: x / 2, y, z: z / 2 } },
  });
  return group;
}

export function buildAnimeCar(color = 0x8f1d18) { return buildAlpineTourer(color); }

/** Steering wheel and live dials. They sit in the nearest detail level, so they vanish with distance. */
export function dressAlpineCabin(group) {
  const car = group?.userData.car;
  if (!car || group.userData.cabinDress) return group;
  const dress = new THREE.Group(), { interior } = car.spec, [dy, dz] = interior.dash, x = -interior.wheelX;
  dress.name = "cabinDress";
  const k = new Kit(1);
  steeringWheel(k, true);
  const rim = new THREE.Mesh(k.geometry({ ao: false }), car.skin.solid), column = new THREE.Group();
  column.position.set(x, interior.wheel[0], interior.wheel[1]);
  column.rotation.x = -0.42;
  column.add(rim);
  dress.add(column);
  const gauges = [["km/h", 0.088, 0.048], ["RPM", -0.02, 0.048], ["TURN", -0.12, 0.034]].map(([label, dx, r]) => gauge(dress, x + dx, dy + 0.04, dz - 0.186, label, r));
  car.lod.levels[0].object.add(dress);
  Object.assign(group.userData, { cabinDress: dress, cabinGauges: gauges, cabinWheel: rim });
  return group;
}

export function setAlpineCabinView(mesh, cabin) {
  const car = mesh?.userData.car;
  if (!car || mesh.userData.cabinView === !!cabin) return;
  mesh.userData.cabinView = !!cabin;
  // Tinted glass a hand's width from the lens only costs fill rate.
  car.lod.traverse(o => { if (o.material === car.skin.glass) o.visible = !cabin; });
}

export function updateAlpineCabin(mesh, state) {
  const u = mesh?.userData;
  if (!u?.cabinDress) return;
  const speed = Math.abs(state.speed || 0), [kmh, rpm, turn] = u.cabinGauges;
  kmh.rotation.z = 2.1 - Math.min(speed / 55, 1) * 4.2;
  rpm.rotation.z = 2.1 - Math.min(0.14 + (state.rpm ?? (speed % 9) / 9 * 0.6 + speed / 60), 1) * 4.2;
  turn.rotation.z = (state.steer || 0) * 2;
  u.cabinWheel.rotation.z = (state.steer || 0) * 3.2;
}

export function updateAlpineCar(mesh, state) {
  const u = mesh?.userData;
  if (!u?.car) return;
  u.wheelSpin += (state.speed || 0) * (state.dt || 0) / u.wheelRadius;
  // Town driving counts right as positive, the model counts left.
  u.car.set({ ...state, steer: -(state.steer || 0), lights: state.lights ?? (state.driving ? undefined : 0) });
  updateAlpineCabin(mesh, state);
}

const faces = new Map();
function face(label) {
  if (faces.has(label)) return faces.get(label);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const g = canvas.getContext("2d");
  g.translate(96, 96);
  for (const [r, color] of [[96, "#9a9c9e"], [90, "#08090a"], [84, DIAL_DARK]]) { g.fillStyle = color; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }
  g.fillStyle = "#ece6d4";
  for (let i = 0; i <= 24; i++) { g.save(); g.rotate((i - 12) * 0.175); if (i >= 21) g.fillStyle = "#d0442c"; g.fillRect(-1.5, -78, 3, i % 3 ? 8 : 16); g.restore(); }
  g.textAlign = "center"; g.font = "600 21px sans-serif"; g.fillText(label, 0, 46);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  faces.set(label, new THREE.MeshStandardMaterial({ map, roughness: 0.35, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.16 }));
  return faces.get(label);
}
const needleMaterial = new THREE.MeshStandardMaterial({ color: 0xd8481f, emissive: 0xd8481f, emissiveIntensity: 0.5, roughness: 0.5 });
function gauge(parent, x, y, z, label, r = 0.05) {
  const dial = new THREE.Mesh(new THREE.CircleGeometry(r, 32), face(label));
  dial.rotation.y = Math.PI;
  dial.position.set(x, y, z);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(r * 0.07, r * 0.8, 0.002).translate(0, r * 0.28, 0), needleMaterial);
  needle.position.set(x, y, z - 0.003);
  parent.add(dial, needle);
  return needle;
}

// ---- Plane ------------------------------------------------------------------
export function dressPlane(group) {
  const air = group.userData.air;
  if (!air || group.userData.cockpit) return group;
  const cockpit = new THREE.Group(), y = air.ground + 0.345;
  cockpit.name = "plane-cockpit";
  const needles = { speed: gauge(cockpit, 0.15, y, 0.135, "SPD", 0.056), alt: gauge(cockpit, 0, y, 0.135, "ALT", 0.056), compass: gauge(cockpit, -0.15, y, 0.135, "HDG", 0.056) };
  const horizon = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.006, 0.004), needleMaterial);
  horizon.position.set(0, y - 0.11, 0.13);
  cockpit.add(horizon);
  cockpit.visible = false;
  group.add(cockpit);
  // The town code spins this node; the real propeller follows the throttle.
  const prop = new THREE.Object3D();
  group.add(prop);
  const p = air.pilot.position;
  Object.assign(group.userData, { prop, cockpit, needles, horizon, pilot: { x: p.x, y: p.y + air.ground, z: p.z } });
  return group;
}

export function setPlaneCabinView(mesh, cabin) {
  const u = mesh?.userData;
  if (!u?.cockpit || u.cockpit.visible === !!cabin) return;
  u.cockpit.visible = !!cabin;
  u.air.setCockpitView(!!cabin);
}

export function updatePlaneInstruments(mesh, state) {
  const u = mesh?.userData;
  if (!u?.needles) return;
  const speed = state.speed || 0, bank = Math.max(-1, Math.min(1, (state.roll || 0) / 0.62));
  u.needles.speed.rotation.z = 2.1 - Math.min(speed / 60, 1) * 4.2;
  u.needles.alt.rotation.z = 2.1 - Math.min((state.y || 0) / 400, 1) * 4.2;
  u.needles.compass.rotation.z = -(state.yaw || 0);
  u.horizon.position.y = u.air.ground + 0.235 - (state.pitch || 0) * 0.05;
  u.horizon.rotation.z = -(state.roll || 0);
  u.air.set({ throttle: state.throttle ?? Math.min(1, 0.18 + speed / 32), pitch: state.pitchInput ?? (state.pitch || 0) * 1.6, roll: state.rollInput ?? bank * 0.7, yaw: bank * 0.4, speed, gear: 1, damage: state.damage, dt: state.dt });
}
