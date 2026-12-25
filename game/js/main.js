import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { PERSON, WORK, MISSIONS, ACHIEVEMENTS, TENETS } from "./content.js";
import { buildTown, resolveCircle, cameraClear, routeBetween, onRoad, pullToRoad } from "./town.js";
import { loadPlane } from "./objplane.js";
import { buildSky } from "./sky.js";
import { toon, toonGradient } from "./toon.js";
import { mountGames } from "./games.js";
import {
  buildAlpineTourer, loadAlpineCar, dressAlpineCabin, dressPlane,
  setAlpineCabinView, setPlaneCabinView, updateAlpineCar, updateAlpineCabin, updatePlaneInstruments,
} from "./vehicles.js";
import { sweepPedestrians, recoverPedestrian } from "./traffic.js";
import { drive, resolveCar, trafficSpeed, HALF_WIDTH, HALF_LENGTH } from "./driving.js";
import { terrainGrade, sampleTerrain } from "./terrain.js";
import {
  WALKERS, DRIVERS, phaseAt, loadMemory, rememberMeet, rememberMatch,
  dialogueFor, chooseGoal, reactionFor, driverThink,
} from "./residents.js";
import { mountDesk } from "./desk.js";
import { awardStamp, loadPassport, loadPoster } from "./keepsakes.js";
import { createMapTaxi, TAXI_STANDS } from "./modules/map-taxi.js";
import { createGuild, GUILD_PLOT, BIRD_PLOT } from "./modules/guild.js";
import { createCombat } from "./modules/combat.js";
import { createBirdGame } from "./modules/bird-game.js";
import { createCloudIntro } from "./modules/cloud-intro.js";
import { createMinimap } from "./modules/minimap.js";
import { createWormholeReturn } from "./modules/wormhole.js";
import {
  createProceduralIslands, MAIN_ISLAND_EXTENT, MAIN_ISLAND_RADIUS, OCEAN_Y,
} from "./modules/procedural-islands.js";
import { furnishGeneratedHouse, toWorldBoxes } from "./modules/house-interiors.js";
import { createKeepBooks } from "./modules/keep-books.js";

const canvas = document.getElementById("view");
let isTouch = matchMedia("(pointer: coarse)").matches;
const mobilePerf = isTouch || Math.min(innerWidth, innerHeight) < 720;

const keys = new Set();
const move = { x: 0, z: 0 };
const look = { dx: 0, dy: 0 };
let sprintHeld = false;
let yaw = 0;
let pitch = 0.38;
let playing = false;
let mode = "walk";
let promptTarget = null;
let climbHeld = false;
let diveHeld = false;
let jumpQueued = false;
let flyHeld = false;
let flying = false;
let flyPhase = "ground";
let rotor = null;
let rotorSpin = 0;
let viewFirst = false;
let lookPitch = 0;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const intro = {
  phase: "loading",
  skip: false,
  progress: 0,
  t: 0,
  landed: false,
};
const LANDING = { x: 0, z: 9 };
const clouds = createCloudIntro(document.querySelector("#boot"));

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobilePerf, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobilePerf ? 1.15 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = !mobilePerf;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(innerWidth < 720 ? 58 : 50, innerWidth / innerHeight, 0.12, 1800);
renderer.setClearColor(0x8eb7f0, 1);
const clock = new THREE.Clock();
const loader = new GLTFLoader();
const textureLoader = new THREE.TextureLoader();
let town = null;
let mapTaxi = null;
const minimap = createMinimap(document.querySelector("#minimap"));
let guild = null;
let combat = null;
let birds = null;
let controlLock = false;
let wormhole = null;
let keepBooks = null;
let islands = null;
let ocean = null;
const generatedCamBoxes = [];
const generatedHouseIds = new Set();
const GUILD_AWARDS = "swaraj-guild-awards-v1";
const sky = buildSky(scene, mobilePerf);
const residentMemory = loadMemory();
let townPhase = "morning";
let thinkMs = 0;
let thinkCount = 0;
let pendingHost = null;
const passport = loadPassport();
const games = mountGames(document.getElementById("play"), {
  onResult(game, result) {
    if (!pendingHost) return;
    rememberMatch(residentMemory, pendingHost.id, game, result);
    const host = npcs.find((npc) => npc.person?.id === pendingHost.id);
    if (host) say(host, result === "win" ? "Rematch?" : result === "loss" ? "My round." : "A draw.");
    if (result === "win" && awardStamp(passport, pendingHost.id, game)) {
      refreshJournal();
      if (host) say(host, "That win is stamped in your passport.");
    }
  },
});
let posterRecord = null;
const desk = mountDesk(document.getElementById("desk"), {
  onClose() { playing = true; },
  onPoster(record) {
    posterRecord = record;
    hangPoster(record);
    refreshJournal();
  },
});

const player = { x: 0, z: 16, y: 0, yaw: Math.PI, vx: 0, vz: 0, vy: 0 };
const car = {
  x: 8.2, z: 12.5, y: 0, yaw: Math.PI,
  speed: 0, steer: 0, pitch: 0, roll: 0, mesh: null, face: 0,
};

let frameMs = 16;
const plane = {
  x: 52, z: 70, y: 0, yaw: Math.PI / 2,
  speed: 0, pitch: 0, roll: 0, vy: 0, airborne: false, mesh: null, strikeCool: 0,
};

let playerMesh = null;
let mixer = null;
let idleAction = null;
let walkAction = null;
const npcs = [];
const npcCars = [];
let gatherUntil = 0;
let nextGather = 8;
let elapsed = 0;

function inputAxes() {
  let ix = move.x;
  let iz = move.z;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) ix -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) ix += 1;
  if (keys.has("KeyW") || keys.has("ArrowUp")) iz -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) iz += 1;
  const mag = Math.hypot(ix, iz);
  if (mag > 1) {
    ix /= mag;
    iz /= mag;
  }
  return { ix, iz, mag: Math.min(1, mag) };
}

function flightUnbound() {
  return flying || (mode === "plane" && plane.airborne);
}

function onMainTerrain(x, z) {
  return Math.abs(x) <= MAIN_ISLAND_EXTENT && Math.abs(z) <= MAIN_ISLAND_EXTENT;
}

function clampTown(body, pad) {
  if (flightUnbound()) return;
  if (islands?.groundHeight(body.x, body.z) != null) return;
  if (!onMainTerrain(body.x, body.z)) return;
  const lim = town.bounds - pad;
  body.x = THREE.MathUtils.clamp(body.x, -lim, lim);
  body.z = THREE.MathUtils.clamp(body.z, -lim, lim);
}

function toRoomLocal(room, x, z) {
  const yaw = room.yaw || 0;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = x - room.x;
  const dz = z - room.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

function toRoomWorld(room, lx, lz) {
  const yaw = room.yaw || 0;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: room.x + lx * c + lz * s, z: room.z - lx * s + lz * c };
}

function generatedIndoorAt(x, z) {
  if (!islands) return null;
  for (const house of islands.getHouses()) {
    const spec = house.spec || {};
    const room = {
      id: house.id,
      name: house.name,
      x: house.origin.x,
      z: house.origin.z,
      w: spec.w,
      d: spec.d,
      h: spec.h,
      yaw: house.yaw || 0,
      castle: false,
      generated: true,
      groundY: house.origin.y,
    };
    const local = toRoomLocal(room, x, z);
    if (Math.abs(local.x) < room.w / 2 - 0.45 && Math.abs(local.z) < room.d / 2 - 0.35) return room;
  }
  return null;
}

function indoorAt(x, z) {
  return town?.indoorAt(x, z) || generatedIndoorAt(x, z);
}

function islandPlaceName(x, z) {
  if (islands?.groundHeight(x, z) == null) return null;
  return islands.getNearestIsland(x, z)?.name || null;
}

function houseExitPoint(room, x, z) {
  const local = toRoomLocal(room, x, z);
  const pad = room.castle ? 3.6 : 3.85;
  const outX = room.w / 2 + pad;
  const outZ = room.d / 2 + pad;
  const dx = outX - Math.abs(local.x);
  const dz = outZ - Math.abs(local.z);
  if (dx + 0.4 < dz) local.x = (local.x < 0 ? -1 : 1) * outX;
  else local.z = -outZ;
  return toRoomWorld(room, local.x, local.z);
}

function placeOutsideHouse() {
  const room = indoorAt(player.x, player.z);
  if (!room) return null;
  const exit = houseExitPoint(room, player.x, player.z);
  player.x = exit.x;
  player.z = exit.z;
  if (town?.walls) {
    const hit = resolveCircle(player.x, player.z, 0.42, town.walls);
    player.x = hit.x;
    player.z = hit.z;
  }
  const isleHit = resolveIslandHouses(player.x, player.z, 0.42, 0);
  player.x = isleHit.x;
  player.z = isleHit.z;
  if (indoorAt(player.x, player.z)) {
    const again = houseExitPoint(indoorAt(player.x, player.z), player.x, player.z);
    player.x = again.x;
    player.z = again.z;
  }
  const awayX = player.x - room.x;
  const awayZ = player.z - room.z;
  yaw = Math.atan2(awayX, awayZ);
  player.yaw = yaw + Math.PI;
  pitch = 0.42;
  return room;
}

function clearRidgeCamera(point) {
  const dist = Math.hypot(point.x, point.z);
  if (dist < 98.4 || dist > 128) return point;
  const scale = 97.6 / dist;
  point.x *= scale;
  point.z *= scale;
  point.y = Math.max(point.y, floorAt(point.x, point.z, point.y) + 2.4);
  return point;
}

function localHouseWalls(spec) {
  const walls = [];
  const wallBox = (x, z, w, d, y0, y1) => {
    walls.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y0, maxY: y1 });
  };
  const halfD = spec.d / 2;
  const doorGap = 1.34;
  const wall = 0.42;
  wallBox(0, -halfD, spec.w, wall, 0, spec.h);
  wallBox(-spec.w / 2, 0, wall, spec.d, 0, spec.h);
  wallBox(spec.w / 2, 0, wall, spec.d, 0, spec.h);
  const side = (spec.w - doorGap) / 2;
  wallBox(-spec.w / 2 + side / 2, halfD, side, wall, 0, spec.h);
  wallBox(spec.w / 2 - side / 2, halfD, side, wall, 0, spec.h);
  return walls;
}

function resolveIslandHouses(x, z, r, y) {
  if (!islands) return { x, z };
  let px = x;
  let pz = z;
  for (const house of islands.getHouses()) {
    const spec = house.spec;
    if (!spec) continue;
    const room = { x: house.origin.x, z: house.origin.z, yaw: house.yaw || 0 };
    const local = toRoomLocal(room, px, pz);
    if (Math.abs(local.x) > spec.w / 2 + 2.2 || Math.abs(local.z) > spec.d / 2 + 2.2) continue;
    const hit = resolveCircle(local.x, local.z, r, localHouseWalls(spec), Math.max(0.2, y - house.origin.y + 0.9));
    const world = toRoomWorld(room, hit.x, hit.z);
    px = world.x;
    pz = world.z;
  }
  return { x: px, z: pz };
}

function playerIsOffMainIsland() {
  if (!playing || intro.phase !== "done") return false;
  if (islands?.groundHeight(player.x, player.z) != null) return true;
  return Math.hypot(player.x, player.z) > MAIN_ISLAND_RADIUS || !onMainTerrain(player.x, player.z);
}

function makeOcean() {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(2400, 72),
    toon({ color: 0x3b7eae }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = OCEAN_Y;
  mesh.name = "ocean";
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  return mesh;
}

function followWorld(focus) {
  if (ocean && focus) {
    ocean.position.x = focus.x;
    ocean.position.z = focus.z;
    ocean.position.y = OCEAN_Y;
  }
  if (scene.fog && focus) {
    const farFlight = flightUnbound() || Math.hypot(focus.x, focus.z) > MAIN_ISLAND_RADIUS;
    scene.fog.near = farFlight ? (mobilePerf ? 120 : 170) : (mobilePerf ? 86 : 120);
    scene.fog.far = farFlight ? (mobilePerf ? 380 : 560) : (mobilePerf ? 210 : 280);
  }
}

function stripGeneratedHouse(houseId) {
  if (!town) return;
  for (let i = town.walls.length - 1; i >= 0; i--) {
    if (town.walls[i].houseId === houseId) town.walls.splice(i, 1);
  }
  for (let i = generatedCamBoxes.length - 1; i >= 0; i--) {
    if (generatedCamBoxes[i].houseId === houseId) generatedCamBoxes.splice(i, 1);
  }
  for (let i = town.doors.length - 1; i >= 0; i--) {
    if (town.doors[i].id === houseId) town.doors.splice(i, 1);
  }
  generatedHouseIds.delete(houseId);
}

function attachGeneratedHouse(house) {
  if (!town || !house) return;
  stripGeneratedHouse(house.id);
  generatedHouseIds.add(house.id);
  try {
    house.furnished = furnishGeneratedHouse(house.furnishRoot, house.spec, {
      generated: true,
      island: "generated",
      islandName: house.islandName,
      seed: house.id,
    });
    house.furnished?.group?.traverse((obj) => {
      if (obj.isMesh && obj.geometry?.type === "PlaneGeometry" && Math.abs(obj.position.y - 0.058) < 0.01) {
        obj.position.y = 0.072;
        obj.renderOrder = 1;
      }
    });
  } catch (err) {
    console.warn("generated interior", house.id, err);
  }
  const spec = { ...(house.spec || {}), x: house.origin.x, z: house.origin.z, yaw: house.yaw || 0 };
  const groundY = house.origin.y || 0;
  if (house.furnished?.collisions) {
    toWorldBoxes(house.furnished.collisions, spec, groundY).forEach((box) => {
      town.walls.push({ ...box, houseId: house.id });
    });
  }
  if (house.furnished?.cameraBoxes) {
    toWorldBoxes(house.furnished.cameraBoxes, spec, groundY).forEach((box) => {
      generatedCamBoxes.push({ ...box, houseId: house.id });
    });
  }
  const localInside = toRoomWorld(
    { x: house.origin.x, z: house.origin.z, yaw: house.yaw || 0 },
    0,
    -0.35,
  );
  town.doors.push({
    id: house.id,
    name: house.name,
    x: house.door.x,
    z: house.door.z,
    board: null,
    boardZ: house.origin.z,
    insideX: localInside.x,
    insideZ: localInside.z,
    generated: true,
    yaw: house.yaw || 0,
  });
}

function returnPlayerToMainIsland() {
  mode = "walk";
  stopFlight();
  flying = false;
  flyPhase = "ground";

  const spawn = town.planeSpawn;
  plane.x = spawn.x;
  plane.z = spawn.z;
  plane.yaw = spawn.yaw;
  plane.y = floorAt(plane.x, plane.z, 0);
  plane.speed = 0;
  plane.pitch = 0;
  plane.roll = 0;
  plane.vy = 0;
  plane.airborne = false;
  plane.strikeCool = 0;
  if (plane.mesh) {
    plane.mesh.position.set(plane.x, plane.y, plane.z);
    plane.mesh.rotation.set(0, plane.yaw, 0);
  }

  car.speed = 0;
  car.steer = 0;
  if (town.carSpawn) {
    car.x = town.carSpawn.x;
    car.z = town.carSpawn.z;
    car.yaw = town.carSpawn.yaw;
    poseCar();
  }

  player.x = LANDING.x;
  player.z = LANDING.z;
  const clear = resolveCircle(player.x, player.z, 0.4, town.walls, floorAt(player.x, player.z, 0) + 0.9);
  player.x = clear.x;
  player.z = clear.z;
  player.y = floorAt(player.x, player.z, 0);
  player.vx = 0;
  player.vz = 0;
  player.vy = 0;
  player.yaw = Math.PI;
  if (playerMesh) {
    playerMesh.visible = true;
    playerMesh.position.set(player.x, player.y, player.z);
  }

  yaw = 0;
  pitch = 0.38;
  lookPitch = 0;
  look.dx = 0;
  look.dy = 0;
  camSnap = true;
  updateCamera(0);

  town.stream?.ensureAround(player.x, player.z);
  document.getElementById("hud-place").textContent = "Swaraj Town";
}

async function loadFigure(file, height) {
  const gltf = await loader.loadAsync(file);
  const model = gltf.scene;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const map = o.material?.map || null;
    if (map) map.colorSpace = THREE.SRGBColorSpace;
    o.material = new THREE.MeshToonMaterial({
      map,
      color: 0xffffff,
      gradientMap: toonGradient(),
    });
    o.castShadow = !mobilePerf;
  });
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = height / Math.max(size.y, 0.001);
  model.scale.setScalar(scale);
  model.position.y = -box.min.y * scale;
  const pick = (name) => gltf.animations.find((clip) => clip.name === name) || gltf.animations[0];
  return { model, idle: pick("idle"), walk: pick("walk") };
}

