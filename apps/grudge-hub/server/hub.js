// The Grudge Hub's rules in code. Every gold move happens here, inside one store transaction, and writes a
// ledger row. Players can only spend and stake their own gold; only a game's server (its game key) can pay,
// and only out of that game's treasury, which only the gold admin fills.
import { ATTRS, START, xpToNext, CAP, DROPS, PACKS, CONTRACT, LIMITS } from "./rules.js";
import { gameOf } from "./games.js";

// "online" = opened a Grudge game in the last 10 minutes; the feed keeps the last 30 arrivals.
export const LIVE = { onlineMs: 10 * 60_000, keepMs: 30 * 60_000, feedGapMs: 10 * 60_000, feedMax: 30 };

export class HubError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const bad = (code, msg) => new HubError(400, code, msg);
const int = (v) => (Number.isInteger(Number(v)) && v !== "" && v !== null ? Number(v) : NaN); // whole numbers only: 12.9 is refused, never rounded
const amount = (v, max, what = "n") => {
  const n = int(v);
  if (!(n > 0)) throw bad("bad_amount", `${what} must be a whole number above 0`);
  if (n > max) throw bad("too_much", `${what} is over the limit of ${max}`);
  return n;
};
const why = (v, d) => String(v ?? d).replace(/\s+/g, " ").trim().slice(0, LIMITS.whyMax) || d;
const idemKey = (v) => {
  if (v == null || v === "") return null;
  const s = String(v);
  if (!/^[\w.:-]{1,100}$/.test(s)) throw bad("bad_idem", "idem must be 1-100 letters, digits or . _ : -");
  return s;
};
const knownGame = (id) => {
  const g = gameOf(id);
  if (!g) throw new HubError(404, "no_game", `no Grudge game called ${id}`);
  return g;
};

export function freshAccount(ident, now) {
  return { v: 1, uid: ident.uid, name: ident.name || "", level: START.level, xp: START.xp, gold: START.gold,
    attrs: Object.fromEntries(ATTRS.map((a) => [a, START.base])), stamps: {}, drops: {}, seen: {}, packs: {}, log: [], born: now, at: now };
}
const note = (a, now, text, game) => { a.log = [{ text, at: now, game: game ? gameOf(game)?.name || game : "hub" }, ...(a.log || [])].slice(0, START.logMax); };
const freshGame = (id) => ({ id, treasury: 0, funded: 0, paid: 0, received: 0, packCount: 0, packs: {} });

export function view(a) {
  if (!a) return null;
  const { v, ...rest } = a;
  return { ...rest, xpToNext: xpToNext(a.level), dropsTotal: Object.values(a.drops || {}).reduce((x, y) => x + (y || 0), 0), dropsCap: CAP };
}

export class Hub {
  constructor(store, { now = () => Date.now() } = {}) { this.store = store; this.now = now; this.dropFlags = null; }

  async loadAccount(t, uid) {
    const a = await t.get("account", uid);
    if (!a) throw new HubError(404, "no_account", "that player has no Grudge account yet: they need to open a Grudge game first");
    return a;
  }
  async gold(t, a, delta, why_, game, ref) {
    a.gold += delta; a.at = this.now();
    if (a.gold < 0) throw new HubError(409, "short", "not enough gold");
    note(a, a.at, `${delta > 0 ? "+" : ""}${delta} gold · ${why_}`, game);
    await t.ledger({ uid: a.uid, game, delta, gold: a.gold, why: why_, ref: ref ?? null, at: a.at });
  }
  async once(t, scope, idem, fn) {
    if (!idem) return fn();
    const k = `${scope}:${idem}`, seen = await t.get("idem", k);
    if (seen) return { ...seen.result, replay: true };
    const result = await fn();
    await t.put("idem", k, { at: this.now(), result });
    return result;
  }
  async drops() {
    const flags = (await this.store.read("flag", "drops")) || {};
    return DROPS.map((d) => ({ ...d, on: flags[d.id] ?? d.on }));
  }

