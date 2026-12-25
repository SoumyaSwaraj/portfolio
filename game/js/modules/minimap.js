import { ROADS, HILL_ROADS, BUILDINGS, GUILD_PLOT, BIRD_PLOT, nearestStreet } from "../streets.js";

// North is -Z. The canvas always covers 128 world units, independent of CSS
// size and device scale. Three samples per unit keep small phone icons sharp.
const RADIUS = 64;
const SCALE = 3;
const EXTENT = 112 + RADIUS; // walking limit plus the visible margin
const TAU = Math.PI * 2;

// Filled silhouettes in a 10-unit box; no icon fonts, image loads or text
// layout. Colour distinguishes civic sites, studios, hospitality and play.
const SIGNS = {
  townhall: ["#355a79", "M-5-2L0-5 5-2V-1H-5Z M-4 0H-2V3H-4Z M-1 0H1V3H-1Z M2 0H4V3H2Z M-5 3.5H5V5H-5Z"],
  castle: ["#355a79", "M-5-4H-3V-2H-1V-4H1V-2H3V-4H5V0H4V4H1V2A1 1 0 0 0-1 2V4H-4V0H-5Z"],
  archive: ["#355a79", "M-5-3.8Q-2.5-4-.6-2.6V4Q-2.5 2.6-5 3Z M5-3.8Q2.5-4 .6-2.6V4Q2.5 2.6 5 3Z"],
  studio: ["#9a4b74", "M-4 4L-3.7 1.7 1.3-3.3 3.3-1.3-1.7 3.7Z M2.1-4.1L3.2-5.2 5.2-3.2 4.1-2.1Z"],
  glyphs: ["#9a4b74", "M-4-4H-1V-1H-4Z M1-4H4V-1H1Z M-4 1H-1V4H-4Z M1 1H4V4H1Z"],
  atelier: ["#9a4b74", "M-5 4L-3-2 2-4 4-2 2 3-4 5-1 2A1.6 1.6 0 1 0-2 1Z"],
  bakery: ["#b25b20", "M-3.7 4V0C-6 0-5-4-2-4H2C5-4 6 0 3.7 0V4Z M-2.3-2.5V2.6H2.3V-2.5Z"],
  inn: ["#b25b20", "M-5-4H-3.6V1H-1V-2H2Q5-2 5 1V4H3.5V2.5H-3.6V4H-5Z M-3-1A1 1 0 1 0-1-1A1 1 0 1 0-3-1"],
  hangar: ["#355a79", "M0-5.6Q1-5.6 1-2L5 1V2.4L1 1V3.4L2.5 4.5V5.4L0 4.8-2.5 5.4V4.5L-1 3.4V1L-5 2.4V1L-1-2Q-1-5.6 0-5.6Z"],
  guild: ["#864447", "M0-5L4.5-3.5V-1Q4.5 3 0 5Q-4.5 3-4.5-1V-3.5Z M0-3.4V3.2Q3 1.6 3-1V-2.4Z"],
  bird: ["#26705a", "M-5-3L1 0Q1-4 4-3L6-1 4-1Q3 4-2 3L-5 4-3 1Z"],
};

function disc(g, x, z, radius, color) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, z, radius, 0, TAU);
  g.fill();
}

function paintLandscape(g) {
  g.fillStyle = "#b8d8aa";
  g.fillRect(-EXTENT, -EXTENT, EXTENT * 2, EXTENT * 2);
  // Hill crests follow the surveyed ends of the climbs.
  for (const { bx, bz, peak } of HILL_ROADS) {
    for (const [size, tint] of [[3.4, "#a4cd9d"], [2.4, "#91c196"], [1.4, "#80b38b"]]) {
      disc(g, bx, bz, peak * size, tint);
    }
  }
  // Small garden canopies and the fountain just west of the square.
  for (const [x, z] of [
    [-10, -20], [10, -20], [-15, 18], [16, 18], [-32, 15], [32, 15],
    [-9, 46], [9, 46], [-33, -6], [33, -6], [-26, 64], [26, 66],
    [-9, 81], [9, 81], [78, -28],
  ]) {
    disc(g, x, z, 2.4, "#82b585");
    disc(g, x - 0.7, z - 0.7, 1.6, "#98c585");
  }
  disc(g, -24, -6.4, 2.5, "#f5efde");
  disc(g, -24, -6.4, 1.6, "#68afbf");
  g.fillStyle = "#efdfc5";
  g.fillRect(-14, -14, 28, 28);
  disc(g, 0, 0, 2.1, "#947865");
  const { x, z, w, d } = BIRD_PLOT;
  g.fillStyle = "#83be88";
  g.fillRect(x - w / 2, z - d / 2, w, d);
}