function paintSpeech(sprite, text) {
  const c = sprite.material.map.image;
  const g = c.getContext("2d");
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff6ea";
  g.strokeStyle = "#1a1424";
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(24, 18, 464, 92, 28);
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(236, 108);
  g.lineTo(256, 142);
  g.lineTo(276, 108);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#1a1424";
  g.font = "700 34px Palatino Linotype, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const line = text.length > 22 ? `${text.slice(0, 21)}…` : text;
  g.fillText(line, 256, 64);
  sprite.material.map.needsUpdate = true;
}

function say(npc, text) {
  if (!npc?.speech) return;
  if (npc.line !== text) {
    paintSpeech(npc.speech, text);
    npc.line = text;
  }
  npc.speech.visible = true;
  npc.spokeUntil = elapsed + 2.4;
}

function makeSpeech(text) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const g = c.getContext("2d");
  g.fillStyle = "#fff6ea";
  g.strokeStyle = "#1a1424";
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(24, 18, 464, 92, 28);
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(236, 108);
  g.lineTo(256, 142);
  g.lineTo(276, 108);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#1a1424";
  g.font = "700 40px Palatino Linotype, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 256, 64);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: true }));
  sprite.scale.set(1.55, 0.48, 1);
  sprite.position.y = 2.15;
  return sprite;
}

function makeRotor() {
  const group = new THREE.Group();
  const bamboo = new THREE.MeshStandardMaterial({ color: 0xc9a15b, roughness: 0.68, metalness: 0.04 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x7a5a28, roughness: 0.7 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.62, 8), bamboo);
  shaft.position.y = 0.31;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.036, 10), dark);
  hub.position.y = 0.64;
  const blades = new THREE.Group();
  blades.position.y = 0.66;
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.018, 0.09), bamboo);
    blade.position.x = 0.3;
    blade.rotation.z = 0.08;
    const wrap = new THREE.Group();
    wrap.rotation.y = (i * Math.PI) / 2;
    wrap.add(blade);
    blades.add(wrap);
  }
  group.add(shaft, hub, blades);
  group.position.set(0.06, 1.38, -0.1);
  group.userData.blades = blades;
  group.visible = false;
  return group;
}

function syncRotor(dt) {
  if (!rotor) return;
  const active = flyPhase !== "ground";
  rotor.visible = active;
  if (!active) {
    rotorSpin = 0;
    return;
  }
  const climb = keys.has("Space") || climbHeld || flyHeld ? 1 : 0;
  rotorSpin = THREE.MathUtils.lerp(rotorSpin, flyPhase === "landing" ? 10 : 18 + climb * 8, Math.min(1, 4 * dt));
  rotor.userData.blades.rotation.y += rotorSpin * dt;
}

function canFly() {
  return mode === "walk" && town && !indoorAt(player.x, player.z);
}

function startFlight() {
  if (!canFly()) return;
  flying = true;
  flyPhase = "spool";
  player.vy = 0;
}

function requestLand() {
  if (!flying) return;
  flyPhase = "landing";
}

function stopFlight() {
  flying = false;
  flyPhase = "ground";
  placeOutsideHouse();
  player.y = floorAt();
  player.vy = 0;
  if (rotor) rotor.visible = false;
  camSnap = true;
}

function toggleFlight() {
  if (flying) requestLand();
  else startFlight();
}

let camSnap = false;

function toggleView() {
  viewFirst = !viewFirst;
  lookPitch = 0;
  camSnap = true;
  if (mode === "walk") player.yaw = yaw + Math.PI;
  if (!viewFirst && mode === "car") yaw = car.yaw + Math.PI;
  if (!viewFirst && mode === "plane") yaw = plane.yaw + Math.PI;
  const btn = document.getElementById("btn-view");
  if (btn) btn.textContent = viewFirst ? "3rd" : "1st";
}

async function loadCharacter() {
  const count = mobilePerf ? 5 : WALKERS.length;
  const [hero, ...figures] = await Promise.all([
    loadFigure("assets/models/people/character-male-c.glb", 1.68),
    ...WALKERS.slice(0, count).map(person => loadFigure(`assets/models/people/${person.model}`, person.height)),
  ]);
  playerMesh = new THREE.Group();
  playerMesh.add(hero.model);
  rotor = makeRotor();
  playerMesh.add(rotor);
  scene.add(playerMesh);
  mixer = new THREE.AnimationMixer(hero.model);
  idleAction = mixer.clipAction(hero.idle);
  walkAction = mixer.clipAction(hero.walk);
  idleAction.play();

  for (let i = 0; i < count; i++) {
    const person = WALKERS[i];
    const fig = figures[i];
    const mesh = new THREE.Group();
    mesh.add(fig.model);
    const npcMixer = new THREE.AnimationMixer(fig.model);
    const npcIdle = npcMixer.clipAction(fig.idle);
    const npcWalk = npcMixer.clipAction(fig.walk);
    npcIdle.play();
    scene.add(mesh);
    const speech = makeSpeech(person.name);
    speech.visible = false;
    speech.position.set(i % 2 ? 0.7 : -0.7, 2.2, 0);
    mesh.add(speech);
    const start = town.nodes.find((n) => n.id === person.work) || town.nodes[i % town.nodes.length];
    npcs.push({
      person, mesh, speech,
      x: start.x + (i % 2) * 0.6,
      z: start.z,
      yaw: 0,
      mixer: npcMixer,
      idle: npcIdle,
      walk: npcWalk,
      moving: false,
      node: start.id,
      path: [],
      pi: 0,
      wait: 0.3 + i * 0.15,
      speed: person.pace,
      dest: start.id,
      goal: person.work,
      thinkAt: i * 0.11,
      stuck: 0,
      lastX: start.x,
      lastZ: start.z,
      greetAt: 0,
      reroutes: 0,
      line: person.name,
      spokeUntil: 0,
      act: "settle",
    });
    planRoute(npcs[npcs.length - 1], start.id);
  }
}

function nearestNode(x, z) {
  let best = town.nodes[0];
  let bestD = Infinity;
  town.nodes.forEach((n) => {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  });
  return best;
}

function planRoute(npc, destId) {
  const dest = town.nodes.find((n) => n.id === destId) || town.nodes[0];
  const from = nearestNode(npc.x, npc.z).id;
  const route = routeBetween(town.nodes, town.edges, from, dest.id);
  npc.dest = dest.id;
  npc.path = (route.length ? route : [dest]).map((n) => [n.x, n.z]);
  npc.path.push([dest.x + (npc.person.id.charCodeAt(0) % 5) * 0.18 - 0.3, dest.z + 0.2]);
  npc.pi = 0;
  npc.node = dest.id;
}

function thinkWalker(npc) {
  const t0 = performance.now();
  townPhase = phaseAt(elapsed);
  const ctx = {
    town, routeBetween, phase: townPhase, player,
    playerSpeed: Math.hypot(player.vx, player.vz),
    neighbors: npcs, cars: npcCars, memory: residentMemory,
    nearestNode, mode, car,
    canGreet: elapsed > npc.greetAt,
  };
  const reaction = reactionFor(npc.person, npc, ctx);
  if (reaction?.kind === "yield") {
    npc.act = "yield";
    npc.yieldX = reaction.tx;
    npc.yieldZ = reaction.tz;
    npc.wait = 0.7;
    say(npc, reaction.line);
  } else if (reaction?.kind === "greet") {
    npc.act = "greet";
    npc.wait = 1.1;
    npc.greetAt = elapsed + 7;
    rememberMeet(residentMemory, npc.person.id, reaction.line);
    say(npc, reaction.line);
  } else if (reaction?.kind === "chat") {
    npc.act = "chat";
    npc.wait = 1.3;
    say(npc, reaction.line);
  } else if (npc.stuck > 1.15) {
    const goal = chooseGoal(npc.person, npc, ctx);
    planRoute(npc, goal.id);
    npc.goal = goal.key;
    npc.stuck = 0;
    npc.reroutes += 1;
    npc.act = "reroute";
    say(npc, "This way.");
  } else if (npc.pi >= npc.path.length || npc.wait <= 0 && npc.act !== "yield") {
    const goal = chooseGoal(npc.person, npc, ctx);
    if (goal.id !== npc.dest || npc.pi >= npc.path.length) {
      planRoute(npc, goal.id);
      npc.goal = goal.key;
      npc.act = "go";
    }
  }
  thinkMs += performance.now() - t0;
  thinkCount += 1;
}

async function loadCar(file, map, scale = 1.55) {
  const gltf = await loader.loadAsync(file);
  const model = gltf.scene;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = new THREE.MeshToonMaterial({
      map: o.material?.map || map,
      color: 0xffffff,
      gradientMap: toonGradient(),
    });
    o.castShadow = !mobilePerf;
  });
  model.scale.setScalar(scale);
  const box = new THREE.Box3().setFromObject(model);
  model.position.y -= box.min.y;
  const group = new THREE.Group();
  group.add(model);
  return group;
}

async function loadVehicles() {
  try {
    car.mesh = await loadAlpineCar(loader, mobilePerf);
  } catch (err) {
    console.warn(err);
    car.mesh = buildAlpineTourer(0xf3e6c4);
  }
  dressAlpineCabin(car.mesh);
  poseCar();
  scene.add(car.mesh);

  const files = [
    "assets/models/vehicles/hatchback-sports.glb",
    "assets/models/vehicles/sedan.glb",
    "assets/models/vehicles/suv.glb",
  ];
  const routes = town.npcRoutes;
  const count = mobilePerf ? 2 : 3;
  const map = await textureLoader.loadAsync("assets/models/vehicles/Textures/colormap.png");
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  const [aircraft, ...cars] = await Promise.all([
    loadPlane(textureLoader),
    ...files.slice(0, count).map(file => loadCar(file, map, 1.5)),
  ]);
  for (let i = 0; i < count; i++) {
    const mesh = cars[i];
    scene.add(mesh);
    const driver = DRIVERS[i];
    npcCars.push({
      mesh, driver, path: routes[driver.route] || routes[i], i: 0, t: 0,
      speed: driver.pace, cruise: driver.pace,
      x: (routes[driver.route] || routes[i])[0][0],
      z: (routes[driver.route] || routes[i])[0][1],
      yaw: 0, blocked: 0, thinkAt: 0.2 + i * 0.17, line: "", yields: 0, reroutes: 0,
    });
  }

  plane.mesh = aircraft;
  dressPlane(plane.mesh);
  plane.mesh.position.set(plane.x, plane.y, plane.z);
  plane.mesh.rotation.y = plane.yaw;
  scene.add(plane.mesh);
}

