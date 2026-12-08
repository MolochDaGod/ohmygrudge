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
  // HIGH: unhandled "error" on the server-level wss terminates the Node process when a client sends a
  // frame larger than maxPayload or with an invalid opcode.  Register the listener before the first
  // connection can arrive.
  wss.on("error", (err) => log(`wss error: ${err.message}`));

  http.on("upgrade", (req, socket, head) => {
    const origin = req.headers.origin || "";
    // HIGH: new URL() throws a TypeError for malformed upgrade targets like "//[" – that would crash the
    // process because the upgrade handler runs outside any try/catch.  Wrap it and reject bad requests.
    let pathname;
    try { pathname = new URL(req.url || "", "http://x").pathname; } catch { socket.write("HTTP/1.1 400 Bad Request\r\n\r\n"); return socket.destroy(); }
    if (pathname !== "/rooms" || (origins.size && !origins.has(origin) && !origins.has("*"))) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws) => {
    // MED: an individual socket can emit "error" (e.g. invalid UTF-8 frame) which, without a listener,
    // propagates to the process's uncaughtException handler and can terminate the server.
    ws.on("error", (err) => log(`ws error: ${err.message}`));

    let room = null, uid = null, joining = false;
    const fail = (why) => { try { ws.send(JSON.stringify({ t: "error", error: why })); ws.close(4001, why.slice(0, 100)); } catch {} };
    const hello = setTimeout(() => { if (!room) fail("join within 10 seconds"); }, 10_000);
    ws.on("message", async (data) => {
      let msg; try { msg = JSON.parse(String(data)); } catch { return fail("that wasn't JSON"); }
      // MED: room.hear() must be guarded with try/catch – an unhandled throw from hear() (e.g. from a
      // malformed message field) becomes an unhandled rejection that can terminate the process.
      if (room) { try { room.hear(uid, msg); } catch (e) { log(`hear error: ${e.message}`); } return; }
      if (joining) return;
      joining = true;
      try { room = await rooms.join(ws, msg); uid = [...room.players].find(([, p]) => p.sock === ws)?.[0]; clearTimeout(hello); }
      catch (e) { fail(e.message || "couldn't join"); }
      finally { joining = false; }
      // HIGH (ghost hero): the socket may have closed while rooms.join() was awaiting token
      // introspection.  By the time we get here room.players already has our entry; if the close event
      // already fired (room was null then, so leave() was a no-op) we must evict the slot ourselves.
      if (uid && room && ws.readyState !== 1 /* OPEN */) room.leave(uid, ws);
    });
    ws.on("close", () => { clearTimeout(hello); if (room && uid) room.leave(uid, ws); });
  });

  await new Promise((ok) => http.listen(port, ok));
  log(`grudge-rooms on :${http.address().port} · sign-ins: ${auth.mode.join(", ")} · payouts: ${rooms.pay ? "on" : "off"} · origins: ${[...origins].join(" ")}`);
  return { http, wss, rooms, port: http.address().port, close: () => new Promise((ok) => { rooms.shutdown(); wss.close(); http.close(ok); }) };
}

if (import.meta.url === `file://${process.argv[1]}`) startServer().catch((e) => { console.error(e.message); process.exit(1); });
