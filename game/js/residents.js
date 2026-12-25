const STORE = "swaraj-residents-v1";

export const PHASES = ["morning", "market", "afternoon", "evening"];

export const WALKERS = [
  {
    id: "mira", name: "Mira", role: "Baker", kind: "vendor",
    model: "character-female-a.glb", height: 1.58,
    home: "bakery", work: "bakery", stall: "square", game: "draughts",
    pace: 1.55, shy: false, chatty: true,
    greet: "Fresh loaves, if you are hungry.",
    busy: "The oven will not wait.",
  },
  {
    id: "tomas", name: "Tomas", role: "Innkeeper", kind: "host",
    model: "character-male-a.glb", height: 1.7,
    home: "inn", work: "inn", stall: "inn", game: "chess",
    pace: 1.35, shy: false, chatty: true,
    greet: "The chess table is free.",
    busy: "Mind the board.",
  },
  {
    id: "lea", name: "Lea", role: "Card host", kind: "host",
    model: "character-female-c.glb", height: 1.64,
    home: "inn", work: "inn", stall: "south", game: "cards",
    pace: 1.42, shy: false, chatty: true,
    greet: "A short hand of cards?",
    busy: "Deal when you are ready.",
  },
  {
    id: "otto", name: "Otto", role: "Archivist", kind: "scholar",
    model: "character-male-b.glb", height: 1.74,
    home: "archive", work: "archive", stall: "hall", game: null,
    pace: 1.28, shy: true, chatty: false,
    greet: "The archive is open.",
    busy: "Quiet, please. I am reading.",
  },
  {
    id: "nia", name: "Nia", role: "Icon seller", kind: "vendor",
    model: "character-female-e.glb", height: 1.6,
    home: "shop", work: "shop", stall: "square", game: "four",
    pace: 1.5, shy: false, chatty: true,
    greet: "New icons came in today.",
    busy: "Mind the stall.",
  },
  {
    id: "soren", name: "Soren", role: "Studio clerk", kind: "clerk",
    model: "character-male-d.glb", height: 1.72,
    home: "studio", work: "studio", stall: "east", game: null,
    pace: 1.48, shy: false, chatty: true,
    greet: "JustEdit is open if you need a file fixed.",
    busy: "Back to the studio.",
  },
  {
    id: "bram", name: "Bram", role: "Caretaker", kind: "caretaker",
    model: "character-female-b.glb", height: 1.62,
    home: "hall", work: "square", stall: "square", game: null,
    pace: 1.38, shy: false, chatty: true,
    greet: "The square stays tidy if we all help.",
    busy: "Sweeping the square.",
  },
];

export const DRIVERS = [
  { id: "pia", name: "Pia", role: "Square driver", pace: 4.6, caution: 6.2, route: 0 },
  { id: "hugo", name: "Hugo", role: "Taxi driver", pace: 5.4, caution: 5.4, route: 1 },
  { id: "rafi", name: "Rafi", role: "Market driver", pace: 5.0, caution: 5.8, route: 2 },
];

const PLACE_NODE = {
  square: "square",
  bakery: "bakery",
  inn: "inn",
  archive: "archive",
  shop: "shop",
  studio: "studio",
  hall: "hall",
  south: "south",
  east: "east",
  gate: "gate",
  air: "air",
  atelier: "atelier",
};

export function phaseAt(elapsed) {
  return PHASES[Math.floor(elapsed / 36) % PHASES.length];
}

export function loadMemory() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "{}") || {};
  } catch {
    return {};
  }
}

export function saveMemory(memory) {
  try {
    localStorage.setItem(STORE, JSON.stringify(memory));
  } catch {
    /* private mode */
  }
}

export function blankRecord() {
  return { met: 0, lastLine: "", matches: [], wins: 0, losses: 0, draws: 0 };
}

export function recordFor(memory, id) {
  if (!memory[id]) memory[id] = blankRecord();
  return memory[id];
}

export function rememberMeet(memory, id, line) {
  const rec = recordFor(memory, id);
  rec.met += 1;
  rec.lastLine = line;
  saveMemory(memory);
  return rec;
}

export function rememberMatch(memory, id, game, result) {
  const rec = recordFor(memory, id);
  rec.matches.push({ game, result, at: Date.now() });
  if (rec.matches.length > 8) rec.matches.shift();
  if (result === "win") rec.wins += 1;
  else if (result === "loss") rec.losses += 1;
  else rec.draws += 1;
  rec.lastLine = resultLine({ name: id }, game, result, rec);
  saveMemory(memory);
  return rec;
}

export function resultLine(person, game, result, rec) {
  const name = person.name || "Friend";
  if (result === "win") return `${name}: You took that ${game}. I want a rematch.`;
  if (result === "loss") return `${name}: That ${game} is mine. Sit again if you like.`;
  return `${name}: A draw at ${game}. One more?`;
}