function followPath(agent, dt) {
  let distance = agent.speed * dt;
  while (true) {
    const a = agent.path[agent.i];
    const b = agent.path[(agent.i + 1) % agent.path.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    const left = length * (1 - agent.t);
    if (distance < left) {
      agent.t += distance / length;
      agent.x = a[0] + dx * agent.t;
      agent.z = a[1] + dz * agent.t;
      agent.yaw = Math.atan2(dx, dz);
      return;
    }
    agent.i = (agent.i + 1) % agent.path.length;
    agent.t = 0;
    distance -= left;
  }
}

function crossingWalkers() {
  return mode === "walk" && !flying && playing && !controlsLocked() && !games.isOpen() && !desk.isOpen()
    ? [...npcs, player] : npcs;
}

function recoverWalker(walker, mesh, dt) {
  const recovering = recoverPedestrian(walker, dt,
    (x, z, y) => resolveCircle(x, z, 0.4, town.walls, y + 0.85), sampleTerrain);
  if (!recovering) return false;
  if (walker.impactTime > 0 && Math.hypot(walker.vx, walker.vz) > 0.1) walker.yaw = Math.atan2(walker.vx, walker.vz);
  mesh.position.set(walker.x, walker.y, walker.z);
  mesh.rotation.set(walker.impactTilt, walker.yaw, 0, "YXZ");
  return true;
}

function moveTraffic(vehicle, pedestrians, dt) {
  const speed = trafficSpeed(vehicle, pedestrians, dt);
  if (Math.abs(speed) >= Math.abs(vehicle.speed) || vehicle.speed < 0) return speed;
  // A stationary walker can finish crossing even when a car is waiting.
  const fx = Math.sin(vehicle.yaw), fz = Math.cos(vehicle.yaw);
  for (const npc of npcs) {
    if (npc.impactTime > 0 || Math.hypot(npc.vx, npc.vz) > 0.3) continue;
    const dx = npc.x - vehicle.x, dz = npc.z - vehicle.z;
    const ahead = dx * fx + dz * fz, across = dx * fz - dz * fx;
    if (ahead < 0 || ahead > 7 || Math.abs(across) > 1.4) continue;
    const step = (across < 0 ? -2.1 : 2.1) - across;
    npc.act = "yield";
    npc.yieldX = npc.x + fz * step;
    npc.yieldZ = npc.z - fx * step;
    npc.wait = 1.5;
    npc.thinkAt = elapsed + npc.wait;
  }
  return speed;
}

function beginGather() {
  gatherUntil = elapsed + 26;
  nextGather = elapsed + 44;
  npcs.forEach((npc, i) => {
    if (npc.person?.kind === "vendor" && townPhase === "market") {
      npc.act = "serve";
      say(npc, npc.person.busy);
      return;
    }
    const a = (i / npcs.length) * Math.PI * 2;
    npc.tx = Math.cos(a) * 4.4;
    npc.tz = Math.sin(a) * 4.4;
    planRoute(npc, "square");
    while (npc.path.length > 1 && Math.hypot(npc.path[0][0], npc.path[0][1]) > Math.hypot(npc.x, npc.z) + 1.2) {
      npc.path.shift();
      npc.pi = 0;
    }
    npc.path.push([npc.tx, npc.tz]);
    npc.act = "gather";
  });
}

function updateNpcs(dt) {
  if (elapsed > nextGather) beginGather();
  const gathering = elapsed < gatherUntil;
  townPhase = phaseAt(elapsed);
  npcs.forEach((npc) => {
    if (recoverWalker(npc, npc.mesh, dt)) {
      npc.speech.visible = false;
      return;
    }
    const beforeX = npc.x;
    const beforeZ = npc.z;
    if (elapsed >= npc.thinkAt) {
      if (!(gathering && npc.act === "gather")) thinkWalker(npc);
      npc.thinkAt = elapsed + 0.85 + (npc.person.id.charCodeAt(1) % 5) * 0.07;
    }
    if (gathering && npc.act === "gather") {
      const following = npc.pi < npc.path.length;
      const tx = following ? npc.path[npc.pi][0] : npc.tx;
      const tz = following ? npc.path[npc.pi][1] : npc.tz;
      const dx = tx - npc.x;
      const dz = tz - npc.z;
      const dist = Math.hypot(dx, dz);
      if (following && dist < 0.35) npc.pi += 1;
      else if (dist > 0.1) {
        const step = Math.min(dist, 2.7 * dt);
        npc.x += (dx / dist) * step;
        npc.z += (dz / dist) * step;
        npc.yaw = Math.atan2(dx, dz);
        if (npc.stuck > 0.35) {
          const road = pullToRoad(npc.x, npc.z, town.roads);
          npc.x = road.x;
          npc.z = road.z;
          if (following) npc.pi = Math.min(npc.pi + 1, npc.path.length);
          npc.stuck = 0;
        }
      } else npc.yaw = Math.atan2(-npc.x, -npc.z);
      if (!following && Math.hypot(npc.tx - npc.x, npc.tz - npc.z) < 0.8) say(npc, "Hail Swaraj");
    } else if (npc.act === "yield" && npc.wait > 0) {
      const dx = npc.yieldX - npc.x;
      const dz = npc.yieldZ - npc.z;
      const dist = Math.hypot(dx, dz) || 1;
      const step = Math.min(dist, 1.6 * dt);
      npc.x += (dx / dist) * step;
      npc.z += (dz / dist) * step;
      npc.wait -= dt;
    } else {
      if (npc.wait > 0) npc.wait -= dt;
      else if (npc.pi < npc.path.length) {
        const [tx, tz] = npc.path[npc.pi];
        const dx = tx - npc.x;
        const dz = tz - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.18) npc.pi += 1;
        else {
          const step = Math.min(dist, npc.speed * dt);
          npc.x += (dx / dist) * step;
          npc.z += (dz / dist) * step;
          npc.yaw = Math.atan2(dx, dz);
        }
      } else {
        npc.wait = 0.7 + (npc.person.pace % 1);
      }
    }
    const resolved = resolveCircle(npc.x, npc.z, 0.38, town.walls);
    const pushed = Math.hypot(resolved.x - npc.x, resolved.z - npc.z);
    npc.x = resolved.x;
    npc.z = resolved.z;
    const moved = Math.hypot(npc.x - beforeX, npc.z - beforeZ);
    if ((npc.pi < npc.path.length && moved < 0.01) || pushed > 0.08) npc.stuck += dt;
    else npc.stuck = Math.max(0, npc.stuck - dt * 0.6);
    npc.vx = dt ? (npc.x - beforeX) / dt : 0;
    npc.vz = dt ? (npc.z - beforeZ) / dt : 0;
    npc.y = sampleTerrain(npc.x, npc.z);
    npc.mesh.position.set(npc.x, npc.y, npc.z);
    npc.mesh.rotation.y = npc.yaw;
    if (npc.speech.visible && elapsed > npc.spokeUntil) npc.speech.visible = false;
    const moving = moved > 0.002;
    const npcDist = Math.hypot(player.x - npc.x, player.z - npc.z);
    npc.mesh.visible = npcDist < (mobilePerf ? 64 : 86);
    if (npc.mixer && npcDist < (mobilePerf ? 34 : 48)) {
      npc.mixer.update(dt);
      if (moving && !npc.walk.isRunning()) {
        npc.walk.reset().play();
        npc.idle.stop();
      } else if (!moving && !npc.idle.isRunning()) {
        npc.idle.reset().play();
        npc.walk.stop();
      }
    }
  });
  const pedestrians = crossingWalkers();
  npcCars.forEach((agent) => {
    const prev = { x: agent.x, z: agent.z };
    if (!dt) followPath(agent, 0);
    agent.speed = Math.min(agent.cruise, agent.speed + 5.8 * dt);
    const next = moveTraffic(agent, pedestrians, dt);
    if (next < agent.speed && !agent.yielding) agent.yields++;
    agent.yielding = next < agent.speed;
    agent.speed = next;
    if (elapsed >= agent.thinkAt) {
      agent.line = agent.yielding ? driverThink(agent.driver, agent, { walkers: npcs, player }).line : "";
      agent.thinkAt = elapsed + 0.28;
    }
    followPath(agent, dt);
    agent.y = sampleTerrain(agent.x, agent.z);
    sweepPedestrians(prev, agent, pedestrians, dt);
    agent.mesh.position.set(agent.x, agent.y, agent.z);
    agent.mesh.rotation.y = agent.yaw;
  });
}

function controlsLocked() {
  return controlLock
    || !!wormhole?.isActive()
    || !!mapTaxi?.isOpen()
    || !!guild?.isOpen()
    || !!combat?.isOpen()
    || !!birds?.isOpen()
    || !!keepBooks?.isOpen()
    || ["waiting", "riding"].includes(mapTaxi?.state()?.taxiPhase);
}

function gameSnapshot() {
  return {
    playing,
    mode,
    x: player.x,
    y: player.y,
    z: player.z,
    yaw: mode === "car" ? car.yaw : mode === "plane" ? plane.yaw : yaw,
    indoor: mode === "walk" ? !!indoorAt(player.x, player.z) : false,
    flying,
    viewFirst,
    touch: isTouch,
    inputBlocked: games.isOpen() || desk.isOpen() || !document.getElementById("dialog").classList.contains("hidden") || !!mapTaxi?.isOpen() || !!keepBooks?.isOpen(),
  };
}

function clearInputs() {
  keys.clear();
  move.x = move.z = look.dx = look.dy = 0;
  jumpQueued = sprintHeld = climbHeld = flyHeld = diveHeld = false;
  document.getElementById("knob").style.transform = "translate(0,0)";
}

function setControlLock(locked) {
  if (locked) clearInputs();
  controlLock = !!locked;
}

function teleportWalk(x, z) {
  mode = "walk";
  stopFlight();
  const riding = mapTaxi?.state()?.taxiPhase === "riding";
  const clear = riding ? { x, z } : resolveCircle(x, z, 0.4, town.walls, floorAt(x, z, 0) + 0.9);
  player.x = clear.x;
  player.z = clear.z;
  player.y = floorAt(player.x, player.z, 0);
  player.vx = 0;
  player.vz = 0;
  player.vy = 0;
  town.stream?.ensureAround(player.x, player.z);
}

function setHostPrompt(text) {
  const prompt = document.getElementById("prompt");
  const act = document.getElementById("btn-act");
  if (!text) {
    prompt.classList.add("hidden");
    return;
  }
  prompt.textContent = text;
  prompt.classList.remove("hidden");
  if (act) act.textContent = "Act";
}

function loadGuildAwards() {
  try {
    return JSON.parse(localStorage.getItem(GUILD_AWARDS) || "{}") || {};
  } catch {
    return {};
  }
}

function awardGuild(kind, id) {
  const awards = loadGuildAwards();
  awards[`${kind}:${id}`] = Date.now();
  try { localStorage.setItem(GUILD_AWARDS, JSON.stringify(awards)); } catch { /* private mode */ }
}

function moduleHost() {
  return {
    scene,
    camera,
    getSnapshot: gameSnapshot,
    trafficSpeed: (cab, dt) => moveTraffic(cab, crossingWalkers(), dt),
    trafficSweep: (prev, cab, dt) => sweepPedestrians(prev, cab, crossingWalkers(), dt),
    sampleTerrain,
    groundHeight: (x, z, y = 0) => town?.groundHeight ? town.groundHeight(x, z, y) : sampleTerrain(x, z),
    canOpen: () => playing && !controlsLocked() && !games.isOpen() && !desk.isOpen()
      && !(mode === "plane" && plane.airborne) && document.getElementById("dialog").classList.contains("hidden"),
    onRoad: (x, z, pad) => onRoad(x, z, town?.roads, pad),
    resolveCircle: (x, z, r, y) => resolveCircle(x, z, r, town.walls, y),
    roads: town.roads,
    doors: town.doors,
    nodes: town.nodes,
    edges: town.edges,
    bounds: town.bounds || 112,
    setControlLock,
    teleportWalk,
    setPrompt: setHostPrompt,
    award: awardGuild,
    isTouch,
    onEncounter(id) { combat?.start(id); },
    getCombatState() { return combat?.state() || null; },
  };
}

function mountModules(taxiModel) {
  const host = moduleHost();
  mapTaxi = createMapTaxi({ ...host, taxiModel,
    followTaxi(x, z) {
      player.x = x;
      player.z = z;
      player.y = sampleTerrain(x, z);
      playerMesh.visible = false;
      document.getElementById("hud-place").textContent = "In a taxi";
    },
  });
  guild = createGuild(host);
  combat = createCombat(host);
  birds = createBirdGame(host);
  guild.state().walls.forEach((wall) => town.walls.push(wall));
  town.cameraBlockers?.push({
    minX: GUILD_PLOT.x - GUILD_PLOT.w / 2 - 0.4,
    maxX: GUILD_PLOT.x + GUILD_PLOT.w / 2 + 0.4,
    minZ: GUILD_PLOT.z - GUILD_PLOT.d / 2 - 0.4,
    maxZ: GUILD_PLOT.z + GUILD_PLOT.d / 2 + 0.4,
    minY: sampleTerrain(GUILD_PLOT.x, GUILD_PLOT.z) - 0.2,
    maxY: sampleTerrain(GUILD_PLOT.x, GUILD_PLOT.z) + 6.4,
  });
  wormhole = createWormholeReturn({
    container: document.body,
    reducedMotion: reduceMotion,
    isAway: playerIsOffMainIsland,
    onTeleport: returnPlayerToMainIsland,
  });
  keepBooks = createKeepBooks({
    container: document.body,
    scene,
    camera,
    canvas,
    getSnapshot: gameSnapshot,
    onOpen() { setControlLock(true); },
    onClose() { setControlLock(false); },
  });
}

function nearestInteract() {
  if (mode !== "walk" || flying || player.y > floorAt() + 1.2) return null;
  const dir = facingDir(yaw);
  const room = indoorsNow();
  let best = null;
  let bestScore = Infinity;
  const consider = (point, target, bias = 0, reach = 3.1) => {
    const dx = point.x - player.x, dz = point.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist > reach || Math.abs(player.y - (point.y ?? sampleTerrain(point.x, point.z))) > 1.65) return;
    const aim = (dir.x * dx + dir.z * dz) / Math.max(0.45, dist);
    const score = dist - aim * Math.min(dist, 1.1) + bias;
    if (score >= bestScore) return;
    const start = new THREE.Vector3(player.x, player.y + 1, player.z);
    const end = new THREE.Vector3(point.x, start.y, point.z);
    if (cameraClear(start, end, town.walls, 0).distanceTo(end) > 0.15) return;
    bestScore = score;
    best = target;
  };
  if (!room) {
    consider(GUILD_PLOT.door, { kind: "guild" }, -0.25);
    consider(BIRD_PLOT.entry, { kind: "bird" }, -0.25);
    consider({ x: BIRD_PLOT.x, z: BIRD_PLOT.z - 4.6 }, { kind: "bird" }, -0.25);
    consider(car, { kind: "car" });
    if (!plane.airborne) consider(plane, { kind: "plane" }, 0, 5.2);
    for (const stand of TAXI_STANDS) consider(stand, { kind: "taxi", stand }, 0.15);
  }
  for (const spot of town.spots) consider(spot, { kind: spot.kind, spot }, -0.4);
  for (const npc of npcs) if (!npc.impactTilt) consider(npc, { kind: "talk", npc }, 0.35);
  for (const door of town.doors) {
    if (room?.id === door.id && door.board) {
      consider({ x: door.insideX, z: door.boardZ }, { kind: "board", door });
    } else if (!room) consider(door, { kind: "door", door });
  }
  return best;
}

function indoorsNow() {
  if (flying) return null;
  const room = indoorAt(player.x, player.z);
  if (!room) return null;
  const ground = room.groundY || 0;
  return player.y < ground + room.h - 0.35 ? room : null;
}

function floorAt(x = player.x, z = player.z, y = player.y) {
  const isle = islands?.groundHeight(x, z);
  if (isle != null) return isle;
  if (onMainTerrain(x, z)) return town?.groundHeight ? town.groundHeight(x, z, y) : sampleTerrain(x, z);
  return OCEAN_Y;
}

