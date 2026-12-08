// The world simulation runs in Node exactly as in the browser (that is what lets a room server run it).
// Run: node --test apps/build-a-grudge/test
import { test } from "node:test";
import assert from "node:assert/strict";
import RAPIER from "../vendor/rapier/rapier.mjs";
import { createSim, layoutWorld, PLACES, STEP } from "../js/sim.js";
import { clean, fromIdea, readSpec } from "../js/worldspec.js";

await RAPIER.init({});
const run = (sim, secs, input) => { for (let i = 0; i < Math.round(secs / STEP); i++) sim.step(typeof input === "function" ? input() : input || {}); };
const flat = (extra) => clean({ biome: "meadow", hero: "human", seed: 77, size: 120, hills: 0, water: 0, scatter: { trees: 0, rocks: 0, bushes: 0, crates: 0 }, places: [], folk: [], ...extra });
const inside = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };

test("the same spec lays out the same world", () => {
  const s = fromIdea("a dwarf village, collect crystals", 4242);
  assert.deepEqual(JSON.parse(JSON.stringify(layoutWorld(s), (k, v) => (typeof v === "function" ? undefined : v))), JSON.parse(JSON.stringify(layoutWorld(s), (k, v) => (typeof v === "function" ? undefined : v))));
});

test("the hero stands on the ground and stays on it", () => {
  const sim = createSim(RAPIER, fromIdea("misty mountain forest", 9));
  run(sim, 1);
  const h = sim.hero.now;
  assert.ok(sim.hero.grounded, "grounded");
  assert.ok(Math.abs(h.y - sim.heightAt(h.x, h.z)) < 0.15, `feet at ${h.y}, ground at ${sim.heightAt(h.x, h.z)}`);
  run(sim, 6, { x: 1, z: -0.3, run: true });
  const g = sim.hero.now;
  assert.ok(Math.hypot(g.x - h.x, g.z - h.z) > 10, "it walked");
  assert.ok(g.y > sim.heightAt(g.x, g.z) - 0.3, "never sinks into the hills");
  sim.destroy();
});

test("a jump goes up about a metre and lands", () => {
  const sim = createSim(RAPIER, flat());
  run(sim, 0.5);
  const y0 = sim.hero.now.y; let top = y0;
  for (let i = 0; i < 90; i++) { sim.step({ jump: i < 3 }); top = Math.max(top, sim.hero.now.y); }
  assert.ok(top - y0 > 0.9 && top - y0 < 1.6, `rose ${top - y0}`);
  assert.ok(sim.hero.grounded && Math.abs(sim.hero.now.y - y0) < 0.1, "landed");
  sim.destroy();
});

test("buildings are solid: walking at one never gets inside its footprint", () => {
  for (const kind of ["tavern", "tower-archer", "bakery"]) {
    const sim = createSim(RAPIER, flat({ places: [{ kind, x: 0, z: -20, turn: 30 }] }));
    const p = sim.layout.places[0], hull = PLACES[kind].hull.map(([x, z]) => [p.x + x * Math.cos(p.a) + z * Math.sin(p.a), p.z - x * Math.sin(p.a) + z * Math.cos(p.a)]);
    for (let i = 0; i < 600; i++) { const h = sim.hero.now; sim.step({ x: p.x - h.x, z: p.z - h.z }); assert.ok(!inside(hull, sim.hero.now.x, sim.hero.now.z), `${kind}: inside at step ${i}`); }
    const h = sim.hero.now;
    assert.ok(Math.hypot(h.x - p.x, h.z - p.z) < 10, `${kind}: got close (${Math.hypot(h.x - p.x, h.z - p.z)})`);
    sim.destroy();
  }
});

test("the hero pushes crates", () => {
  const sim = createSim(RAPIER, flat({ places: [{ kind: "hut", x: 0, z: -30 }], scatter: { trees: 0, rocks: 0, bushes: 0, crates: 6 } }));
  run(sim, 1); // let them settle
  const c0 = sim.crates()[0].p, start = { x: c0.x, z: c0.z };
  run(sim, 8, () => ({ x: start.x - sim.hero.now.x, z: start.z - sim.hero.now.z }));
  const c1 = sim.crates()[0].p;
  assert.ok(Math.hypot(c1.x - start.x, c1.z - start.z) > 0.3, `crate moved ${Math.hypot(c1.x - start.x, c1.z - start.z)}`);
  sim.destroy();
});

