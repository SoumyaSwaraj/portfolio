// One survey for the pavement, terrain masks, navigation and taxi. The
// endpoints are junction centres, not the outside edges of the paving.
export const GUILD_PLOT = { id: "guild", name: "Weapons Guild", x: -82, z: -9, w: 12, d: 10, door: { x: -82, z: -1 } };
export const BIRD_PLOT = { id: "bird", name: "Bird Lawn", x: 88, z: 10, w: 14, d: 12, entry: { x: 88, z: 0 } };

export const HILL_ROADS = [
  { id: "south-climb", ax: 0, az: 74, bx: 0, bz: 98, half: 4.1, peak: 7.4 },
  { id: "west-climb", ax: -78, az: 34, bx: -96, bz: 62, half: 3.8, peak: 6.6 },
  { id: "east-climb", ax: 76.5, az: 21, bx: 98, bz: 36, half: 3.8, peak: 6.8 },
  { id: "nw-climb", ax: -56, az: -36, bx: -94, bz: -58, half: 3.6, peak: 6.2 },
  { id: "ne-climb", ax: 56, az: -36, bx: 96, bz: -54, half: 3.6, peak: 6.4 },
];

function street(id, ax, az, bx, bz, width = 6.4) {
  return {
    id, ax, az, bx, bz, width,
    x: (ax + bx) / 2, z: (az + bz) / 2,
    w: Math.abs(ax - bx) + width, d: Math.abs(az - bz) + width,
  };
}

export const ROADS = [
  street("guild", -82, 0, -5.5, 0),
  street("bird", 5.5, 0, 88, 0),
  street("north", 0, -20, 0, -5.5),
  street("avenue", 0, 5.5, 0, 74, 7.4),
  // Two free lanes around the protected pedestal, never across it.
  street("square-n", -5.5, -5.5, 5.5, -5.5),
  street("square-s", -5.5, 5.5, 5.5, 5.5),
  street("square-w", -5.5, -5.5, -5.5, 5.5),
  street("square-e", 5.5, -5.5, 5.5, 5.5),
  street("hall-w", -16.4, -54.5, -16.4, 0, 6.2),
  street("hall-e", 16.4, -54.5, 16.4, 0, 6.2),
  street("gate", -16.4, -54.5, 16.4, -54.5),
  street("orchard-w", -56, -36, -16.4, -36),
  street("orchard-e", 16.4, -36, 56, -36),
  street("baker", -56, -12.5, 56, -12.5),
  street("west", -56, -36, -56, 55.5),
  street("east", 56, -36, 56, 68),
  street("bird-approach", 76.5, 0, 76.5, 21),
  street("market", -67, 26.5, 68, 26.5),
  street("south", -78, 34, 56, 34),
  street("harbour", -65, 55.5, 70, 55.5),
  street("meadow", -44, 73, 44, 73),
  street("meadow-w", -44, 55.5, -44, 73),
  street("meadow-e", 44, 55.5, 44, 73),
  street("runway", 56, 68, 80, 68, 12),
];

export function nearestStreet(point, roads = ROADS) {
  let best = null;
  let distance = Infinity;
  for (const road of roads) {
    const x = Math.min(road.bx, Math.max(road.ax, point.x));
    const z = Math.min(road.bz, Math.max(road.az, point.z));
    const d = Math.hypot(point.x - x, point.z - z);
    if (d < distance) {
      best = { x, z };
      distance = d;
    }
  }
  return best;
}

// Split only at actual crossings and requested kerb stops. A Euclidean
// nearest-neighbour graph would shortcut corners and drive through houses.
export function streetGraph(stops) {
  const nodes = [];
  const edges = [];
  const at = (x, z) => {
    let node = nodes.find(n => n.x === x && n.z === z);
    if (!node) {
      node = { x, z, id: `${x}:${z}` };
      nodes.push(node);
    }
    return node;
  };
  const kerbs = stops.map(point => nearestStreet(point));
  for (const road of ROADS) {
    const { ax, az, bx, bz } = road;
    const along = new Set([at(ax, az), at(bx, bz)]);
    for (const other of ROADS) {
      if (other === road) continue;
      const x = Math.max(ax, other.ax), z = Math.max(az, other.az);
      if (x <= Math.min(bx, other.bx) && z <= Math.min(bz, other.bz)) along.add(at(x, z));
    }
    for (const { x, z } of kerbs) {
      if (x >= ax && x <= bx && z >= az && z <= bz) along.add(at(x, z));
    }
    const ordered = [...along].sort((a, b) => a.x - b.x || a.z - b.z);
    for (let i = 1; i < ordered.length; i++) edges.push([ordered[i - 1].id, ordered[i].id]);
  }
  return { nodes, edges };
}

