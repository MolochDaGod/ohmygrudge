import { test } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import RAPIER from "../../build-a-grudge/vendor/rapier/rapier.mjs";
import { startServer } from "../server/index.js";
import { Rooms, cleanInput, roomKey } from "../server/rooms.js";
import { clean } from "../../build-a-grudge/js/worldspec.js";

await RAPIER.init({});
const ORIGIN = "http://play.test";
const world = (extra = {}) => ({ title: "Test Ford", biome: "meadow", hero: "human", seed: 42, size: 100, hills: 0, water: 0, scatter: { trees: 0, rocks: 0, bushes: 0, crates: 2 }, places: [], folk: [], ...extra });

function client(port, { origin = ORIGIN } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/rooms`, { headers: { origin } });
  const got = [];
  const waiters = [];
  ws.on("message", (d) => { const m = JSON.parse(String(d)); got.push(m); for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.ok(m); } });
  const next = (pred, ms = 5000) => new Promise((ok, no) => { const hit = got.find(pred); if (hit) { got.splice(got.indexOf(hit), 1); return ok(hit); } const w = { pred, ok }; waiters.push(w); setTimeout(() => no(new Error("timed out waiting")), ms); });
  const opened = new Promise((ok, no) => { ws.on("open", ok); ws.on("error", no); ws.on("unexpected-response", (_, r) => no(new Error(`refused ${r.statusCode}`))); });
  const closed = new Promise((ok) => ws.on("close", (code, why) => ok({ code, why: String(why) })));
  return { ws, got, next, opened, closed, send: (m) => ws.send(JSON.stringify(m)) };
}

test("two players share one world: each sees the other move, and leaving takes a hero out", async () => {
  const srv = await startServer({ port: 0, env: { HUB_DEV_AUTH: "1", ROOMS_ORIGINS: ORIGIN }, log: () => {} });
  try {
    const a = client(srv.port), b = client(srv.port);
    await Promise.all([a.opened, b.opened]);
    a.send({ t: "join", token: "dev:ann:Ann", world: world() });
    const wa = await a.next((m) => m.t === "welcome");
    b.send({ t: "join", token: "dev:bo:Bo", world: world() });
    const wb = await b.next((m) => m.t === "welcome");
    assert.equal(wa.room, wb.room, "same world, same room");
    assert.equal(wa.you, "dev-ann"); assert.deepEqual(wb.names, { "dev-ann": "Ann", "dev-bo": "Bo" });
    const s0 = await b.next((m) => m.t === "snap" && m.heroes.length === 2);
    const annAt = (s) => s.heroes.find((h) => h[0] === "dev-ann");
    for (let i = 1; i <= 30; i++) { a.send({ t: "input", seq: i, x: 1, z: 0 }); await new Promise((r) => setTimeout(r, 20)); }
    const s1 = await b.next((m) => m.t === "snap" && annAt(m)[1] - annAt(s0)[1] > 2);
    assert.ok(annAt(s1)[10] > 0, "the snapshot says which input it has applied");
    a.ws.close();
    await b.next((m) => m.t === "left" && m.who === "dev-ann");
    b.got.length = 0; // older snapshots still queued from before Ann left
    const s2 = await b.next((m) => m.t === "snap");
    assert.deepEqual(s2.heroes.map((x) => x[0]), ["dev-bo"]);
    b.ws.close();
  } finally { await srv.close(); }
});

test("a room refuses strangers: no sign-in, another site, a world too big, a flood of inputs", async () => {
  const srv = await startServer({ port: 0, env: { HUB_DEV_AUTH: "1", ROOMS_ORIGINS: ORIGIN }, log: () => {} });
  try {
    const bad = client(srv.port); await bad.opened;
    bad.send({ t: "join", token: "nope", world: world() });
    assert.match((await bad.next((m) => m.t === "error")).error, /sign in/i);
    await assert.rejects(client(srv.port, { origin: "https://evil.example" }).opened, /403/);
    const big = client(srv.port); await big.opened;
    big.send({ t: "join", token: "dev:x:X", world: world({ title: "x".repeat(40_000) }) });
    assert.match((await big.next((m) => m.t === "error")).error, /too big/);
    // MED (cleanInput numeric-string): cleanInput rejects non-number types and clamps to [-1,1]; pass
    // numeric -3 (not string "-3") so the clamp produces z: -1 as expected.
    assert.deepEqual(cleanInput({ x: 9, z: -3, run: 1, attack: -2, seq: 1.5, evil: "rm" }), { x: 1, z: -1, run: true, jump: false, attack: 0, seq: 0 });
  } finally { await srv.close(); }
});

// A room driven by hand: fake sockets and a fake clock, so a whole round runs in milliseconds.
function handRoom(spec, pay) {
  let now = 0; const loops = [];
  const timers = { setInterval: (fn) => { loops.push(fn); return loops.length - 1; }, clearInterval: (i) => { loops[i] = null; } };
  const rooms = new Rooms({ RAPIER, auth: { player: async (h) => { const t = h.slice(7); return { uid: t, name: t }; } }, pay, now: () => now, timers });
  const sock = () => { const s = { readyState: 1, sent: [], send: (m) => s.sent.push(JSON.parse(m)), close() { s.readyState = 3; } }; return s; };
  return { rooms, sock, run: (steps, every) => { for (let i = 0; i < steps; i++) { now += 1000 / 60; every?.(); for (const l of loops) l?.(); } }, at: () => now };
}

test("winning a room pays each player's gold once, through the hub, then a new round starts", async () => {
  const paid = [];
  const h = handRoom(null, async (p) => { paid.push(p); return { gold: 1000 + p.n }; });
  const spec = world({ goal: { type: "defeat" }, folk: [{ race: "orc", count: 2, mood: "hostile" }] });
  const s1 = h.sock(), s2 = h.sock();
  const room = await h.rooms.join(s1, { t: "join", token: "ann", world: spec });
  await h.rooms.join(s2, { t: "join", token: "bo", world: spec });
  assert.equal(room.key, roomKey(clean(spec)));
  let n = 0;
  // both heroes swing at whoever is nearest, until the raiders are down
  h.run(60 * 40, () => {
    if (room.sim.state().over) return;
    n++;
    for (const [uid] of room.players) {
      const me = room.sim.heroes.find((x) => x.id === uid), foe = room.sim.folk.filter((a) => !a.dead).sort((a, b) => Math.hypot(a.now.x - me.now.x, a.now.z - me.now.z) - Math.hypot(b.now.x - me.now.x, b.now.z - me.now.z))[0];
      if (foe) room.hear(uid, { t: "input", x: foe.now.x - me.now.x, z: foe.now.z - me.now.z, attack: Math.floor(n / 30), seq: n });
    }
  });
  await new Promise((r) => setImmediate(r));
  const total = paid.reduce((s, p) => s + p.n, 0);
  assert.equal(total, 10, "two raiders, 5 gold each, paid to whoever struck them down");
  // MED (payout-key regex): actual format is room:<16-hex-key>:<8-hex-nonce>:<round>:<uid>;
  // regex must match the nonce segment between the room key and the round number.
  assert.ok(paid.every((p) => /^room:[0-9a-f]{16}:[0-9a-f]{8}:1:/.test(p.idem)), "one payout key per player per round");
  assert.ok(s1.sent.some((m) => m.t === "paid") || s2.sent.some((m) => m.t === "paid"));
  assert.equal(room.round, 2, "a fresh round after the rest");
  h.run(60 * 10);
  assert.equal(paid.reduce((s, p) => s + p.n, 0), 10, "nothing paid twice");
});

test("the same player in a second tab takes over one hero, and a full room opens a twin", async () => {
  const h = handRoom(null, null);
  const spec = world();
  const first = h.sock(), again = h.sock();
  const room = await h.rooms.join(first, { t: "join", token: "ann", world: spec });
  await h.rooms.join(again, { t: "join", token: "ann", world: spec });
  assert.equal(room.sim.heroes.length, 1); assert.equal(first.readyState, 3);
  room.leave("ann", first); // the old tab closing later must not remove the new tab's hero
  assert.equal(room.sim.heroes.length, 1);
  for (let i = 0; i < 7; i++) await h.rooms.join(h.sock(), { t: "join", token: `p${i}`, world: spec });
  const twin = await h.rooms.join(h.sock(), { t: "join", token: "late", world: spec });
  assert.notEqual(twin, room); assert.equal(twin.key, `${room.key}-2`);
});