  // ---- the player's own calls (a Grudge ID token) ----
  me(ident) {
    return this.store.tx(async (t) => {
      let a = await t.get("account", ident.uid);
      if (!a) a = freshAccount(ident, this.now());
      else if (ident.name && a.name !== ident.name) a.name = ident.name;
      else return view(a);
      await t.put("account", a.uid, a);
      return view(a);
    });
  }
  // Opening a game: stamps it, and pays any studio drop this account has earned there.
  async visit(ident, gameId) {
    const g = knownGame(gameId), drops = await this.drops();
    return this.store.tx(async (t) => {
      const now = this.now(), a = (await t.get("account", ident.uid)) || freshAccount(ident, now);
      if (ident.name) a.name = ident.name;
      const playedBefore = a.stamps[g.id] != null;
      a.stamps[g.id] = now;
      const rewards = [];
      let total = Object.values(a.drops).reduce((x, y) => x + (y || 0), 0);
      for (const d of drops) {
        if (!d.on || d.game !== g.id || a.drops[d.id] != null) continue;
        const n = playedBefore ? Math.max(0, Math.min(d.amount, CAP - total)) : 0;
        a.drops[d.id] = n; // recorded either way: a drop thanks the players who came before it, once
        if (!n) continue;
        total += n;
        await this.gold(t, a, n, `studio reward · ${d.why}`, g.id, `drop:${d.id}`);
        rewards.push({ id: d.id, n, why: d.why, game: g.name });
      }
      await t.put("account", a.uid, a);
      // presence and the activity feed: who opened which game, last half hour, newest first (names only, no ids)
      const live = (await t.get("flag", "live")) || { seen: {}, feed: [] };
      const fresh = Object.fromEntries(Object.entries(live.seen || {}).filter(([, v]) => now - v.at < LIVE.keepMs));
      const back = fresh[a.uid]?.game === g.id && now - fresh[a.uid].at < LIVE.feedGapMs;
      fresh[a.uid] = { name: a.name || "a player", game: g.id, at: now };
      const feed = back ? live.feed : [{ name: a.name || "a player", game: g.id, at: now, kind: playedBefore ? "back" : "first" }, ...(live.feed || [])].slice(0, LIVE.feedMax);
      await t.put("flag", "live", { seen: fresh, feed });
      return { account: view(a), rewards };
    });
  }
  // Spending your own gold inside a game (an upgrade, an entry fee). It goes to that game's treasury.
  spend(ident, { game, n, why: w, idem }) {
    const g = knownGame(game), amt = amount(n, LIMITS.spendMax), key = idemKey(idem);
    return this.store.tx((t) => this.once(t, `spend:${ident.uid}:${g.id}`, key, async () => {
      const a = await this.loadAccount(t, ident.uid), gd = (await t.get("game", g.id)) || freshGame(g.id);
      await this.gold(t, a, -amt, why(w, "spent"), g.id, key && `spend:${key}`);
      gd.treasury += amt; gd.received += amt;
      await t.put("account", a.uid, a); await t.put("game", g.id, gd);
      return { gold: a.gold, spent: amt };
    }));
  }
  // Putting your own gold into a game's contract (a bet). Only the player can stake; the game settles.
  // Lock order everywhere: contract, then accounts (sorted by uid), then game. One order means no deadlock in Postgres.
  escrow(ident, { game, contract, n, idem }) {
    const g = knownGame(game), amt = amount(n, CONTRACT.maxStake), cid = idemKey(contract), key = idemKey(idem);
    if (!cid) throw bad("bad_contract", "contract id is required");
    return this.store.tx((t) => this.once(t, `stake:${ident.uid}:${g.id}:${cid}`, key, async () => {
      const k = `${g.id}:${cid}`;
      const c = (await t.get("contract", k)) || { id: cid, game: g.id, stakes: {}, pot: 0, state: "open", at: this.now() };
      const a = await this.loadAccount(t, ident.uid);
      if (c.state !== "open") throw new HubError(409, "closed", `that contract is ${c.state}`);
      await this.gold(t, a, -amt, `stake · ${cid}`, g.id, `contract:${cid}`);
      c.stakes[a.uid] = (c.stakes[a.uid] || 0) + amt; c.pot += amt;
      await t.put("account", a.uid, a); await t.put("contract", k, c);
      return { gold: a.gold, contract: c };
    }));
  }

