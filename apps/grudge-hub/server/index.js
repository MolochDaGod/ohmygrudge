// node server/index.js — starts the Grudge Hub on PORT (default 8787).
import { createHub } from "./app.js";
import { openStore } from "./store.js";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env"); // values already in the environment win

const store = await openStore();
const { server, auth } = createHub({ store });
const port = Number(process.env.PORT || 8787);
const s = server().listen(port, () => {
  console.log(`[grudge-hub] listening on :${port} · store ${store.constructor.name} · sign-in ${auth.mode.join(", ") || "NONE (set GRUDGE_ID_INTROSPECT_URL or GRUDGE_ID_JWT_SECRET)"}`);
});
const stop = () => s.close(async () => { await store.close(); process.exit(0); });
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
