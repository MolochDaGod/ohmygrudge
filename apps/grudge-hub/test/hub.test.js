import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import { createHub } from "../server/app.js";
import { MemoryStore } from "../server/store.js";

const ADMIN = "admin-key-that-is-long-enough-123";
const env = { HUB_DEV_AUTH: "1", ADMIN_KEY: ADMIN, GAME_KEYS: JSON.stringify({ "spawn-poker": "poker-secret", "nexus-nemesis": "nn-secret" }), GRUDGE_ID_JWT_SECRET: "jwt-secret" };

async function boot(extra = {}) {
  let clock = 1_000_000;
  const store = new MemoryStore();
  const app = createHub({ store, env: { ...env, ...extra }, now: () => clock });
  const srv = app.server().listen(0);
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, auth, body) => {
    const r = await fetch(base + path, { method, headers: { ...(auth && { Authorization: auth }), "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { call, base, store, app, tick: (ms) => (clock += ms), close: () => new Promise((r) => srv.close(r)) };
}
const P = (u) => `Bearer dev:${u}:${u}`;
const G = (g, k) => `Game ${g}:${k}`;
const A = `Admin ${ADMIN}`;

test("a new player starts on the shared numbers and needs no game to exist", async () => {
  const h = await boot();
  const me = await h.call("GET", "/v1/me", P("ann"));
  assert.equal(me.account.uid, "dev-ann");
  assert.equal(me.account.gold, 0);
  assert.equal(me.account.level, 1);
  assert.equal(me.account.attrs.STR, 10);
  assert.equal((await h.call("GET", "/v1/me")).status, 401);
  await h.close();
});

test("a game pays only from a treasury the admin filled, only with its own key, and an idem key pays once", async () => {
  const h = await boot();
  await h.call("POST", "/v1/me/visit", P("ann"), { game: "spawn-poker" });
  const earn = { uid: "dev-ann", n: 50, why: "won a hand", idem: "hand-1" };
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/earn", P("ann"), earn)).status, 403, "a player can't pay themselves");
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/earn", G("nexus-nemesis", "nn-secret"), earn)).status, 403, "another game's key can't pay here");
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), earn)).error, "treasury_empty");
  assert.equal((await h.call("POST", "/v1/admin/games/spawn-poker/fund", G("spawn-poker", "poker-secret"), { n: 70 })).status, 403);
  await h.call("POST", "/v1/admin/games/spawn-poker/fund", A, { n: 70 });
  const a = await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), earn);
  const b = await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), earn);
  assert.equal(a.gold, 50); assert.equal(b.gold, 50); assert.equal(b.replay, true);
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), { ...earn, idem: "hand-2" })).error, "treasury_empty", "20 left, 50 asked");
  const me = await h.call("GET", "/v1/me", P("ann"));
  assert.equal(me.account.gold, 50);
  const led = await h.call("GET", "/v1/me/ledger", P("ann"));
  assert.equal(led.ledger.length, 1);
  await h.close();
});

test("spending can't go below zero and refills the game's treasury", async () => {
  const h = await boot();
  await h.call("POST", "/v1/me/visit", P("bo"), { game: "spawn-poker" });
  await h.call("POST", "/v1/admin/games/spawn-poker/fund", A, { n: 100 });
  await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), { uid: "dev-bo", n: 30 });
  assert.equal((await h.call("POST", "/v1/me/spend", P("bo"), { game: "spawn-poker", n: 31 })).error, "short");
  const s = await h.call("POST", "/v1/me/spend", P("bo"), { game: "spawn-poker", n: 20, why: "club upgrade" });
  assert.equal(s.gold, 10);
  const g = (await h.call("GET", "/v1/games")).games.find((x) => x.id === "spawn-poker");
  assert.equal(g.treasury, 90);
  assert.equal((await h.call("POST", "/v1/me/spend", P("bo"), { game: "spawn-poker", n: -5 })).error, "bad_amount");
  assert.equal((await h.call("POST", "/v1/me/spend", P("bo"), { game: "spawn-poker", n: 1.5 })).error, "bad_amount", "fractions are refused, not rounded");
  await h.close();
});

test("a drop pays once, only to a player who had played there before, never past the cap", async () => {
  const h = await boot();
  const first = await h.call("POST", "/v1/me/visit", P("cy"), { game: "nexus-nemesis" });
  assert.deepEqual(first.rewards, [], "new here: nothing");
  const ann0 = await h.call("POST", "/v1/me/visit", P("dee"), { game: "nexus-nemesis" });
  assert.equal(ann0.account.drops["s1-nexus-duelists"], 0);
  const again = await h.call("POST", "/v1/me/visit", P("dee"), { game: "nexus-nemesis" });
  assert.deepEqual(again.rewards, [], "the drop was already recorded at 0");
  // a dormant drop turned on later pays a returning player
  await h.call("POST", "/v1/me/visit", P("eve"), { game: "spawn-poker" });
  assert.equal((await h.call("POST", "/v1/admin/drops/s1-poker-players", A, { on: true })).status, 200);
  const r = await h.call("POST", "/v1/me/visit", P("eve"), { game: "spawn-poker" });
  assert.equal(r.rewards[0].n, 25000);
  assert.equal(r.account.gold, 25000);
  assert.equal((await h.call("POST", "/v1/me/visit", P("eve"), { game: "spawn-poker" })).rewards.length, 0);
  await h.close();
});