test("pickups count once each and the collect goal is won", () => {
  const sim = createSim(RAPIER, flat({ goal: { type: "collect", count: 4, item: "coin" } }));
  assert.equal(sim.items.length, 4);
  for (const it of sim.items) for (let i = 0; i < 60 * 20 && !it.taken; i++) sim.step({ x: it.x - sim.hero.now.x, z: it.z - sim.hero.now.z, run: true });
  const st = sim.state(), ev = sim.events().map((e) => e.type);
  assert.equal(st.got, 4); assert.equal(st.over, "won");
  assert.equal(ev.filter((t) => t === "collect").length, 4); assert.equal(ev.filter((t) => t === "won").length, 1);
  sim.destroy();
});

test("hostile folk chase and hurt; a survive world can be lost", () => {
  const sim = createSim(RAPIER, flat({ goal: { type: "survive", time: 120 }, folk: [{ race: "orc", count: 4, mood: "hostile" }] }));
  run(sim, 60);
  const st = sim.state();
  assert.ok(sim.events().some((e) => e.type === "hit"), "they hit");
  assert.equal(st.over, "lost");
  sim.destroy();
});

test("nobody leaves the world", () => {
  const sim = createSim(RAPIER, flat());
  run(sim, 20, { x: 1, z: 0.2, run: true });
  assert.ok(Math.hypot(sim.hero.now.x, sim.hero.now.z) <= sim.R * 0.92 + 0.01);
  sim.destroy();
});

test("worlds saved before crates existed get none", () => {
  const s = fromIdea("a camp", 3); delete s.scatter.crates;
  assert.equal(layoutWorld(s).crates.length, 0);
});

test("nobody and no crate starts inside a building", () => {
  const ideas = ["a dwarf village, collect crystals", "an orc town under siege, survive", "a pirate island fort", "a busy elven city market", "a frozen hamlet with a tavern"];
  let checked = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const L = layoutWorld(fromIdea(ideas[seed % ideas.length], seed * 7919));
    const feet = L.places.map((p) => PLACES[p.kind].hull.map(([x, z]) => [p.x + x * Math.cos(p.a) + z * Math.sin(p.a), p.z - x * Math.sin(p.a) + z * Math.cos(p.a)]));
    for (const f of [...L.folk, ...L.crates]) { checked++; for (const poly of feet) assert.ok(!inside(poly, f.x, f.z), `seed ${seed}: something starts inside a building at ${f.x.toFixed(1)}, ${f.z.toFixed(1)}`); }
  }
  assert.ok(checked > 500);
});

test("nobody and no crate starts inside a rock, however small", () => {
  let checked = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const L = layoutWorld(fromIdea(seed % 2 ? "a rocky orc camp" : "a stony dwarf village", seed * 104729));
    for (const f of [...L.folk, ...L.crates]) for (const r of L.rocks) { checked++; assert.ok(Math.hypot(f.x - r.x, f.z - r.z) > r.k + 0.3, `seed ${seed}: starts inside a rock (k ${r.k.toFixed(2)})`); }
  }
  assert.ok(checked > 1000);
});

test("no crate starts inside a person, and nobody inside anybody", () => {
  let pairs = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const L = layoutWorld(fromIdea(seed % 2 ? "a busy orc town market" : "a crowded dwarf village under raid", seed * 7907));
    L.folk.forEach((f, i) => {
      for (const c of L.crates) { pairs++; assert.ok(Math.hypot(f.x - c.x, f.z - c.z) > 0.35 + 0.65 * c.k + 0.1, `seed ${seed}: a crate starts inside someone`); }
      for (const o of L.folk.slice(i + 1)) { pairs++; assert.ok(Math.hypot(f.x - o.x, f.z - o.z) > 0.8, `seed ${seed}: two people start inside each other`); }
    });
  }
  assert.ok(pairs > 1000);
});

test("a person or building whose model failed is taken out of the world", () => {
  const sim = createSim(RAPIER, flat({ places: [{ kind: "tavern", x: 0, z: -14 }], folk: [{ race: "orc", count: 1, mood: "hostile" }], goal: { type: "survive", time: 100 } }));
  sim.dropFolk(0); sim.dropPlace(0);
  run(sim, 8, () => ({ x: -sim.hero.now.x, z: -14 - sim.hero.now.z }));
  assert.ok(Math.hypot(sim.hero.now.x, sim.hero.now.z + 14) < 1.5, "walked through where the tavern was");
  assert.equal(sim.state().hp, 100, "the dropped raider never hit");
  sim.destroy();
});

