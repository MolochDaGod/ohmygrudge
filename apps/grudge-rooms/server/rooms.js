// Rooms: every Build a Grudge world is a live room, the way Spawn runs a world. The server runs the world's own
// simulation (apps/build-a-grudge/js/sim.js: Rapier physics, people's rules, combat, the quest) at 60 steps a
// second, takes each player's input, and sends everyone the state 20 times a second. A player's browser runs the
// same file to predict its own hero, so movement answers at once and the server still decides what happens.
//
// Gold: what a player earns in a room is paid into their Grudge Hub purse by this server, with the game key only a
// server holds, once per player per round. A browser can't pay itself.
import { createHash } from "node:crypto";
import { createSim, STEP } from "../../build-a-grudge/js/sim.js";
import { clean } from "../../build-a-grudge/js/worldspec.js";

export const LIMITS = { players: 8, specBytes: 32_000, inputsPerSecond: 90, idleRoomMs: 30_000, roundRestMs: 8_000, nameLength: 24 };
const SEND_EVERY = 3; // steps between snapshots: 60 / 3 = 20 a second
const GAME_ID = "build-a-grudge";

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };
const whole = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n >= 0 ? n : 0; };

/** What a player may send: a direction, run, jump, a press count for strikes, and their input number. */
export function cleanInput(m) {
  return { x: num(m.x, -1, 1), z: num(m.z, -1, 1), run: !!m.run, jump: !!m.jump, attack: whole(m.attack), seq: whole(m.seq) };
}

/** A room is the same world for everyone who opens it: its key is the cleaned spec's hash. */
export function roomKey(spec) { return createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 16); }

export class Rooms {
  constructor({ RAPIER, auth, pay = null, now = () => Date.now(), log = () => {}, timers = globalThis } = {}) {
    Object.assign(this, { RAPIER, auth, pay, now, log, timers });
    this.rooms = new Map(); // key -> Room
  }

  /** A socket's first message: { t: "join", token, world }. Resolves to the player's room, or throws a reason. */
  async join(sock, msg) {
    if (!msg || msg.t !== "join") throw new Error("say join first");
    const id = await this.auth.player(`Bearer ${String(msg.token || "")}`);
    const raw = JSON.stringify(msg.world ?? null);
    if (raw.length > LIMITS.specBytes) throw new Error("that world is too big to open");
    if (!msg.world || typeof msg.world !== "object") throw new Error("which world?");
    const spec = clean(msg.world); // a room only ever runs a cleaned spec: data, never code
    const key = roomKey(spec);
    let room = this.rooms.get(key);
    if (room && room.full(id.uid)) { let n = 2; while (this.rooms.get(`${key}-${n}`)?.full(id.uid)) n++; room = this.rooms.get(`${key}-${n}`) || this.open(`${key}-${n}`, spec); }
    else room ||= this.open(key, spec);
    room.add(sock, id);
    return room;
  }

  open(key, spec) {
    const room = new Room(this, key, spec);
    this.rooms.set(key, room);
    this.log(`room ${key} opened: ${spec.title}`);
    return room;
  }
  close(room) { if (this.rooms.get(room.key) === room) this.rooms.delete(room.key); room.stop(); this.log(`room ${room.key} closed`); }
  stats() { return { rooms: this.rooms.size, players: [...this.rooms.values()].reduce((n, r) => n + r.players.size, 0) }; }
  shutdown() { for (const r of [...this.rooms.values()]) this.close(r); }
}

class Room {
  constructor(rooms, key, spec) {
    Object.assign(this, { rooms, key, spec });
    this.players = new Map(); // uid -> { sock, name, input, inputs: [count, windowStart] }
    this.round = 0; this.paid = new Set(); this.ticks = 0; this.idleSince = 0;
    this.begin();
    const tick = () => this.tick();
    this.loop = rooms.timers.setInterval(tick, STEP * 1000);
  }
  full(uid) { return this.players.size >= LIMITS.players && !this.players.has(uid); }

  begin() {
    this.sim?.destroy();
    this.sim = createSim(this.rooms.RAPIER, this.spec, { noHero: true });
    this.round++; this.paid.clear(); this.restAt = 0;
    for (const uid of this.players.keys()) this.sim.addHero(uid);
    this.send({ t: "round", round: this.round });
  }

