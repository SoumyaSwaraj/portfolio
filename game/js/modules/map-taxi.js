import * as THREE from "../../vendor/three/three.module.js";

import { UNIT, BUILDINGS, ROADS, HILL_ROADS, GUILD_PLOT, BIRD_PLOT, streetGraph, nearestStreet } from "../streets.js";
const TAXI_SPEED = 16;
const HIDE_DIST = 70;
const PICKUP_WAIT = 0.55;

export const TAXI_STANDS = [
  { id: "square", name: "Square stand", x: 9.5, z: 6.2, yaw: Math.PI, kind: "stand" },
  { id: "castle", name: "Castle stand", x: 6.5, z: -52, yaw: 0, kind: "stand" },
  { id: "air", name: "Air stand", x: 58, z: 62, yaw: -Math.PI / 2, kind: "stand" },
  { id: "inn", name: "Inn stand", x: 28, z: 38, yaw: Math.PI, kind: "stand" },
];

const STREET_LABELS = [
  { name: "Swaraj Avenue", x: 0, z: 22, rot: Math.PI / 2 },
  { name: "Market Street", x: 0, z: 0, rot: 0 },
  { name: "Lantern Street", x: 0, z: 34, rot: 0 },
  { name: "Hall West", x: -16.4, z: -36, rot: Math.PI / 2 },
  { name: "Hall East", x: 16.4, z: -36, rot: Math.PI / 2 },
  { name: "Keep Gate", x: 0, z: -54.5, rot: 0 },
  { name: "Hangar Road", x: 54, z: 24, rot: Math.PI / 2 },
  { name: "Statue Square", x: 0, z: 4, rot: 0 },
  { name: "Guild Lane", x: -70.5, z: 0, rot: 0 },
  { name: "Bird Lane", x: 73.5, z: 0, rot: 0 },
];

const KIND_FILL = {
  hall: "#e7d3b0", archive: "#d9c4b0", studio: "#f0c9b4", shop: "#f0d0c4",
  inn: "#e8c9a0", bakery: "#f3d7b0", home: "#efe4d2", keep: "#cfc3b0", hangar: "#d5cfc4",
  guild: "#d7c2a4", bird: "#cfe0b4", stand: "#f0d15a", landmark: "#e8dcc4",
};

function assetUrl(name) {
  return new URL(`../../assets/modules/map-taxi/${name}`, import.meta.url).href;
}