// ---- combat, people's rules and quests ----
const face = (sim, x, z) => { for (let i = 0; i < 30; i++) sim.step({ x: (x - sim.hero.now.x) * 0.001, z: (z - sim.hero.now.z) * 0.001 }); };
const walkTo = (sim, x, z, near = 1.6, secs = 20) => { for (let i = 0; i < secs * 60 && Math.hypot(x() - sim.hero.now.x, z() - sim.hero.now.z) > near; i++) sim.step({ x: x() - sim.hero.now.x, z: z() - sim.hero.now.z }); };

test("strikes land in front, knock back, and defeating every raider wins a defeat world", () => {
  const sim = createSim(RAPIER, flat({ goal: { type: "defeat" }, folk: [{ race: "orc", count: 2, mood: "hostile" }] }));
  assert.equal(sim.state().goal, "defeat"); assert.equal(sim.state().need, 2);
  let n = 0;
  for (let k = 0; k < 600 && !sim.state().over; k++) {
    const foe = sim.folk.find((a) => !a.dead);
    sim.step({ x: foe.now.x - sim.hero.now.x, z: foe.now.z - sim.hero.now.z, attack: ++n });
    for (let i = 0; i < 40; i++) sim.step({ x: foe.now.x - sim.hero.now.x, z: foe.now.z - sim.hero.now.z, attack: n });
  }
  const st = sim.state(), ev = sim.events().map((e) => e.type);
  assert.equal(st.over, "won", `hp ${st.hp}, defeated ${st.defeated}`);
  assert.equal(st.defeated, 2); assert.equal(st.gold, 10, "each raider drops 5 gold");
  assert.ok(ev.includes("struck") && ev.includes("defeat") && ev.includes("swing"));
  sim.destroy();
});

test("a strike behind the hero misses, and a held key strikes only once", () => {
  const sim = createSim(RAPIER, flat({ folk: [{ race: "human", count: 1, mood: "guard" }] }));
  const a = sim.folk[0];
  walkTo(sim, () => a.now.x, () => a.now.z, 1.8);
  face(sim, sim.hero.now.x * 2 - a.now.x, sim.hero.now.z * 2 - a.now.z); // turn away
  for (let i = 0; i < 60; i++) sim.step({ attack: 1 }); // one press, held for a second
  assert.equal(a.hp, a.max, "missed from behind");
  face(sim, a.now.x, a.now.z);
  for (let i = 0; i < 60; i++) sim.step({ attack: 2 });
  assert.equal(a.hp, a.max - 20, "one hit for one press");
  assert.equal(a.mood, "hostile", "and now they fight back");
  sim.destroy();
});

test("people follow their rules: greet when near, pay when talked to, flee when hurt", () => {
  const sim = createSim(RAPIER, flat({ folk: [
    { race: "dwarf", count: 1, mood: "guard", rules: [{ when: "near", do: "say", text: "Halt!" }, { when: "near", do: "give", gold: 7, text: "Take this." }] },
    { race: "orc", count: 1, mood: "guard", rules: [{ when: "hurt", do: "flee" }] }] }));
  const [dw, orc] = sim.folk;
  walkTo(sim, () => dw.now.x, () => dw.now.z, 3);
  const said = sim.events().filter((e) => e.type === "say").map((e) => e.text);
  assert.ok(said.includes("Halt!") && said.includes("Take this."));
  assert.equal(sim.state().gold, 7);
  walkTo(sim, () => orc.now.x, () => orc.now.z, 1.8); face(sim, orc.now.x, orc.now.z);
  for (let n = 1; n <= 2; n++) { face(sim, orc.now.x, orc.now.z); for (let i = 0; i < 40; i++) sim.step({ attack: n, x: (orc.now.x - sim.hero.now.x) * 0.001, z: (orc.now.z - sim.hero.now.z) * 0.001 }); }
  assert.equal(orc.mood, "flee", `orc hp ${orc.hp}`);
  sim.destroy();
});