function paintStreets(g) {
  // Entrance paths run from the south face to the same kerb as in town.js.
  g.fillStyle = "#f5eed6";
  for (const spec of BUILDINGS) {
    const edge = spec.z + spec.d / 2;
    const kerb = nearestStreet({ x: spec.x, z: edge + 1.7 });
    const width = spec.castle ? 3.8 : 2.4;
    if (kerb.z > edge) g.fillRect(spec.x - width / 2, edge, width, kerb.z - edge);
  }
  // Paint every casing before any pavement: crossings then read as one
  // continuous street without borders cutting across the junctions.
  for (const pad of [0.75, 0]) {
    g.strokeStyle = pad ? "#94a98b" : "#f8efd9";
    for (const { ax, az, bx, bz, half } of HILL_ROADS) {
      g.lineWidth = 2 * (half * 0.86 + pad); // same strip as terrain.js
      g.beginPath();
      g.moveTo(ax, az);
      g.lineTo(bx, bz);
      g.stroke();
    }
    g.fillStyle = pad ? "#94a98b" : "#fffdf2";
    for (const { x, z, w, d } of ROADS) {
      g.fillRect(x - w / 2 - pad, z - d / 2 - pad, w + 2 * pad, d + 2 * pad);
    }
  }
  const strip = ROADS.find(r => r.id === "runway");
  if (strip) {
    g.fillStyle = "#9da8a9";
    g.fillRect(strip.x - strip.w / 2, strip.z - strip.d / 2, strip.w, strip.d);
    g.fillStyle = "#fffdf2";
    for (let x = strip.ax; x <= strip.bx; x += 6) g.fillRect(x - 1.5, strip.z - 0.5, 3, 1);
  }
}

function paintBuilding(g, spec) {
  const { x, z, w, d } = spec;
  if (spec.castle) {
    // Preserve the opening in the southern curtain wall.
    g.strokeStyle = "#968e80";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x - 2, z + 18);
    g.lineTo(x - 18, z + 18);
    g.lineTo(x - 18, z - 18);
    g.lineTo(x + 18, z - 18);
    g.lineTo(x + 18, z + 18);
    g.lineTo(x + 2, z + 18);
    g.stroke();
    g.fillStyle = "#ede1cd";
    g.fillRect(x - 15, z - 14, 30, 28);
    g.fillStyle = "#706e68";
    for (const i of [-18, 18]) {
      for (const j of [-18, 18]) g.fillRect(x + i - 2, z + j - 2, 4, 4);
    }
  }
  const flat = spec.roof === "flat";
  g.fillStyle = "#61735b66";
  g.fillRect(x - w / 2 + 0.6, z - d / 2 + 1, w, d);
  g.fillStyle = flat ? "#718e8a" : "#af755b";
  g.fillRect(x - w / 2, z - d / 2, w, d);
  g.fillStyle = flat ? "#b4c6bc" : "#d29c79";
  g.fillRect(x - w / 2 + 0.7, z - d / 2 + 0.7, w - 1.4, d - 1.4);
  if (!flat) {
    g.fillStyle = "#edc19a";
    g.fillRect(x - w / 2 + 0.7, z - d / 2 + 0.7, w - 1.4, d / 2 - 0.7);
  }
}

function buildBase(canvas) {
  const size = EXTENT * 2 * SCALE;
  const base = canvas.ownerDocument
    ? canvas.ownerDocument.createElement("canvas")
    : new OffscreenCanvas(size, size);
  base.width = base.height = size;
  const g = base.getContext("2d", { alpha: false });
  g.setTransform(SCALE, 0, 0, SCALE, size / 2, size / 2);
  paintLandscape(g);
  paintStreets(g);
  for (const building of BUILDINGS) paintBuilding(g, building);
  paintBuilding(g, GUILD_PLOT);
  return base;
}

function drawSigns(g, signs, x, z) {
  for (const sign of signs) {
    const dx = sign.x - x, dz = sign.z - z;
    const distance = Math.hypot(dx, dz);
    // Let icons recede into their footprints near the arrow, bezel or north.
    const opacity = Math.min(1, (distance - 10) / 6, (60 - distance) / 5,
      (Math.hypot(dx, dz + 61) - 10) / 6);
    if (opacity <= 0) continue;
    g.save();
    g.translate(dx, dz);
    g.globalAlpha = opacity;
    disc(g, 0, 0.6, 7.7, "#24373555");
    disc(g, 0, 0, 7.5, "#fffef7");
    disc(g, 0, 0, 6.55, sign.color);
    g.fillStyle = "#fffef7";
    g.fill(sign.path, "evenodd");
    g.restore();
  }
}

