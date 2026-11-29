// The world spec: what ALE writes for a 3D world. It is data only. clean() clamps every field and drops anything the
// runtime doesn't know, so a bad reply can never break the world; fromIdea() builds one from the sentence when ALE
// can't answer. Same spec, same world.
import { PLACES, RACES, BIOME_NAMES } from "./sim.js"; // sim.js has no DOM, so specs can be read on a server too

const pickOf = (list, v, d) => (list.includes(v) ? v : d);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const text = (v, max, d) => String(v ?? d).replace(/\s+/g, " ").trim().slice(0, max) || d;
const KINDS = Object.keys(PLACES), RACE = Object.keys(RACES), BIOME = BIOME_NAMES;

export function clean(s) {
  s = s && typeof s === "object" ? s : {};
  const size = int(s.size, 80, 240, 140), half = size / 2 - 12;
  const places = (Array.isArray(s.places) ? s.places : []).slice(0, 14).filter((p) => p && KINDS.includes(p.kind))
    .map((p) => ({ kind: p.kind, x: num(p.x, -half, half, 0), z: num(p.z, -half, half, 0), turn: num(p.turn, -360, 360, 0) }))
    .filter((p) => Math.hypot(p.x, p.z) > 9); // keep the spawn clear
  const folk = (Array.isArray(s.folk) ? s.folk : []).slice(0, 5).filter((f) => f && RACE.includes(f.race))
    .map((f) => ({ race: f.race, count: int(f.count, 1, 6, 2), mood: pickOf(["wander", "guard", "hostile"], f.mood, "wander") }));
  const g = s.goal && typeof s.goal === "object" ? s.goal : {};
  const type = pickOf(["collect", "reach", "survive"], g.type, "collect"), hero = pickOf(RACE, s.hero, "human");
  // a survive goal needs something to survive: bring in raiders if the spec forgot them
  if (type === "survive" && !folk.some((f) => f.mood === "hostile")) folk.splice(4, 1, { race: hero === "orc" ? "human" : "orc", count: 4, mood: "hostile" });
  const sc = s.scatter && typeof s.scatter === "object" ? s.scatter : {};
  return {
    v: 1,
    title: text(s.title, 40, "A Grudge World"),
    promise: text(s.promise, 200, ""),
    say: text(s.say, 240, ""),
    biome: pickOf(BIOME, s.biome, "forest"),
    sky: pickOf(["day", "dusk", "night"], s.sky, "day"),
    seed: int(s.seed, 1, 2 ** 31 - 2, 1 + Math.floor(Math.random() * 1e9)),
    size, hills: num(s.hills, 0, 1, 0.45), water: num(s.water, 0, 1, 0.2), fog: num(s.fog, 0, 1, 0.3),
    hero,
    places, folk,
    scatter: { trees: int(sc.trees, 0, 400, 120), rocks: int(sc.rocks, 0, 160, 40), bushes: int(sc.bushes, 0, 60, 20), crates: int(sc.crates, 0, 40, 8) },
    goal: { type, count: int(g.count, 3, 20, 8), item: pickOf(["ember", "crystal", "coin"], g.item, "ember"), time: int(g.time, 30, 300, 90) },
  };
}