function cssUrl() {
  return new URL("../../css/modules/map-taxi.css", import.meta.url).href;
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function dist(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}

function roadHit(road, x, z, pad = 0) {
  return Math.abs(x - road.x) <= road.w / 2 + pad && Math.abs(z - road.z) <= road.d / 2 + pad;
}

function doorOf(spec) {
  return { x: spec.x, z: spec.z + (spec.rows * UNIT) / 2 + 1.7 };
}

function footprint(spec) {
  return { x: spec.x, z: spec.z, w: spec.cols * UNIT, d: spec.rows * UNIT };
}

function makeHost(host) {
  const h = host && typeof host === "object" ? host : {};
  const roads = Array.isArray(h.roads) && h.roads.length ? h.roads : ROADS;
  return {
    scene: h.scene || null,
    taxiModel: h.taxiModel,
    followTaxi: h.followTaxi || h.teleportWalk,
    trafficSpeed: h.trafficSpeed,
    trafficSweep: h.trafficSweep,
    canOpen: h.canOpen,
    camera: h.camera || null,
    getSnapshot: typeof h.getSnapshot === "function" ? h.getSnapshot : () => ({
      playing: true, mode: "walk", x: 0, y: 0, z: 9, yaw: Math.PI,
      indoor: false, flying: false, viewFirst: false, touch: !!h.isTouch, inputBlocked: false,
    }),
    sampleTerrain: typeof h.sampleTerrain === "function" ? h.sampleTerrain : () => 0,
    groundHeight: typeof h.groundHeight === "function" ? h.groundHeight : (x, z) => (typeof h.sampleTerrain === "function" ? h.sampleTerrain(x, z) : 0),
    onRoad: typeof h.onRoad === "function" ? h.onRoad : (x, z, pad = 0.35) => roads.some((road) => roadHit(road, x, z, pad)),
    resolveCircle: typeof h.resolveCircle === "function" ? h.resolveCircle : (x, z) => ({ x, z }),
    roads,
    doors: Array.isArray(h.doors) ? h.doors : BUILDINGS.map((b) => ({ id: b.id, name: b.name, ...doorOf(b) })),
    nodes: Array.isArray(h.nodes) ? h.nodes : [],
    edges: Array.isArray(h.edges) ? h.edges : [],
    bounds: Number.isFinite(h.bounds) ? h.bounds : 112,
    setControlLock: typeof h.setControlLock === "function" ? h.setControlLock : () => {},
    teleportWalk: typeof h.teleportWalk === "function" ? h.teleportWalk : () => {},
    setPrompt: typeof h.setPrompt === "function" ? h.setPrompt : () => {},
    isTouch: !!h.isTouch,
  };
}

function nearestNode(graph, x, z) {
  let best = graph.nodes[0];
  let bestD = Infinity;
  for (const n of graph.nodes) {
    const d = dist(n.x, n.z, x, z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

function routeOnGraph(graph, from, to) {
  const start = nearestNode(graph, from.x, from.z);
  const goal = nearestNode(graph, to.x, to.z);
  const adj = new Map(graph.nodes.map((n) => [n.id, []]));
  graph.edges.forEach(([a, b]) => {
    adj.get(a)?.push(b);
    adj.get(b)?.push(a);
  });
  // Road sections are split at kerbs; counting hops biases taxis towards
  // long detours on empty streets.
  const prev = new Map([[start.id, null]]);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const costs = new Map([[start.id, 0]]);
  const q = new Set([start.id]);
  while (q.size) {
    const cur = [...q].reduce((a, b) => costs.get(a) < costs.get(b) ? a : b);
    q.delete(cur);
    if (cur === goal.id) break;
    for (const next of adj.get(cur) || []) {
      const a = nodes.get(cur), b = nodes.get(next);
      const cost = costs.get(cur) + dist(a.x, a.z, b.x, b.z);
      if (cost >= (costs.get(next) ?? Infinity)) continue;
      costs.set(next, cost);
      prev.set(next, cur);
      q.add(next);
    }
  }
  const ids = [];
  if (prev.has(goal.id)) {
    for (let cur = goal.id; cur; cur = prev.get(cur)) ids.push(cur);
    ids.reverse();
  }
  const pts = [{ x: from.x, z: from.z }];
  ids.forEach((id) => {
    const n = graph.nodes.find((node) => node.id === id);
    if (n) pts.push({ x: n.x, z: n.z });
  });
  pts.push({ x: to.x, z: to.z });
  return simplify(pts);
}

function simplify(pts) {
  const out = [];
  pts.forEach((p) => {
    const last = out[out.length - 1];
    if (!last || dist(last.x, last.z, p.x, p.z) > 0.35) out.push({ x: p.x, z: p.z });
  });
  return out.length ? out : pts;
}

function pathLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z);
  return len;
}

function pointOnPath(pts, travel) {
  if (!pts.length) return { x: 0, z: 0, yaw: 0, done: true };
  if (pts.length === 1) return { x: pts[0].x, z: pts[0].z, yaw: 0, done: true };
  let left = travel;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = dist(a.x, a.z, b.x, b.z) || 0.0001;
    if (left <= len) {
      const t = left / len;
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        yaw: Math.atan2(b.x - a.x, b.z - a.z),
        done: false,
      };
    }
    left -= len;
  }
  const a = pts[pts.length - 2];
  const b = pts[pts.length - 1];
  return { x: b.x, z: b.z, yaw: Math.atan2(b.x - a.x, b.z - a.z), done: true };
}

function fareFor(length) {
  return Math.max(6, Math.round(6 + length * 0.28));
}

function placesFrom(host) {
  const places = [];
  const seen = new Set();
  const push = (place) => {
    if (!place?.id || seen.has(place.id)) return;
    seen.add(place.id);
    places.push(place);
  };
  (host.doors || []).forEach((door) => {
    const spec = BUILDINGS.find((b) => b.id === door.id);
    push({
      id: door.id,
      name: door.name || spec?.name || door.id,
      x: door.x,
      z: door.z,
      kind: spec?.kind || "place",
      aliases: [door.id, door.name, spec?.kind].filter(Boolean),
    });
  });
  BUILDINGS.forEach((spec) => {
    const door = doorOf(spec);
    push({ id: spec.id, name: spec.name, x: door.x, z: door.z, kind: spec.kind, aliases: [spec.id, spec.name, spec.kind] });
  });
  TAXI_STANDS.forEach((stand) => push({
    id: `stand-${stand.id}`,
    standId: stand.id,
    name: stand.name,
    x: stand.x,
    z: stand.z,
    kind: "stand",
    aliases: [stand.id, stand.name, "taxi", "stand"],
  }));
  push({ id: GUILD_PLOT.id, name: GUILD_PLOT.name, ...GUILD_PLOT.door, kind: "guild", aliases: ["guild", "weapons", "combat", "yard"] });
  push({ id: BIRD_PLOT.id, name: BIRD_PLOT.name, ...BIRD_PLOT.entry, kind: "bird", aliases: ["bird", "lawn", "birds", "aviary"] });
  push({ id: "statue-square", name: "Statue Square", x: 0, z: 0, kind: "landmark", aliases: ["square", "statue", "bust"] });
  push({ id: "airfield", name: "Airfield", x: 64, z: 68, kind: "landmark", aliases: ["airfield", "runway", "plane"] });
  return places;
}