test("a quest runs its steps in order and is won at the end", () => {
  const sim = createSim(RAPIER, flat({ places: [{ kind: "tavern", x: 0, z: -30 }], folk: [{ race: "elf", count: 1, mood: "guard" }],
    quest: [{ do: "talk", race: "elf", reply: "The tavern, quick!" }, { do: "visit", place: "tavern" }, { do: "collect", count: 3, item: "coin" }] }));
  assert.equal(sim.state().steps, 3); assert.equal(sim.state().goal, "talk");
  const elf = sim.folk[0];
  walkTo(sim, () => elf.now.x, () => elf.now.z, 2);
  assert.equal(sim.state().goal, "visit");
  assert.ok(sim.events().some((e) => e.type === "say" && e.text === "The tavern, quick!"));
  walkTo(sim, () => 0, () => -30, 9);
  assert.equal(sim.state().goal, "collect");
  for (const it of sim.items) walkTo(sim, () => it.x, () => it.z, 0.5);
  assert.equal(sim.state().over, "won");
  sim.destroy();
});

test("rules and quests are data: anything else is dropped", () => {
  const s = clean({ folk: [{ race: "orc", count: 1, mood: "guard", rules: [{ when: "near", do: "eval", text: "alert(1)" }, { when: "start", do: "say", text: "x".repeat(500) }, "fetch('/x')"] }],
    places: [{ kind: "tavern", x: 20, z: 20 }], quest: [{ do: "visit", place: "castle" }, { do: "visit", place: "tavern", say: "Go" }, { do: "hack" }, { do: "collect" }, { do: "collect" }] });
  assert.deepEqual(s.folk[0].rules, [{ when: "start", do: "say", text: "x".repeat(80) }]);
  assert.deepEqual(s.quest.map((q) => q.do), ["visit", "collect"]);
});

test("a reply in a writer's own shape still lends its name and description", async () => {
  const { salvageSpec } = await import("../js/worldspec.js");
  const v = salvageSpec('```json\n{"seed": 3, "world": {"name": "Dwarven Haven", "description": "A fortified town of dwarves", "biome": "tundra"}}\n```');
  assert.deepEqual(v, { title: "Dwarven Haven", promise: "A fortified town of dwarves" });
  assert.equal(salvageSpec("Here is a plan: build it with Vite."), null);
});

test("a crowded world leaves people out rather than stacking them in one spot", () => {
  // a small island with little dry land: before, 13 of these 18 raiders all started at (20, 20)
  const S = clean({ biome: "island", hero: "human", seed: 2, size: 80, hills: 0.2, water: 1, scatter: { trees: 60, rocks: 40, bushes: 0, crates: 0 },
    places: [{ kind: "tavern", x: 0, z: 10 }],
    folk: [{ race: "orc", count: 6, mood: "hostile" }, { race: "elf", count: 6, mood: "hostile" }, { race: "dwarf", count: 6, mood: "hostile" }] });
  const L = layoutWorld(S);
  assert.ok(L.folk.length > 0 && L.folk.length < 18, `placed ${L.folk.length}`);
  for (let i = 0; i < L.folk.length; i++) for (let j = i + 1; j < L.folk.length; j++)
    assert.ok(Math.hypot(L.folk[i].x - L.folk[j].x, L.folk[i].z - L.folk[j].z) > 1, `folk ${i} and ${j} overlap`);
  for (const f of L.folk) assert.ok(L.terrain.heightAt(f.x, f.z) > L.terrain.waterY, "everyone starts on dry land");
});

test("the hero never starts inside a building that reaches over the spawn", () => {
  // an unturned brewery at (-1.4, 8.95) passes clean() and its hull covers (0, 2)
  const S = flat({ places: [{ kind: "brewery", x: -1.4, z: 8.95 }] });
  const L = layoutWorld(S), hull = L.places[0] && (() => { const p = L.places[0], c = Math.cos(p.a), s = Math.sin(p.a); return PLACES.brewery.hull.map(([x, z]) => [p.x + x * c + z * s, p.z - x * s + z * c]); })();
  assert.ok(L.places.length === 1, "the brewery is there");
  assert.ok(!inside(hull, L.hero.x, L.hero.z), `hero starts at ${L.hero.x}, ${L.hero.z}`);
  const sim = createSim(RAPIER, S); run(sim, 1);
  assert.ok(!inside(hull, sim.hero.now.x, sim.hero.now.z), "and stays out");
  sim.destroy();
  const plain = layoutWorld(flat());
  assert.deepEqual(plain.hero, { x: 0, z: 2 }, "an open spawn is unchanged");
});

test("a world never ends won with the hero down", () => {
  // survive worlds whose raiders can just about finish the hero as the timer runs out
  for (let seed = 1; seed <= 12; seed++) {
    const sim = createSim(RAPIER, flat({ seed, goal: { type: "survive", time: 30 }, folk: [{ race: "orc", count: 2 + (seed % 3), mood: "hostile" }] }));
    for (let i = 0; i < 31 * 60 && !sim.state().over; i++) sim.step({});
    const st = sim.state();
    assert.ok(st.over, `seed ${seed}: it ended`);
    if (st.hp <= 0) assert.equal(st.over, "lost", `seed ${seed}: down at the end, so lost`);
    sim.destroy();
  }
});

