# Grudge Hub

Grudge Studio's own account service: one Grudge ID, one character and one gold purse that **the server keeps**, the same in every Grudge game.

It replaces the parts of the Spawn `grudge-social` mod (`lib/gss.js`, `lib/merit.js`, `lib/packs.js`, `lib/contract.js`) that Spawn could not do well:

| On Spawn (the mod) | On the Grudge Hub |
| --- | --- |
| The purse rides an unseen card on the player's body. A cold link-open finds no card and keeps a stale copy. | The purse lives on the hub. Any game, opened by any door or link, reads the same account. |
| Gold is written on the player's own machine. | Only a game's **server** pays gold, with its own game key, out of its own treasury. Browsers can only read, spend and stake their own gold. |
| "Every pool is set" is a rule in text. | Each game has a real treasury the gold admin fills. An empty treasury pays nothing. Spending returns gold to that game's treasury. |
| Drops and the 100 packs trust each world's state. | Drops pay once per account, to players who had played there before, never past the 100,000 cap. Packs are counted per game on the server. |
| Bets: the referee drops slips the player cashes later. | Contracts: players stake, the game settles; payouts can never exceed the pot, and cancel returns every stake. |
| No shared books. | Every gold move is a ledger row, readable by the player and by the game. Idempotency keys stop a retried call from paying twice. |

Live page and SDK: whatever host you deploy it on (for example `hub.grudge-studio.com`).

## Run it

```sh
cd apps/grudge-hub
npm install          # only installs pg, for Postgres
npm run dev          # http://localhost:8787, dev sign-in on, data in .data/hub.json
npm test
```

`npm run dev` accepts tokens like `dev:rac:Racalvin` so you can try it without Grudge ID: open `http://localhost:8787/#sso_token=dev:rac:Racalvin`.

Configuration is in [.env.example](.env.example). For production set `DATABASE_URL` (Postgres, e.g. Railway), one of `GRUDGE_ID_INTROSPECT_URL` / `GRUDGE_ID_JWT_SECRET`, `GAME_KEYS`, `ADMIN_KEY`, `HUB_ORIGINS`, `HUB_TRUST_PROXY=1` and `NODE_ENV=production`. The [Dockerfile](Dockerfile) runs on Coolify, Railway or any Docker host.

> The Grudge ID check is a setting, not a guess: point `GRUDGE_ID_INTROSPECT_URL` at the Grudge ID endpoint that returns the signed-in user for a Bearer token, or give the hub the HS256 secret Grudge ID signs with. Confirm which one id.grudge-studio.com offers before going live.

## In a game

Browser (any web game, any host):

```html
<script src="https://hub.grudge-studio.com/sdk/grudge-hub.js"></script>
<script>
  const hub = await GrudgeHub.connect({ hub: "https://hub.grudge-studio.com", game: "spawn-poker" });
  if (!hub.signedIn()) { hub.signIn(); return; } // Grudge ID, then back here
  hub.account.gold;                            // the one purse
  hub.rewards;                                 // studio drops paid on this visit
  await hub.spend(20, "club upgrade", "upgrade-" + crypto.randomUUID());
  await hub.stake("table-7", 40, "stake-" + crypto.randomUUID()); // into a contract the game server settles
</script>
```

Game server (holds `GAME_KEYS[gameId]`, never ships it to a browser):

```sh
H="Authorization: Game spawn-poker:$POKER_KEY"
curl -XPOST $HUB/v1/games/spawn-poker/whois  -H "$H" -d '{"token":"<player token>"}'            # who is this player?
curl -XPOST $HUB/v1/games/spawn-poker/earn   -H "$H" -d '{"uid":"GRD-1","n":50,"why":"won a hand","idem":"hand-881"}'
curl -XPOST $HUB/v1/games/spawn-poker/xp     -H "$H" -d '{"uid":"GRD-1","n":120}'                # or {"attr":"DEX","n":1}
curl -XPOST $HUB/v1/games/spawn-poker/settle -H "$H" -d '{"contract":"table-7","payouts":{"GRD-1":80}}'
curl -XPOST $HUB/v1/games/spawn-poker/cancel -H "$H" -d '{"contract":"table-8"}'
curl -XPOST $HUB/v1/games/spawn-poker/pack   -H "$H" -d '{"uid":"GRD-1","why":"finishing 3 holes"}'
```

Gold admin:

```sh
curl -XPOST $HUB/v1/admin/games/spawn-poker/fund -H "Authorization: Admin $ADMIN_KEY" -d '{"n":100000,"why":"season 1 pool"}'
curl -XPOST $HUB/v1/admin/drops/s1-poker-players -H "Authorization: Admin $ADMIN_KEY" -d '{"on":true}'
```

## API

| Who | Route | What |
| --- | --- | --- |
| anyone | `GET /v1/health`, `/v1/rules`, `/v1/games`, `/v1/drops` | Service state, merit rules, every game with its treasury and paid total, drops |
| player | `GET /v1/me`, `GET /v1/me/ledger` | Your account, your last 100 gold moves |
| player | `POST /v1/me/visit {game}` | Stamp a game; pays any studio drop you earned there |
| player | `POST /v1/me/spend {game,n,why,idem}` | Spend your own gold; it goes to that game's treasury |
| player | `POST /v1/me/stake {game,contract,n}` | Stake your own gold into a contract |
| game | `POST /v1/games/:id/whois {token}` | Resolve a player token to their Grudge ID |
| game | `POST /v1/games/:id/earn {uid,n,why,idem}` | Pay from this game's treasury |
| game | `POST /v1/games/:id/xp {uid,n}` or `{uid,attr,n}` | XP on the shared curve, or raise an attribute (cap 60) |
| game | `POST /v1/games/:id/settle {contract,payouts}`, `/cancel {contract}` | Close a contract |
| game | `POST /v1/games/:id/pack {uid,why}` | One of this game's 100 Nexus Nemesis packs |
| game or admin | `GET /v1/games/:id/ledger` | The game's treasury and last 100 moves |
| admin | `POST /v1/admin/games/:id/fund {n,why}`, `/v1/admin/drops/:id {on}` | Fill a treasury, turn a drop on or off |

Errors are `{ error, message }` with a fitting status (`401` sign in, `403` wrong key, `409` short / treasury empty / contract closed, `429` slow down).

## Files

- `server/rules.js` — the shared numbers, merit rules, drops, packs, limits
- `server/games.js` — every Grudge game (the hub's ids, with the old Spawn world ids kept)
- `server/hub.js` — every gold move, inside one store transaction
- `server/store.js` — memory, JSON file, or Postgres (advisory lock per document)
- `server/auth.js` — player, game and admin keys
- `server/app.js` — the HTTP door, CORS, rate limit, static files
- `public/` — the hub page and `sdk/grudge-hub.js`

## Not yet

- Moving existing Spawn purses over: a one-time import needs each player's Spawn `userId` linked to their Grudge ID.
- Live presence, friends and party (the SOCIAL tab) and multiplayer rooms: `packages/server` already has rooms and can sit next to this service.