function updateWalk(dt) {
  if (recoverWalker(player, playerMesh, dt)) {
    jumpQueued = false;
    return;
  }
  const { ix, iz, mag } = inputAxes();
  const rushing = sprintHeld || keys.has("ShiftLeft") || keys.has("ShiftRight");
  const max = flying ? (rushing ? 13.5 : 9.2) : rushing ? 9.6 : 4.1;
  let wishX = 0;
  let wishZ = 0;
  if (mag > 0.08) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    wishX = ix * cos + iz * sin;
    wishZ = -ix * sin + iz * cos;
    const wish = Math.hypot(wishX, wishZ) || 1;
    wishX = (wishX / wish) * max;
    wishZ = (wishZ / wish) * max;
    player.yaw = Math.atan2(wishX, wishZ);
  }
  const accel = mag > 0.08 ? 18 : 26;
  const response = 1 - Math.exp(-accel * dt);
  player.vx += (wishX - player.vx) * response;
  player.vz += (wishZ - player.vz) * response;
  if (mag <= 0.08 && Math.hypot(player.vx, player.vz) < 0.05) {
    player.vx = 0;
    player.vz = 0;
  }
  player.x += player.vx * dt;
  player.z += player.vz * dt;
  const hit = resolveCircle(player.x, player.z, 0.4, town.walls, Math.max(0.9, player.y + 0.9));
  const isleHit = resolveIslandHouses(hit.x, hit.z, 0.4, player.y);
  if (Math.hypot(isleHit.x - player.x, isleHit.z - player.z) > 0.001) {
    player.vx *= 0.2;
    player.vz *= 0.2;
  }
  player.x = isleHit.x;
  player.z = isleHit.z;
  const room = indoorsNow();
  if (flying) {
    const rise = (keys.has("Space") || climbHeld || flyHeld ? 1 : 0)
      + (keys.has("KeyG") || keys.has("ControlLeft") || keys.has("KeyC") || diveHeld ? -1 : 0);
    jumpQueued = false;
    if (flyPhase === "spool") {
      const hoverY = floorAt() + 1.45;
      player.vy = THREE.MathUtils.lerp(player.vy, 1.6, Math.min(1, 5 * dt));
      player.y += player.vy * dt;
      if (player.y >= hoverY) {
        player.y = hoverY;
        player.vy = 0;
        flyPhase = "hover";
      }
    } else if (flyPhase === "landing") {
      player.vy = THREE.MathUtils.lerp(player.vy, -2.4, Math.min(1, 4 * dt));
      player.y += player.vy * dt;
      if (player.y <= floorAt() + 0.02) stopFlight();
    } else {
      const targetVy = rise === 0 ? 0 : rise * (rushing ? 6.2 : 4.4);
      player.vy = THREE.MathUtils.lerp(player.vy, targetVy, Math.min(1, 6 * dt));
      const floor = floorAt();
      player.y = THREE.MathUtils.clamp(player.y + player.vy * dt, floor + 0.2, floor + 18);
      if (player.y <= floor + 0.22 && rise < 0) {
        flyPhase = "landing";
      } else if (rise === 0) {
        flyPhase = "hover";
      } else {
        flyPhase = rise > 0 ? "climb" : "descend";
      }
    }
  } else {
    const floor = floorAt();
    if (jumpQueued && player.y <= floor + 0.03 && !room?.castle) player.vy = 6.5;
    jumpQueued = false;
    player.vy -= 20 * dt;
    player.y += player.vy * dt;
    const nextFloor = floorAt(player.x, player.z, player.y);
    if (player.y <= nextFloor) {
      player.y = nextFloor;
      player.vy = 0;
    } else if (player.vy <= 0.05 && nextFloor >= player.y - 0.62 && nextFloor <= player.y + 0.48) {
      player.y = nextFloor;
      player.vy = 0;
    }
  }
  clampTown(player, 1);
  if (playerMesh) {
    playerMesh.visible = !(viewFirst && mode === "walk");
    playerMesh.position.set(player.x, player.y, player.z);
    playerMesh.rotation.y = player.yaw;
    if (playerMesh.children.length) {
      playerMesh.children.forEach((child) => { if (child !== rotor) child.visible = true; });
    }
    if (rotor) rotor.visible = flying && flyPhase !== "ground" && !viewFirst;
  }
  syncRotor(dt);
  const moving = Math.hypot(player.vx, player.vz) > 0.35;
  if (walkAction && idleAction) {
    if (moving && !walkAction.isRunning()) {
      walkAction.reset().play();
      idleAction.stop();
    } else if (!moving && !idleAction.isRunning()) {
      idleAction.reset().play();
      walkAction.stop();
    }
  }
}

function carWheelPoints(x, z, yaw) {
  const wheelbase = 2.04;
  const track = 1.22;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const at = (lx, lz) => {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    return { x: wx, z: wz, y: floorAt(wx, wz, 0) };
  };
  return {
    fl: at(-track / 2, wheelbase / 2),
    fr: at(track / 2, wheelbase / 2),
    rl: at(-track / 2, -wheelbase / 2),
    rr: at(track / 2, -wheelbase / 2),
  };
}

function poseCar() {
  const wheels = carWheelPoints(car.x, car.z, car.yaw);
  const front = (wheels.fl.y + wheels.fr.y) * 0.5;
  const rear = (wheels.rl.y + wheels.rr.y) * 0.5;
  const left = (wheels.fl.y + wheels.rl.y) * 0.5;
  const right = (wheels.fr.y + wheels.rr.y) * 0.5;
  car.y = (front + rear) * 0.5;
  car.pitch = Math.atan2(front - rear, 2.04);
  car.roll = Math.atan2(left - right, 1.22);
  if (car.mesh) {
    car.mesh.position.set(car.x, car.y, car.z);
    car.mesh.rotation.order = "YXZ";
    car.mesh.rotation.y = car.yaw;
    car.mesh.rotation.x = -car.pitch;
    car.mesh.rotation.z = car.roll;
    const contact = car.mesh.userData.contact;
    if (contact) contact.visible = car.mesh.visible && !(viewFirst && mode === "car");
  }
}

function updateCar(dt) {
  const braking = drive(car, dt, inputAxes(), npcs, town.walls, sampleTerrain, terrainGrade);
  clampTown(car, 2);
  poseCar();
  updateAlpineCar(car.mesh, { dt, speed: car.speed, steer: car.steer, driving: true, braking });
  player.x = car.x;
  player.z = car.z;
  player.y = car.y;
  if (playerMesh) playerMesh.visible = false;
}

function updatePlane(dt) {
  const { ix, iz } = inputAxes();
  const throttle = -iz;
  if (throttle > 0.04) plane.speed += (plane.airborne ? 7.2 : 9.6) * throttle * dt;
  else if (throttle < -0.04) plane.speed -= (plane.airborne ? 8.5 : 12) * dt;
  else plane.speed -= (plane.airborne ? 1.4 : 2.6) * dt;
  plane.speed = THREE.MathUtils.clamp(plane.speed, 0, 28);
  const pitchIn = (keys.has("KeyF") || keys.has("KeyR") || keys.has("Space") || climbHeld ? 1 : 0)
    + (keys.has("KeyG") || keys.has("ControlLeft") || diveHeld ? -1 : 0);
  if (plane.airborne) {
    const bank = THREE.MathUtils.clamp(ix, -1, 1);
    plane.roll = THREE.MathUtils.damp(plane.roll, bank * 0.62, 3.6, dt);
    plane.yaw -= plane.roll * (0.42 + plane.speed * 0.03) * dt;
    if (pitchIn) plane.pitch = THREE.MathUtils.clamp(plane.pitch + pitchIn * 0.72 * dt, -0.42, 0.46);
    else plane.pitch = THREE.MathUtils.damp(plane.pitch, 0, 0.75, dt);
  } else {
    plane.roll = THREE.MathUtils.damp(plane.roll, 0, 7, dt);
    const taxi = plane.speed > 0.35 ? 0.55 + plane.speed * 0.045 : 0.85;
    plane.yaw -= ix * taxi * dt;
    plane.pitch = THREE.MathUtils.damp(plane.pitch, pitchIn > 0 && plane.speed > 10 ? 0.12 : 0, 6, dt);
  }
  const rotate = plane.speed >= 12.5 && pitchIn > 0;
  if (!plane.airborne && rotate) {
    plane.airborne = true;
    plane.pitch = Math.max(plane.pitch, 0.16);
    plane.y = floorAt(plane.x, plane.z, 0) + 0.35;
    plane.vy = 1.8;
  }
  let nx = plane.x + Math.sin(plane.yaw) * plane.speed * Math.cos(plane.pitch) * dt;
  let nz = plane.z + Math.cos(plane.yaw) * plane.speed * Math.cos(plane.pitch) * dt;
  if (plane.airborne) {
    const lift = Math.min(4.2, Math.max(0, plane.speed - 9.5) * 0.7);
    const stall = plane.speed < 10.5 ? (10.5 - plane.speed) * 0.7 : 0;
    const vertical = Math.sin(plane.pitch) * plane.speed * (plane.pitch < 0 ? 0.52 : 1) + lift - 4.2 - stall;
    plane.vy = THREE.MathUtils.damp(plane.vy, vertical, 4.4, dt);
    plane.y += plane.vy * dt;
    plane.y = Math.min(plane.y, 46);
    const hit = resolveCircle(nx, nz, 2.4, town.walls, Math.max(0.4, plane.y - 0.35));
    const struck = Math.hypot(hit.x - nx, hit.z - nz) > 0.02;
    const impactSpeed = plane.speed;
    const freshStrike = struck && (plane.strikeCool || 0) <= 0;
    if (struck) {
      if (freshStrike) {
        plane.speed *= 0.42;
        plane.roll *= 0.45;
      } else {
        plane.speed = Math.max(plane.speed, 7.2);
      }
    }
    nx = hit.x;
    nz = hit.z;
    const ground = floorAt(nx, nz, 0);
    const gentle = Math.abs(plane.roll) < 0.4 && plane.pitch > -0.28 && plane.pitch < 0.22;
    const slowSettle = plane.speed <= 12 && Math.abs(plane.roll) < 0.48 && plane.vy <= 1.6;
    plane.strikeCool = Math.max(0, (plane.strikeCool || 0) - dt);
    const settle = plane.strikeCool <= 0 && (gentle || slowSettle || plane.speed < 1.2) && plane.speed <= 14.5 && plane.vy > -3.6;
    if (struck) {
      if (freshStrike && plane.y < ground + 1.6 && settle && impactSpeed <= 12) {
        plane.y = ground;
        plane.vy = 0;
        plane.airborne = false;
        plane.pitch = 0;
        plane.roll = 0;
        plane.speed *= 0.45;
        plane.strikeCool = 0;
      } else {
        plane.strikeCool = 0.55;
        if (plane.y < ground + 1.5) {
          plane.y = Math.max(plane.y, ground + 0.72);
          plane.vy = Math.max(plane.vy, 0.8);
          plane.pitch = Math.max(plane.pitch, 0.02);
        }
        plane.speed = Math.max(plane.speed, 7.2);
      }
    } else if (plane.y <= ground + 0.42 && plane.vy <= 0) {
      if (settle) {
        plane.y = ground;
        plane.vy = 0;
        plane.airborne = false;
        plane.pitch = 0;
        plane.roll = 0;
        plane.speed = Math.min(plane.speed, 10);
      } else if (plane.vy < -3.6 || plane.speed > 16 || Math.abs(plane.roll) > 0.5) {
        plane.y = ground + 0.42;
        plane.vy = Math.max(0.9, -plane.vy * 0.18);
        plane.speed *= 0.78;
        plane.pitch = THREE.MathUtils.clamp(plane.pitch, -0.04, 0.14);
        plane.roll *= 0.55;
      } else {
        plane.y = ground;
        plane.vy = 0;
        plane.airborne = false;
        plane.pitch = 0;
        plane.roll *= 0.35;
        plane.speed = Math.max(0, plane.speed - 8 * dt);
      }
    }
  } else {
    plane.y = floorAt(plane.x, plane.z, 0);
    plane.vy = 0;
    const hit = resolveCircle(nx, nz, 2.3, town.walls);
    if (Math.hypot(hit.x - nx, hit.z - nz) > 0.02) plane.speed *= 0.35;
    nx = hit.x;
    nz = hit.z;
  }
  plane.x = nx;
  plane.z = nz;
  const beforeX = plane.x;
  const beforeZ = plane.z;
  clampTown(plane, 3);
  if (plane.x !== beforeX || plane.z !== beforeZ) plane.speed *= 0.25;
  if (plane.mesh) {
    plane.mesh.position.set(plane.x, plane.y, plane.z);
    plane.mesh.rotation.order = "YXZ";
    plane.mesh.rotation.y = plane.yaw;
    plane.mesh.rotation.x = -plane.pitch;
    plane.mesh.rotation.z = plane.roll;
    updatePlaneInstruments(plane.mesh, plane);
  }
  player.x = plane.x;
  player.z = plane.z;
  player.y = plane.y;
  if (playerMesh) playerMesh.visible = false;
}

function separateSpeech() {
  const shown = [];
  npcs.forEach((npc) => {
    if (!npc.speech.visible) return;
    const point = npc.mesh.localToWorld(npc.speech.position.clone()).project(camera);
    const clash = shown.some((other) => Math.hypot(other.x - point.x, other.y - point.y) < 0.22);
    if (clash || shown.length >= 1 || point.z > 1) npc.speech.visible = false;
    else shown.push(point);
  });
}

function updateLabels() {
  const focus = mode === "car" ? car : player;
  (town.labels || []).forEach((label) => {
    const dist = Math.hypot(label.position.x - focus.x, label.position.z - focus.z);
    label.visible = playing && dist < 26;
  });
}

function facingDir(heading) {
  return { x: -Math.sin(heading), z: -Math.cos(heading) };
}

function dampAngle(current, target, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.pow(0.0007, dt));
}

function containInRoom(point, room, inset) {
  const local = toRoomLocal(room, point.x, point.z);
  local.x = THREE.MathUtils.clamp(local.x, -room.w / 2 + inset, room.w / 2 - inset);
  local.z = THREE.MathUtils.clamp(local.z, -room.d / 2 + inset, room.d / 2 - inset);
  const world = toRoomWorld(room, local.x, local.z);
  point.x = world.x;
  point.z = world.z;
  const floor = room.groundY || 0;
  point.y = THREE.MathUtils.clamp(point.y, floor + 1.18, floor + room.h - 0.32);
  return point;
}

function generatedShellWalls(room) {
  const house = islands?.getHouses()?.find((item) => item.id === room.id);
  if (!house?.spec) return [];
  const spec = {
    ...house.spec,
    x: house.origin.x,
    z: house.origin.z,
    yaw: house.yaw || 0,
  };
  return toWorldBoxes(localHouseWalls(house.spec), spec, house.origin.y || 0);
}

function indoorCamWalls(room) {
  const floor = room.groundY || 0;
  const furniture = (town.indoorCameraBoxes || []).concat(generatedCamBoxes).filter((box) => {
    if (box.maxY < floor + 1.28) return false;
    if (room.generated) return box.houseId === room.id;
    return !box.houseId || box.houseId === room.id;
  });
  const shells = room.generated
    ? generatedShellWalls(room)
    : town.walls.filter((wall) => wall.houseId === room.id || (!wall.houseId && wall.maxY - wall.minY > 0.45));
  return shells.concat(furniture);
}

