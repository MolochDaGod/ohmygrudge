# Build a Grudge

Grudge Studio's client app. It replaces the Puter "Grudge Forge" draft.

Live: https://build.grudge-studio.com

Sign in is Grudge ID (`id.grudge-studio.com`, `app=build-a-grudge`). The page is one room: a sentence, ALE, and the game. The chat host is `build-agent.grudge-studio.com`. ALE makes 3D worlds from Grudge Studio models (below) and quick 2D arcade games, which run in a sandboxed frame next to the authored starters. The full 3D canvas editor is https://builder.grudge-studio.com.

Player bags are not stored here.

## 3D worlds

Make defaults to a **3D world**. ALE writes a small world spec (biome, sky, terrain, places, folk, crates, goal; see `js/worldspec.js`). `js/sim.js` lays it out and runs its physics and rules, and `js/world.js` draws it with Three.js from Grudge Studio's own models on `assets.grudge-studio.com`:

- **Heroes and folk:** the six Toon RTS race characters (`/asset-packs/toon-rts-characters/glb/characters/*.glb`). Each one wears a single outfit picked from its modular kit (body, head, arms, legs, shoulder pads, one weapon). The kit has no animations, so the Bip001 limbs are swung in code while walking.
- **Places:** the orc settlement (tavern, smithy, hut, brewery, alchemist, bakery, tent, fountain) and the battle towers. Their texture maps are missing on the CDN, so roofs, walls and bases are painted by face direction and height until the textures are uploaded again.
- **Bushes:** `Bush_Common.glb`. Trees and rocks are generated low-poly shapes, because the CDN tree GLBs are about 8.5 MB each.
- **Terrain, water, sky and goals** (collect, reach a beacon, survive) are generated from the spec's seed, so the same spec always makes the same world.

### Physics

`js/sim.js` has no DOM and no Three.js, so the same file runs in the browser and in Node (a room server can run the world; `test/sim.test.mjs` runs it there). It uses [Rapier](https://rapier.rs) and advances in fixed 60 Hz steps; the renderer draws each body a fraction of a step behind, so motion is smooth at any frame rate.

- **Ground:** a heightfield sampled from the same grid the terrain mesh is drawn from.
- **Buildings:** each one's real footprint, a convex hull measured from its GLB at body height (in `PLACES`), turned with the place.
- **Trees and rocks:** trunk cylinders, and the rock's own dodecahedron, scaled and turned as drawn.
- **Characters:** kinematic capsules (1.8 m) moved by Rapier's character controller: they climb steps and slopes up to 50°, slide along walls, jump, and push crates.
- **Crates:** dynamic boxes anyone can shove (`scatter.crates`; worlds saved before crates have none).
- **Pickups and the beacon:** sensors.

The layout is seeded and pure: the same spec places every tree, rock, crate, item and person in the same spot, whatever order the models load in. Raiders in a survive world hunt the hero from anywhere; elsewhere hostile folk give chase within 22 m.

Run the simulation tests with `node --test apps/build-a-grudge/test/*.test.mjs` from the repository root.

The spec is data, never code: `clean()` clamps every field and drops unknown names. When no writer answers, `fromIdea()` builds a spec from the sentence's keywords. Controls: WASD or arrows, Shift to run, Space to jump, drag to look. On touch screens the left half is a thumbstick and the right half looks.

Three.js r170 is vendored in `vendor/three/` (MIT) and Rapier 0.21 (`@dimforge/rapier3d-compat`, its WebAssembly inlined) in `vendor/rapier/` (Apache-2.0). Rapier loads only when a 3D world opens; the page's CSP allows `'wasm-unsafe-eval'` for it.

### Review gate

`.github/workflows/grudge.yml` runs on every pull request that touches the game builder, the Grudge Hub or the room server: the unit tests of all three, then `test/playtest/playtest.mjs`, which opens worlds made from three sentences in headless Chromium, walks the hero, and fails if a world doesn't start, the hero doesn't move or stay on the ground, or the page logs an error. Its screenshots are attached to the run as `playtest-screenshots`, and a summary table goes on the run's page. Run it locally with `npm install && npx playwright install chromium && node playtest.mjs` in `test/playtest/`.