// The sentence alone, when no writer answers: keywords pick the biome, people, buildings and goal.
export function fromIdea(idea, seed) {
  // words match from their start ("volcan" finds volcano), never from inside another word ("war" isn't "dwarf")
  const t = String(idea || "").toLowerCase(), has = (...w) => w.some((x) => new RegExp(`\\b${x}`).test(t));
  const biome = has("desert", "sand", "dune") ? "desert" : has("snow", "ice", "frost", "winter") ? "snow" : has("lava", "volcan", "fire", "hell") ? "volcanic"
    : has("swamp", "bog", "marsh") ? "swamp" : has("island", "pirate", "sea", "beach", "ocean") ? "island" : has("meadow", "farm", "field") ? "meadow" : "forest";
  const hero = has("orc") ? "orc" : has("elf", "elven") ? "elf" : has("dwarf") ? "dwarf" : has("undead", "skeleton", "zombie") ? "undead" : has("barbarian", "viking") ? "barbarian" : "human";
  const foe = hero === "orc" ? "human" : has("undead", "skeleton", "zombie") && hero !== "undead" ? "undead" : hero === "undead" ? "elf" : "orc";
  const town = has("town", "village", "camp", "city", "settlement", "fort", "tavern");
  const fight = has("fight", "attack", "raid", "war", "defend", "survive", "horde", "enemy", "battle");
  const r = (() => { let a = (seed >>> 0) || 7; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const kinds = town ? ["tavern", "smithy", "hut", "hut", "brewery", "bakery", "fountain", "alchemist"] : ["tent", "hut", "tower-archer"];
  if (fight) kinds.push("tower-archer", "tower-cannon");
  const places = kinds.map((kind, i) => { const a = (i / kinds.length) * Math.PI * 2 + r() * 0.4, d = 18 + r() * 14; return { kind, x: Math.cos(a) * d, z: Math.sin(a) * d, turn: (a * 180) / Math.PI + 90 }; });
  const goal = fight ? { type: "survive", time: 75 } : has("reach", "find", "escape", "journey", "climb") ? { type: "reach" } : { type: "collect", count: 8, item: has("coin", "gold", "treasure") ? "coin" : has("crystal", "gem", "magic") ? "crystal" : "ember" };
  return clean({
    title: idea ? idea.replace(/^(a|an|the)\s+/i, "").split(/[,.]/)[0].slice(0, 36).replace(/^\w/, (c) => c.toUpperCase()) : "A Grudge World",
    promise: goal.type === "survive" ? "Hold out until the timer ends; don't let them bring you down." : goal.type === "reach" ? "Find the golden beacon at the edge of the world." : `Gather every ${goal.item} scattered across the land.`,
    biome, hero, seed, sky: has("night", "dark") ? "night" : has("dusk", "sunset") ? "dusk" : "day",
    hills: has("mountain", "hill", "peak") ? 0.85 : 0.45, water: biome === "island" ? 0.8 : biome === "desert" ? 0.05 : 0.25, fog: has("fog", "mist") ? 0.7 : 0.3,
    places, folk: [{ race: hero, count: town ? 4 : 2, mood: "wander" }, ...(fight ? [{ race: foe, count: 5, mood: "hostile" }] : [{ race: foe, count: 2, mood: "guard" }])],
    scatter: { trees: biome === "desert" ? 30 : 140, rocks: 45, bushes: biome === "desert" ? 6 : 24, crates: town ? 14 : 6 }, goal,
  });
}

// What ALE is told: the exact names it may use, and the shape of its reply.
export const WORLD_PROMPT = `You are ALE, the world maker of Build a Grudge (Grudge Studio). You design ONE new, original 3D world that is built from Grudge Studio's own models.
Reply with only one JSON object in a \`\`\`json block, no prose before or after. Keep it short. Fields:
{"title": 2-4 words, original,
 "promise": one sentence: what you do, the goal, how you win or lose,
 "say": one short sentence to the player,
 "biome": one of ${BIOME.join(", ")},
 "sky": "day" | "dusk" | "night", "seed": any whole number, "size": 100-200 (metres across),
 "hills": 0-1, "water": 0-1, "fog": 0-1,
 "hero": one of ${RACE.join(", ")},
 "places": up to 10 of {"kind": one of ${KINDS.join(", ")}, "x": -60..60, "z": -60..60, "turn": degrees} (not within 10 of 0,0: that's the spawn),
 "folk": up to 3 of {"race": one of ${RACE.join(", ")}, "count": 1-6, "mood": "wander" | "guard" | "hostile"},
 "scatter": {"trees": 0-300, "rocks": 0-120, "bushes": 0-50, "crates": 0-30 (wooden crates anyone can push)},
 "goal": {"type": "collect" | "reach" | "survive", "count": 3-15, "item": "ember" | "crystal" | "coin", "time": 45-180}}
Group buildings into a believable settlement. Hostile folk make it dangerous; survive goals need hostile folk.`;

// Only a reply that is really a world counts: a JSON object naming a biome and a hero or places. Prose with stray
// braces (a small fallback model rambling) returns null, so the maker tries the next writer or the sentence itself.
export function readSpec(reply) {
  const t = String(reply || ""), m = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/i.exec(t) || /^\s*(\{[\s\S]*\})\s*$/.exec(t);
  if (!m) return null;
  let o; try { o = JSON.parse(m[1]); } catch { return null; }
  if (o && typeof o.world === "object") o = o.world;
  if (!o || typeof o !== "object" || !BIOME.includes(o.biome) || !(RACE.includes(o.hero) || Array.isArray(o.places))) return null;
  return clean(o);
}
