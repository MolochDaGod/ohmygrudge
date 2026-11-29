// Who is calling. Three kinds of caller, three kinds of key:
//   a player   → their Grudge ID token (Authorization: Bearer …), checked by the Grudge ID service or a shared HS256 secret
//   a game     → its game key (Authorization: Game <gameId>:<key>), from GAME_KEYS; only a game's server holds it
//   the admin  → ADMIN_KEY (Authorization: Admin <key>)
// No key ever lives in a browser page. Dev tokens ("dev:<uid>:<name>") work only when HUB_DEV_AUTH=1 and not in production.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { HubError } from "./hub.js";

const same = (a, b) => {
  const x = createHash("sha256").update(String(a)).digest(), y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
};
const unauth = (msg = "sign in with Grudge ID") => new HubError(401, "unauthorized", msg);
const b64 = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

function verifyHs256(token, secret, now) {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  const head = JSON.parse(b64(h).toString());
  if (head.alg !== "HS256") return null;
  const want = createHmac("sha256", secret).update(`${h}.${p}`).digest();
  const got = b64(s);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const c = JSON.parse(b64(p).toString());
  if (c.exp != null && !(Number(c.exp) * 1000 > now)) return null;
  if (c.nbf != null && !(Number(c.nbf) * 1000 <= now + 30_000)) return null; // not valid yet (30 s clock skew allowed)
  return c;
}
const identityOf = (c) => {
  const uid = c?.grudgeId ?? c?.grudge_id ?? c?.uid ?? c?.userId ?? c?.id ?? c?.sub;
  if (!uid) return null;
  return { uid: String(uid).slice(0, 120), name: String(c.username ?? c.displayName ?? c.name ?? "").slice(0, 40) };
};

export class Auth {
  constructor(env = process.env, { fetch: f = globalThis.fetch, now = () => Date.now() } = {}) {
    this.introspect = env.GRUDGE_ID_INTROSPECT_URL || "";
    this.secret = env.GRUDGE_ID_JWT_SECRET || "";
    this.dev = env.HUB_DEV_AUTH === "1" && env.NODE_ENV !== "production";
    this.admin = env.ADMIN_KEY || "";
    this.games = env.GAME_KEYS ? JSON.parse(env.GAME_KEYS) : {};
    this.fetch = f; this.now = now; this.cache = new Map();
    if (this.admin && this.admin.length < 24) throw new Error("ADMIN_KEY must be at least 24 characters");
  }
  get mode() { return [this.introspect && "grudge-id", this.secret && "jwt", this.dev && "dev"].filter(Boolean); }

  async player(header) {
    const m = /^Bearer\s+(.+)$/i.exec(header || "");
    if (!m || m[1].length > 8000) throw unauth();
    const token = m[1].trim();
    if (this.dev && token.startsWith("dev:")) {
      const [, uid, name] = token.split(":");
      if (uid) return { uid: `dev-${uid}`, name: name || uid };
    }
    if (this.secret && token.split(".").length === 3) {
      try { const id = identityOf(verifyHs256(token, this.secret, this.now())); if (id) return id; } catch {}
    }
    if (this.introspect) {
      const hit = this.cache.get(token);
      if (hit && hit.until > this.now()) return hit.id;
      let r;
      try { r = await this.fetch(this.introspect, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } }); }
      catch { throw new HubError(503, "id_down", "Grudge ID can't be reached right now"); }
      if (!r.ok && r.status !== 401 && r.status !== 403) throw new HubError(503, "id_down", "Grudge ID can't check sign-ins right now");
      if (r.ok) {
        const body = await r.json().catch(() => null), id = identityOf(body?.user ?? body);
        if (id) {
          if (this.cache.size > 5000) this.cache.clear();
          this.cache.set(token, { id, until: this.now() + 60_000 });
          return id;
        }
      }
    }
    throw unauth("that sign-in has expired: sign in with Grudge ID again");
  }
  game(header, gameId) {
    const m = /^Game\s+([\w-]+):(.+)$/i.exec(header || "");
    if (!m || m[1] !== gameId || !this.games[gameId] || !same(m[2], this.games[gameId])) throw new HubError(403, "not_this_game", "this call needs that game's own key, from its server");
    return gameId;
  }
  isAdmin(header) {
    const m = /^Admin\s+(.+)$/i.exec(header || "");
    if (!this.admin || !m || !same(m[1], this.admin)) throw new HubError(403, "not_admin", "only the gold admin can do that");
    return true;
  }
}
