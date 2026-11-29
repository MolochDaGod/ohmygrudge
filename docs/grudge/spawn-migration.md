# Moving Grudge Studio off Spawn

Spawn gave the studio five things at once: an account, a world tree that deploys on push, a script API (`ctx`),
rooms with presence, and an agent (Savi) that builds in chat. This repo already has a home for each. This page maps
every Spawn dependency the Grudge games use to its replacement, gives the order to move in, and shows how a Spawn
script outline becomes a script here.

## What replaces what

| Spawn dependency (where the Grudge games use it) | Here | State |
| --- | --- | --- |
| `player.userId` (pa_…), Spawn sign-in | Grudge ID (`id.grudge-studio.com`), one token for every app | live |
| `state.gss` carried card, `gssLocal`, `gssHere` (`mods/grudge-social/lib/gss.js`) | Grudge Hub account: level, xp, 8 attributes, gold, stamps (`apps/grudge-hub`) | PR #1 |
| `earnGold` / `spendGold` written on the player's machine | Hub `POST /v1/games/:id/earn` (game server key) and `/v1/me/spend` | PR #1 |
| `lib/merit.js` drops, `CAP`, `/applygrudge` | Hub drops and cap, enforced server-side; apply form still to port | PR #1 (apply: todo) |
| `lib/packs.js` + `ctx.sql gs_packs` | Hub `POST /v1/games/:id/pack`, counted per game | PR #1 |
| `lib/contract.js` escrow / credit / collect | Hub stake → settle / cancel, never more than the pot | PR #1 |
| `ctx.cross(me, address)` portals, `visitorsCarry: true` | A plain link. The hub SDK signs the player in on arrival, so nothing has to ride along | PR #1 |
| `ctx.presence`, `me.friends`, `party`, `guild` | Hub social: friends, presence heartbeat, party, guild | todo (phase 3) |
| `ctx.job("mail:send")` invites and DMs | Hub inbox, plus the existing Discord / Telegram bots | todo (phase 3) |
| Rooms, `ctx.world.players`, `ctx.world.state` | `packages/server` (rooms, saves, leaderboards), or Colyseus Cloud for the 3D worlds | in repo |
| `/cdn/value.<sha>.<ext>` assets | `assets.grudge-studio.com` (R2), forge catalog `/api/catalog/fast-assets` | live |
| `world.config.yaml` + `places/` + `scripts/` tree, push = deploy | A game folder: `game.js` for the Grudge Engine, or an OhMyGame project for 3D; Vercel / Cloudflare deploy on push | live |
| `ui.js` HUD, `mods/grudge-social/panel.js`, `nametag.js` | Engine `hud()`, and the hub page for menus and accounts | partial |
| Savi (chat → build) | ALE (catsot, `build-agent.grudge-studio.com`) in Build a Grudge, and the OhMyGame agent with the game-generalist skill for bigger games | this PR |
| Spawn's rail: home, creator, like, comments | Grudge game pages in the hub: cover, play, players online, leaderboard | todo (phase 2) |

## Order of work

1. **Accounts and gold (PR #1).** Deploy the hub and give each game a key. Then link Spawn `userId` → Grudge ID once:
   a player opens a hub link from inside the Spawn game, the mod passes their `userId` with a one-time code, and the
   hub copies their carried `gss` (gold, level, attributes, stamps) once and marks it imported. The Spawn purse is then
   read-only.
2. **Menus, accounts and game pages (Spawn-style UX).** Build the hub into the front door: top menu, account page,
   one lobby page per game (cover, play, who's online, leaderboard, rules, your stats), and Build a Grudge's
   "Made here" games listed beside the studio's.
3. **Social.** Friends, presence, party and inbox endpoints on the hub; the SOCIAL drawer re-pointed at them.
4. **Rooms.** Multiplayer games move to `packages/server` rooms, with the hub as their account and purse.
5. **Retire the mod.** When a game reads only the hub, drop `grudge-social` from it and turn its Spawn world into a
   link to the new page.

## A Spawn script outline, here

| Spawn (`scripts/*.js`, `ctx`) | Grudge Engine (`G`) game |
| --- | --- |
| `export function onSpawn(ctx)` | `G.scene('play', { start() { … } })` |
| `export function update(ctx, dt)` | `update(dt)` in the scene |
| `onCollide(ctx, other, contact)` | `G.onHit('player', 'enemy', (a, b) => …)` or `G.hits(e, tag)` |
| `ctx.spawn(spec)` / `ctx.destroy(id)` | `G.add({ … })` / `e.destroy()` |
| `ctx.query({ tags })` | `G.all(tag)`, `G.first(tag)` |
| `ctx.after(s, "fn")` | `G.after(s, fn)`, `G.every(s, fn)` |
| `player.state.x` (durable) | `G.save(key, v)` locally; gold and character on the hub |
| `ctx.world.state` (shared) | a `packages/server` room's state |
| `ctx.session` | a scene field (`this.x`) |
| `ctx.emit("say", …)` | `G.text` in `hud()`, or a hub inbox message |
| `ui.js` render | `hud()` |
| `earnGold(ctx, me, 50, "won")` | the game server calls the hub: `POST /v1/games/<id>/earn` |

## Chat and make, in this build environment

- **Small 2D games:** Build a Grudge. Say the game. ALE writes it against the engine, a bot plays it, failed checks
  go back to ALE, and the game opens in the room and is kept under "Made here".
- **Bigger or 3D games:** the OhMyGame app in this repo is the studio. Its agent chats, writes, playtests and
  publishes with rooms, saves and leaderboards. Install `codepawl/creator-generalist` (MIT) as its skill pack for the
  game-generalist spine: promise, greybox, look, build, sound, bot gates.
- **The writer's limit:** catsot answers through a model that stops at about 1,600 characters, then falls back to an
  8B model. The maker stitches cut replies together, but a complete game per request needs catsot to allow a longer
  reply (raise its max tokens) or a stronger default model. That change lives in the catsot worker, not here.