test("a contract takes stakes only from the players and pays out no more than the pot", async () => {
  const h = await boot();
  const pk = G("spawn-poker", "poker-secret");
  await h.call("POST", "/v1/admin/games/spawn-poker/fund", A, { n: 1000 });
  for (const u of ["fi", "gu"]) { await h.call("POST", "/v1/me/visit", P(u), { game: "spawn-poker" }); await h.call("POST", "/v1/games/spawn-poker/earn", pk, { uid: `dev-${u}`, n: 100 }); }
  await h.call("POST", "/v1/me/stake", P("fi"), { game: "spawn-poker", contract: "table-7", n: 40 });
  await h.call("POST", "/v1/me/stake", P("gu"), { game: "spawn-poker", contract: "table-7", n: 40, idem: "gu-7" });
  assert.equal((await h.call("POST", "/v1/me/stake", P("gu"), { game: "spawn-poker", contract: "table-7", n: 40, idem: "gu-7" })).replay, true, "a retried stake is taken once");
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/settle", pk, { contract: "table-7", payouts: { "dev-fi": 81 } })).error, "over_pot");
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/settle", pk, { contract: "table-7", payouts: { "dev-zed": 1 } })).error, "bad_payout");
  const s = await h.call("POST", "/v1/games/spawn-poker/settle", pk, { contract: "table-7", payouts: { "dev-fi": 80 } });
  assert.equal(s.contract.state, "settled");
  assert.equal((await h.call("GET", "/v1/me", P("fi"))).account.gold, 140);
  assert.equal((await h.call("GET", "/v1/me", P("gu"))).account.gold, 60);
  assert.equal((await h.call("POST", "/v1/games/spawn-poker/settle", pk, { contract: "table-7", payouts: { "dev-fi": 80 } })).error, "closed", "no double pay");
  // cancel returns every stake
  await h.call("POST", "/v1/me/stake", P("gu"), { game: "spawn-poker", contract: "table-8", n: 60 });
  await h.call("POST", "/v1/games/spawn-poker/cancel", pk, { contract: "table-8" });
  assert.equal((await h.call("GET", "/v1/me", P("gu"))).account.gold, 60);
  await h.close();
});

test("concurrent earns with one idem key pay once", async () => {
  const h = await boot();
  const pk = G("spawn-poker", "poker-secret");
  await h.call("POST", "/v1/me/visit", P("hal"), { game: "spawn-poker" });
  await h.call("POST", "/v1/admin/games/spawn-poker/fund", A, { n: 1000 });
  await Promise.all(Array.from({ length: 10 }, () => h.call("POST", "/v1/games/spawn-poker/earn", pk, { uid: "dev-hal", n: 10, idem: "same" })));
  assert.equal((await h.call("GET", "/v1/me", P("hal"))).account.gold, 10);
  await h.close();
});

test("xp levels on the shared curve; packs are one per account and stop at 100", async () => {
  const h = await boot();
  const nn = G("nexus-nemesis", "nn-secret");
  await h.call("POST", "/v1/me/visit", P("ivy"), { game: "nexus-nemesis" });
  const x = await h.call("POST", "/v1/games/nexus-nemesis/xp", nn, { uid: "dev-ivy", n: 300 });
  assert.equal(x.account.level, 2); assert.equal(x.account.xp, 41);
  assert.equal((await h.call("POST", "/v1/games/nexus-nemesis/xp", nn, { uid: "dev-ivy", attr: "DEX", n: 2 })).account.attrs.DEX, 12);
  const p1 = await h.call("POST", "/v1/games/nexus-nemesis/pack", nn, { uid: "dev-ivy", why: "a duel" });
  assert.equal(p1.pack.n, 1); assert.equal(p1.left, 99);
  assert.equal((await h.call("POST", "/v1/games/nexus-nemesis/pack", nn, { uid: "dev-ivy" })).reason, "already_has_one");
  await h.close();
});

