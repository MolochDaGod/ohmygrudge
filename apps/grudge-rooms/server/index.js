// grudge-rooms: an HTTP health check and one WebSocket endpoint, /rooms. Configure with environment variables:
//   PORT                     where to listen (default 8790)
//   ROOMS_ORIGINS            pages allowed to open rooms, comma-separated (default https://build.grudge-studio.com)
//   GRUDGE_ID_INTROSPECT_URL / GRUDGE_ID_JWT_SECRET   how player sign-ins are checked (as the Grudge Hub does)
//   HUB_URL, HUB_GAME_KEY    the Grudge Hub and build-a-grudge's game key, to pay out gold (optional)
//   HUB_DEV_AUTH=1           accept dev:<uid>:<name> tokens (never in production)
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { WebSocketServer } from "ws";
import RAPIER from "../../build-a-grudge/vendor/rapier/rapier.mjs";
import { Auth } from "../../grudge-hub/server/auth.js";
import { Rooms, hubPayer } from "./rooms.js";

if (existsSync(new URL("../.env", import.meta.url))) {
  for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export async function startServer({ port = Number(process.env.PORT || 8790), env = process.env, log = console.log } = {}) {
  await RAPIER.init({});
  const auth = new Auth(env);
  if (!auth.mode.length) throw new Error("no way to check sign-ins: set GRUDGE_ID_INTROSPECT_URL or GRUDGE_ID_JWT_SECRET (or HUB_DEV_AUTH=1 for local testing)");
  const origins = new Set((env.ROOMS_ORIGINS || "https://build.grudge-studio.com").split(",").map((s) => s.trim()).filter(Boolean));
  const rooms = new Rooms({ RAPIER, auth, pay: hubPayer({ url: env.HUB_URL, key: env.HUB_GAME_KEY }), log });

  const http = createServer((req, res) => {
    if (req.url === "/health") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ ok: true, ...rooms.stats(), auth: auth.mode, payouts: !!rooms.pay })); }
    res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Grudge rooms: connect a WebSocket to /rooms");
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  http.on("upgrade", (req, socket, head) => {
    const origin = req.headers.origin || "";
    if (new URL(req.url, "http://x").pathname !== "/rooms" || (origins.size && !origins.has(origin) && !origins.has("*"))) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws) => {
    let room = null, uid = null, joining = false;
    const fail = (why) => { try { ws.send(JSON.stringify({ t: "error", error: why })); ws.close(4001, why.slice(0, 100)); } catch {} };
    const hello = setTimeout(() => { if (!room) fail("join within 10 seconds"); }, 10_000);
    ws.on("message", async (data) => {
      let msg; try { msg = JSON.parse(String(data)); } catch { return fail("that wasn't JSON"); }
      if (room) return room.hear(uid, msg);
      if (joining) return;
      joining = true;
      try { room = await rooms.join(ws, msg); uid = [...room.players].find(([, p]) => p.sock === ws)?.[0]; clearTimeout(hello); }
      catch (e) { fail(e.message || "couldn't join"); }
      finally { joining = false; }
    });
    ws.on("close", () => { clearTimeout(hello); if (room && uid) room.leave(uid, ws); });
  });

  await new Promise((ok) => http.listen(port, ok));
  log(`grudge-rooms on :${http.address().port} · sign-ins: ${auth.mode.join(", ")} · payouts: ${rooms.pay ? "on" : "off"} · origins: ${[...origins].join(" ")}`);
  return { http, wss, rooms, port: http.address().port, close: () => new Promise((ok) => { rooms.shutdown(); wss.close(); http.close(ok); }) };
}

if (import.meta.url === `file://${process.argv[1]}`) startServer().catch((e) => { console.error(e.message); process.exit(1); });