test("nobody starts on top of the hero", () => {
  // a tavern at (0, 10) used to let one of its guards start about 0.3 m from the hero
  let checked = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const L = layoutWorld(flat({ seed, places: [{ kind: "tavern", x: 0, z: 10 }], folk: [{ race: "dwarf", count: 6, mood: "guard" }, { race: "elf", count: 6, mood: "wander" }] }));
    for (const f of L.folk) { checked++; assert.ok(Math.hypot(f.x - L.hero.x, f.z - L.hero.z) > 3.5, `seed ${seed}: someone starts ${Math.hypot(f.x - L.hero.x, f.z - L.hero.z).toFixed(2)} m from the hero`); }
  }
  assert.ok(checked > 200);
});

// ---- a room: the server's world and a player's copy ----
test("a player's copy predicts its own hero and follows the server for everything else", () => {
  const S = fromIdea("a dwarf village under orc raid", 31);
  const server = createSim(RAPIER, S, { noHero: true });
  server.addHero("ana"); server.addHero("bo");
  const ana = createSim(RAPIER, S, { client: true, heroId: "ana" });
  for (let i = 0; i < 6 * 60; i++) {
    const mine = { x: 1, z: -0.4, run: true, seq: Math.floor(i / 2) + 1 }; // a new input every other step
    ana.step(mine);
    server.step({ ana: mine, bo: { x: -1, z: 0.2 } });
    if (i % 3 === 2) { const s = server.snapshot(); s.events = server.events(); ana.applySnap(s); } // 20 snapshots a second
  }
  const sh = server.heroes.find((h) => h.id === "ana").now, ch = ana.hero.now;
  assert.equal(ana.heroes.length, 2, "the other player appears");
  assert.ok(Math.hypot(sh.x - ch.x, sh.z - ch.z) < 0.8, `own hero within 0.8 m of the server (${Math.hypot(sh.x - ch.x, sh.z - ch.z).toFixed(2)})`);
  const sb = server.heroes.find((h) => h.id === "bo").now, cb = ana.heroes.find((h) => h.id === "bo").now;
  assert.ok(Math.hypot(sb.x - cb.x, sb.z - cb.z) < 1, "the other player is where the server has them");
  server.folk.forEach((a, i) => { if (!a.dead && !a.gone) assert.ok(Math.hypot(a.now.x - ana.folk[i].now.x, a.now.z - ana.folk[i].now.z) < 1.2, `folk ${i} follows the server`); });
  assert.equal(ana.state().steps, server.state().steps);
  // a player who leaves disappears
  server.removeHero("bo"); const s = server.snapshot(); ana.applySnap(s); assert.equal(ana.heroes.length, 1);
  server.destroy(); ana.destroy();
});

test("in a room, a player's own strike is only shown, never landed by the copy", () => {
  const S = flat({ folk: [{ race: "orc", count: 1, mood: "hostile" }] });
  const c = createSim(RAPIER, S, { client: true, heroId: "ana" }), server = createSim(RAPIER, S, { noHero: true });
  server.addHero("ana"); c.applySnap(server.snapshot());
  c.step({ attack: 1, seq: 1 });
  assert.deepEqual(c.events().map((e) => e.type), ["swing"]);
  assert.equal(c.folk[0].hp, c.folk[0].max, "the copy took no health off");
  c.destroy(); server.destroy();
});

test("each near rule keeps its own distance", () => {
  const sim = createSim(RAPIER, flat({ folk: [{ race: "dwarf", count: 1, mood: "guard", rules: [{ when: "near", do: "say", text: "Hail!", dist: 20 }, { when: "near", do: "give", gold: 9, text: "For you.", dist: 2 }] }] }));
  const [dw] = sim.folk;
  walkTo(sim, () => dw.now.x, () => dw.now.z, 12); // inside 20 m, outside 2 m
  assert.ok(sim.events().some((e) => e.text === "Hail!"), "greets from afar");
  assert.equal(sim.state().gold, 0, "no gold yet at 12 m");
  walkTo(sim, () => dw.now.x, () => dw.now.z, 1.6);
  assert.equal(sim.state().gold, 9, "gold up close");
  sim.destroy();
});

