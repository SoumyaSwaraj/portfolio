# World of Swaraj: engine contract

Native ES modules, no bundler, three r170 vendored in `vendor/three` (import map: `three`, `three/addons/`).
Add missing addons by copying them from the npm package `three@0.170.0`. The game must run from any static server.

## Rules every module follows

1. **Ground truth is `js/engine/world-map.js`** (pure, worker-safe): `heightAt`, `normalAt`, `groundAt`, `surfaceAt`, `biomeAt`, `roadAt`, `COUNTRY_ROADS`, `CIRCUIT`, `islandsNear`, `RUNWAY`, `BEACH`, `SEA_Y = -3`. Never invent a second height function.
2. **Shared light and wind come from `js/engine/env.js`**: `U` uniforms by reference, `bindEnv(shader)` first in any custom `onBeforeCompile` (then set `customProgramCacheKey`), `envUniforms()` for ShaderMaterials. Include `<fog_*>` chunks so haze applies. The scene always has fog.
3. **Quality comes from `js/engine/quality.js`** (`quality.settings`, `quality.onChange`). Never sniff the device yourself. Every feature needs a Low path.
4. Rendering is linear HDR to a half-float target. ACES and sRGB are applied once in `post.js`. Emissive light sources may exceed 1. Colour textures use `SRGBColorSpace`, data textures `NoColorSpace`.
5. PBR only: `MeshStandardMaterial` (or Physical for car paint/glass on High+). Albedo in the 0.03–0.8 range, metalness 0 or 1. No toon materials, outlines, or flat single-colour surfaces.
6. **Budgets for the whole frame** (draw calls / triangles): Low 140 / 250k · Medium 220 / 600k · High 380 / 1.5M · Ultra 600 / 3M. Main-thread script under 6 ms on desktop. No allocations in per-frame paths; pool and instance. No streaming task over 4 ms per frame.
7. All downloads together stay under 25 MB, and under 9 MB before first play.
8. Forward: a mesh with yaw 0 faces +z. `x += sin(yaw) * speed`, `z += cos(yaw) * speed`.
9. Dispose what you create. Modules expose `update(dt, ...)`, `dispose()` where they stream, and `state()` for tests.
10. Third-party media must be CC0 (or CC-BY with credit) and recorded in `ATTRIBUTION.md` the day it lands.

## Module interfaces

| File | Interface |
| --- | --- |
| `engine/post.js` | `createPipeline({renderer, scene, camera, quality}) → {render(dt), resize(w, h), setFocus?, flash(amount), state()}` |
| `engine/sky.js` | `createSky({scene, renderer, quality}) → {update(dt, camera), setHour(h), setWeather(name), sun, state()}`. Owns `env`, `U` light values, scene.environment, clouds, stars, moon, rain |
| `engine/shadows.js` | `createShadows({scene, camera, sun, quality}) → {update(), attach(material)}` (cascades) |
| `engine/terrain.js` | `createTerrain({scene, quality}) → {ready(x, z), update(focus, velocity, camera, dt), state()}` |
| `engine/ocean.js` | `createOcean({scene, renderer, quality}) → {update(dt, camera), heightAt(x, z), splash(x, z, size), state()}` |
| `engine/vegetation.js` | `createVegetation({scene, quality, renderer}) → {ready(x, z), update(focus, camera, dt), colliders(x, z, r), state()}` |
| `engine/materials.js` | `loadMaterials({renderer, quality}) → Promise`, then `pbr(name, {tint, scale, world, ...}) → shared MeshStandardMaterial` |
| `engine/people.js` | `loadPeople({quality}) → Promise`, `createPerson({look, height}) → person` |
| `engine/fx.js` | `createFx({scene, quality, ocean}) → {explosion, smoke, tracer, muzzle, dust, splash, debris, trail, update}` |
| `engine/audio.js` | `createAudio() → {unlock, play(name, {x, y, z, gain, rate}), loop(name) → handle, listener(camera), mute}` |
| `modes/*.js` | `createX(ctx) → {id, title, start(opts), stop(), update(dt), active, state()}` |

`person`: `{root: Object3D, pose(state, dt), dispose()}`, where `state = {x, y, z, yaw, vx, vz, grounded, action, aimYaw, aimPitch, lookAt}` and `action ∈ idle | talk | wave | point | sit | drive | aim | fire | throw | hit | fall | cheer | fly | swim`.
Locomotion (idle, walk, jog, sprint) follows from velocity, and feet are planted on `heightAt` with IK.

`ctx` for modes: `{scene, camera, quality, env, world, ocean, fx, audio, people, vehicles, input, hud, player, car, plane, setMode, getMode, say, toast, addScore, cameraRig}`.
`input`: `{axes() → {ix, iz}, held(code), pressed(code), pointer: {dx, dy, down}, touch}`; `hud`: `{banner(title, sub, ms), objective(text), bar(id, label, 0..1), marker(id, vec3 | null, label, kind), hide(id)}`.
Every mode works with touch: bind named buttons through `input.button(id, label, slot)`.

## File ownership while building

One owner per file. `js/main.js`, `town.html`, `engine/world-map.js`, `engine/env.js` and `engine/quality.js` belong to the integrator; ask for changes in your report rather than editing them.

## Water, swimming and the world below

- `engine/caves-map.js` (pure): `MOUTHS`, `mouthDistance`, plus `caveAt(x, y, z) → {floor, ceiling, room} | null`. Terrain discards ground inside a mouth; the cave mesh fills it. Everywhere else `heightAt` stays the ground.
- `env.medium` is `"air" | "water" | "cave"`, set once per frame by `engine/underwater.js` **after** `sky.update`. It then overrides `U` haze and light for that frame, so `sky.js` must write those values every frame.
- `engine/swim.js`: `createSwim({ocean}) → {step(body, input, dt), ...}`; `body.swim = {on, under, depth, breath, pitch, stroke}`.
- `person.pose` with `action: "swim"` reads `state.swim` (`under`, `pitch`, `speed`): tread, crawl, breaststroke, dive.
- `ocean`: `ripple(x, z, strength)` for small interactions, `wake(id, x, z, yaw, speed, width)` for boats and swimmers, `flowAt(x, z) → {x, z}` for surge towards shore, and a rendered underside.
- `pipeline.setMedium(amount, tint)` for lens distortion, absorption and droplets on surfacing. `audio.setMedium("air" | "water" | "cave")`.
