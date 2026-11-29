// The Grudge rules, held by the server. Ported from the Spawn mod (lib/gss.js, lib/merit.js, lib/packs.js),
// but here no client ever writes a purse: only this service moves gold, and every move is a ledger row.
export const ATTRS = ["STR", "VIT", "END", "INT", "WIS", "DEX", "AGI", "TAC"];
export const START = { level: 1, xp: 0, gold: 0, base: 10, cap: 60, maxLevel: 20, xpBase: 200, xpPerLevel: 59, logMax: 8 };
export const xpToNext = (level) => START.xpBase + START.xpPerLevel * level;

// Merit: the studio's fair-play rules, read by the hub page.
export const RULES = [
  ["Earned, never bought", "Gold comes from play: a win, a delivery, a round. No game sells it, and this service has no way to buy it."],
  ["One rate for everyone", "Every player earns by the same numbers. No VIP rate, no secret bonus."],
  ["Every pool is set", "Each game pays from its own treasury, filled by the gold admin. An empty treasury pays nothing."],
  ["One purse, every game", "Your character and gold live on the Grudge Hub, so they are the same in every Grudge game, by door or by link."],
];

// The most gold one account receives from studio drops, all drops together.
export const CAP = 100000;
// A drop pays once per account, in its own game, to a player who had already played there before this visit.
// on: false = dormant. Only the gold admin turns one on (POST /v1/admin/drops/:id).
export const DROPS = [
  { id: "s1-links-testers", game: "grudge-links", amount: 50000, why: "testing Grudge Links", on: false },
  { id: "s1-poker-players", game: "spawn-poker", amount: 25000, why: "playing Spawn Poker", on: false },
  { id: "s1-ink-players", game: "reality-ink", amount: 25000, why: "playing Reality Ink", on: false },
  { id: "s1-nexus-duelists", game: "nexus-nemesis", amount: 250, why: "dueling in Nexus Nemesis", on: true },
];

// The 100 packs: the first 100 accounts to finish a match in a game get one sealed Nexus Nemesis pack there.
export const PACKS = { cap: 100, grant: "fc3575d8-103a-577c-99b4-27955084516c" };

// Gold contracts (bets between real players): the house cut per pot, 0 until the studio sets one.
export const CONTRACT = { feePct: 0, maxStake: 1_000_000 };

// Limits on one call, so a broken or stolen game key can't drain a treasury in one go.
export const LIMITS = { earnMax: 100_000, spendMax: 1_000_000, xpMax: 100_000, whyMax: 80 };