test("defeat counts raiders only, and a one-raider goal needs one", () => {
  assert.equal(clean({ goal: { type: "defeat", count: 1 } }).goal.count, 1);
  const sim = createSim(RAPIER, flat({ goal: { type: "defeat", count: 1 }, folk: [{ race: "elf", count: 1, mood: "wander" }, { race: "orc", count: 1, mood: "guard" }] }));
  // no raiders at all: clean() brought some in, and the goal still asks for one
  assert.equal(sim.layout.steps[0].count, 1);
  const elf = sim.folk.find((a) => a.race === "elf");
  for (let n = 1; n <= 8 && !elf.dead; n++) { walkTo(sim, () => elf.now.x, () => elf.now.z, 1.6); face(sim, elf.now.x, elf.now.z); for (let i = 0; i < 40; i++) sim.step({ attack: n }); }
  assert.ok(elf.dead, "the elf went down");
  assert.equal(sim.state().defeated, 0, "a townsperson you turned on isn't a raider");
  assert.equal(sim.state().over, null);
  sim.destroy();
});

test("a quest step whose people never stood up is skipped, not stranded", () => {
  const S = flat({ folk: [{ race: "elf", count: 1, mood: "wander" }, { race: "orc", count: 2, mood: "hostile" }], quest: [{ do: "talk", race: "elf", reply: "Hi" }, { do: "defeat", count: 2 }, { do: "survive", time: 20 }] });
  const sim = createSim(RAPIER, S);
  sim.folk.forEach((a, i) => sim.dropFolk(i)); // every model failed to load
  for (let i = 0; i < 5; i++) sim.step({});
  assert.equal(sim.state().goal, "survive", `stuck on ${sim.state().goal}`);
  sim.destroy();
});

test("a building asked for in a corner stands where the hero can walk up to it", () => {
  const S = clean({ biome: "meadow", hero: "human", seed: 3, size: 100, hills: 0, water: 0, scatter: { trees: 0, rocks: 0, bushes: 0, crates: 0 }, places: [{ kind: "tower-archer", x: 60, z: 60 }], folk: [], quest: [{ do: "visit", place: "tower-archer" }] });
  const p = S.places[0];
  assert.ok(Math.hypot(p.x, p.z) <= 38.01, `placed at ${p.x}, ${p.z}`);
  const sim = createSim(RAPIER, S);
  walkTo(sim, () => p.x, () => p.z, 1, 30);
  assert.equal(sim.state().over, "won");
  sim.destroy();
});

test("a visit to a building whose model failed moves on", () => {
  const sim = createSim(RAPIER, flat({ places: [{ kind: "tavern", x: 0, z: -30 }], quest: [{ do: "visit", place: "tavern" }, { do: "survive", time: 20 }] }));
  sim.dropPlace(0);
  for (let i = 0; i < 3; i++) sim.step({});
  assert.equal(sim.state().goal, "survive");
  sim.destroy();
});

test("only the five kept quest steps can bring in raiders", () => {
  const S = clean({ biome: "meadow", hero: "human", folk: [{ race: "elf", count: 2, mood: "wander" }], places: [{ kind: "tavern", x: 20, z: 0 }],
    quest: [{ do: "visit", place: "tavern" }, { do: "talk", race: "elf" }, { do: "visit", place: "tavern" }, { do: "talk", race: "elf" }, { do: "reach" }, { do: "defeat" }] });
  assert.ok(!S.folk.some((f) => f.mood === "hostile"), "no raiders for a peaceful quest");
});

test("a strike reaches across, not up a cliff", () => {
  const sim = createSim(RAPIER, flat({ folk: [{ race: "orc", count: 1, mood: "guard" }] }));
  const [orc] = sim.folk;
  walkTo(sim, () => orc.now.x, () => orc.now.z, 1.6); face(sim, orc.now.x, orc.now.z);
  orc.now = { ...orc.now, y: orc.now.y + 3 }; // as if on a ledge 3 m up
  sim.step({ attack: 1 });
  assert.ok(!sim.events().some((e) => e.type === "struck"), "no hit 3 m up");
  sim.destroy();
});

test("a writer's world in a wrapper keeps its name and description", () => {
  const S = readSpec('{"world":{"name":"Dwarven Haven","description":"A fortified town","biome":"forest","hero":"dwarf"}}');
  assert.equal(S.title, "Dwarven Haven"); assert.equal(S.promise, "A fortified town");
});