function updateCamera(dt) {
  const ride = mapTaxi?.state();
  const cab = ride?.taxiPhase === "riding" && ride.taxi;
  const looked = Math.abs(look.dx) > 0.0001 || Math.abs(look.dy) > 0.0001;
  const room = mode === "walk" ? indoorsNow() : null;
  yaw -= look.dx;
  if (viewFirst || room) lookPitch = THREE.MathUtils.clamp(lookPitch - look.dy, viewFirst ? -0.72 : -0.48, viewFirst ? 0.62 : 0.52);
  else pitch = THREE.MathUtils.clamp(pitch + look.dy, 0.12, 1.05);
  look.dx = 0;
  look.dy = 0;
  if (mode === "car" && !viewFirst && !looked) yaw = dampAngle(yaw, car.yaw + Math.PI, dt);
  if (mode === "plane" && !viewFirst && !looked) yaw = dampAngle(yaw, plane.yaw + Math.PI, dt);
  if (cab) {
    yaw = dampAngle(yaw, cab.yaw + Math.PI, dt);
    playerMesh.visible = false;
  } else if (viewFirst && mode === "walk") player.yaw = yaw + Math.PI;
  const focus = mode === "car" ? car : mode === "plane" ? plane : player;
  const heading = mode === "car" ? car.yaw + Math.PI : mode === "plane" ? plane.yaw + Math.PI : yaw;
  const prevRoomId = camera.userData.roomId || null;
  if (viewFirst && !cab) {
    const face = facingDir(heading);
    camera.near = 0.05;
    camera.fov = mode === "walk" ? (innerWidth < 720 ? 64 : 58) : (innerWidth < 720 ? 72 : 64);
    camera.updateProjectionMatrix();
    if (mode === "car" && car.mesh) {
      const eye = new THREE.Vector3(-0.23, 1.21, -0.12);
      car.mesh.updateMatrixWorld(true);
      camera.position.copy(car.mesh.localToWorld(eye));
    } else if (mode === "plane" && plane.mesh) {
      const seat = plane.mesh.userData.pilot || { x: 0, y: 1.46, z: -0.08 };
      const eye = new THREE.Vector3(seat.x, seat.y, seat.z);
      plane.mesh.updateMatrixWorld(true);
      camera.position.copy(plane.mesh.localToWorld(eye));
    } else {
      const eyeY = player.y + (room ? 1.48 : 1.54);
      camera.position.set(player.x + face.x * 0.12, eyeY, player.z + face.z * 0.12);
    }
    if (room) containInRoom(camera.position, room, room.castle ? 0.74 : 1.72);
    const pitchNow = mode === "plane" ? plane.pitch + lookPitch * 0.4 : mode === "car" ? (car.pitch || 0) * 0.7 + lookPitch * 0.45 : lookPitch;
    const lookX = camera.position.x + face.x * Math.cos(pitchNow) * 8;
    const lookY = camera.position.y + Math.sin(pitchNow) * 8;
    const lookZ = camera.position.z + face.z * Math.cos(pitchNow) * 8;
    camera.lookAt(lookX, lookY, lookZ);
    if (mode === "plane") camera.rotateZ(-plane.roll);
    else if (mode === "car") camera.rotateZ(-(car.roll || 0) * 0.7);
    camera.userData.roomId = room ? room.id : null;
    camSnap = false;
    return;
  }
  camera.near = 0.12;
  const phoneIndoor = innerWidth < 720;
  camera.fov = room && mode === "walk" ? (phoneIndoor ? 80 : 56) : (innerWidth < 720 ? 58 : 50);
  camera.updateProjectionMatrix();
  const indoorSpan = room ? Math.min(room.w, room.d) : 8;
  const indoorInset = room?.castle ? 0.72 : 2.38;
  const indoorRoomPull = room ? Math.max(1.85, indoorSpan / 2 - indoorInset - 0.18) : 3.95;
  const indoorDist = phoneIndoor ? Math.min(5.05, Math.max(4.35, (room?.d || indoorSpan) * 0.46)) : 3.95;
  const dist = mode === "plane" ? (plane.airborne ? 14 : (innerWidth < 720 ? 11.4 : 8.8)) : mode === "car" || cab ? 9.2 : room ? (phoneIndoor ? indoorDist : Math.min(indoorDist, Math.max(3.25, indoorSpan * 0.42))) : innerWidth < 720 ? 7.1 : 6.4;
  const height = mode === "plane" ? (plane.airborne ? 5.1 + plane.pitch * 2.4 : (innerWidth < 720 ? 5.8 : 4.4)) : room ? (phoneIndoor ? 2.02 : 2.48) + lookPitch * (phoneIndoor ? 0.34 : 0.72) : 2.15 + pitch * 2.3;
  const from = new THREE.Vector3(focus.x, (focus.y || 0) + (room ? 1.62 : 1.45), focus.z);
  const bank = mode === "plane" ? plane.roll * 3.2 : 0;
  const shoulder = room ? 0.22 : 0;
  const want = new THREE.Vector3(
    focus.x + Math.sin(yaw) * dist + Math.cos(yaw) * (bank + shoulder),
    (focus.y || 0) + height,
    focus.z + Math.cos(yaw) * dist - Math.sin(yaw) * (bank + shoulder)
  );
  if (mode === "plane" && !plane.airborne) {
    const planeDist = Math.hypot(plane.x, plane.z) || 1;
    const camDist = Math.hypot(want.x, want.z);
    if (camDist > 96 || camDist > planeDist + 0.8) {
      const back = innerWidth < 720 ? 11.2 : 8.2;
      want.x = plane.x - (plane.x / planeDist) * back;
      want.z = plane.z - (plane.z / planeDist) * back;
      want.y = (plane.y || 0) + (innerWidth < 720 ? 5.8 : 4.4);
    }
  }
  const vehiclePads = [];
  if (mode !== "plane") {
    vehiclePads.push({
      minX: plane.x - 5.1, maxX: plane.x + 5.1, minZ: plane.z - 5.1, maxZ: plane.z + 5.1,
      minY: plane.y - 0.2, maxY: plane.y + 3.1,
    });
  }
  if (mode !== "car") {
    vehiclePads.push({
      minX: car.x - 1.9, maxX: car.x + 1.9, minZ: car.z - 2.3, maxZ: car.z + 2.3,
      minY: (car.y || 0) - 0.1, maxY: (car.y || 0) + 1.7,
    });
  }
  const camWalls = room
    ? indoorCamWalls(room)
    : town.walls.concat(town.cameraBlockers || [], vehiclePads);
  let clear = cameraClear(from, want, camWalls, room ? 1.85 : 1.15);
  if (!room) {
    const tight = mode === "car" ? 3.4 : 2.45;
    if (clear.distanceTo(from) < tight) {
      const options = [];
      [2.8, 4.8].forEach((lift) => {
        const lifted = want.clone();
        lifted.y += lift;
        options.push(cameraClear(from, lifted, camWalls, 1.15));
      });
      const side = mode === "car" ? 4.6 : 3.6;
      const ox = Math.cos(yaw) * side;
      const oz = -Math.sin(yaw) * side;
      [1, -1].forEach((sign) => {
        const shifted = want.clone();
        shifted.x += ox * sign;
        shifted.z += oz * sign;
        shifted.y += 1.1;
        options.push(cameraClear(from, shifted, camWalls, 1.15));
        shifted.y += 2.2;
        options.push(cameraClear(from, shifted, camWalls, 1.15));
      });
      [Math.PI / 2, -Math.PI / 2, Math.PI].forEach((turn) => {
        const orbitYaw = yaw + turn;
        options.push(cameraClear(from, new THREE.Vector3(
          focus.x + Math.sin(orbitYaw) * dist,
          (focus.y || 0) + height,
          focus.z + Math.cos(orbitYaw) * dist
        ), camWalls, 1.15));
      });
      const horiz = (point) => Math.hypot(point.x - from.x, point.z - from.z);
      options.forEach((candidate) => {
        const gain = horiz(candidate) - horiz(clear);
        const lower = candidate.y < clear.y - 0.35 && horiz(candidate) > 2.6;
        if (gain > 0.32 || (gain > -0.12 && lower)) clear = candidate;
      });
    }
  } else if (Math.hypot(clear.x - from.x, clear.z - from.z) < (phoneIndoor ? 3.25 : 2.85)) {
    const options = [];
    [0, 0.55, -0.55, 1.15, -1.15, Math.PI / 2, -Math.PI / 2].forEach((turn) => {
      const orbitYaw = yaw + turn;
      (phoneIndoor ? [0, -0.18] : [0.2, 0.7]).forEach((lift) => {
        options.push(cameraClear(from, new THREE.Vector3(
          focus.x + Math.sin(orbitYaw) * dist,
          (focus.y || 0) + height + lift,
          focus.z + Math.cos(orbitYaw) * dist
        ), camWalls, 1.85));
      });
    });
    options.forEach((candidate) => {
      containInRoom(candidate, room, indoorInset);
      const gap = Math.hypot(candidate.x - from.x, candidate.z - from.z);
      const current = Math.hypot(clear.x - from.x, clear.z - from.z);
      if (gap > current + 0.08) clear = candidate;
    });
  }
  const blockedCam = clear.distanceTo(want) > 0.05;
  const pullIndoorCamera = (point) => {
    containInRoom(point, room, indoorInset);
    const indoorYMin = player.y + (phoneIndoor ? 1.62 : 2.05);
    const indoorYMax = Math.min((room.groundY || 0) + room.h - 0.38, player.y + (phoneIndoor ? 2.36 : 3.15));
    point.y = THREE.MathUtils.clamp(point.y, indoorYMin, indoorYMax);
    const minPull = Math.min(phoneIndoor ? 3.15 : 2.85, indoorRoomPull);
    if (Math.hypot(point.x - player.x, point.z - player.z) < minPull) {
      const pulled = point.clone();
      pulled.x = player.x + Math.sin(yaw) * minPull;
      pulled.z = player.z + Math.cos(yaw) * minPull;
      pulled.y = Math.max(pulled.y, player.y + (phoneIndoor ? 1.92 : 2.42));
      containInRoom(pulled, room, indoorInset);
      if (Math.hypot(pulled.x - player.x, pulled.z - player.z) >= Math.hypot(point.x - player.x, point.z - player.z) - 0.02) {
        point.copy(pulled);
      }
    }
    for (const wall of camWalls) {
      if (point.y < wall.minY || point.y > wall.maxY) continue;
      if (point.x <= wall.minX || point.x >= wall.maxX || point.z <= wall.minZ || point.z >= wall.maxZ) continue;
      const left = point.x - wall.minX;
      const right = wall.maxX - point.x;
      const down = point.z - wall.minZ;
      const up = wall.maxZ - point.z;
      const nearest = Math.min(left, right, down, up);
      if (nearest === left) point.x = wall.minX - 0.18;
      else if (nearest === right) point.x = wall.maxX + 0.18;
      else if (nearest === down) point.z = wall.minZ - 0.18;
      else point.z = wall.maxZ + 0.18;
    }
    containInRoom(point, room, indoorInset);
    point.copy(cameraClear(from, point, camWalls, 1.55));
    containInRoom(point, room, indoorInset);
    if (Math.hypot(point.x - player.x, point.z - player.z) < 1.7 && playerMesh && !room.castle) {
      playerMesh.visible = false;
    }
    if (room.castle) {
      const { upper, stair } = town.keep;
      if (player.y < 0.2) point.y = Math.min(point.y, upper - 0.67);
      else if (player.y < upper) {
        point.x = THREE.MathUtils.clamp(point.x, stair.minX + 0.07, stair.maxX - 0.2);
        point.z = THREE.MathUtils.clamp(point.z, stair.zTop + 0.25, stair.zBottom - 0.3);
      }
      if (Math.hypot(point.x - player.x, point.z - player.z) < 1.05 && playerMesh) playerMesh.visible = false;
    }
    return point;
  };
  if (room) pullIndoorCamera(clear);
  const crossing = prevRoomId !== (room ? room.id : null);
  if (camSnap) camera.position.copy(clear);
  else if (!room && blockedCam && !crossing) camera.position.copy(clear);
  else camera.position.lerp(clear, 1 - Math.pow(crossing ? 0.012 : room ? 0.0009 : 0.0004, dt));
  camSnap = false;
  camera.userData.roomId = room ? room.id : null;
  if (room) pullIndoorCamera(camera.position);
  else camera.position.copy(cameraClear(from, camera.position, camWalls, 0.42));
  if (room && mode === "walk" && playerMesh && !viewFirst) {
    const gap = Math.hypot(camera.position.x - player.x, camera.position.z - player.z);
    playerMesh.visible = gap >= 1.7;
  }
  if (mode === "walk") {
    const head = new THREE.Vector3(player.x, player.y + 1.52, player.z);
    const min = flying ? 1.2 : room ? 1.85 : 0.95;
    const away = camera.position.clone().sub(head);
    if (!room && away.length() < min) {
      away.setLength(min);
      camera.position.copy(head).add(away);
    }
    if (flying && rotor) {
      const rotorAt = new THREE.Vector3(player.x, player.y + 2.05, player.z);
      const rotorAway = camera.position.clone().sub(rotorAt);
      if (rotorAway.length() < 0.95) {
        rotorAway.setLength(0.95);
        camera.position.copy(rotorAt).add(rotorAway);
      }
    }
  }
  if (!room) camera.position.copy(cameraClear(from, camera.position, camWalls, 0.42));
  if (mode === "car") {
    const away = camera.position.clone().sub(from);
    if (away.length() < 2.4) {
      away.setLength(2.4);
      camera.position.copy(from).add(away);
      camera.position.copy(cameraClear(from, camera.position, camWalls, 0.42));
    }
  }
  if (!room) {
    const ground = floorAt(camera.position.x, camera.position.z, camera.position.y);
    if (camera.position.y < ground + 1.15) camera.position.y = ground + 1.15;
    clearRidgeCamera(camera.position);
  }
  if (room && mode === "walk") {
    const face = facingDir(yaw);
    camera.lookAt(
      player.x + face.x * (phoneIndoor ? 2.35 : 4.4),
      player.y + (phoneIndoor ? 0.74 : 1.18) + lookPitch * 2.1,
      player.z + face.z * (phoneIndoor ? 2.35 : 4.4),
    );
  } else {
    const aimY = mode === "walk" && !cab ? 1.86 : 1.35;
    camera.lookAt(focus.x, (focus.y || 0) + aimY + (mode === "plane" ? plane.pitch * 1.4 : 0), focus.z);
  }
}

