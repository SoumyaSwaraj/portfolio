// Shared tables for the plant generator, the scatter worker, the renderer and
// the offline atlas bake. Order matters: indices are baked into the atlases.

/** Leaf atlas regions in 0..1 uv, v down: [u0, v0, u1, v1]. */
const cell = (x, y, w = 1, h = 1) => [x / 4, y / 5, (x + w) / 4, (y + h) / 5];
export const SPRAY = {
  oak: cell(0, 0), ash: cell(1, 0), birch: cell(2, 0), spruce: cell(3, 0),
  stonepine: cell(0, 1), cypress: cell(1, 1), fern: cell(2, 1), shrub: cell(3, 1),
  palm: cell(0, 2, 0.5, 2), reed: cell(0.5, 2, 0.5, 2),
  grass: cell(1, 2), dune: cell(2, 2), daisy: cell(3, 2),
  poppy: cell(1, 3), heather: cell(2, 3),
  sward: cell(0, 4), weeds: cell(1, 4), straw: cell(2, 4), border: cell(3, 4),
  wrack: cell(3, 3, 0.5, 0.5), shells: cell(3.5, 3, 0.5, 0.5), litter: cell(3, 3.5, 0.5, 0.5), twigs: cell(3.5, 3.5, 0.5, 0.5),
};
/** Cards that stand up, in the order the scatter data refers to them. */
export const CARDS = ["sward", "dune", "daisy", "poppy", "heather", "reed", "grass", "straw", "weeds", "border"];
/** Cards that lie on the ground. */
export const DECALS = ["wrack", "shells", "litter", "twigs"];

/** Tiling surfaces in the bark array. */
export const BARK = { oak: 0, pine: 1, birch: 2, willow: 3, palm: 4, rock: 5 };

// Impostored plants. `h` is the unscaled height the generator aims for,
// `trunk` the collider radius at breast height.
export const TREES = [
  { id: "oak-a", kind: "oak", seed: 11, h: 11.5, trunk: 0.42 },
  { id: "oak-b", kind: "oak", seed: 29, h: 9.4, trunk: 0.36 },
  { id: "linden-a", kind: "linden", seed: 5, h: 10.5, trunk: 0.28 },
  { id: "linden-b", kind: "linden", seed: 47, h: 8.2, trunk: 0.22 },
  { id: "birch-a", kind: "birch", seed: 3, h: 12.5, trunk: 0.17 },
  { id: "birch-b", kind: "birch", seed: 83, h: 10, trunk: 0.14 },
  { id: "stonepine-a", kind: "stonepine", seed: 7, h: 12.5, trunk: 0.34 },
  { id: "stonepine-b", kind: "stonepine", seed: 61, h: 10, trunk: 0.3 },
  { id: "spruce-a", kind: "spruce", seed: 13, h: 17, trunk: 0.27 },
  { id: "spruce-b", kind: "spruce", seed: 71, h: 12, trunk: 0.2 },
  { id: "cypress", kind: "cypress", seed: 17, h: 11, trunk: 0.22 },
  { id: "palm-a", kind: "palm", seed: 19, h: 9.5, trunk: 0.19 },
  { id: "palm-b", kind: "palm", seed: 37, h: 7, trunk: 0.19 },
  { id: "acacia", kind: "acacia", seed: 23, h: 6.4, trunk: 0.21 },
  { id: "snag", kind: "snag", seed: 41, h: 8.5, trunk: 0.2 },
  { id: "bush", kind: "bush", seed: 53, h: 2.2, trunk: 0 },
];
export const TREE_INDEX = Object.fromEntries(TREES.map((t, i) => [t.id, i]));

/** Impostor atlas: a grid of trees, each a hemi-octahedral grid of views. */
export const IMPOSTOR = { grid: 4, frames: 6, frame: 128, pad: 3 };

/** Smaller meshes drawn only near the viewer. */
export const PROPS = ["fern", "hedge", "boulder-a", "boulder-b", "slab", "rocks", "log", "stump", "driftwood", "wreck", "cairn", "roots"];
export const PROP_INDEX = Object.fromEntries(PROPS.map((id, i) => [id, i]));
