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
    .map((p) => { const d = Math.hypot(p.x, p.z); return d > half ? { ...p, x: Math.trunc((p.x * half / d) * 10) / 10, z: Math.trunc((p.z * half / d) * 10) / 10 } : p; }) // within the round world, where the hero can walk up to it
    .filter((p) => Math.hypot(p.x, p.z) > 9); // keep the spawn clear
  const folk = (Array.isArray(s.folk) ? s.folk : []).slice(0, 5).filter((f) => f && RACE.includes(f.race))
    .map((f) => {
      const out = { race: f.race, count: int(f.count, 1, 6, 2), mood: pickOf(["wander", "guard", "hostile"], f.mood, "wander") };
      const rules = cleanRules(f.rules); if (rules.length) out.rules = rules;
      return out;
    });
  const g = s.goal && typeof s.goal === "object" ? s.goal : {};
  const type = pickOf(["collect", "reach", "survive", "defeat"], g.type, "collect"), hero = pickOf(RACE, s.hero, "human");
  // a survive goal needs something to survive: bring in raiders if the spec forgot them
  const wantsFoes = type === "survive" || type === "defeat" || (Array.isArray(s.quest) && s.quest.slice(0, 5).some((q) => q && (q.do === "defeat" || q.do === "survive"))); // only the steps that are kept
  if (wantsFoes && !folk.some((f) => f.mood === "hostile")) folk.splice(4, 1, { race: hero === "orc" ? "human" : "orc", count: 4, mood: "hostile" });
  const sc = s.scatter && typeof s.scatter === "object" ? s.scatter : {};
  const quest = cleanQuest(s.quest, places.map((p) => p.kind), folk.filter((f) => f.mood !== "hostile").map((f) => f.race));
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
    goal: { type, count: type === "defeat" ? int(g.count, 1, 30, 3) : int(g.count, 3, 20, 8), item: pickOf(["ember", "crystal", "coin"], g.item, "ember"), time: int(g.time, 30, 300, 90) },
    ...(quest.length ? { quest } : {}),
  };
}

// A person's behaviour, as data: when (start, near, hit, hurt) → do (say, chase, flee, guard, wander, give).
// Never code: the world runs these rules itself, with a fixed set of verbs, in the browser or on a room server.
function cleanRules(list) {
  return (Array.isArray(list) ? list : []).slice(0, 4).filter((r) => r && typeof r === "object")
    .map((r) => {
      const out = { when: pickOf(["start", "near", "hit", "hurt"], r.when, ""), do: pickOf(["say", "chase", "flee", "guard", "wander", "give"], r.do, "") };
      if (r.text != null) out.text = text(r.text, 80, "");
      if (out.when === "near") out.dist = num(r.dist, 2, 20, 6);
      if (out.do === "give") out.gold = int(r.gold, 1, 50, 5);
      return out;
    })
    .filter((r) => r.when && r.do && (r.do !== "say" || r.text));
}

// A quest: up to five steps done in order. visit a building, talk to someone, collect, defeat raiders, reach the
// beacon, or survive. The world drops any step it can't stage (no such building, nobody to talk to).
function cleanQuest(list, kinds, races) {
  return (Array.isArray(list) ? list : []).slice(0, 5).filter((q) => q && typeof q === "object").map((q) => {
    const d = pickOf(["visit", "talk", "collect", "defeat", "reach", "survive"], q.do, ""), out = { do: d };
    if (d === "visit") out.place = pickOf(kinds, q.place, "");
    if (d === "talk") { out.race = pickOf(races, q.race, ""); if (q.reply != null) out.reply = text(q.reply, 100, ""); }
    if (d === "collect") { out.count = int(q.count, 3, 20, 6); out.item = pickOf(["ember", "crystal", "coin"], q.item, "ember"); }
    if (d === "defeat") out.count = int(q.count, 1, 30, 3);
    if (d === "survive") out.time = int(q.time, 20, 300, 60);
    if (q.say != null) out.say = text(q.say, 60, "");
    return out;
  }).filter((q) => q.do && (q.do !== "visit" || q.place) && (q.do !== "talk" || q.race))
    .filter((q, i, all) => !["collect", "reach"].includes(q.do) || all.findIndex((o) => o.do === q.do) === i); // one of each: one set of items, one beacon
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
    places, folk: [{ race: hero, count: town ? 4 : 2, mood: "wander", rules: [{ when: "near", do: "say", text: fight ? "They're coming. Hold the line!" : "Well met, traveller." }] },
      ...(fight ? [{ race: foe, count: 5, mood: "hostile", rules: [{ when: "hurt", do: "flee" }] }] : [{ race: foe, count: 2, mood: "guard", rules: [{ when: "near", do: "say", text: "Keep your distance." }] }])],
    quest: town ? [{ do: "talk", race: hero, say: `Find a ${hero} in the village`, reply: fight ? "Raiders, from the hills. Help us!" : "Something glitters out in the wilds." }, { ...goal, do: goal.type }] : undefined,
    scatter: { trees: biome === "desert" ? 30 : 140, rocks: 45, bushes: biome === "desert" ? 6 : 24, crates: town ? 14 : 6 }, goal,
  });
}

