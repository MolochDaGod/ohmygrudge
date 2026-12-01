// Rooms: every Build a Grudge world is a live room, the way Spawn runs a world. The server runs the world's own
// simulation (apps/build-a-grudge/js/sim.js: Rapier physics, people's rules, combat, the quest) at 60 steps a
// second, takes each player's input, and sends everyone the state 20 times a second. A player's browser runs the
// same file to predict its own hero, so movement answers at once and the server still decides what happens.
//
// Gold: what a player earns in a room is paid into their Grudge Hub purse by this server, with the game key only a
// server holds, once per player per round. A browser can't pay itself.
import { createHash, randomBytes } from "node:crypto";
import { createSim, STEP } from "../../build-a-grudge/js/sim.js";
import { clean } from "../../build-a-grudge/js/worldspec.js";

export const LIMITS = { players: 8, specBytes: 32_000, inputsPerSecond: 90, idleRoomMs: 30_000, roundRestMs: 8_000, nameLength: 24, inputIdleMs: 30_000 };
const SEND_EVERY = 3; // steps between snapshots: 60 / 3 = 20 a second
const GAME_ID = "build-a-grudge";

// MED: Number(v) throws when v is an object whose valueOf is null/non-function.  Guard with a typeof
// check before coercing so malformed client messages can't crash the input cleaner.
const num = (v, lo, hi) => { if (typeof v !== "number") return 0; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0; };
const whole = (v) => { if (typeof v !== "number") return 0; return Number.isSafeInteger(v) && v >= 0 ? v : 0; };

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

    // MED (trust boundary): clean() gives us the sanitised spec, but it still allows NPC rules that
    // award gold and visit quests with trivially low requirements.  The server enforces its own caps
    // on gold-giving rules and quest-step pay so a crafted spec can't drain the treasury faster than
    // the payout limits allow.  The limits themselves live in hubPayer / the Hub; this is belt-and-braces.
    capRewards(spec);

    const key = roomKey(spec);
    let room = this.rooms.get(key);
    // MED (twin-room takeover): when the base room is full for everyone except this player (full(uid)
    // returns false when the uid already has a slot) a returning tab was taking the first overflow room
    // rather than reclaiming its own slot.  full(uid) correctly returns false for existing players, so
    // we only create an overflow room when the base room truly can't fit this player.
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

// MED (trust boundary): cap per-give-rule gold and total gold available from NPC rules so a crafted
// spec can't award more than the Hub's own per-round limit (50 g) through the client-controlled spec.
const PAY_PER_ROUND = 50;
function capRewards(spec) {
  if (!Array.isArray(spec.folk)) return;
  for (const group of spec.folk) {
    if (!Array.isArray(group.rules)) continue;
    let total = 0;
    for (const r of group.rules) {
      if (r.do !== "give" || typeof r.gold !== "number") continue;
      r.gold = Math.min(Math.max(0, Math.floor(r.gold)), PAY_PER_ROUND);
      total += r.gold;
      if (total > PAY_PER_ROUND) { r.gold = Math.max(0, r.gold - (total - PAY_PER_ROUND)); total = PAY_PER_ROUND; }
    }
  }
}

class Room {
  constructor(rooms, key, spec) {
    Object.assign(this, { rooms, key, spec });
    this.players = new Map(); // uid -> { sock, name, input, inputs: [count, windowStart], lastInputAt }
    // MED (round reset + idemKey): round is per-room-lifetime and must never reset to 1 after a room
    // closes and is recreated, because the Hub treats (key, round, uid) as the dedup key.  We use a
    // random 8-hex nonce minted once per room instance so every lifetime gets its own namespace.
    this.round = 0; this.nonce = randomBytes(4).toString("hex");
    this.paid = new Set(); this.ticks = 0; this.idleSince = 0;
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
    this.players.set(id.uid, { sock, name: String(id.name || "").slice(0, LIMITS.nameLength), input: {}, inputs: [0, this.rooms.now()], lastInputAt: this.rooms.now() });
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
      p.lastInputAt = now; // MED (stalled input): track when we last received real input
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
    // MED (stalled input): a backgrounded tab stops sending input but its hero keeps running forever.
    // After idleMs of silence, zero the hero's input so it stands still instead of holding last direction.
    const now = this.rooms.now();
    const inputs = {};
    for (const [uid, p] of this.players) {
      if (now - p.lastInputAt > LIMITS.inputIdleMs) p.input = {};
      inputs[uid] = p.input;
    }
    this.sim.step(inputs);
    this.ticks++;
    const st = this.sim.state();
    if (st.over && !this.restAt) { this.restAt = now + LIMITS.roundRestMs; if (st.over === "won") this.payout(); }
    if (this.restAt && now >= this.restAt) return this.begin();
    if (this.ticks % SEND_EVERY === 0) this.send({ t: "snap", round: this.round, ...this.sim.snapshot(), events: this.sim.events() });
  }

