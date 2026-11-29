# Build a Grudge

Grudge Studio's client app. It replaces the Puter "Grudge Forge" draft.

Live: https://build.grudge-studio.com

Sign in is Grudge ID (`id.grudge-studio.com`, `app=build-a-grudge`). The page is one room: a sentence, ALE, and the game. The chat host is `build-agent.grudge-studio.com`. ALE makes 3D worlds from Grudge Studio models (below) and quick 2D arcade games, which run in a sandboxed frame next to the authored starters. The full 3D canvas editor is https://builder.grudge-studio.com.

Player bags are not stored here.

## 3D worlds

Make defaults to a **3D world**. ALE writes a small world spec (biome, sky, terrain, places, folk, goal; see `js/worldspec.js`) and `js/world.js` builds it with Three.js from Grudge Studio's own models on `assets.grudge-studio.com`:

- **Heroes and folk:** the six Toon RTS race characters (`/asset-packs/toon-rts-characters/glb/characters/*.glb`). Each one wears a single outfit picked from its modular kit (body, head, arms, legs, shoulder pads, one weapon). The kit has no animations, so the Bip001 limbs are swung in code while walking.
- **Places:** the orc settlement (tavern, smithy, hut, brewery, alchemist, bakery, tent, fountain) and the battle towers. Their texture maps are missing on the CDN, so roofs, walls and bases are painted by face direction and height until the textures are uploaded again.
- **Bushes:** `Bush_Common.glb`. Trees and rocks are generated low-poly shapes, because the CDN tree GLBs are about 8.5 MB each.
- **Terrain, water, sky and goals** (collect, reach a beacon, survive) are generated from the spec's seed, so the same spec always makes the same world.

The spec is data, never code: `clean()` clamps every field and drops unknown names. When no writer answers, `fromIdea()` builds a spec from the sentence's keywords. Controls: WASD or arrows, Shift to run, Space to jump, drag to look. On touch screens the left half is a thumbstick and the right half looks.

Three.js r170 is vendored in `vendor/three/` (MIT).