// What ALE is told: the exact names it may use, and one finished example. The writers behind ALE are a mix of
// models, and the smaller ones drift into plans, code or a schema of their own; a worked example keeps them on
// this one (measured: 1 in 6 replies was a spec without it, most are with it).
export const WORLD_PROMPT = `You are ALE, the world maker of Build a Grudge (Grudge Studio). You turn one sentence into ONE new, original 3D world built from Grudge Studio's own models, written as a JSON object. Not code, not a plan, not prose: only the JSON object, starting with { and ending with }.
Allowed values:
biome: ${BIOME.join(" ")}. sky: day dusk night. size: 100-200. hills, water, fog: 0-1. hero and folk race: ${RACE.join(" ")}.
places (up to 10): kind ${KINDS.join(" ")}; x and z -60..60, at least 10 from 0,0 (the spawn); turn in degrees. Group them into a believable settlement.
folk (up to 3 groups): race, count 1-6, mood wander|guard|hostile, and optional rules (up to 4): when start|near|hit|hurt, do say|chase|flee|guard|wander|give, text, gold 1-50.
scatter: trees 0-300, rocks 0-120, bushes 0-50, crates 0-30 (wooden crates anyone can push).
goal: type collect (count 3-15, item ember|crystal|coin) | reach | survive (time 45-180) | defeat (count).
quest (optional, 2-5 steps in order): do visit (place: a kind you placed) | talk (race of non-hostile folk, reply: what they say) | collect | defeat | reach | survive, each with say: the instruction shown.
Survive and defeat need hostile folk. The hero fights (F or click), and defeated raiders drop gold.
Example, for "a quiet elf grove where lost crystals hide":
{"title":"Grove of Echoes","promise":"Ask the elves, then find the lost crystals before the dead wake.","say":"The grove remembers you.","biome":"forest","sky":"dusk","seed":77,"size":140,"hills":0.5,"water":0.3,"fog":0.4,"hero":"elf",
"places":[{"kind":"hut","x":18,"z":-12,"turn":40},{"kind":"fountain","x":-14,"z":-16,"turn":0},{"kind":"alchemist","x":24,"z":10,"turn":-30}],
"folk":[{"race":"elf","count":3,"mood":"wander","rules":[{"when":"near","do":"say","text":"Mind the old stones."}]},{"race":"undead","count":3,"mood":"hostile","rules":[{"when":"hurt","do":"flee"}]}],
"scatter":{"trees":160,"rocks":40,"bushes":30,"crates":6},"goal":{"type":"collect","count":6,"item":"crystal"},
"quest":[{"do":"talk","race":"elf","reply":"The crystals fell beyond the stones.","say":"Speak to an elf"},{"do":"collect","count":6,"item":"crystal","say":"Gather the crystals"}]}`;

// When a writer answers with a world in its own shape ({"world": {"name": …, "description": …}} and the like),
// the parts that mean something here are kept and laid over the sentence's own world. Returns null when nothing
// in the reply is usable.
export function salvageSpec(reply) {
  const t = String(reply || ""), m = /```(?:json)?\s*(\{[\s\S]*\})\s*```/i.exec(t) || /(\{[\s\S]*\})/.exec(t);
  if (!m) return null;
  let o; try { o = JSON.parse(m[1]); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  if (o.world && typeof o.world === "object") o = { ...o, ...o.world };
  const str = (...v) => v.find((x) => typeof x === "string" && x.trim());
  const out = {};
  const title = str(o.title, o.name), promise = str(o.promise, o.description, o.goal, o.objective), say = str(o.say, o.intro, o.tagline);
  if (title) out.title = title; if (promise) out.promise = promise; if (say) out.say = say;
  if (BIOME.includes(o.biome)) out.biome = o.biome;
  if (RACE.includes(o.hero)) out.hero = o.hero;
  if (["day", "dusk", "night"].includes(o.sky)) out.sky = o.sky;
  for (const k of ["places", "folk", "quest"]) if (Array.isArray(o[k]) && o[k].length) out[k] = o[k];
  return Object.keys(out).length ? out : null;
}

// Only a reply that is really a world counts: a JSON object naming a biome and a hero or places. Prose with stray
// braces (a small fallback model rambling) returns null, so the maker tries the next writer or the sentence itself.
export function readSpec(reply) {
  const t = String(reply || ""), m = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/i.exec(t) || /^\s*(\{[\s\S]*\})\s*$/.exec(t);
  if (!m) return null;
  let o; try { o = JSON.parse(m[1]); } catch { return null; }
  if (o && o.world && typeof o.world === "object") o = { ...o, ...o.world };
  if (!o || typeof o !== "object" || !BIOME.includes(o.biome) || !(RACE.includes(o.hero) || Array.isArray(o.places))) return null;
  // a writer's own names for the title and promise still count
  const named = (v) => (typeof v === "string" && v.trim() ? v : undefined);
  return clean({ ...o, title: named(o.title) ?? named(o.name), promise: named(o.promise) ?? named(o.description) });
}
