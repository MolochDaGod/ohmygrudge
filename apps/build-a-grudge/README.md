# Build a Grudge

Grudge Studio's client app. It replaces the Puter "Grudge Forge" draft.

Live: https://build.grudge-studio.com

Sign in is Grudge ID (`id.grudge-studio.com`, `app=build-a-grudge`). The page is one room: a sentence, ALE, and the game. The chat host is `build-agent.grudge-studio.com`. ALE makes 3D worlds from Grudge Studio models (below) and quick 2D arcade games, which run in a sandboxed frame next to the authored starters. The full 3D canvas editor is https://builder.grudge-studio.com.

Player bags are not stored here.

## 3D worlds

Make defaults to a **3D world**. ALE writes a small world spec (biome, sky, terrain, places, folk, crates, goal; see `js/worldspec.js`). `js/sim.js` lays it out and runs its physics and rules, and `js/world.js` draws it with Three.js from Grudge Studio's own models on `assets.grudge-studio.com`:

- **Heroes and folk:** the six Toon RTS race characters (`/asset-packs/toon-rts-characters/glb/characters/*.glb`). Each one wears a single outfit picked from its modular kit (body, head, arms, legs, shoulder pads, one weapon). They're animated with the studio's baked Bip001 clips on the CDN (`/anims/baked/…`: idle, walking, running, jump). Speed sets one gait value that blends idle, walk and run, so starts and stops ramp smoothly, and the jump clip takes over in the air. The only baked forward run holds a rifle, so it supplies the legs and body and the walk supplies the arm swing. If the clips can't load, the limbs are swung in code instead.
- **Places:** the orc settlement (tavern, smithy, hut, brewery, alchemist, bakery, tent, fountain) and the battle towers. Their texture maps are missing on the CDN, so roofs, walls and bases are painted by face direction and height until the textures are uploaded again.
- **Trees:** Pine and broadleaf biomes use the studio's Kenney trees (`Pine_1/2`, `CommonTree_1/2`). The CDN copies are about 8.6 MB each, almost all 2048 px PNG textures, so the app ships compressed copies in `assets/nature/` (WebP at 512 px, quantized, about 0.2–0.3 MB each). They're drawn in a 4 × 4 grid of instanced meshes, so the camera and the sun's shadow only draw the cells they can see. Palms, dead trees and rocks are generated low-poly shapes.
- **Bushes:** `Bush_Common.glb`.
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

### Play: fighting, people and quests

All of this runs in `js/sim.js`, so a room server can run it too.

- **Fighting:** F, a mouse click (a drag still looks around) or the Strike button on touch screens swings at whoever is in reach and in front, for 20 damage with a knockback. Raiders have 40 health, guards 60 and townsfolk 30. Anyone you hit fights back. The fallen play the studio's dying clip, lie a while, then sink away. Each defeated raider drops 5 gold.
- **People's rules:** each group of folk can carry up to four rules, written as data and never as code. A rule says *when* it fires (`start`, `near` within a distance, `hit`, `hurt` below half health) and what it *does* (`say` a line over their head, `chase`, `flee`, `guard`, `wander`, `give` gold). `clean()` drops any other word, so a spec can't run anything.
- **Quests:** up to five steps done in order. A step can `visit` a building, `talk` to someone of a race (who answers with `reply`), `collect` items, `defeat` raiders, `reach` the beacon or `survive`. Steps the world can't stage are dropped, such as a building that isn't there or nobody to talk to. A world with only a `goal` has a one-step quest, so older saves play as before. `defeat` is also a goal type.
- **Gold:** the world counts the gold you earn and shows it. Paying it into a player's Grudge Hub purse needs a game key, which only a server holds (players can't pay themselves), so the payout is made by the room server in the multiplayer step.

### Multiplayer rooms

When the page names a room server (`<meta name="grudge-rooms">`) and the player is signed in, the world opens as a live room on `apps/grudge-rooms`: the server runs `js/sim.js`, every player sees everyone else, and gold is paid into the Grudge Hub when the room wins. `js/room.js` joins the room; in a room `createSim(…, { client: true, heroId })` predicts the player's own hero and eases everything else toward the server's snapshots. If the room server can't be reached in 4 s, the world is played alone and says so. See `apps/grudge-rooms/README.md` to deploy it.

### Loading

`js/assets.js` is one queue for the page: at most six downloads at once, with progress counted in bytes. Each model and clip is parsed once and shared by every world after that, so Play again starts at once; a world's teardown frees its GPU copies and the next world uploads them again. A world opened while a file is still downloading follows that download's progress. A world shows a progress bar until everything it needs has arrived. The CDN answers a missing path with an HTML page rather than a 404, so anything that doesn't parse counts as failed: a missing building or person is left out of the physics as well as the picture.

Run the simulation tests with `node --test apps/build-a-grudge/test/*.test.mjs` from the repository root (simulation and asset queue).

The spec is data, never code: `clean()` clamps every field and drops unknown names. When no writer answers, `fromIdea()` builds a spec from the sentence's keywords. Controls: WASD or arrows, Shift to run, Space to jump, F or click to strike, drag to look. On touch screens the left half is a thumbstick, the right half looks, and a Strike button sits bottom right.

Three.js r170 is vendored in `vendor/three/` (MIT) and Rapier 0.21 (`@dimforge/rapier3d-compat`, its WebAssembly inlined) in `vendor/rapier/` (Apache-2.0). Rapier loads only when a 3D world opens; the page's CSP allows `'wasm-unsafe-eval'` for it.

### Review gate

`.github/workflows/grudge.yml` runs on every pull request that touches the game builder, the Grudge Hub or the room server: the unit tests of all three, then `test/playtest/playtest.mjs`, which opens worlds made from three sentences in headless Chromium, walks the hero, and fails if a world doesn't start, the hero doesn't move or stay on the ground, or the page logs an error. Its screenshots are attached to the run as `playtest-screenshots`, and a summary table goes on the run's page. Run it locally with `npm install && npx playwright install chromium && node playtest.mjs` in `test/playtest/`.
