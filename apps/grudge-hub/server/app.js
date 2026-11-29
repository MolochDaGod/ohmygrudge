// The Grudge Hub's HTTP door: JSON API under /v1, the hub page and the browser SDK from public/.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { Hub, HubError } from "./hub.js";
import { Auth } from "./auth.js";
import { GAMES, publicGame, gameOf } from "./games.js";
import { RULES, CAP, ATTRS, START, PACKS } from "./rules.js";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };
const BODY_MAX = 16 * 1024;

// a small per-address token bucket: 120 calls a minute, bursts of 40
function limiter({ rate = 2, burst = 40 } = {}) {
  const b = new Map();
  return (ip, now) => {
    const s = b.get(ip) || { t: burst, at: now };
    s.t = Math.min(burst, s.t + ((now - s.at) / 1000) * rate); s.at = now;
    if (b.size > 20000) b.clear();
    b.set(ip, s);
    if (s.t < 1) return false;
    s.t -= 1; return true;
  };
}

async function body(req) {
  let size = 0; const parts = [];
  for await (const c of req) { size += c.length; if (size > BODY_MAX) throw new HubError(413, "too_big", "request body is too big"); parts.push(c); }
  if (!size) return {};
  try { const v = JSON.parse(Buffer.concat(parts).toString("utf8")); return v && typeof v === "object" ? v : {}; }
  catch { throw new HubError(400, "bad_json", "body must be JSON"); }
}

export function createHub({ store, env = process.env, now = () => Date.now(), fetch } = {}) {
  const hub = new Hub(store, { now }), auth = new Auth(env, { now, fetch }), allow = limiter();
  const origins = (env.HUB_ORIGINS || "*").split(",").map((s) => s.trim()).filter(Boolean);

  const routes = [
    ["GET", /^\/v1\/health$/, async () => ({ ok: true, service: "grudge-hub", auth: auth.mode, games: GAMES.length })],
    ["GET", /^\/v1\/rules$/, async () => ({ rules: RULES, cap: CAP, attrs: ATTRS, start: START, packs: PACKS.cap })],
    ["GET", /^\/v1\/games$/, async () => ({ games: await Promise.all(GAMES.map(async (g) => {
      const t = await hub.treasury(g.id); return { ...publicGame(g), treasury: t.treasury, paid: t.paid, packsLeft: PACKS.cap - t.packCount };
    })) })],
    ["GET", /^\/v1\/live$/, async () => hub.live()],
    ["GET", /^\/v1\/games\/([\w-]+)\/lobby$/, async ({ m }) => ({ game: publicGame(gameOf(m[1]) || {}), ...(await hub.lobby(m[1])) })],
    ["GET", /^\/v1\/drops$/, async () => ({ drops: (await hub.drops()).map(({ id, game, amount, why, on }) => ({ id, game, amount, why, on })) })],

    ["GET", /^\/v1\/me$/, async ({ h }) => ({ account: await hub.me(await auth.player(h)) })],
    ["POST", /^\/v1\/me\/visit$/, async ({ h, b }) => hub.visit(await auth.player(h), b.game)],
    ["POST", /^\/v1\/me\/spend$/, async ({ h, b }) => hub.spend(await auth.player(h), b)],
    ["POST", /^\/v1\/me\/stake$/, async ({ h, b }) => hub.escrow(await auth.player(h), b)],
    ["GET", /^\/v1\/me\/ledger$/, async ({ h }) => ({ ledger: await store.history((await auth.player(h)).uid, 100) })],

    ["POST", /^\/v1\/games\/([\w-]+)\/whois$/, async ({ h, b, m }) => { auth.game(h, m[1]); return { player: await auth.player(`Bearer ${b.token || ""}`) }; }],
    ["GET", /^\/v1\/games\/([\w-]+)\/ledger$/, async ({ h, m }) => { try { auth.game(h, m[1]); } catch { auth.isAdmin(h); } return { treasury: await hub.treasury(m[1]), ledger: await store.gameHistory(m[1], 100) }; }],
    ["POST", /^\/v1\/games\/([\w-]+)\/earn$/, async ({ h, b, m }) => hub.earn(auth.game(h, m[1]), b)],
    ["POST", /^\/v1\/games\/([\w-]+)\/xp$/, async ({ h, b, m }) => ({ account: await hub.xp(auth.game(h, m[1]), b) })],
    ["POST", /^\/v1\/games\/([\w-]+)\/settle$/, async ({ h, b, m }) => hub.settle(auth.game(h, m[1]), b)],
    ["POST", /^\/v1\/games\/([\w-]+)\/cancel$/, async ({ h, b, m }) => hub.cancel(auth.game(h, m[1]), b)],
    ["POST", /^\/v1\/games\/([\w-]+)\/pack$/, async ({ h, b, m }) => hub.pack(auth.game(h, m[1]), b)],

    ["POST", /^\/v1\/admin\/games\/([\w-]+)\/fund$/, async ({ h, b, m }) => { auth.isAdmin(h); return { treasury: await hub.fund(m[1], b) }; }],
    ["POST", /^\/v1\/admin\/drops\/([\w.-]+)$/, async ({ h, b, m }) => { auth.isAdmin(h); return { drops: await hub.setDrop(m[1], b.on) }; }],
  ];

  async function handle(req, res) {
    const url = new URL(req.url, "http://hub"), origin = req.headers.origin;
    const cors = origin && (origins.includes("*") || origins.includes(origin)) ? origin : origins.includes("*") ? "*" : "";
    const head = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(cors && {
      "Access-Control-Allow-Origin": cors, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", Vary: "Origin" }) };
    const send = (status, data) => { res.writeHead(status, head); res.end(JSON.stringify(data)); };
    if (req.method === "OPTIONS") { res.writeHead(204, head); return res.end(); }

    if (!url.pathname.startsWith("/v1/")) return serveStatic(url.pathname, res);
    const ip = (env.HUB_TRUST_PROXY === "1" && String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "?";
    if (!allow(ip, now())) return send(429, { error: "slow_down", message: "too many calls: wait a moment" });
    for (const [method, re, fn] of routes) {
      const m = re.exec(url.pathname);
      if (!m) continue;
      if (req.method !== method) continue;
      try { return send(200, await fn({ h: req.headers.authorization, b: method === "POST" ? await body(req) : {}, m, q: url.searchParams })); }
      catch (e) {
        if (e instanceof HubError) return send(e.status, { error: e.code, message: e.message });
        console.error("[grudge-hub]", req.method, url.pathname, e);
        return send(500, { error: "server", message: "something broke on the hub" });
      }
    }
    send(404, { error: "not_found", message: "no such route" });
  }

  async function serveStatic(path, res) {
    let rel;
    try { rel = normalize(decodeURIComponent(path === "/" ? "/index.html" : path)).replace(/^([/\\])+/, ""); }
    catch { res.writeHead(400, { "Content-Type": "text/plain" }); return res.end("bad path"); }
    const file = join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || rel.includes("..")) { res.writeHead(404); return res.end(); }
    try {
      const data = await readFile(file);
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
        ...(extname(file) === ".html" && { "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'self'; img-src 'self' data: https://www.spawn.co https://assets.grudge-studio.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://id.grudge-studio.com" }),
        ...(rel.startsWith("sdk/") && { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" }) });
      res.end(data);
    } catch { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("not found"); }
  }

  return { hub, auth, handle, server: () => createServer(handle) };
}
export { gameOf };