  // ---- a game server's calls (its game key) ----
  earn(gameId, { uid, n, why: w, idem }) {
    const g = knownGame(gameId), amt = amount(n, LIMITS.earnMax), key = idemKey(idem);
    return this.store.tx((t) => this.once(t, `earn:${g.id}`, key, async () => {
      const a = await this.loadAccount(t, String(uid)), gd = (await t.get("game", g.id)) || freshGame(g.id);
      if (gd.treasury < amt) throw new HubError(409, "treasury_empty", `${g.name}'s treasury holds ${gd.treasury}: the gold admin sets it`);
      gd.treasury -= amt; gd.paid += amt;
      await this.gold(t, a, amt, why(w, "earned"), g.id, key && `earn:${key}`);
      await t.put("account", a.uid, a); await t.put("game", g.id, gd);
      return { gold: a.gold, paid: amt, treasury: gd.treasury };
    }));
  }
  xp(gameId, { uid, n, attr }) {
    const g = knownGame(gameId);
    return this.store.tx(async (t) => {
      const a = await this.loadAccount(t, String(uid)), now = this.now();
      if (attr != null) {
        if (!ATTRS.includes(attr)) throw bad("bad_attr", `attr is one of ${ATTRS.join(" ")}`);
        a.attrs[attr] = Math.min(START.cap, (a.attrs[attr] ?? START.base) + amount(n ?? 1, START.cap));
      } else {
        a.xp += amount(n, LIMITS.xpMax);
        while (a.level < START.maxLevel && a.xp >= xpToNext(a.level)) { a.xp -= xpToNext(a.level); a.level++; note(a, now, `level ${a.level}`, g.id); }
        if (a.level >= START.maxLevel) a.xp = Math.min(a.xp, xpToNext(a.level));
      }
      a.at = now;
      await t.put("account", a.uid, a);
      return view(a);
    });
  }
  // payouts: { uid: n }. They may total at most the pot less the house fee; the rest goes to the treasury.
  settle(gameId, { contract, payouts }) {
    const g = knownGame(gameId), cid = idemKey(contract);
    if (!cid || !payouts || typeof payouts !== "object") throw bad("bad_settle", "contract and payouts are required");
    return this.store.tx(async (t) => {
      const k = `${g.id}:${cid}`, c = await t.get("contract", k);
      if (!c) throw new HubError(404, "no_contract", "no such contract");
      if (c.state !== "open") throw new HubError(409, "closed", `that contract is ${c.state}`);
      const fee = Math.floor((c.pot * CONTRACT.feePct) / 100), list = Object.entries(payouts).map(([u, v]) => [u, int(v)]);
      if (list.some(([u, v]) => !(v >= 0) || c.stakes[u] == null)) throw bad("bad_payout", "every payout must be 0 or more, to a player who staked");
      const out = list.reduce((x, [, v]) => x + v, 0);
      if (out > c.pot - fee) throw bad("over_pot", `payouts ${out} are more than the pot ${c.pot} less fee ${fee}`);
      for (const [u, v] of list.sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) if (v > 0) { const a = await this.loadAccount(t, u); await this.gold(t, a, v, `contract won · ${cid}`, g.id, `contract:${cid}`); await t.put("account", u, a); }
      const gd = (await t.get("game", g.id)) || freshGame(g.id), rest = c.pot - out;
      gd.treasury += rest; gd.received += rest;
      if (rest) await t.ledger({ uid: null, game: g.id, delta: rest, gold: null, why: `contract ${cid} house share`, ref: `contract:${cid}`, at: this.now() });
      Object.assign(c, { state: "settled", payouts: Object.fromEntries(list), fee, house: rest, settledAt: this.now() });
      await t.put("contract", k, c); await t.put("game", g.id, gd);
      return { contract: c };
    });
  }
  cancel(gameId, { contract }) {
    const g = knownGame(gameId), cid = idemKey(contract);
    return this.store.tx(async (t) => {
      const k = `${g.id}:${cid}`, c = await t.get("contract", k);
      if (!c) throw new HubError(404, "no_contract", "no such contract");
      if (c.state !== "open") throw new HubError(409, "closed", `that contract is ${c.state}`);
      for (const [u, v] of Object.entries(c.stakes).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) { const a = await this.loadAccount(t, u); await this.gold(t, a, v, `stake returned · ${cid}`, g.id, `contract:${cid}`); await t.put("account", u, a); }
      Object.assign(c, { state: "cancelled", settledAt: this.now() });
      await t.put("contract", k, c);
      return { contract: c };
    });
  }
  // The next PACKS.cap accounts to finish a match in this game get one sealed Nexus Nemesis pack each.
  pack(gameId, { uid, why: w }) {
    const g = knownGame(gameId);
    return this.store.tx(async (t) => {
      const a = await this.loadAccount(t, String(uid)), gd = (await t.get("game", g.id)) || freshGame(g.id);
      if (gd.packs[a.uid]) return { pack: null, reason: "already_has_one", left: PACKS.cap - gd.packCount };
      if (gd.packCount >= PACKS.cap) return { pack: null, reason: "all_gone", left: 0 };
      const n = ++gd.packCount, now = this.now(), p = { n, of: PACKS.cap, game: g.id, why: why(w, "finishing a Grudge match"), grant: PACKS.grant, at: now, opened: false };
      gd.packs[a.uid] = n; a.packs[`${g.id}#${n}`] = p;
      note(a, now, `🃏 Nexus Nemesis pack #${n} of ${PACKS.cap} · ${p.why}`, g.id);
      await t.put("account", a.uid, a); await t.put("game", g.id, gd);
      return { pack: p, left: PACKS.cap - n };
    });
  }