function setPrompt() {
  const prompt = document.getElementById("prompt");
  const place = document.getElementById("hud-place");
  const act = document.getElementById("btn-act");
  promptTarget = null;
  if (mode === "car") {
    promptTarget = { kind: "exit" };
    prompt.textContent = isTouch ? "Leave the car" : "E · Leave the car";
    place.textContent = "Driving";
  } else if (mode === "plane") {
    if (plane.airborne) {
      place.textContent = `In flight · ${Math.round(plane.y)} m`;
      prompt.classList.add("hidden");
      return;
    }
    promptTarget = { kind: "exit" };
    prompt.textContent = isTouch ? "Leave the plane" : "E · Leave the plane";
    place.textContent = "On the runway";
  } else {
    const book = mode === "walk" && !flying ? keepBooks?.nearest() : null;
    if (book) {
      promptTarget = { kind: "book", book };
      prompt.textContent = isTouch ? `Read ${book.title}` : `E · Read ${book.title}`;
      place.textContent = indoorsNow()?.name || "Swaraj Keep";
    } else {
    const near = nearestInteract();
    if (near?.kind === "car" || near?.kind === "plane") {
      promptTarget = near;
      prompt.textContent = (isTouch ? "" : "E · ") + "Enter the " + near.kind;
      place.textContent = near.kind === "car" ? "Town square" : "Airfield";
    } else if (near?.kind === "night" || near?.kind === "poster" || near?.kind === "passport") {
      promptTarget = near;
      const label = near.kind === "night" ? "The Night the Server Fell" : near.kind === "poster" ? "the town poster" : "the passport";
      prompt.textContent = isTouch ? `Open ${label}` : `E · Open ${label}`;
      place.textContent = near.spot.name;
    } else if (near?.kind === "chess" || near?.kind === "cards" || near?.kind === "draughts" || near?.kind === "four") {
      promptTarget = near;
      prompt.textContent = isTouch ? `Play ${near.kind}` : `E · Play ${near.kind}`;
      place.textContent = near.kind === "draughts" ? "Café" : near.kind === "four" ? "Market" : "Lantern Inn";
    } else if (near?.kind === "talk") {
      promptTarget = near;
      prompt.textContent = isTouch ? `Talk to ${near.npc.person.name}` : `E · Talk to ${near.npc.person.name}`;
      place.textContent = near.npc.person.role;
    } else if (near?.kind === "board") {
      promptTarget = near;
      prompt.textContent = isTouch ? "Read the board" : "E · Read the board";
      place.textContent = near.door.name;
    } else if (near?.kind === "door") {
      promptTarget = near;
      prompt.textContent = (isTouch ? "" : "E · ") + "Enter " + near.door.name;
      place.textContent = near.door.name;
    } else if (near?.kind === "guild") {
      promptTarget = near;
      prompt.textContent = isTouch ? "Enter the Weapons Guild" : "E · Enter the Weapons Guild";
      place.textContent = "Weapons Guild";
    } else if (near?.kind === "bird") {
      promptTarget = near;
      prompt.textContent = isTouch ? "Clay bird range" : "E · Clay bird range";
      place.textContent = "Bird Lawn";
    } else if (near?.kind === "taxi") {
      promptTarget = near;
      prompt.textContent = isTouch ? "Open taxi map" : "E · Open taxi map";
      place.textContent = near.stand.name;
    } else {
      place.textContent = flying ? "In flight" : player.y > floorAt() + 0.2 ? "Jumping" : indoorsNow()?.name || islandPlaceName(player.x, player.z) || "Swaraj Town";
      prompt.classList.add("hidden");
      if (act) act.textContent = "Act";
      return;
    }
    }
  }
  // The touch Exit button already labels this action. A second label sits
  // directly on the instrument cluster in portrait first-person view.
  prompt.classList.toggle("hidden", isTouch && promptTarget.kind === "exit");
  if (act) act.textContent = ({
    car: "Enter", plane: "Enter", exit: "Exit", guild: "Guild", bird: "Play", door: "Enter",
    talk: "Talk", taxi: "Taxi", board: "Read", book: "Read", night: "Open", poster: "Open", passport: "Open",
  })[promptTarget.kind] || "Play";
}

function openBoard(door) {
  const sheet = document.getElementById("sheet");
  sheet.classList.remove("comic-sheet");
  if (door.board === "achievement") {
    document.getElementById("dlg-kicker").textContent = "Achievement board";
    document.getElementById("dlg-title").textContent = "Achievements";
    document.getElementById("dlg-body").innerHTML = ACHIEVEMENTS.map((a) => `<p><strong>${a.title}.</strong> ${a.text}</p>`).join("");
  } else if (door.hall) {
    document.getElementById("dlg-kicker").textContent = "Town Hall";
    document.getElementById("dlg-title").textContent = "Tenets of the town";
    document.getElementById("dlg-body").innerHTML = TENETS.map((t) => `<p><strong>${t.title}.</strong> ${t.text}</p>`).join("")
      + MISSIONS.map((m) => `<p><strong>${m.title}.</strong> ${m.text}</p>`).join("");
  } else if (door.mission) {
    const m = MISSIONS.find((item) => item.id === door.mission);
    document.getElementById("dlg-kicker").textContent = m.place;
    document.getElementById("dlg-title").textContent = m.title;
    document.getElementById("dlg-body").innerHTML = `<p>${m.text}</p>`;
  } else {
    document.getElementById("dlg-kicker").textContent = "Mission board";
    document.getElementById("dlg-title").textContent = "Missions";
    document.getElementById("dlg-body").innerHTML = MISSIONS.map((m) => `<p><strong>${m.title}.</strong> ${m.text}</p>`).join("");
  }
  const link = document.getElementById("dlg-link");
  const mission = MISSIONS.find((item) => item.id === door.mission);
  if (mission?.href) {
    link.href = mission.href;
    link.classList.remove("hidden");
  } else link.classList.add("hidden");
  document.getElementById("dialog").classList.remove("hidden");
}

function interact() {
  if (games.isOpen() || desk.isOpen() || controlsLocked()) return;
  if (!playing || !document.getElementById("dialog").classList.contains("hidden")) return;
  setPrompt();
  if (!promptTarget) return;
  if (promptTarget.kind === "guild") {
    guild?.interact("guild-door");
    return;
  }
  if (promptTarget.kind === "bird") {
    birds?.start();
    return;
  }
  if (promptTarget.kind === "taxi") {
    mapTaxi?.openMap();
    return;
  }
  if (promptTarget.kind === "book") {
    keepBooks?.tryOpen();
    return;
  }
  if (promptTarget.kind === "car") {
    stopFlight();
    mode = "car";
    yaw = car.yaw + Math.PI;
  } else if (promptTarget.kind === "plane") {
    stopFlight();
    mode = "plane";
    yaw = plane.yaw + Math.PI;
  } else if (promptTarget.kind === "exit") {
    if (mode === "plane" && plane.airborne) return;
    const body = mode === "car" ? car : plane;
    const offset = mode === "car" ? 1.62 : 3.5;
    body.speed = 0;
    let safe = null;
    for (const angle of [0, Math.PI, -Math.PI / 2, Math.PI / 2]) {
      const side = body.yaw + angle;
      const d = angle % Math.PI ? offset + 1.1 : offset;
      const x = body.x + Math.cos(side) * d, z = body.z - Math.sin(side) * d;
      const end = new THREE.Vector3(x, body.y + 0.85, z);
      const eye = new THREE.Vector3(body.x, end.y, body.z);
      if (cameraClear(eye, end, town.walls, 0).distanceTo(end) > 0.1) continue;
      const hit = resolveCircle(x, z, 0.4, town.walls, end.y);
      if (Math.hypot(x - hit.x, z - hit.z) < 0.08) { safe = hit; break; }
    }
    if (!safe) return;
    teleportWalk(safe.x, safe.z);
    camSnap = true;
  } else if (promptTarget.kind === "board") openBoard(promptTarget.door);
  else if (promptTarget.kind === "door") {
    player.x = promptTarget.door.insideX;
    player.z = promptTarget.door.insideZ;
    player.y = floorAt(player.x, player.z, 0);
    player.yaw = (promptTarget.door.yaw || 0) + Math.PI;
    yaw = promptTarget.door.yaw || 0;
    player.vx = 0;
    player.vz = 0;
    lookPitch = 0;
    town.stream?.ensureAround(player.x, player.z);
  } else if (promptTarget.kind === "talk") openTalk(promptTarget.npc);
  else if (promptTarget.kind === "chess") startMatch("chess", "tomas");
  else if (promptTarget.kind === "cards") startMatch("cards", "lea");
  else if (promptTarget.kind === "draughts") startMatch("draughts", "mira");
  else if (promptTarget.kind === "four") startMatch("four", "nia");
  else if (promptTarget.kind === "night") openDesk("night");
  else if (promptTarget.kind === "poster") openDesk("poster");
  else if (promptTarget.kind === "passport") openDesk("passport");
}

function openDesk(kind) {
  playing = false;
  if (kind === "night") desk.openNight();
  else if (kind === "poster") desk.openPoster(posterRecord);
  else desk.openPassport();
}

function refreshJournal() {
  const journal = document.getElementById("journal");
  if (!journal) return;
  const stamps = Object.keys(passport.stamps).length;
  journal.textContent = posterRecord
    ? `Passport ${stamps}/4 · poster hanging`
    : `Passport ${stamps}/4`;
}