  /** Each player's gold for this round, paid once into their Grudge Hub purse. */
  async payout() {
    const pay = this.rooms.pay; if (!pay) return;
    const round = this.round, nonce = this.nonce;
    // MED (payout splice): collect the heroes to pay before any await so we iterate a stable snapshot
    // rather than the live array (removeHero splices it during the payout loop).
    // MED (payout-paid race): capture the paid set and round number before the first await so that if
    // begin() fires during a slow Hub call it clears this.paid for the new round without affecting the
    // snapshot we iterate here.  Use paidThisRound for all membership checks in this loop.
    const paidThisRound = this.paid;
    const toPay = this.sim.heroes.filter((h) => h.gold && !paidThisRound.has(h.id)).map((h) => ({ id: h.id, gold: h.gold }));
    for (const { id, gold } of toPay) {
      paidThisRound.add(id);
      // HIGH (payout cap): capRewards() limits per-rule gold but a player can still accumulate gold
      // from multiple NPC hits across a round (count=6 NPCs × 50 g rule = 300 g).  Cap the aggregate
      // per-player payout to PAY_PER_ROUND before passing it to the Hub so a crafted spec can't pay
      // more per round than the intended maximum regardless of how many NPCs fire.
      const cappedGold = Math.min(gold, PAY_PER_ROUND);
      // HIGH (safeUid collision): truncation + length suffix still collides for UIDs that differ only
      // after char 55 and have the same length.  Hash the full UID to a 16-hex string instead — always
      // ≤16 chars, only hex chars (all in Hub's allowed charset), and collision-resistant.
      // "room:key:nonce:round:uid" = 16+1+8+1+9+1+16 = 52 chars — well within Hub's 100-char limit.
      const safeUid = createHash("sha256").update(id).digest("hex").slice(0, 16);
      const idem = `room:${this.key}:${nonce}:${round}:${safeUid}`;
      try {
        const r = await pay({ uid: id, n: cappedGold, why: `won ${this.spec.title}`.slice(0, 80), idem });
        this.tell(id, { t: "paid", gold: cappedGold, purse: r?.gold ?? null, round });
      } catch (e) {
        this.rooms.log(`payout for ${id} failed: ${e.message}`);
        this.tell(id, { t: "paid", gold: 0, error: "the Grudge Hub couldn't pay out just now", round });
      }
    }
  }

  send(msg) { const s = JSON.stringify(msg); for (const p of this.players.values()) if (p.sock.readyState === 1) p.sock.send(s); }
  tell(uid, msg) { const p = this.players.get(uid); if (p?.sock.readyState === 1) p.sock.send(JSON.stringify(msg)); }
  stop() { this.rooms.timers.clearInterval(this.loop); for (const p of this.players.values()) { try { p.sock.close(1001, "room closed"); } catch {} } this.sim?.destroy(); this.sim = null; }
}

/** Pays gold through the Grudge Hub with this server's game key.
 *  MED (first-time player): the Hub's /earn endpoint requires the player to have an existing account.
 *  When the Hub returns a "no_account" error we swallow it silently – the player just doesn't get
 *  gold this round.  The game client should call /v1/me (or the Hub's visit flow) on startup so that
 *  regular players always have an account before they can win a round. */
export function hubPayer({ url, key, fetch: f = globalThis.fetch }) {
  if (!url || !key) return null;
  return async ({ uid, n, why, idem }) => {
    const r = await f(`${url.replace(/\/$/, "")}/v1/games/${GAME_ID}/earn`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Game ${GAME_ID}:${key}` },
      body: JSON.stringify({ uid, n, why, idem }),
    });
    const body = await r.json().catch(() => ({}));
    // "no_account" means the player hasn't visited the Hub yet; treat it as a no-op rather than an error.
    // HIGH (no_account error shape): the Hub returns { error: "no_account", message: "..." } — a string,
    // not { error: { code: "..." } } — so we must compare body.error (string) not body.error.code.
    if (!r.ok && body?.error !== "no_account") throw new Error(body?.message || `hub said ${r.status}`);
    return body;
  };
}
