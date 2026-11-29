// The world simulation runs in Node exactly as in the browser (that is what lets a room server run it).
// Run: node --test apps/build-a-grudge/test
import { test } from "node:test";
import assert from "node:assert/strict";
import RAPIER from "../vendor/rapier/rapier.mjs";
import { createSim, layoutWorld, PLACES, STEP } from "../js/sim.js";
import { clean, fromIdea } from "../js/worldspec.js";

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