async function hangPoster(record) {
  if (!town?.billboards) return;
  const faces = [town.billboards.justedit, town.billboards.withicons].flatMap(board => [board, board.userData.reverse]);
  if (!record) {
    if (faces[0].userData.playerPoster) faces[0].material.map.dispose();
    faces.forEach((mesh) => {
      if (mesh.userData.baseMap) {
        mesh.material.map = mesh.userData.baseMap;
        mesh.material.needsUpdate = true;
      }
      mesh.userData.playerPoster = false;
    });
    return;
  }
  const img = new Image();
  img.src = record.dataUrl;
  await img.decode();
  if (record === posterRecord) {
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = 420;
    const g = canvas.getContext("2d");
    const scale = Math.max(768 / img.width, 420 / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    g.drawImage(img, (768 - w) / 2, (420 - h) / 2, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (faces[0].userData.playerPoster) faces[0].material.map.dispose();
    faces.forEach((mesh) => {
      if (!mesh.userData.baseMap) mesh.userData.baseMap = mesh.material.map;
      mesh.material.map = tex;
      mesh.material.needsUpdate = true;
      mesh.userData.playerPoster = true;
    });
  }
}

function startMatch(game, hostId) {
  const host = WALKERS.find((person) => person.id === hostId) || WALKERS[0];
  pendingHost = host;
  if (game === "chess") games.openChess(host);
  else if (game === "cards") games.openCards(host);
  else if (game === "draughts") games.openDraughts(host);
  else games.openFour(host);
}

function openTalk(npc) {
  rememberMeet(residentMemory, npc.person.id, npc.person.greet);
  const sheet = document.getElementById("sheet");
  sheet.classList.remove("comic-sheet");
  document.getElementById("dlg-kicker").textContent = `${npc.person.role} · ${townPhase}`;
  document.getElementById("dlg-title").textContent = npc.person.name;
  document.getElementById("dlg-body").innerHTML = `<p>${dialogueFor(npc.person, residentMemory, townPhase)}</p>`;
  document.getElementById("dlg-link").classList.add("hidden");
  const challenge = document.getElementById("dlg-challenge");
  if (npc.person.game) {
    challenge.classList.remove("hidden");
    challenge.textContent = residentMemory[npc.person.id]?.matches?.length ? "Rematch" : "Challenge";
    challenge.onclick = () => {
      document.getElementById("dialog").classList.add("hidden");
      startMatch(npc.person.game, npc.person.id);
    };
  } else challenge.classList.add("hidden");
  document.getElementById("dialog").classList.remove("hidden");
  say(npc, npc.person.greet);
}

function renderPlain() {
  const root = document.getElementById("plain-root");
  root.innerHTML = `
    <p class="eyebrow" style="color:#7a6233">Plain portfolio</p>
    <h1>${PERSON.name}</h1>
    <p>${PERSON.role} · ${PERSON.based}. ${PERSON.now}. Previously ${PERSON.before}. ${PERSON.certified}.</p>
    <img class="portrait" src="assets/portraits/og-cover-hero.png" alt="Portrait of Soumya Swaraj" />
    <h2 id="about">About</h2>
    <p>I design AI and cloud systems for companies that can't afford for them to break. I learned the craft at JPMorgan Chase, building data platforms inside a bank that moves billions of dollars a day. Today I run Evergrow, where teams of AI agents research, write and fact-check content made for AI search.</p>
    <p>Back in high school I built a gaming community that grew to 15,000 members, then watched it collapse on shared hosting. Scale isn't something you add later.</p>
    <h2 id="work">Work</h2>
    ${WORK.map((w) => `<article class="case"><h3>${w.title}</h3><p><em>${w.meta}</em></p><p>${w.text}</p></article>`).join("")}
    <h2 id="products">This year</h2>
    <article class="case">
      <h3>JustEdit</h3>
      <p>Free photo, design, and PDF editor at <a href="${PERSON.justedit}" target="_blank" rel="noopener">justedit.io</a>. No sign-up, no watermark, nothing uploaded. Files stay on the device. Presented as a free alternative for many everyday Canva, Photoshop, and iLovePDF jobs. Powered by Evergrow.</p>
    </article>
    <article class="case">
      <h3>withicons</h3>
      <p>Free icon library by Evergrow at <a href="${PERSON.withicons}" target="_blank" rel="noopener">withicons.com</a>. 1,200 icons in 34 styles, more than 40,000 icons, each with an animation. No sign-up.</p>
    </article>
    <h2 id="contact">Contact</h2>
    <p>Bengaluru, India. Operating globally. Select engagements in 2026.</p>
    <p><a href="${PERSON.book}" target="_blank" rel="noopener">Book a call</a> · <a href="${PERSON.linkedin}" target="_blank" rel="noopener">LinkedIn</a> · <a href="${PERSON.instagram}" target="_blank" rel="noopener">Instagram</a> · <a href="${PERSON.evergrow}" target="_blank" rel="noopener">Evergrow</a></p>
    <p style="margin-top:28px"><a href="ATTRIBUTION.md">Asset attribution</a></p>
  `;
}

function setLoadProgress(amount, label) {
  intro.progress = Math.max(intro.progress, Math.min(1, amount));
  clouds.progress(intro.progress);
  const text = document.getElementById("boot-label");
  if (text && label) text.textContent = label;
}

function placeLanding() {
  mode = "walk";
  stopFlight();
  player.x = LANDING.x;
  player.z = LANDING.z;
  player.y = 0;
  player.vx = 0;
  player.vz = 0;
  player.vy = 0;
  if (town) {
    const hit = resolveCircle(player.x, player.z, 0.4, town.walls);
    player.x = hit.x;
    player.z = hit.z;
  }
  if (playerMesh) {
    playerMesh.visible = true;
    playerMesh.position.set(player.x, 0, player.z);
  }
}

function finishIntro() {
  if (intro.phase === "done") return;
  intro.phase = "done";
  intro.landed = true;
  placeLanding();
  camSnap = true;
  updateCamera(0);
  document.getElementById("btn-skip").classList.add("hidden");
  document.getElementById("boot").classList.add("hidden");
  startGame();
  performance.mark("town-interactive");
}

function requestSkip() {
  if (!["drone", "drop", "handoff"].includes(intro.phase)) return;
  intro.skip = true;
  finishIntro();
}

function showPlain(anchor) {
  document.body.classList.remove("in-town");
  clearInputs();
  intro.skip = true;
  intro.phase = "done";
  renderPlain();
  document.getElementById("plain").classList.remove("hidden");
  document.getElementById("title").classList.add("hidden");
  document.getElementById("boot").classList.add("hidden");
  playing = false;
  if (anchor) document.getElementById(anchor)?.scrollIntoView();
}

function startGame() {
  document.body.classList.add("in-town");
  document.getElementById("title").classList.add("hidden");
  document.getElementById("boot").classList.add("hidden");
  document.getElementById("hud").classList.remove("hidden");
  document.getElementById("minimap-wrap").classList.remove("hidden");
  if (isTouch) document.getElementById("touch").classList.remove("hidden");
  playing = true;
  canvas.focus();
}

function dronePose(e) {
  camera.position.set(THREE.MathUtils.lerp(14, 3, e), THREE.MathUtils.lerp(40, 14, e), THREE.MathUtils.lerp(91, 34, e));
  camera.lookAt(0, THREE.MathUtils.lerp(6, 4.5, e), THREE.MathUtils.lerp(-14, -2, e));
}

function updateIntro(dt) {
  if (intro.phase === "loading" || intro.phase === "done") return;
  intro.t += dt;
  if (intro.phase === "drone") {
    const u = Math.min(1, intro.t / 3.4);
    const e = u * u * (3 - 2 * u);
    dronePose(e);
    if (u >= 1) {
      intro.phase = "drop";
      intro.t = 0;
      player.x = LANDING.x;
      player.z = LANDING.z;
      player.y = 16;
      player.vy = 0;
    }
    return;
  }
  if (intro.phase === "drop") {
    player.vy -= 22 * dt;
    player.y += player.vy * dt;
    if (playerMesh) {
      playerMesh.visible = true;
      playerMesh.position.set(player.x, Math.max(0, player.y), player.z);
      playerMesh.rotation.y = Math.PI;
    }
    camera.position.lerp(new THREE.Vector3(player.x + 4.2, Math.max(2.4, player.y + 2.6), player.z + 6.4), 1 - Math.pow(0.002, dt));
    camera.lookAt(player.x, player.y + 1.2, player.z);
    if (player.y <= 0) {
      player.y = 0;
      player.vy = 0;
      intro.phase = "handoff";
      intro.t = 0;
      intro.landed = true;
    }
    return;
  }
  if (intro.phase === "handoff") {
    const want = new THREE.Vector3(
      player.x + Math.sin(yaw) * 6.4,
      2.15 + pitch * 2.3,
      player.z + Math.cos(yaw) * 6.4
    );
    camera.position.lerp(want, 1 - Math.pow(0.0008, dt));
    camera.lookAt(player.x, 1.86, player.z);
    if (intro.t > 0.55 || camera.position.distanceTo(want) < 0.35) finishIntro();
  }
}

function drawMinimap() {
  if (!playing) return;
  const { taxi, route, taxiPhase } = mapTaxi.state();
  const heading = taxiPhase === "riding" && Number.isFinite(taxi?.yaw) ? taxi.yaw
    : mode === "car" ? car.yaw : mode === "plane" ? plane.yaw : yaw + Math.PI;
  minimap.update({ x: player.x, z: player.z, heading, route, taxi });
}

function teleportMap(clientX, clientY) {
  if (!playing || controlsLocked() || games.isOpen() || desk.isOpen() || plane.airborne && mode === "plane") return;
  const r = document.getElementById("minimap").getBoundingClientRect();
  const limit = town.bounds - 1;
  const x = THREE.MathUtils.clamp(player.x + ((clientX - r.left) / r.width - 0.5) * 128, -limit, limit);
  const z = THREE.MathUtils.clamp(player.z + ((clientY - r.top) / r.height - 0.5) * 128, -limit, limit);
  let best = { x, z }, bestD = 6;
  const plots = [GUILD_PLOT, BIRD_PLOT].map(plot => ({
    ...(plot.door || plot.entry), insideX: plot.x, insideZ: plot.z,
  }));
  for (const door of [...town.doors, ...plots]) {
    const d = Math.min(Math.hypot(door.x - x, door.z - z),
      Math.hypot((door.insideX ?? door.x) - x, (door.insideZ ?? door.z) - z));
    if (d < bestD) { bestD = d; best = door; }
  }
  teleportWalk(best.x, best.z);
  camSnap = true;
}

function bindUI() {
  document.getElementById("btn-play").addEventListener("click", startGame);
  document.getElementById("btn-plain").addEventListener("click", () => showPlain());
  document.getElementById("btn-leave").addEventListener("click", () => showPlain());
  document.getElementById("plain-back").addEventListener("click", () => {
    document.getElementById("plain").classList.add("hidden");
    startGame();
  });
  document.querySelectorAll("[data-plain]").forEach((btn) => {
    btn.addEventListener("click", () => showPlain(btn.dataset.plain));
  });
  document.getElementById("dlg-close").addEventListener("click", () => document.getElementById("dialog").classList.add("hidden"));
  document.getElementById("btn-map").addEventListener("click", () => {
    if (wormhole?.isActive()) return;
    if (mapTaxi?.isOpen()) mapTaxi.closeMap();
    else mapTaxi?.openMap();
  });
  document.getElementById("prompt").addEventListener("click", interact);
  document.getElementById("btn-act").addEventListener("click", interact);
  document.getElementById("minimap").addEventListener("click", (e) => teleportMap(e.clientX, e.clientY));

  addEventListener("keydown", (e) => {
    if (e.code !== "Escape" && (!playing || controlsLocked() || games.isOpen() || desk.isOpen()
      || !document.getElementById("dialog").classList.contains("hidden")
      || e.target.matches?.("input,textarea,select,[contenteditable=true]"))) return;
    keys.add(e.code);
    if ((e.code === "KeyE" || e.code === "Enter") && !e.repeat && !controlsLocked()) interact();
    if (e.code === "Space" && mode === "walk" && !e.repeat && intro.phase === "done" && !controlsLocked()) jumpQueued = true;
    if (e.code === "KeyF" && mode === "walk" && !e.repeat && !controlsLocked()) toggleFlight();
    if (e.code === "KeyV" && !e.repeat && intro.phase === "done" && !controlsLocked()) toggleView();
    if (e.code === "KeyM" && !e.repeat && intro.phase === "done") {
      e.preventDefault();
      if (mapTaxi?.isOpen()) mapTaxi.closeMap();
      else if (!guild?.isOpen() && !combat?.isOpen() && !birds?.isOpen()) mapTaxi?.openMap();
    }
    if (e.code === "Escape") {
      document.getElementById("dialog").classList.add("hidden");
      games.close();
      if (desk.isOpen()) desk.close();
      if (combat?.isOpen()) combat.close();
      else if (birds?.isOpen()) birds.close();
      else if (guild?.isOpen()) guild.close();
      else if (mapTaxi?.isOpen()) mapTaxi.closeMap();
      else if (keepBooks?.isOpen()) keepBooks.close();
    }
  });
  addEventListener("blur", clearInputs);
  addEventListener("keyup", (e) => keys.delete(e.code));

  let dragging = false;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging || isTouch || controlsLocked()) return;
    look.dx += e.movementX * 0.005;
    look.dy += e.movementY * 0.003;
  });

  const stick = document.getElementById("stick");
  const knob = document.getElementById("knob");
  let stickId = null;
  const setStick = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const max = 36;
    const m = Math.hypot(dx, dy) || 1;
    if (m > max) {
      dx = (dx / m) * max;
      dy = (dy / m) * max;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    move.x = dx / max;
    move.z = dy / max;
  };
  stick.addEventListener("pointerdown", (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    setStick(e);
  });
  stick.addEventListener("pointermove", (e) => { if (e.pointerId === stickId) setStick(e); });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    move.x = 0;
    move.z = 0;
    knob.style.transform = "translate(0,0)";
  };
  stick.addEventListener("pointerup", endStick);
  stick.addEventListener("pointercancel", endStick);
  stick.addEventListener("lostpointercapture", endStick);

  const lookPad = document.getElementById("look");
  let lookId = null;
  let last = null;
  let lookStart = null;
  lookPad.addEventListener("pointerdown", (e) => {
    lookId = e.pointerId;
    last = { x: e.clientX, y: e.clientY };
    lookStart = { x: e.clientX, y: e.clientY };
    lookPad.setPointerCapture(e.pointerId);
  });
  lookPad.addEventListener("pointermove", (e) => {
    if (e.pointerId !== lookId || !last || controlsLocked()) return;
    look.dx += (e.clientX - last.x) * 0.008;
    look.dy += (e.clientY - last.y) * 0.005;
    last = { x: e.clientX, y: e.clientY };
  });
  const endLook = (e) => {
    if (e.pointerId !== lookId) return;
    const tapped = lookStart && Math.hypot(e.clientX - lookStart.x, e.clientY - lookStart.y) <= 10;
    lookId = null;
    last = null;
    lookStart = null;
    if (!tapped || !keepBooks || keepBooks.isOpen() || !playing || controlsLocked()) return;
    const tap = { bubbles: true, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, button: 0 };
    canvas.dispatchEvent(new PointerEvent("pointerdown", tap));
    canvas.dispatchEvent(new PointerEvent("pointerup", tap));
  };
  lookPad.addEventListener("pointerup", endLook);
  lookPad.addEventListener("pointercancel", (e) => {
    if (e.pointerId !== lookId) return;
    lookId = null;
    last = null;
    lookStart = null;
  });

  function heldButton(id, change) {
    const button = document.getElementById(id);
    button.addEventListener("pointerdown", e => {
      button.setPointerCapture(e.pointerId);
      change(true);
    });
    button.addEventListener("lostpointercapture", () => change(false));
  }
  heldButton("btn-sprint", down => { sprintHeld = down; });
  heldButton("btn-jump", down => { jumpQueued ||= down; flyHeld = flying && down; });
  heldButton("btn-fly", down => {
    if (mode === "plane") climbHeld = down;
    else if (down) toggleFlight();
  });
  heldButton("btn-dive", down => { diveHeld = down; });
  const viewBtn = document.getElementById("btn-view");
  viewBtn?.addEventListener("pointerdown", () => toggleView());
  addEventListener("touchstart", () => {
    if (isTouch) return;
    isTouch = true;
    if (playing) document.getElementById("touch").classList.remove("hidden");
  }, { passive: true });
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < 720 ? 58 : 50;
  camera.far = 1800;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  frameMs = frameMs * 0.85 + dt * 1000 * 0.15;
  elapsed += dt;
  if (mixer) mixer.update(dt);
  sky.update(dt, elapsed, camera);
  if (town?.stream) {
    const focus = mode === "car" ? car : mode === "plane" ? plane : player;
    const vel = mode === "car"
      ? { x: Math.sin(car.yaw) * car.speed, z: Math.cos(car.yaw) * car.speed }
      : mode === "plane"
        ? { x: Math.sin(plane.yaw) * plane.speed, z: Math.cos(plane.yaw) * plane.speed }
        : { x: player.vx, z: player.vz };
    town.stream.update(focus, vel, elapsed);
    town.showInteriors?.(focus);
    town.followSun?.(focus);
    islands?.update(focus.x, focus.z, dt);
    followWorld(focus);
  }
  if (!town) {
    camera.position.set(18, 46, 142);
    camera.lookAt(0, 8, -10);
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
    return;
  }
  if (intro.phase !== "done" && document.getElementById("plain").classList.contains("hidden")) {
    updateNpcs(dt);
    updateIntro(dt);
    town?.hills?.update(camera);
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
    return;
  }
  updateNpcs(dt);
  separateSpeech();
  updateLabels();
  const blocked = games.isOpen() || desk.isOpen() || !document.getElementById("dialog").classList.contains("hidden");
  if (town && playing && !blocked) {
    if (!controlsLocked()) {
      if (mode === "car") updateCar(dt);
      else if (mode === "plane") updatePlane(dt);
      else updateWalk(dt);
    }
    const snap = gameSnapshot();
    mapTaxi?.update(dt, snap);
    keepBooks?.update(dt, snap);
    updateCamera(dt);
    town.hills?.update(camera);
    if (!controlsLocked()) setPrompt();
    else document.getElementById("prompt").classList.add("hidden");
    guild?.update(dt, snap);
    if (combat?.isOpen()) combat.update(dt, snap);
    if (birds?.isOpen()) birds.update(dt, snap);
  } else if (document.getElementById("plain").classList.contains("hidden")) {
    camera.position.lerp(new THREE.Vector3(34, 20, 46), 1 - Math.exp(-2.45 * dt));
    camera.lookAt(-2, 5, -24);
    town?.hills?.update(camera);
  }
  if (car.mesh) {
    const cull = mobilePerf ? 58 : 78;
    const camDist = camera.position.distanceTo(car.mesh.position);
    const playerDist = Math.hypot(player.x - car.x, player.z - car.z);
    car.mesh.visible = mode === "car" || camDist < cull || playerDist < cull;
    setAlpineCabinView(car.mesh, viewFirst && mode === "car");
    updateAlpineCabin(car.mesh, { speed: car.speed, steer: car.steer });
    if (car.mesh.userData.contact) {
      car.mesh.userData.contact.visible = car.mesh.visible && !(viewFirst && mode === "car");
    }
  }
  if (plane.mesh) setPlaneCabinView(plane.mesh, viewFirst && mode === "plane");
  if (car.mesh && mode !== "car") {
    poseCar();
    if (car.mesh.visible) updateAlpineCar(car.mesh, { dt, speed: 0, steer: car.steer, driving: false, braking: false });
  }
  if (plane.mesh && mode !== "plane") {
    plane.mesh.position.set(plane.x, plane.y, plane.z);
    plane.mesh.rotation.y = plane.yaw;
  }
  if (plane.mesh?.userData.prop) plane.mesh.userData.prop.rotation.z += dt * (8 + plane.speed);
  drawMinimap();
  const diveBtn = document.getElementById("btn-dive");
  if (diveBtn) {
    diveBtn.classList.toggle("hidden", mode !== "plane" && !flying);
    diveBtn.textContent = mode === "plane" ? "Down" : "Dive";
  }
  const touchPad = document.getElementById("touch");
  if (touchPad && isTouch) {
    const hideTouch = controlsLocked() || !!mapTaxi?.isOpen() || !!guild?.isOpen() || !!combat?.isOpen() || !!birds?.isOpen() || !!keepBooks?.isOpen();
    touchPad.classList.toggle("hidden", hideTouch);
    document.getElementById("btn-act").classList.toggle("hidden", mode === "plane" && plane.airborne);
    document.getElementById("btn-sprint").classList.toggle("hidden", mode !== "walk");
  }
  const jumpBtn = document.getElementById("btn-jump");
  const flyBtn = document.getElementById("btn-fly");
  if (jumpBtn) jumpBtn.classList.toggle("hidden", mode !== "walk");
  if (flyBtn) {
    flyBtn.classList.toggle("hidden", mode !== "walk" && mode !== "plane");
    flyBtn.textContent = mode === "plane" ? "Climb" : flying ? "Land" : "Fly";
  }
  const hint = document.getElementById("hint");
  if (hint) {
    hint.textContent = mode === "plane"
      ? "W throttle · S brake · A D turn · F climb · G descend · V view · E exit on ground"
      : flying
        ? "WASD fly · Space rise · G descend · F land · V view"
        : mode === "car"
          ? "W accelerate · S brake or reverse · A D steer · E exit · V view · M map"
          : "WASD walk · drag to look · E enter or read · Space jump · F personal flight · V first or third person · Shift sprint · M map";
  }
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

