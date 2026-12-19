# Swaraj Town

An anime-styled playable 3D portfolio for Soumya Swaraj. The existing site in the parent folder is unchanged.

## Open locally

`localhost:4177` and `localhost:4180` are held by other processes on this machine. The game is served on port 4182.

From this folder:

```bash
npx --yes serve -l 4182 .
```

Then open the URL printed by the server. On this machine the default entry is the portfolio at [http://localhost:4182/](http://localhost:4182/) and [http://localhost:4182/portfolio/](http://localhost:4182/portfolio/).

Play at [http://localhost:4182/?play=1](http://localhost:4182/?play=1) or [http://localhost:4182/town.html?play=1](http://localhost:4182/town.html?play=1). Plain view stays at [http://localhost:4182/?plain=1](http://localhost:4182/?plain=1).

A static server is required. Opening `index.html` as a file will not load the modules. The clouds part after the first rendered frame. You can then skip the flyover with Escape, Space or the Skip button.

## Controls

- Desktop: WASD or arrows to walk, drive, or taxi. Drag to look. E enters a car, a plane, a building, a board, or a table. Space jumps on foot, rises in personal flight, or climbs in the plane. F starts or lands personal flight with the bamboo rotor while walking; in the plane, hold F to climb and hold G to descend. Ctrl or C also descends in personal flight. V switches first person and third person. In the plane, W and S change throttle and A and D bank the turn. Shift sprints faster. M opens the map. Click the minimap to teleport.
- Mobile: left stick to move, drive, or fly. Right side to look. The action button enters, reads, plays, or leaves a vehicle. Rush sprints. Jump hops, or rises during personal flight. Fly starts the bamboo rotor and Land brings it down. In the plane, Climb and Down replace Fly and Dive. 1st and 3rd switch the camera. Down descends. Tap the minimap to teleport.
- Chess at the Lantern Inn: tap a piece, then a highlighted square. Undo, Hint, Easy or Club, and New game are on the board.
- Achievement Archive: The Night the Server Fell. A replay of the 15,000-member outage. History stays the collapse on shared hosting. A kept-online ending is an alternate result.
- JustEdit Studio: open JustEdit, export a poster, and import the image. The file stays on this device, up to 2 MB and 2048 pixels on a side, and hangs on the JustEdit and withicons billboards.
- withicons Shop: the town passport. Beat Mira, Tomas, Lea, or Nia to earn that resident's stamp. Progress stays in this browser.
- Weapons Guild: go west to the door at (-82, -1), press E or tap Guild and choose a sparring partner. Use J to strike, K to guard and L to step back, or use the labelled touch buttons.
- Bird Lawn: go east to (88, 0), press E or tap Play. Aim at the clay birds and click or release to shoot. Both activities have Rematch and Leave controls. Guild awards are separate from passport stamps.
- Map and taxi: find a destination by name, then select Directions or hail a taxi. The north-up minimap shows your heading, route and active cab. Cancel a ride to resume walking.
- Swaraj Keep: walk in, climb the west stair to the upper gallery and chamber, then come back down and leave through the door. The stairs work on foot.
- Town square: the Soumya Swaraj bust stands on a stone pedestal. The carved mesh keeps its limestone material and vertex colors and remains visible during the flyover. A stone plaque on the front of the pedestal reads Soumya Swaraj.
- The cream alpine touring car has a glass cabin, chrome trim, working lights, and wheels that steer and spin. The outer hills are driveable: the car follows the ground, pitches and rolls with the slope, and still stops at walls.
- Distant streets keep simple silhouettes until you approach. Collision and residents stay in place when a zone unloads its detail.
- Plain view stays available from the title screen and the top bar.

## Gameplay checks

From this folder, run `node --test tests/*.mjs` with Node 24. These tests cover street connectivity, vehicle clearance, steering and braking at different frame rates, crossing pedestrians and recovery after impacts.

## Facts

Copy comes from the local portfolio, soumyaswaraj.com, justedit.io, and withicons.com. Details that are not public are omitted.