function searchPlaces(places, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return places.slice(0, 8);
  return places
    .map((place) => {
      const hay = [place.name, place.id, place.kind, ...(place.aliases || [])].join(" ").toLowerCase();
      let score = 0;
      if (place.name.toLowerCase() === q) score = 100;
      else if (place.name.toLowerCase().startsWith(q)) score = 80;
      else if (hay.includes(q)) score = 50;
      else if (q.split(/\s+/).every((part) => hay.includes(part))) score = 30;
      return { place, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name))
    .map((row) => row.place);
}

function makeTaxiMesh(model) {
  const lod = new THREE.LOD();
  lod.name = "smt-taxi";
  const wheels = [], steering = [], tail = [];
  model.scenes.forEach((scene, i) => {
    scene.traverse(node => {
      if (/^(lod_)?wheel_(FL|FR|RL|RR)$/.test(node.name)) wheels.push(node);
      if (/^(lod_)?steer_F[LR]$/.test(node.name)) steering.push(node);
      if (node.material?.name === "TailLights") tail.push(node.material);
      if (node.isMesh) node.castShadow = !i;
    });
    lod.addLevel(scene, i === 0 ? 0 : 31, 0.12);
  });
  lod.userData.animate = (distance, steer, braking) => {
    for (const wheel of wheels) wheel.rotation.x += distance / 0.284;
    for (const pivot of steering) pivot.rotation.y = steer;
    for (const mat of tail) mat.emissiveIntensity = braking ? 2.6 : 0.65;
  };
  return lod;
}

function ensureCss() {
  if (typeof document === "undefined") return;
  if (document.querySelector("link[data-smt-css]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = cssUrl();
  link.dataset.smtCss = "1";
  document.head.appendChild(link);
}

export function createMapTaxi(host) {
  const apiHost = makeHost(host);
  const places = placesFrom(apiHost);
  const graph = streetGraph(places);

  const taxi = {
    x: TAXI_STANDS[0].x,
    z: TAXI_STANDS[0].z,
    yaw: TAXI_STANDS[0].yaw,
    speed: 0,
    steer: 0,
    mesh: null,
  };

  let mapOpen = false;
  let taxiPhase = "idle";
  let standId = null;
  let destId = null;
  let fare = 0;
  let result = null;
  let locked = false;
  let path = [];
  let travel = 0;
  let waitLeft = 0;
  let pickup = null;
  let dropoff = null;
  let selected = null;
  let walkRoute = [];
  let taxiRoute = [];
  let snapshot = apiHost.getSnapshot() || {};
  let follow = true;
  let disposed = false;

  const view = { x: -6, z: 2, scale: 3.7, w: 800, h: 600 };
  const pointers = new Map();
  let drag = null;
  let pinch = null;

  const hasDom = typeof document !== "undefined";
  let root = null;
  let canvas = null;
  let ctx = null;
  let searchInput = null;
  let resultsEl = null;
  let sheetTitle = null;
  let sheetMeta = null;
  let rideTitle = null;
  let rideMeta = null;

  function lock(on) {
    locked = !!on;
    apiHost.setControlLock(locked);
  }

  function prompt(text) {
    apiHost.setPrompt(text || "");
  }

  function findPlace(id) {
    return places.find((p) => p.id === id) || null;
  }

  function findStand(id) {
    return TAXI_STANDS.find((s) => s.id === id) || TAXI_STANDS[0];
  }

  function nearestStand(x, z) {
    let best = TAXI_STANDS[0];
    let bestD = Infinity;
    TAXI_STANDS.forEach((stand) => {
      const d = dist(stand.x, stand.z, x, z);
      if (d < bestD) {
        bestD = d;
        best = stand;
      }
    });
    return best;
  }

  function destPoint(id) {
    const place = findPlace(id);
    if (place) return { x: place.x, z: place.z, place };
    const stand = TAXI_STANDS.find((s) => s.id === id);
    if (stand) return { x: stand.x, z: stand.z, place: { ...stand, id: stand.id } };
    const tagged = findPlace(`stand-${id}`);
    if (tagged) return { x: tagged.x, z: tagged.z, place: tagged };
    return null;
  }

  function setTaxiPose(x, z, yaw, speed) {
    taxi.x = x;
    taxi.z = z;
    taxi.yaw = yaw;
    taxi.speed = speed;
    poseMesh();
  }

  function poseMesh() {
    if (!taxi.mesh) return;
    const y = apiHost.groundHeight(taxi.x, taxi.z, 0);
    taxi.mesh.position.set(taxi.x, y, taxi.z);
    taxi.mesh.rotation.y = taxi.yaw;
    const cam = apiHost.camera;
    if (cam?.position) {
      taxi.mesh.visible = cam.position.distanceTo(taxi.mesh.position) <= HIDE_DIST;
    } else {
      taxi.mesh.visible = taxiPhase === "waiting" || taxiPhase === "riding";
    }
  }

  function ensureMesh() {
    if (!apiHost.scene || !apiHost.taxiModel || taxi.mesh) return;
    taxi.mesh = makeTaxiMesh(apiHost.taxiModel);
    apiHost.scene.add(taxi.mesh);
    poseMesh();
  }

  function publicState() {
    const active = taxiPhase === "waiting" || taxiPhase === "riding";
    return {
      mapOpen, taxiPhase, standId, destId, fare, result,
      route: active ? path : walkRoute,
      taxi: active ? { x: taxi.x, z: taxi.z, yaw: taxi.yaw, speed: taxi.speed } : null,
    };
  }

  function finish(nextPhase, nextResult) {
    taxiPhase = nextPhase;
    result = nextResult;
    taxi.speed = 0;
    path = walkRoute = taxiRoute = [];
    lock(false);
    prompt("");
    poseMesh();
    syncUi();
  }

  function cancelRide() {
    if (taxiPhase !== "waiting" && taxiPhase !== "riding") {
      if (mapOpen) lock(true);
      else lock(false);
      return;
    }
    const wasRiding = taxiPhase === "riding";
    taxiPhase = "cancelled";
    if (wasRiding) apiHost.teleportWalk(taxi.x + 1.8 * Math.cos(taxi.yaw), taxi.z - 1.8 * Math.sin(taxi.yaw));
    result = "cancelled";
    taxi.speed = 0;
    path = walkRoute = taxiRoute = [];
    lock(mapOpen);
    prompt("");
    poseMesh();
    syncUi();
  }

  function beginPath(points) {
    path = points;
    travel = 0;
    taxi.speed = 0;
  }

  function requestTaxi(nextStandId, nextDestId) {
    const stand = findStand(nextStandId);
    const dest = destPoint(nextDestId);
    if (!dest) return publicState();
    ensureMesh();
    standId = stand.id;
    destId = dest.place.id;
    pickup = { x: stand.x, z: stand.z };
    dropoff = nearestStreet(dest);
    const toPickup = routeOnGraph(graph, taxi, pickup);
    const toDest = routeOnGraph(graph, pickup, dropoff);
    // Leave room to get out when the entrance itself is on the road.
    if (dist(dest.x, dest.z, dropoff.x, dropoff.z) < 1.5 && pathLength(toDest) > 2.7) {
      const kerb = pointOnPath(toDest, pathLength(toDest) - 2.5);
      dropoff = { x: kerb.x, z: kerb.z };
      toDest[toDest.length - 1] = dropoff;
    }
    taxiRoute = toDest;
    fare = fareFor(pathLength(toDest));
    result = null;
    taxiPhase = "waiting";
    waitLeft = PICKUP_WAIT;
    lock(true);
    prompt(`Taxi waiting at ${stand.name}`);
    if (pathLength(toPickup) < 1.2) {
      setTaxiPose(pickup.x, pickup.z, stand.yaw, 0, pickup);
      beginPath([{ x: pickup.x, z: pickup.z }]);
    } else {
      beginPath(toPickup);
    }
    follow = true;
    syncUi();
    return publicState();
  }

  function startRide() {
    const dest = destPoint(destId);
    if (!dest) {
      cancelRide();
      return;
    }
    apiHost.teleportWalk(pickup.x, pickup.z);
    taxiPhase = "riding";
    beginPath(taxiRoute);
    prompt(`Riding to ${dest.place.name}`);
    syncUi();
  }

  function arrive() {
    const dest = destPoint(destId);
    finish("arrived", "arrived");
    if (dest) apiHost.teleportWalk(dest.x, dest.z);
  }

  function stepTaxi(dt) {
    if (taxiPhase !== "waiting" && taxiPhase !== "riding") {
      taxi.speed = 0;
      poseMesh();
      return;
    }
    const goal = taxiPhase === "waiting" ? pickup : dropoff;
    const length = pathLength(path);
    const remain = Math.max(0, length - travel);
    const before = { x: taxi.x, z: taxi.z, speed: taxi.speed };
    taxi.yaw = pointOnPath(path, travel + 0.001).yaw;
    taxi.y = apiHost.sampleTerrain(taxi.x, taxi.z);
    taxi.speed = Math.min(taxi.speed + 8.5 * dt, TAXI_SPEED, Math.sqrt(22 * remain));
    if (apiHost.trafficSpeed) taxi.speed = apiHost.trafficSpeed(taxi, dt);
    travel = Math.min(length, travel + taxi.speed * dt);
    const pose = pointOnPath(path, travel);
    const ahead = pointOnPath(path, travel + 2.04);
    const turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(ahead.yaw - pose.yaw), Math.cos(ahead.yaw - pose.yaw)), -0.48, 0.48);
    taxi.steer = THREE.MathUtils.damp(taxi.steer, turn, 12, dt);
    taxi.mesh?.userData.animate(taxi.speed * dt, taxi.steer, taxi.speed < before.speed);
    setTaxiPose(pose.x, pose.z, pose.yaw, taxi.speed, goal);
    apiHost.trafficSweep?.(before, taxi, dt);
    if (taxiPhase === "riding") apiHost.followTaxi?.(taxi.x, taxi.z);

    const pathDone = length - travel < 0.03;
    if (taxiPhase === "waiting" && pathDone) {
      setTaxiPose(goal.x, goal.z, taxi.yaw, 0, goal);
      waitLeft -= dt;
      const snap = snapshot || {};
      const playerNear = dist(snap.x || 0, snap.z || 0, goal.x, goal.z) < 6;
      if (waitLeft <= 0 || playerNear) startRide();
    } else if (taxiPhase === "riding" && pathDone) {
      setTaxiPose(goal.x, goal.z, taxi.yaw, 0, goal);
      arrive();
    }
  }

  function worldToScreen(x, z) {
    return {
      x: view.w / 2 + (x - view.x) * view.scale,
      y: view.h / 2 + (z - view.z) * view.scale,
    };
  }

  function screenToWorld(sx, sy) {
    return {
      x: view.x + (sx - view.w / 2) / view.scale,
      z: view.z + (sy - view.h / 2) / view.scale,
    };
  }

  function resizeCanvas() {
    if (!canvas) return;
    const dpr = Math.min(typeof devicePixelRatio === "number" ? devicePixelRatio : 1, 1.75);
    view.w = canvas.clientWidth || 800;
    view.h = canvas.clientHeight || 600;
    canvas.width = Math.max(1, Math.round(view.w * dpr));
    canvas.height = Math.max(1, Math.round(view.h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function drawRoad(road, fill, stroke) {
    const a = worldToScreen(road.x - road.w / 2, road.z - road.d / 2);
    const b = worldToScreen(road.x + road.w / 2, road.z + road.d / 2);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.fill();
    ctx.stroke();
  }

  function drawFoot(x, z, w, d, fill) {
    const a = worldToScreen(x - w / 2, z - d / 2);
    const b = worldToScreen(x + w / 2, z + d / 2);
    ctx.fillStyle = fill;
    ctx.strokeStyle = "rgba(26,23,20,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.fill();
    ctx.stroke();
  }

  function drawRoute(pts, color, width, dash) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const s = worldToScreen(p.x, p.z);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, view.w, view.h);
    ctx.fillStyle = "#8aa56a";
    ctx.fillRect(0, 0, view.w, view.h);

    [[0, 98, 24], [-96, 62, 22], [98, 36, 21], [-94, -58, 20], [96, -54, 20]].forEach(([x, z, r]) => {
      const c = worldToScreen(x, z);
      ctx.fillStyle = "rgba(122, 148, 86, 0.55)";
      ctx.beginPath();
      ctx.arc(c.x, c.y, r * view.scale, 0, Math.PI * 2);
      ctx.fill();
    });

    BUILDINGS.forEach((spec) => {
      const f = footprint(spec);
      drawFoot(f.x, f.z, f.w, f.d, KIND_FILL[spec.kind] || "#efe4d2");
    });
    [GUILD_PLOT, BIRD_PLOT].forEach(p => drawFoot(p.x, p.z, p.w, p.d, KIND_FILL[p.id]));
    drawFoot(0, -78, 36, 36, "rgba(196, 184, 164, 0.35)");

    apiHost.roads.forEach((road) => drawRoad(road, "#d9c7a4", "#b08958"));
    for (const { ax, az, bx, bz, half } of HILL_ROADS) {
      drawRoute([{ x: ax, z: az }, { x: bx, z: bz }], "#cbb89a", half * 1.72 * view.scale);
    }

    const taken = [];
    const overlaps = (x, y, w, h) => taken.some((box) => x < box.x + box.w && x + w > box.x && y < box.y + box.h && y + h > box.y);
    if (view.scale > 3.1) {
      ctx.fillStyle = "rgba(26,23,20,0.62)";
      ctx.font = "600 11px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      STREET_LABELS.forEach((label) => {
        const s = worldToScreen(label.x, label.z);
        const w = ctx.measureText(label.name).width + 8;
        const box = { x: s.x - w / 2, y: s.y - 8, w, h: 14 };
        if (overlaps(box.x, box.y, box.w, box.h)) return;
        taken.push(box);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(label.rot);
        ctx.fillText(label.name, 0, 0);
        ctx.restore();
      });
    }

    drawRoute(walkRoute, "rgba(47,111,219,0.9)", 4, [8, 7]);
    drawRoute(taxiRoute, "rgba(47,111,219,0.95)", 5, null);

    const showAll = view.scale > 3.4;
    const ranked = places.slice().sort((a, b) => {
      const rank = (p) => (p.id === selected?.id ? 0 : p.kind === "home" ? 3 : p.kind === "stand" ? 2 : 1);
      return rank(a) - rank(b);
    });
    ranked.forEach((place) => {
      if (!showAll && place.kind === "home") return;
      const s = worldToScreen(place.x, place.z);
      if (s.x < -20 || s.y < -20 || s.x > view.w + 20 || s.y > view.h + 20) return;
      ctx.fillStyle = place.kind === "stand" ? "#e2b423" : place.id === selected?.id ? "#b23a2f" : "#1a1714";
      ctx.beginPath();
      ctx.arc(s.x, s.y, place.id === selected?.id ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (showAll || place.id === selected?.id || place.kind !== "home") {
        ctx.font = "600 12px Palatino Linotype, Georgia, serif";
        const w = ctx.measureText(place.name).width;
        const box = { x: s.x + 8, y: s.y - 16, w, h: 14 };
        if (place.id !== selected?.id && overlaps(box.x, box.y, box.w, box.h)) return;
        taken.push(box);
        ctx.fillStyle = "#1a1714";
        ctx.textAlign = "left";
        ctx.fillText(place.name, s.x + 8, s.y - 6);
      }
    });

    const px = snapshot?.x ?? 0;
    const pz = snapshot?.z ?? 9;
    const player = worldToScreen(px, pz);
    ctx.fillStyle = "#2f6fdb";
    ctx.beginPath();
    ctx.arc(player.x, player.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();
    const yaw = snapshot?.yaw ?? Math.PI;
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(player.x + Math.sin(yaw) * 14, player.y + Math.cos(yaw) * 14);
    ctx.strokeStyle = "#2f6fdb";
    ctx.stroke();

    if (taxiPhase === "waiting" || taxiPhase === "riding" || taxi.mesh) {
      const t = worldToScreen(taxi.x, taxi.z);
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(taxi.yaw);
      ctx.fillStyle = "#e2b423";
      ctx.strokeStyle = "#1a1714";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.rect(-6, -10, 12, 20);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function selectPlace(place, pan = true) {
    selected = place;
    destId = place?.id || destId;
    if (place) {
      const from = { x: snapshot?.x ?? 0, z: snapshot?.z ?? 9 };
      walkRoute = routeOnGraph(graph, from, place);
      taxiRoute = routeOnGraph(graph, nearestStand(from.x, from.z), nearestStreet(place));
      if (pan) {
        view.x = place.x;
        view.z = place.z;
        follow = false;
      }
    }
    syncUi();
    draw();
  }

  function hitPlace(sx, sy) {
    let best = null;
    let bestD = 18;
    places.forEach((place) => {
      const s = worldToScreen(place.x, place.z);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d < bestD) {
        bestD = d;
        best = place;
      }
    });
    return best;
  }

  function renderResults(list) {
    if (!resultsEl) return;
    resultsEl.innerHTML = list.map((place) => (
      `<li><button type="button" class="smt-result" data-id="${place.id}"><strong>${place.name}</strong><span>${place.kind}</span></button></li>`
    )).join("");
  }

  function syncUi() {
    if (!root) return;
    root.classList.toggle("is-open", mapOpen);
    root.classList.toggle("is-touch", !!(apiHost.isTouch || snapshot?.touch));
    root.classList.toggle("has-place", !!selected && mapOpen);
    root.classList.toggle("is-ride", taxiPhase === "waiting" || taxiPhase === "riding");
    if (sheetTitle) sheetTitle.textContent = selected ? selected.name : "";
    if (sheetMeta && selected) {
      const from = { x: snapshot?.x ?? 0, z: snapshot?.z ?? 9 };
      const walk = pathLength(walkRoute.length ? walkRoute : routeOnGraph(graph, from, selected));
      const ride = pathLength(taxiRoute.length ? taxiRoute : routeOnGraph(graph, nearestStand(from.x, from.z), selected));
      sheetMeta.textContent = `${walk.toFixed(0)} m walk · taxi ${fareFor(ride)} · ${selected.kind}`;
    }
    if (rideTitle) {
      const dest = findPlace(destId);
      rideTitle.textContent = taxiPhase === "waiting" ? "Taxi on the way" : taxiPhase === "riding" ? "Taxi ride" : "Taxi";
      if (rideMeta) {
        const stand = findStand(standId);
        rideMeta.textContent = dest
          ? `${taxiPhase === "waiting" ? `Pickup at ${stand.name}` : `To ${dest.name}`} · fare ${fare}`
          : "";
      }
    }
  }

  function openMap() {
    if (disposed || apiHost.canOpen?.() === false || taxiPhase === "waiting" || taxiPhase === "riding") return;
    mapOpen = true;
    lock(true);
    follow = true;
    view.x = snapshot?.x ?? 0;
    view.z = snapshot?.z ?? 9;
    syncUi();
    resizeCanvas();
    if (searchInput && !apiHost.isTouch) searchInput.focus();
  }

  function closeMap() {
    if (disposed) return;
    const riding = taxiPhase === "waiting" || taxiPhase === "riding";
    mapOpen = false;
    searchInput?.blur();
    lock(riding);
    if (!riding) prompt("");
    syncUi();
  }

  function watchRide() {
    mapOpen = false;
    lock(true);
    syncUi();
  }

  function bindUi() {
    if (!hasDom) return;
    ensureCss();
    root = document.createElement("div");
    root.className = "smt-root";
    root.innerHTML = `
      <div class="smt-fabs">
        <button type="button" class="smt-fab" data-act="open" aria-label="Open town map"><img alt="" src="${assetUrl("map.svg")}"></button>
        <button type="button" class="smt-fab smt-fab-taxi" data-act="hail-near" aria-label="Hail taxi"><img alt="" src="${assetUrl("taxi.svg")}"></button>
      </div>
      <div class="smt-overlay">
        <canvas class="smt-canvas" aria-label="Swaraj Town map"></canvas>
        <div class="smt-top">
          <div class="smt-search-card">
            <div class="smt-search-row">
              <input class="smt-search" type="search" placeholder="Search Swaraj Town" autocomplete="off" />
              <button type="button" class="smt-icon-btn" data-act="close" aria-label="Close map"><img alt="" src="${assetUrl("close.svg")}"></button>
            </div>
            <ul class="smt-results"></ul>
          </div>
        </div>
        <div class="smt-tools">
          <button type="button" class="smt-icon-btn" data-act="zoom-in" aria-label="Zoom in">+</button>
          <button type="button" class="smt-icon-btn" data-act="zoom-out" aria-label="Zoom out">−</button>
          <button type="button" class="smt-icon-btn" data-act="locate" aria-label="Current location"><img alt="" src="${assetUrl("locate.svg")}"></button>
        </div>
        <div class="smt-compass" aria-hidden="true">N</div>
        <aside class="smt-sheet">
          <p class="smt-kicker">Place</p>
          <h2 class="smt-title"></h2>
          <p class="smt-meta"></p>
          <div class="smt-actions">
            <button type="button" class="smt-btn" data-act="route">Directions</button>
            <button type="button" class="smt-btn smt-btn-taxi" data-act="taxi">Taxi</button>
            <button type="button" class="smt-btn smt-btn-gold" data-act="teleport">Teleport</button>
          </div>
        </aside>
      </div>
      <div class="smt-ride">
        <p><strong></strong><span class="smt-ride-meta"></span></p>
        <button type="button" class="smt-btn smt-btn-danger" data-act="cancel">Cancel ride</button>
      </div>
    `;
    document.body.appendChild(root);
    canvas = root.querySelector(".smt-canvas");
    ctx = canvas.getContext("2d");
    searchInput = root.querySelector(".smt-search");
    resultsEl = root.querySelector(".smt-results");
    sheetTitle = root.querySelector(".smt-title");
    sheetMeta = root.querySelector(".smt-meta");
    rideTitle = root.querySelector(".smt-ride strong");
    rideMeta = root.querySelector(".smt-ride-meta");

    root.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-act], .smt-result");
      if (!btn) return;
      if (btn.classList.contains("smt-result")) {
        const place = findPlace(btn.dataset.id);
        if (place) {
          selectPlace(place);
          renderResults([]);
          searchInput.value = place.name;
        }
        return;
      }
      const act = btn.dataset.act;
      if (act === "open") openMap();
      if (act === "close") closeMap();
      if (act === "zoom-in") {
        view.scale = clamp(view.scale * 1.22, 1.6, 16);
        draw();
      }
      if (act === "zoom-out") {
        view.scale = clamp(view.scale / 1.22, 1.6, 16);
        draw();
      }
      if (act === "locate") {
        follow = true;
        view.x = snapshot?.x ?? 0;
        view.z = snapshot?.z ?? 9;
        draw();
      }
      if (act === "route" && selected) {
        walkRoute = routeOnGraph(graph, { x: snapshot?.x ?? 0, z: snapshot?.z ?? 9 }, selected);
        taxiRoute = [];
        draw();
      }
      if (act === "taxi" && selected) {
        const stand = nearestStand(snapshot?.x ?? 0, snapshot?.z ?? 9);
        requestTaxi(stand.id, selected.id);
        watchRide();
      }
      if (act === "hail-near") {
        openMap();
        if (!mapOpen) return;
        const stand = nearestStand(snapshot?.x ?? 0, snapshot?.z ?? 9);
        const dest = selected || findPlace("townhall") || places[0];
        selectPlace(dest, false);
        requestTaxi(stand.id, dest.id);
        watchRide();
      }
      if (act === "teleport" && selected) {
        walkRoute = taxiRoute = [];
        apiHost.teleportWalk(selected.x, selected.z);
        closeMap();
      }
      if (act === "cancel") cancelRide();
    });

    searchInput.addEventListener("input", () => renderResults(searchPlaces(places, searchInput.value)));
    searchInput.addEventListener("focus", () => renderResults(searchPlaces(places, searchInput.value)));

    const localPoint = (event) => {
      const r = canvas.getBoundingClientRect();
      return { x: event.clientX - r.left, y: event.clientY - r.top };
    };

    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, localPoint(event));
      if (pointers.size === 1) {
        drag = { ...localPoint(event), vx: view.x, vz: view.z, moved: false };
        canvas.classList.add("is-drag");
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale };
        drag = null;
      }
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, localPoint(event));
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        view.scale = clamp(pinch.scale * (d / pinch.dist), 1.6, 16);
        follow = false;
        draw();
        return;
      }
      if (!drag) return;
      const p = localPoint(event);
      const dx = p.x - drag.x;
      const dy = p.y - drag.y;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      view.x = drag.vx - dx / view.scale;
      view.z = drag.vz - dy / view.scale;
      follow = false;
      draw();
    });
    const endPointer = (event) => {
      const p = pointers.get(event.pointerId);
      pointers.delete(event.pointerId);
      canvas.classList.remove("is-drag");
      if (drag && !drag.moved && p) {
        const place = hitPlace(p.x, p.y);
        if (place) selectPlace(place, false);
      }
      drag = null;
      if (pointers.size < 2) pinch = null;
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const p = localPoint(event);
      const before = screenToWorld(p.x, p.y);
      view.scale = clamp(view.scale * (event.deltaY > 0 ? 0.9 : 1.1), 1.6, 16);
      const after = screenToWorld(p.x, p.y);
      view.x += before.x - after.x;
      view.z += before.z - after.z;
      follow = false;
      draw();
    }, { passive: false });

    if (typeof addEventListener === "function") {
      addEventListener("resize", resizeCanvas);
    }
    syncUi();
  }

  bindUi();
  ensureMesh();

  return {
    update(dt, nextSnapshot) {
      if (disposed) return;
      snapshot = nextSnapshot || apiHost.getSnapshot() || snapshot;
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0.016;
      stepTaxi(step);
      if (mapOpen && follow) {
        view.x = snapshot.x ?? view.x;
        view.z = snapshot.z ?? view.z;
      }
      if (mapOpen) draw();
      poseMesh();
    },
    openMap,
    closeMap,
    requestTaxi,
    isOpen() {
      return mapOpen;
    },
    state: publicState,
    dispose() {
      disposed = true;
      if (taxi.mesh && apiHost.scene) apiHost.scene.remove(taxi.mesh);
      if (root?.parentNode) root.parentNode.removeChild(root);
      lock(false);
      prompt("");
    },
  };
}