function bindIntro() {
  document.getElementById("btn-skip").addEventListener("click", requestSkip);
  addEventListener("keydown", (e) => {
    if (e.code === "Escape" || e.code === "Space") {
      if (intro.phase !== "done" && document.getElementById("plain").classList.contains("hidden")) requestSkip();
    }
  });
}

async function boot() {
  dronePose(0);
  bindIntro();
  const plainOnly = new URLSearchParams(location.search).has("plain");
  try {
    setLoadProgress(0.02, "Loading the town");
    town = await buildTown(scene, textureLoader, loader, mobilePerf, (amount) => {
      setLoadProgress(0.04 + amount * 0.7, "Loading streets");
    });
    ocean = makeOcean();
    scene.add(ocean);
    followWorld({ x: 0, z: 9 });
    islands = createProceduralIslands({
      scene,
      mobile: mobilePerf,
      gltfLoader: loader,
      textureLoader,
      onHouseReady: attachGeneratedHouse,
      onHouseDisposed(house) {
        house.furnished?.group?.parent?.remove(house.furnished.group);
        stripGeneratedHouse(house.id);
      },
    });
    await islands.ready();
    setLoadProgress(0.78, "Raising the town");
    car.x = town.carSpawn.x;
    car.z = town.carSpawn.z;
    car.yaw = town.carSpawn.yaw;
    plane.x = town.planeSpawn.x;
    plane.z = town.planeSpawn.z;
    plane.yaw = town.planeSpawn.yaw;
    bindUI();
    addEventListener("resize", resize);
    setLoadProgress(0.82, "Calling residents");
    const [taxiModel] = await Promise.all([
      loader.loadAsync("assets/models/vehicles/taxi.glb"), loadCharacter(), loadVehicles(),
    ]);
    mountModules(taxiModel);
    setLoadProgress(0.93, "Waking the streets");
    posterRecord = await loadPoster();
    if (posterRecord) await hangPoster(posterRecord);
    refreshJournal();
    // Do not render partially loaded meshes at world origin. Prepare every
    // actor, the streamed centre, lighting and the actual opening camera first.
    playerMesh.visible = false;
    player.x = LANDING.x;
    player.z = LANDING.z;
    town.stream.ensureAround(player.x, player.z);
    town.followSun(player);
    town.hills.update(camera);
    updateNpcs(0);
    updateLabels();
    sky.update(0, 0, camera);
    guild.update(0, gameSnapshot());
    setLoadProgress(0.96, "Preparing the first view");
    performance.mark("town-scene-ready");
    await renderer.compileAsync(scene, camera);
    performance.mark("town-shaders-ready");
    renderer.render(scene, camera);
    if (!renderer.info.render.triangles || renderer.getContext().isContextLost()) throw new Error("Initial render unavailable");
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    performance.mark("town-first-frame");
    setLoadProgress(1, "Ready");
    if (!plainOnly) await clouds.reveal();
    clouds.destroy();
    performance.mark("town-clouds-open");
  } catch (err) {
    console.error(err);
    clouds.error("Could not open the town. Reload to try again, or return to the portfolio.");
    const link = document.createElement("a");
    link.href = "portfolio/";
    link.textContent = "Back to portfolio";
    document.getElementById("boot").after(link);
    link.className = "boot-fallback";
    return;
  }
  window.Atelier = {
    getState() {
      return {
        playing, mode,
        impactTime: player.impactTime || 0, impactTilt: player.impactTilt || 0,
        x: player.x, z: player.z, y: mode === "plane" ? plane.y : player.y,
        floor: mode === "walk" ? floorAt() : 0,
        indoor: mode === "walk" ? indoorAt(player.x, player.z)?.id || null : null,
        cam: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        lookYaw: yaw,
        lookPitch,
        pitch,
        wormhole: !!wormhole?.isActive(),
        away: playerIsOffMainIsland(),
        islands: islands?.getDebugSummary() || null,
        nearestIsland: islands?.getNearestIsland(player.x, player.z) || null,
        ocean: ocean ? { x: ocean.position.x, y: ocean.position.y, z: ocean.position.z } : null,
        yaw: mode === "car" ? car.yaw : player.yaw,
        speed: mode === "car" ? car.speed : mode === "plane" ? plane.speed : Math.hypot(player.vx, player.vz),
        airborne: plane.airborne,
        flying,
        flyPhase,
        rotor: !!rotor?.visible,
        rotorSpin,
        viewFirst,
        sprinting: sprintHeld || keys.has("ShiftLeft") || keys.has("ShiftRight"),
        sculpted: !!town.statue?.sculpted,
        faceVerts: town.statue?.faceVerts || 0,
        statueDraws: town.statue?.draws || 0,
        statueVertexColors: !!town.statue?.vertexColors,
        statueVisible: town.statue?.bust ? town.statue.bust.visible : false,
        statueHeight: town.statue?.height || 0,
        statueScale: town.statue?.scale || 0,
        statueBounds: (() => {
          if (!town.statue?.group) return null;
          const box = new THREE.Box3().setFromObject(town.statue.group);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          return {
            min: { x: box.min.x, y: box.min.y, z: box.min.z },
            max: { x: box.max.x, y: box.max.y, z: box.max.z },
            size: { x: size.x, y: size.y, z: size.z },
            center: { x: center.x, y: center.y, z: center.z },
            scale: town.statue.group.scale.x,
          };
        })(),
        car: {
          x: car.x, z: car.z, speed: car.speed, y: car.y, yaw: car.yaw,
          pitch: car.pitch, roll: car.roll,
          alpine: !!car.mesh?.userData?.alpine,
          hero: !!car.mesh?.userData?.hero,
          wheelSpin: car.mesh?.userData?.wheelSpin || 0,
          size: car.mesh?.userData?.size || null,
          visible: !!car.mesh?.visible,
          cabin: !!car.mesh?.userData?.cabinView,
          halfWidth: HALF_WIDTH, halfLength: HALF_LENGTH,
          steer: car.steer,
        },
        npcCars: npcCars.map((c) => ({
          id: c.driver?.id, name: c.driver?.name, x: c.x, z: c.z, yaw: c.yaw, speed: c.speed,
          onRoad: onRoad(c.x, c.z, town.roads, 0.6), yields: c.yields, reroutes: c.reroutes, line: c.line,
        })),
        plane: { x: plane.x, z: plane.z, y: plane.y, speed: plane.speed, pitch: plane.pitch, roll: plane.roll, yaw: plane.yaw, airborne: plane.airborne },
        phase: townPhase,
        thinkMs: thinkCount ? thinkMs / thinkCount : 0,
        perf: {
          draws: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          frameMs: +frameMs.toFixed(2),
        },
        stream: town.stream?.stats?.() || null,
        ground: floorAt(),
        npcs: npcs.map((n) => ({
          id: n.person?.id, name: n.person?.name, role: n.person?.role, kind: n.person?.kind,
          impactTime: n.impactTime || 0, impactTilt: n.impactTilt || 0,
          x: n.x, z: n.z, dest: n.dest, goal: n.goal, act: n.act, reroutes: n.reroutes,
          speaking: n.speech.visible, line: n.line,
          memory: residentMemory[n.person?.id] || null,
        })),
        gathering: elapsed < gatherUntil,
        dialog: document.getElementById("dialog").classList.contains("hidden") ? null : document.getElementById("dlg-title").textContent,
        plain: !document.getElementById("plain").classList.contains("hidden"),
        prompt: document.getElementById("prompt").classList.contains("hidden") ? null : document.getElementById("prompt").textContent,
        game: games.state(),
        intro: { phase: intro.phase, progress: intro.progress, skip: intro.skip, landed: intro.landed },
        desk: desk.state(),
        passport: passport.stamps,
        guildAwards: loadGuildAwards(),
        taxi: mapTaxi?.state() || null,
        guild: guild?.state() || null,
        combat: combat?.state() || null,
        birds: birds?.state() || null,
        keepBooks: keepBooks ? {
          open: keepBooks.isOpen(),
          nearest: keepBooks.nearest(),
          volumes: keepBooks.volumes().length,
        } : null,
        controlLock,
        poster: posterRecord ? { name: posterRecord.name, width: posterRecord.width, height: posterRecord.height } : null,
        billboards: {
          justedit: !!town?.billboards?.justedit?.userData.playerPoster,
          withicons: !!town?.billboards?.withicons?.userData.playerPoster,
          evergrow: !!town?.billboards?.evergrow?.userData.officialLogo,
        },
      };
    },
    start: startGame,
    interact,
    gather: beginGather,
    showPlain,
    setMove(x, z) { move.x = x; move.z = z; },
    setClimb(v) { climbHeld = !!v; },
    teleport(x, z) {
      mode = "walk";
      stopFlight();
      const clear = resolveCircle(x, z, 0.4, town.walls);
      player.x = clear.x;
      player.z = clear.z;
      player.y = floorAt(x, z, 0);
      player.vx = 0;
      player.vz = 0;
      player.vy = 0;
      town.stream?.ensureAround(player.x, player.z);
      islands?.update(player.x, player.z, 0.016);
    },
    warp(x, z, y) {
      player.x = x;
      player.z = z;
      player.y = y == null ? (flying ? floorAt(x, z) + 4.2 : floorAt(x, z, player.y)) : y;
      player.vx = 0;
      player.vz = 0;
      if (mode === "plane") {
        plane.x = x;
        plane.z = z;
        plane.y = player.y;
      }
      town.stream?.ensureAround(player.x, player.z);
      islands?.update(player.x, player.z, 0.016);
      camSnap = true;
    },
    setCar(x, z, nextYaw) {
      stopFlight();
      mode = "car";
      const clear = resolveCar(x, z, nextYaw, sampleTerrain(x, z), town.walls);
      car.x = clear.x;
      car.z = clear.z;
      car.yaw = nextYaw;
      car.speed = 0;
      car.steer = 0;
      poseCar();
      yaw = car.yaw + Math.PI;
      player.x = car.x;
      player.z = car.z;
      player.y = car.y;
      town.stream?.ensureAround(car.x, car.z);
    },
    setFlying(v) {
      if (v) startFlight();
      else requestLand();
    },
    setView(first) {
      if (!!first !== viewFirst) toggleView();
    },
    look(dx, dy) {
      look.dx += dx;
      look.dy += dy;
    },
    triggerWormhole() {
      return wormhole?.trigger();
    },
    islandHouses() {
      return (islands?.getHouses() || []).map((house) => ({
        id: house.id,
        name: house.name,
        islandName: house.islandName,
        x: house.origin.x,
        y: house.origin.y,
        z: house.origin.z,
        yaw: house.yaw || 0,
        door: house.door,
        furnished: !!house.furnished?.group,
        pieces: house.furnished?.boxes?.length || 0,
        names: (house.furnished?.boxes || []).map((box) => box.name),
      }));
    },
    roomPieces(id) {
      return town?.interiorPieces?.[id] || [];
    },
    setPlane(x, z, nextYaw) {
      stopFlight();
      mode = "plane";
      plane.x = x;
      plane.z = z;
      plane.yaw = nextYaw;
      plane.speed = 0;
      plane.pitch = 0;
      plane.roll = 0;
      plane.y = floorAt(x, z, 0);
      plane.vy = 0;
      plane.airborne = false;
      plane.strikeCool = 0;
      player.x = x;
      player.z = z;
      town.stream?.ensureAround(x, z);
    },
    flyPlane(x, z, y, nextYaw) {
      stopFlight();
      mode = "plane";
      plane.x = x;
      plane.z = z;
      plane.yaw = nextYaw;
      plane.speed = 18;
      plane.pitch = 0.04;
      plane.roll = 0;
      plane.y = y;
      plane.vy = 0;
      plane.airborne = true;
      plane.strikeCool = 0.4;
      player.x = x;
      player.z = z;
      player.y = y;
      yaw = nextYaw + Math.PI;
      town.stream?.ensureAround(x, z);
      islands?.update(x, z, 0.016);
      camSnap = true;
    },
    face(nextYaw) {
      yaw = nextYaw;
      player.yaw = nextYaw;
      if (mode === "plane") plane.yaw = nextYaw;
      if (mode === "car") car.yaw = nextYaw;
    },
    enter(kind) {
      if (nearestInteract()?.kind === kind) interact();
    },
    keepBookScreen() {
      const volumes = keepBooks?.volumes() || [];
      const featured = volumes.filter((vol) => vol.featured);
      camera.updateMatrixWorld();
      let best = null;
      for (const vol of featured) {
        const projected = new THREE.Vector3(vol.x, vol.y, vol.z).project(camera);
        if (projected.z < -1 || projected.z > 1) continue;
        const x = (projected.x * 0.5 + 0.5) * innerWidth;
        const y = (-projected.y * 0.5 + 0.5) * innerHeight;
        if (x < 8 || y < 8 || x > innerWidth - 8 || y > innerHeight - 8) continue;
        const score = Math.hypot(x - innerWidth / 2, y - innerHeight / 2);
        if (!best || score < best.score) best = { title: vol.title, x, y, score, floor: vol.floor };
      }
      return best;
    },
    openChess() { startMatch("chess", "tomas"); },
    openCards() { startMatch("cards", "lea"); },
    openDraughts() { startMatch("draughts", "mira"); },
    openFour() { startMatch("four", "nia"); },
    openNight() { openDesk("night"); },
    openPoster() { openDesk("poster"); },
    openPassport() { openDesk("passport"); },
    talk(id) {
      const npc = npcs.find((item) => item.person?.id === id);
      if (npc) openTalk(npc);
    },
    memory() { return residentMemory; },
  };

  clock.start();
  requestAnimationFrame(tick);
  if (!document.getElementById("plain").classList.contains("hidden")) return;
  if (plainOnly || intro.skip) {
    if (plainOnly) showPlain();
    else finishIntro();
    return;
  }
  if (!town) {
    showPlain();
    return;
  }
  if (reduceMotion) {
    finishIntro();
    return;
  }
  intro.phase = "drone";
  intro.t = 0;
  document.getElementById("btn-skip").classList.remove("hidden");
}

boot().catch((err) => {
  console.error(err);
  document.getElementById("boot").textContent = "The town could not start. Opening the plain portfolio.";
  showPlain();
});