export function dialogueFor(person, memory, phase) {
  const rec = recordFor(memory, person.id);
  const last = rec.matches[rec.matches.length - 1];
  if (last) {
    if (last.result === "win") return `${person.name} remembers your ${last.game} win. "Rematch, then."`;
    if (last.result === "loss") return `${person.name} still smiles about that ${last.game}. "Another round?"`;
    return `${person.name}: "We drew the last ${last.game}. Settle it?"`;
  }
  if (rec.met > 2) return `${person.name}: "Back again. ${person.greet}"`;
  if (phase === "market" && person.kind === "vendor") return `${person.name}: "Market hour. ${person.greet}"`;
  if (phase === "evening") return `${person.name}: "Evening now. ${person.greet}"`;
  return `${person.name}: "${person.greet}"`;
}

function placePoint(town, key) {
  const nodeId = PLACE_NODE[key] || key;
  const node = town.nodes.find((n) => n.id === nodeId);
  if (node) return { id: node.id, x: node.x, z: node.z, key };
  return { id: town.nodes[0].id, x: town.nodes[0].x, z: town.nodes[0].z, key };
}

function reachable(town, routeBetween, fromId, toId) {
  if (fromId === toId) return true;
  return routeBetween(town.nodes, town.edges, fromId, toId).length > 0;
}

export function chooseGoal(person, npc, ctx) {
  const { town, routeBetween, phase, player, neighbors, cars, memory } = ctx;
  const from = ctx.nearestNode(npc.x, npc.z).id;
  const options = [];
  const add = (key, weight) => {
    const place = placePoint(town, key);
    if (!reachable(town, routeBetween, from, place.id)) return;
    let score = weight;
    const dist = Math.hypot(place.x - npc.x, place.z - npc.z);
    score -= dist * 0.04;
    const crowd = neighbors.filter((other) => other !== npc && Math.hypot(other.x - place.x, other.z - place.z) < 3.2).length;
    score -= crowd * 1.4;
    const traffic = cars.filter((car) => Math.hypot(car.x - place.x, car.z - place.z) < 5).length;
    if (person.kind !== "caretaker") score -= traffic * 0.8;
    if (person.shy && Math.hypot(player.x - place.x, player.z - place.z) < 4) score -= 2.2;
    if (memory[person.id]?.met && place.key === "square") score += 0.3;
    options.push({ place, score });
  };

  if (phase === "morning") {
    add(person.work, 8);
    add(person.home, 3);
    add("square", person.kind === "caretaker" ? 7 : 2);
  } else if (phase === "market") {
    add(person.stall, person.kind === "vendor" || person.kind === "host" ? 9 : 4);
    add("square", 6);
    add(person.work, 3);
  } else if (phase === "afternoon") {
    add(person.work, 5);
    add("hall", person.kind === "scholar" || person.kind === "caretaker" ? 7 : 2);
    add("archive", person.kind === "scholar" ? 8 : 1.5);
    add(person.home, 3);
    add("inn", person.kind === "host" ? 6 : 2.5);
  } else {
    add(person.home, 8);
    add("inn", person.kind === "host" ? 9 : 4);
    add("square", 2);
  }

  if (Math.hypot(player.x - npc.x, player.z - npc.z) < 7 && person.chatty) add("square", 1.2);
  options.sort((a, b) => b.score - a.score);
  return options[0]?.place || placePoint(town, person.work);
}

export function reactionFor(person, npc, ctx) {
  const { player, playerSpeed, neighbors, cars, mode } = ctx;
  const toPlayer = Math.hypot(player.x - npc.x, player.z - npc.z);
  const threat = cars.find((car) => Math.hypot(car.x - npc.x, car.z - npc.z) < 4.6 && Math.abs(car.speed || 0) > 0.6);
  if (threat) {
    return { kind: "yield", line: "Cart!", tx: npc.x + (npc.x - threat.x) * 0.4, tz: npc.z + (npc.z - threat.z) * 0.4 };
  }
  if (mode === "car" && Math.hypot(ctx.car.x - npc.x, ctx.car.z - npc.z) < 4.8) {
    return { kind: "yield", line: "Easy there.", tx: npc.x + 1.4, tz: npc.z + 1.1 };
  }
  if (toPlayer < 3.4 && playerSpeed > 7) {
    return { kind: "yield", line: "Slow down.", tx: npc.x + 1.2, tz: npc.z - 0.8 };
  }
  if (toPlayer < 3.1 && ctx.canGreet) {
    return { kind: "greet", line: person.greet };
  }
  const friend = neighbors.find((other) => other !== npc && other.person && Math.hypot(other.x - npc.x, other.z - npc.z) < 2.3);
  if (friend && person.chatty && Math.random() < 0.35) {
    return { kind: "chat", line: `${friend.person.name}?`, mate: friend.person.name };
  }
  return null;
}

export function driverThink(driver, car, ctx) {
  const ahead = ctx.walkers.find((npc) => {
    const dx = npc.x - car.x;
    const dz = npc.z - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist > driver.caution) return false;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    return dx * fx + dz * fz > 0.2;
  });
  const playerAhead = (() => {
    const dx = ctx.player.x - car.x;
    const dz = ctx.player.z - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist > driver.caution + 0.6) return false;
    return dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw) > 0.1;
  })();
  if (ahead || playerAhead) {
    return { brake: true, line: ahead ? `${driver.name} waits for ${ahead.person?.name || "someone"}.` : `${driver.name} slows for you.` };
  }
  if (car.blocked > 1.2) return { brake: true, reroute: true, line: `${driver.name} takes the other lane.` };
  return { brake: false, line: "" };
}