function drawRoute(g, points, x, z) {
  g.beginPath();
  for (const point of points) g.lineTo(point.x - x, point.z - z);
  g.strokeStyle = "#fff";
  g.lineWidth = 5.2;
  g.stroke();
  g.strokeStyle = "#2765da";
  g.lineWidth = 3.2;
  g.stroke();
  const end = points[points.length - 1];
  const dx = end.x - x, dz = end.z - z;
  disc(g, dx, dz, 4.7, "#fff");
  disc(g, dx, dz, 3.7, "#d64b35");
  disc(g, dx, dz, 1.5, "#fff");
}

/** North-up, centred on (x,z). Heading is in radians, 0 = +Z, π/2 = +X.
 *  route is an optional sequence of {x,z}; taxi is an optional cab position.
 *  The host controls visibility, input and the rest of the HUD. */
export function createMinimap(canvas) {
  const side = RADIUS * SCALE * 2;
  canvas.width = canvas.height = side;
  const g = canvas.getContext("2d");
  g.setTransform(SCALE, 0, 0, SCALE, side / 2, side / 2);
  g.lineJoin = g.lineCap = "round";
  const base = buildBase(canvas);
  const signs = [];
  for (const { id, x, z } of [...BUILDINGS, GUILD_PLOT, BIRD_PLOT]) {
    if (!SIGNS[id]) continue;
    const [color, path] = SIGNS[id];
    signs.push({ x, z, color, path: new Path2D(path) });
  }
  const car = new Path2D("M-5 3V0L-4-1-3-4H-1V-5H1V-4H3L4-1 5 0V3H4V4H2V3H-2V4H-4V3Z M-3-1H3L2.3-3H-2.3Z M-4 0H-2V1.5H-4Z M2 0H4V1.5H2Z");
  const north = new Path2D("M-2.4-55.5V-61.5L2.4-55.5V-61.5");
  const arrow = new Path2D("M0-9.2L6.6 6.9 0 4.1-6.6 6.9Z");
  const field = new Path2D("M0 0L-14-19Q0-27 14-19Z");
  const cone = g.createLinearGradient(0, 0, 0, -22);
  cone.addColorStop(0, "#1662ec8a");
  cone.addColorStop(1, "#1662ec00");
  let lastX, lastZ, lastHeading;
  let wasNavigating = false;

  function update({ x, z, heading = 0, route, taxi }) {
    const navigating = !!(route?.length || taxi);
    if (!navigating && !wasNavigating && x === lastX && z === lastZ && heading === lastHeading) return;
    lastX = x;
    lastZ = z;
    lastHeading = heading;
    wasNavigating = navigating;

    // Crop the cached survey rather than redrawing the town on every frame.
    const sx = (EXTENT - RADIUS + x) * SCALE;
    const sz = (EXTENT - RADIUS + z) * SCALE;
    g.drawImage(base, sx, sz, side, side, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);
    drawSigns(g, signs, x, z);
    if (route?.length) drawRoute(g, route, x, z);

    g.save();
    g.rotate(Math.PI - heading);
    g.fillStyle = cone;
    g.fill(field);
    g.lineWidth = 4;
    g.strokeStyle = "#2237558c";
    g.stroke(arrow);
    g.lineWidth = 2.5;
    g.strokeStyle = "#fff";
    g.stroke(arrow);
    g.fillStyle = "#185be4";
    g.fill(arrow);
    g.restore();

    if (taxi) {
      g.save();
      const dx = taxi.x - x, dz = taxi.z - z;
      // Keep the cab on its actual bearing when it's near the arrow. Once
      // aboard, the two locations coincide and the cab becomes a ride badge.
      const distance = Math.hypot(dx, dz);
      if (distance < 0.5) g.translate(0, 18);
      else {
        const offset = Math.max(1, 18 / distance);
        g.translate(dx * offset, dz * offset);
      }
      disc(g, 0, 0, 7.8, "#3c3421");
      disc(g, 0, 0, 6.8, "#ffd45c");
      g.fillStyle = "#352c23";
      g.fill(car, "evenodd");
      g.restore();
    }

    // A fixed compass notch, drawn as a path so it works without a typeface.
    disc(g, 0, -61, 8, "#243940");
    g.strokeStyle = "#fff";
    g.lineWidth = 1.6;
    g.stroke(north);
  }
  return { update };
}