  add(sock, id) {
    const old = this.players.get(id.uid);
    if (old) { try { old.sock.close(4000, "opened in another tab"); } catch {} } // one body per player
    else this.sim.addHero(id.uid);
    this.players.set(id.uid, { sock, name: String(id.name || "").slice(0, LIMITS.nameLength), input: {}, inputs: [0, this.rooms.now()] });
    this.idleSince = 0;
    sock.send(JSON.stringify({ t: "welcome", you: id.uid, room: this.key, round: this.round, world: this.spec, names: this.names() }));
    this.send({ t: "joined", who: id.uid, names: this.names() });
  }
  names() { return Object.fromEntries([...this.players].map(([uid, p]) => [uid, p.name])); }

  /** A message from a player already in the room. */
  hear(uid, msg) {
    const p = this.players.get(uid); if (!p || !msg) return;
    if (msg.t === "input") {
      const now = this.rooms.now();
      if (now - p.inputs[1] > 1000) p.inputs = [0, now];
      if (++p.inputs[0] > LIMITS.inputsPerSecond) return; // a flood is dropped, not queued
      p.input = cleanInput(msg);
    }
  }

  leave(uid, sock) {
    const p = this.players.get(uid);
    if (!p || p.sock !== sock || !this.sim) return; // a newer tab took over (keep its hero), or the room has closed
    this.players.delete(uid); this.sim.removeHero(uid);
    this.send({ t: "left", who: uid, names: this.names() });
    if (!this.players.size) this.idleSince = this.rooms.now();
  }

  tick() {
    if (!this.players.size) { if (this.idleSince && this.rooms.now() - this.idleSince > LIMITS.idleRoomMs) this.rooms.close(this); return; }
    const inputs = {};
    for (const [uid, p] of this.players) inputs[uid] = p.input;
    this.sim.step(inputs);
    this.ticks++;
    const st = this.sim.state();
    if (st.over && !this.restAt) { this.restAt = this.rooms.now() + LIMITS.roundRestMs; if (st.over === "won") this.payout(); }
    if (this.restAt && this.rooms.now() >= this.restAt) return this.begin();
    if (this.ticks % SEND_EVERY === 0) this.send({ t: "snap", round: this.round, ...this.sim.snapshot(), events: this.sim.events() });
  }

  /** Each player's gold for this round, paid once into their Grudge Hub purse. */
  async payout() {
    const pay = this.rooms.pay; if (!pay) return;
    const round = this.round;
    for (const h of this.sim.heroes) {
      if (!h.gold || this.paid.has(h.id)) continue;
      this.paid.add(h.id);
      try {
        const r = await pay({ uid: h.id, n: h.gold, why: `won ${this.spec.title}`.slice(0, 80), idem: `room:${this.key}:${round}:${h.id}` });
        this.tell(h.id, { t: "paid", gold: h.gold, purse: r?.gold ?? null, round });
      } catch (e) {
        this.rooms.log(`payout for ${h.id} failed: ${e.message}`);
        this.tell(h.id, { t: "paid", gold: 0, error: "the Grudge Hub couldn't pay out just now", round });
      }
    }
  }

  send(msg) { const s = JSON.stringify(msg); for (const p of this.players.values()) if (p.sock.readyState === 1) p.sock.send(s); }
  tell(uid, msg) { const p = this.players.get(uid); if (p?.sock.readyState === 1) p.sock.send(JSON.stringify(msg)); }
  stop() { this.rooms.timers.clearInterval(this.loop); for (const p of this.players.values()) { try { p.sock.close(1001, "room closed"); } catch {} } this.sim?.destroy(); this.sim = null; }
}

/** Pays gold through the Grudge Hub with this server's game key. */
export function hubPayer({ url, key, fetch: f = globalThis.fetch }) {
  if (!url || !key) return null;
  return async ({ uid, n, why, idem }) => {
    const r = await f(`${url.replace(/\/$/, "")}/v1/games/${GAME_ID}/earn`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Game ${GAME_ID}:${key}` },
      body: JSON.stringify({ uid, n, why, idem }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body?.error?.message || body?.message || `hub said ${r.status}`);
    return body;
  };
}