export const UNIT = 3.2;
export const BUILDINGS = [
  { id: "townhall", name: "Town Hall", x: 0, z: -36, cols: 7, rows: 5, floors: 2, board: "mission", hall: true, kind: "hall", palette: 5, wood: false, style: "civic", roof: "flat" },
  { id: "archive", name: "Achievement Archive", x: -44, z: 16, cols: 5, rows: 3, floors: 2, board: "achievement", kind: "archive", palette: 2, style: "stone", roof: "gable" },
  { id: "studio", name: "JustEdit Studio", x: 44, z: 16, cols: 5, rows: 3, floors: 2, board: "mission", mission: "justedit", kind: "studio", shop: true, palette: 1, style: "shop", roof: "steep" },
  { id: "glyphs", name: "withicons Shop", x: -34, z: 46, cols: 5, rows: 3, floors: 2, board: "mission", mission: "withicons", kind: "shop", shop: true, palette: 3, style: "shop", roof: "gable" },
  { id: "inn", name: "Lantern Inn", x: 34, z: 46, cols: 5, rows: 3, floors: 2, games: true, kind: "inn", palette: 0, style: "timber", roof: "steep" },
  { id: "atelier", name: "Freelance Atelier", x: -44, z: -22, cols: 5, rows: 3, floors: 2, board: "mission", mission: "freelance", kind: "studio", shop: true, palette: 4, style: "timber", roof: "gable" },
  { id: "bakery", name: "Castle Street Bakery", x: 44, z: -22, cols: 5, rows: 3, floors: 2, kind: "bakery", shop: true, palette: 0, style: "shop", roof: "gable" },
  { id: "house", name: "West House", x: -67, z: 15, cols: 3, rows: 4, floors: 2, kind: "home", palette: 2, style: "cottage", roof: "steep" },
  { id: "castle", name: "Swaraj Keep", x: 0, z: -78, cols: 5, rows: 5, floors: 3, castle: true, kind: "keep", palette: 0, wood: false, style: "stone", roof: "flat" },
  { id: "hangar", name: "Airfield Hangar", x: 70, z: 46, cols: 5, rows: 3, floors: 2, kind: "hangar", palette: 5, style: "stone", roof: "flat" },
  { id: "row-a", name: "Linden House", x: -24, z: 16, cols: 3, rows: 3, floors: 2, kind: "home", palette: 1, style: "timber", roof: "gable" },
  { id: "row-b", name: "Market House", x: 24, z: 16, cols: 3, rows: 3, floors: 2, kind: "home", shop: true, palette: 3, style: "shop", roof: "flat" },
  { id: "row-c", name: "Chapel Lane", x: -27, z: -23, cols: 3, rows: 3, floors: 3, kind: "home", palette: 4, style: "townhouse", roof: "steep" },
  { id: "row-d", name: "East Cottage", x: 27, z: -24, cols: 3, rows: 4, floors: 2, kind: "home", palette: 0, style: "cottage", roof: "gable" },
  { id: "row-e", name: "North House", x: -66, z: -9, cols: 3, rows: 3, floors: 2, kind: "home", palette: 5, style: "stone", roof: "flat" },
  { id: "row-f", name: "Garden House", x: 66, z: -9, cols: 3, rows: 3, floors: 2, kind: "home", palette: 2, style: "timber", roof: "steep" },
  { id: "row-g", name: "South House", x: -65, z: 45, cols: 3, rows: 3, floors: 2, kind: "home", palette: 1, style: "cottage", roof: "gable" },
  { id: "row-h", name: "Well House", x: 18, z: 46, cols: 3, rows: 3, floors: 2, kind: "home", palette: 3, style: "townhouse", roof: "flat" },
  { id: "row-i", name: "Hill Cottage", x: -18, z: 46, cols: 3, rows: 3, floors: 2, kind: "home", palette: 4, style: "cottage", roof: "steep" },
  { id: "row-j", name: "Lantern House", x: 68, z: 16, cols: 3, rows: 3, floors: 3, kind: "home", palette: 0, style: "townhouse", roof: "gable" },
];

// The old decorative houses had separate collision lists and no roads.
// Use the ordinary streamed, enterable house contract on both devices.
[
  ["birch", "Birch Cottage", -43, -46], ["belfry", "Belfry House", -27, -46],
  ["cedar", "Cedar House", 27, -46], ["pine", "Pine Cottage", 43, -46],
  ["mill", "Mill House", -35, 64], ["orchard", "Orchard Cottage", -17, 64],
  ["rose", "Rose Cottage", 17, 64], ["spruce", "Spruce Lodge", 35, 64],
].forEach(([id, name, x, z], i) => BUILDINGS.push({
  id, name, x, z, cols: 3, rows: 3, floors: 2, kind: "home", palette: i % 6,
  style: i % 2 ? "timber" : "cottage", roof: i % 3 ? "gable" : "steep",
}));

BUILDINGS.forEach((spec) => {
  spec.w = spec.cols * UNIT;
  spec.d = spec.rows * UNIT;
  spec.h = spec.floors * UNIT;
});
