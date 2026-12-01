# grudge-rooms

Grudge Studio's room server. Every Build a Grudge world is a live room, the way Spawn runs a world on its servers:

- The server runs the world's own simulation (`apps/build-a-grudge/js/sim.js`: Rapier physics, people's rules, combat, the quest) at 60 steps a second.
- Each player's page sends its input and gets everyone's state 20 times a second. The page runs the same file to predict its own hero, so moving answers at once, and corrects only the gap between its guess and the server for the same input number.
- A room's key is the hash of the cleaned world spec, so everyone who opens the same world is in the same room. A room holds 8 players; a full room opens a twin.
- Players sign in with Grudge ID. When a room is won, each player's gold is paid into their Grudge Hub purse by this server, with the game key only a server holds, once per player per round. A new round starts 8 s after a world ends.

## Run it

```sh
cd apps/grudge-rooms && npm install
HUB_DEV_AUTH=1 ROOMS_ORIGINS=http://localhost:8811 npm start   # dev:<uid>:<name> tokens, local testing only
npm test
```

| Variable | |
| --- | --- |
| `PORT` | default 8790 |
| `ROOMS_ORIGINS` | pages allowed to open rooms, comma-separated (default `https://build.grudge-studio.com`) |
| `GRUDGE_ID_INTROSPECT_URL` or `GRUDGE_ID_JWT_SECRET` | how sign-ins are checked, as in the Grudge Hub |
| `HUB_URL`, `HUB_GAME_KEY` | the Grudge Hub and build-a-grudge's game key, for gold payouts (optional) |
| `HUB_DEV_AUTH=1` | accept dev tokens; never in production |

`GET /health` reports rooms, players, the sign-in method and whether payouts are on.

## Deploy (Railway)

1. New service from this repository. Set the config file path to `apps/grudge-rooms/railway.json`; it builds `apps/grudge-rooms/Dockerfile` from the repository root.
2. Set `GRUDGE_ID_INTROSPECT_URL` (or `GRUDGE_ID_JWT_SECRET`), and `HUB_URL` and `HUB_GAME_KEY` once the Grudge Hub is up.
3. Point `rooms.grudge-studio.com` at the service.
4. In `apps/build-a-grudge/index.html`, set `<meta name="grudge-rooms" content="wss://rooms.grudge-studio.com/rooms">`. Until then every world is played alone. The page's CSP already allows that address.