  // ---- the gold admin ----
  fund(gameId, { n, why: w }) {
    const g = knownGame(gameId), amt = amount(n, 100_000_000);
    return this.store.tx(async (t) => {
      const gd = (await t.get("game", g.id)) || freshGame(g.id);
      gd.treasury += amt; gd.funded += amt;
      await t.ledger({ uid: null, game: g.id, delta: amt, gold: null, why: why(w, "treasury set by the gold admin"), ref: "admin:fund", at: this.now() });
      await t.put("game", g.id, gd);
      return gd;
    });
  }
  setDrop(id, on) {
    if (!DROPS.some((d) => d.id === id)) throw new HubError(404, "no_drop", "no such drop");
    return this.store.tx(async (t) => { const f = (await t.get("flag", "drops")) || {}; f[id] = !!on; await t.put("flag", "drops", f); return f; });
  }
  // what the front page shows: how many are online, how many in each game, and who just arrived where
  async live() {
    const live = (await this.store.read("flag", "live")) || { seen: {}, feed: [] }, now = this.now(), playing = {};
    const on = Object.values(live.seen || {}).filter((v) => now - v.at < LIVE.onlineMs);
    for (const v of on) playing[v.game] = (playing[v.game] || 0) + 1;
    return { online: on.length, playing, feed: (live.feed || []).filter((f) => now - f.at < LIVE.keepMs).slice(0, 20) };
  }
  // one game's lobby: its treasury and paid total, who is in it now, and its top earners
  async lobby(gameId) {
    const g = knownGame(gameId), t = await this.treasury(g.id), live = (await this.store.read("flag", "live")) || { seen: {} }, now = this.now();
    const here = Object.values(live.seen || {}).filter((v) => v.game === g.id && now - v.at < LIVE.onlineMs).map((v) => ({ name: v.name, at: v.at }));
    const top = await Promise.all((await this.store.board(g.id, 10)).map(async (r) => ({ name: (await this.store.read("account", r.uid))?.name || "a player", earned: r.earned })));
    return { treasury: t.treasury, paid: t.paid, packsLeft: PACKS.cap - t.packCount, here, top };
  }
  async treasury(gameId) { const g = knownGame(gameId); return (await this.store.read("game", g.id)) || freshGame(g.id); }
}