test("an HS256 Grudge ID token signs a player in; a forged one does not", async () => {
  const h = await boot({ HUB_DEV_AUTH: "0" });
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = enc({ alg: "HS256", typ: "JWT" }), body = enc({ grudgeId: "GRD-1", username: "Racalvin", exp: 9e9 });
  const sig = (k) => createHmac("sha256", k).update(`${head}.${body}`).digest("base64url");
  assert.equal((await h.call("GET", "/v1/me", `Bearer ${head}.${body}.${sig("jwt-secret")}`)).account.name, "Racalvin");
  assert.equal((await h.call("GET", "/v1/me", `Bearer ${head}.${body}.${sig("wrong")}`)).status, 401);
  assert.equal((await h.call("GET", "/v1/me", P("ann"))).status, 401, "dev tokens off");
  const later = enc({ grudgeId: "GRD-1", exp: 9e9, nbf: 9e9 }), ls = createHmac("sha256", "jwt-secret").update(`${head}.${later}`).digest("base64url");
  assert.equal((await h.call("GET", "/v1/me", `Bearer ${head}.${later}.${ls}`)).status, 401, "not valid before nbf");
  for (const exp of [0, 1, "soon"]) {
    const old = enc({ grudgeId: "GRD-1", exp }), s = createHmac("sha256", "jwt-secret").update(`${head}.${old}`).digest("base64url");
    assert.equal((await h.call("GET", "/v1/me", `Bearer ${head}.${old}.${s}`)).status, 401, `exp ${exp} is not valid`);
  }
  await h.close();
});

test("the page and SDK are served, and paths can't climb out of public/", async () => {
  const h = await boot();
  const page = await fetch(h.base + "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /play every Grudge Studio game/);
  const sdk = await fetch(h.base + "/sdk/grudge-hub.js");
  assert.equal(sdk.headers.get("access-control-allow-origin"), "*");
  const raw = (path) => new Promise((ok) => http.get(h.base + "/", { path }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(await raw("/../server/auth.js"), 404, "a literal .. never reaches outside public/");
  assert.equal((await fetch(h.base + "/..%2fpackage.json")).status, 404);
  assert.equal((await fetch(h.base + "/%E0%A4%A")).status, 400, "a malformed escape is refused, not fatal");
  assert.equal((await fetch(h.base + "/v1/health")).status, 200, "and the server is still up");
  await h.close();
});

test("a Grudge ID outage is a 503, not a sign-out", async () => {
  const store = new MemoryStore();
  const app = createHub({ store, env: { GRUDGE_ID_INTROSPECT_URL: "https://id.example/me" }, fetch: async () => new Response("busy", { status: 503 }) });
  const srv = app.server().listen(0); await new Promise((r) => srv.once("listening", r));
  const r = await fetch(`http://127.0.0.1:${srv.address().port}/v1/me`, { headers: { Authorization: "Bearer abc.def.ghi" } });
  assert.equal(r.status, 503);
  await new Promise((r) => srv.close(r));
});

test("a file store that fails to write applies nothing", async () => {
  const { FileStore } = await import("../server/store.js");
  const { mkdtempSync } = await import("node:fs"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const s = new FileStore(join(mkdtempSync(join(tmpdir(), "hub-")), "hub.json"));
  await s.tx(async (t) => { await t.put("account", "a", { gold: 10 }); });
  s.saved = () => { throw new Error("ENOSPC"); };
  await assert.rejects(s.tx(async (t) => { await t.put("account", "a", { gold: 0 }); await t.ledger({ uid: "a", delta: -10, at: 1 }); }), /ENOSPC/);
  assert.equal((await s.read("account", "a")).gold, 10);
  assert.equal(s.rows.length, 0);
});

test("the front page reads who is online, where they are, and each game's lobby and top earners", async () => {
  const h = await boot();
  await h.call("POST", "/v1/admin/games/spawn-poker/fund", A, { n: 500 });
  await h.call("POST", "/v1/me/visit", P("kay"), { game: "spawn-poker" });
  await h.call("POST", "/v1/me/visit", P("lou"), { game: "spawn-poker" });
  await h.call("POST", "/v1/me/visit", P("max"), { game: "grudge-links" });
  await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), { uid: "dev-lou", n: 90 });
  await h.call("POST", "/v1/games/spawn-poker/earn", G("spawn-poker", "poker-secret"), { uid: "dev-kay", n: 30 });
  const live = await h.call("GET", "/v1/live");
  assert.equal(live.online, 3);
  assert.equal(live.playing["spawn-poker"], 2);
  assert.equal(live.feed[0].name, "max");
  assert.equal(live.feed.some((f) => "uid" in f), false, "the feed carries names, never ids");
  const lob = await h.call("GET", "/v1/games/spawn-poker/lobby");
  assert.deepEqual(lob.here.map((p) => p.name).sort(), ["kay", "lou"]);
  assert.deepEqual(lob.top.map((r) => [r.name, r.earned]), [["lou", 90], ["kay", 30]]);
  assert.equal(lob.game.cover.startsWith("https://"), true);
  h.tick(11 * 60_000);
  assert.equal((await h.call("GET", "/v1/live")).online, 0, "ten quiet minutes and you're not online");
  assert.equal((await h.call("GET", "/v1/games/nope/lobby")).status, 404);
  await h.close();
});
