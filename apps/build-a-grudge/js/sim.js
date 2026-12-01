// The world's simulation: layout, physics and rules, with no DOM and no Three.js, so the same file runs in the
// browser and (for multiplayer rooms) on the server. world.js draws what this computes.
//
// Physics is Rapier (passed in as RAPIER, already initialised): a heightfield for the ground, the real footprints
// of the Grudge buildings (convex hulls measured from their GLBs), tree trunks, rock hulls, pushable crates, and
// sensors for pickups and the beacon. Every character is a kinematic capsule moved by Rapier's character controller,
// which climbs steps and slopes, slides along walls and pushes crates. The world advances in fixed 60 Hz steps.

export const STEP = 1 / 60;
const GRAVITY = 18, JUMP = 6.5, WALK = 5, RUN = 9, CAP_R = 0.35, CAP_H = 0.55; // capsule: 1.8 m tall
const FEET = CAP_R + CAP_H; // capsule centre above the feet

// What a spec may name. Heights in metres; r = clearing radius around the place. hull = the building's footprint
// at body height, measured from its GLB after it is scaled to h (x, z in metres, before the place's turn).
export const PLACES = {
  tavern: { url: "/models/orc_settlement/Tavern.glb", h: 9, r: 7, hull: [[-4.4, 3.3], [-4.4, -3.3], [-4.1, -3.7], [-1.4, -4.8], [-0.9, -4.8], [1.8, -3.7], [2.9, -0.2], [1.8, 3.6], [-1.4, 4.8], [-4.1, 3.7]] },
  smithy: { url: "/models/orc_settlement/Smithy.glb", h: 8, r: 6, hull: [[-4.8, -1.5], [-4.5, -1.9], [0.7, -5.1], [2.9, -5.1], [4.4, -3], [4.7, -2.5], [4.2, 4], [-0.5, 4.6], [-4.5, 2.9], [-4.8, 2.4]] },
  hut: { url: "/models/orc_settlement/Dwelling_Hut.glb", h: 6, r: 4.5, hull: [[-0.5, 0.9], [1.6, -5.6], [1.9, -5.9], [2.2, -5.6], [2.2, -3.1], [2.2, 5.7], [2.1, 6], [1.5, 6.1], [1.3, 6], [-0.5, 1.2]] },
  brewery: { url: "/models/orc_settlement/Brewery.glb", h: 8, r: 6, hull: [[-5, 1.7], [-4.8, -2.1], [-4.4, -2.6], [0.7, -7], [1.6, -7], [2.5, -5.7], [3.9, 5.1], [2.9, 6.9], [0.4, 6.8], [-4.7, 2.3]] },
  alchemist: { url: "/models/orc_settlement/Alchemist_House.glb", h: 8, r: 5.5, hull: [[-2.9, -0.8], [0, -2.6], [0.3, -2.6], [2.1, -1.6], [2.7, -0.7], [2.9, 0], [2.1, 1.6], [0.3, 2.6], [0, 2.6], [-2.9, 0.8]] },
  bakery: { url: "/models/orc_settlement/Bakery.glb", h: 7, r: 5.5, hull: [[-6.4, -0.6], [-5.4, -1.5], [-1.1, -3.9], [-0.3, -3.9], [5.8, -1.8], [5.8, 1.8], [-0.3, 3.9], [-1.1, 3.9], [-5.4, 1.5], [-6.4, 0.5]] },
  tent: { url: "/models/orc_settlement/Tent_Large.glb", h: 5, r: 4, hull: [[-2.6, 0], [-2.3, -3], [-2.1, -3.5], [1.3, -4], [2.4, -3.6], [2.7, 2.8], [2.1, 3.4], [1.1, 3.7], [-0.6, 3.9], [-2.2, 3.8]] },
  fountain: { url: "/models/orc_settlement/Fountain_Large.glb", h: 4, r: 3.5, hull: [[-2, 2], [-2, -2], [-1.4, -2.3], [2, -0.3], [2, 0.3], [-1.4, 2.3]] },
  "tower-archer": { url: "/models/battle_towers/Archer_Tower_L1.glb", h: 13, r: 4, hull: [[-1.5, -0.7], [-1.5, -1.5], [1.5, -1.5], [1.5, 0.8], [1.5, 1.7], [0.7, 2.4], [0.5, 2.6], [0.4, 2.7], [-0.6, 2.6], [-1.5, 1.7]] },
  "tower-fire": { url: "/models/battle_towers/Fire_Tower_L1.glb", h: 13, r: 4, hull: [[-1.8, -0.1], [-1.2, -1.4], [-0.1, -1.9], [1.3, -1.3], [1.8, -0.2], [1.3, 1.1], [0.6, 1.9], [0.3, 2.1], [-0.5, 2], [-1.3, 1.1]] },
  "tower-cannon": { url: "/models/battle_towers/Cannon_Tower_L1.glb", h: 12, r: 4, hull: [[-2.1, 0], [-1.5, -1.5], [0, -2.1], [1.5, -1.5], [2.1, 0], [1.5, 1.5], [0.7, 2.3], [0.4, 2.5], [-0.6, 2.4], [-1.5, 1.5]] },
};
export const RACES = { human: "human", dwarf: "dwarf", barbarian: "barbarian", elf: "elf", orc: "orc", undead: "undead" };
export const BIOME_NAMES = ["forest", "meadow", "desert", "snow", "volcanic", "swamp", "island"];
export const TREE_OF = { forest: "pine", meadow: "oak", desert: "palm", snow: "pine", volcanic: "dead", swamp: "oak", island: "palm" };

// ---- seeded noise ----
export function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function noise2(seed) {
  const r = rng(seed), p = new Uint8Array(512), g = [];
  for (let i = 0; i < 256; i++) { p[i] = i; const a = r() * Math.PI * 2; g.push([Math.cos(a), Math.sin(a)]); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const dot = (h, x, y) => { const v = g[h & 255]; return v[0] * x + v[1] * y; };
  return (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y, u = fade(xf), v = fade(yf), A = p[X & 255] + (Y & 255), B = p[(X + 1) & 255] + (Y & 255);
    const a = dot(p[A], xf, yf), b = dot(p[B], xf - 1, yf), c = dot(p[A + 1], xf, yf - 1), d = dot(p[B + 1], xf - 1, yf - 1);
    return (a + u * (b - a)) + v * ((c + u * (d - c)) - (a + u * (b - a)));
  };
}

// ---- small maths ----
const quatY = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
function quatEuler(x, y, z) { // Three.js "XYZ" order
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return { x: s1 * c2 * c3 + c1 * s2 * s3, y: c1 * s2 * c3 - s1 * c2 * s3, z: c1 * c2 * s3 + s1 * s2 * c3, w: c1 * c2 * c3 - s1 * s2 * s3 };
}
function rotate(q, v) { // v' = q v q*
  const { x, y, z, w } = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const PHI = (1 + Math.sqrt(5)) / 2, IP = 1 / PHI;
const DODECA = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1], [0, IP, PHI], [0, IP, -PHI], [0, -IP, PHI], [0, -IP, -PHI], [IP, PHI, 0], [IP, -PHI, 0], [-IP, PHI, 0], [-IP, -PHI, 0], [PHI, 0, IP], [PHI, 0, -IP], [-PHI, 0, IP], [-PHI, 0, -IP]].map((v) => v.map((c) => c / Math.sqrt(3)));

// A place's real footprint in world space, and how far a point is from it (negative inside), so nothing is laid
// out inside a building: its clearing circle is only a rough guess at its shape.
function footprint(p) {
  const c = Math.cos(p.a), s = Math.sin(p.a);
  return PLACES[p.kind].hull.map(([x, z]) => [p.x + x * c + z * s, p.z - x * s + z * c]); // the same turn Three.js gives rotation.y
}
function edgeDistance(poly, x, z) {
  let inside = false, best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j], [bx, bz] = poly[i];
    if ((bz > z) !== (az > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return inside ? -best : best;
}

// ---- terrain ----
export function makeTerrain(S) {
  const noise = noise2(S.seed), R = S.size / 2;
  const pads = [{ x: 0, z: 0, r: 7 }, ...S.places.map((p) => ({ x: p.x, z: p.z, r: (PLACES[p.kind]?.r || 5) + 3 }))];
  const amp = 2 + S.hills * 16, waterY = S.water > 0 ? -1.5 + S.water * 3 : -999;
  const raw = (x, z) => {
    let h = 0, f = 1 / 40, a = 1;
    for (let o = 0; o < 5; o++) { h += noise(x * f, z * f) * a; f *= 2; a *= 0.5; }
    h *= amp;
    const d = Math.hypot(x, z) / R;
    if (S.biome === "island" || S.water > 0.6) h = h * 0.6 + (1 - d * d * 1.6) * 6 - 2; else if (d > 0.85) h += (d - 0.85) * 60;
    return h;
  };
  const heightAt = (x, z) => {
    let h = raw(x, z);
    for (const p of pads) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r * 1.6) { const ph = Math.max(raw(p.x, p.z), waterY + 0.8), t = Math.min(1, Math.max(0, (d - p.r) / (p.r * 0.6))); h = ph + (h - ph) * t * t; } }
    return h;
  };
  return { R, pads, amp, waterY, heightAt, noise, SEG: 160 };
}

// ---- layout: where everything stands. Pure and seeded: the same spec always lays out the same world. ----
export function layoutWorld(S) {
  const T = makeTerrain(S), { R, pads, waterY, heightAt } = T, rand = rng(S.seed);
  const free = (x, z, r) => heightAt(x, z) > waterY + 0.4 && Math.hypot(x, z) < R * 0.92 && pads.every((p) => Math.hypot(x - p.x, z - p.z) > p.r + r);
  const solids = []; // { x, z, r }: rough circles, for keeping things apart when laying out
  const clearOf = (x, z, r, list = solids) => list.every((s) => Math.hypot(x - s.x, z - s.z) > s.r + r + 0.6);
  const spot = (r, tries = 30, g = rand) => { for (let i = 0; i < tries; i++) { const x = (g() * 2 - 1) * R * 0.9, z = (g() * 2 - 1) * R * 0.9; if (free(x, z, r) && clearOf(x, z, r)) return { x, z }; } return null; };

  // trees, then rocks (this order, and these draws, keep worlds saved before physics looking the same)
  const trees = [];
  for (let i = 0; i < S.scatter.trees; i++) { const s = spot(1.5); if (s) trees.push({ ...s, k: 0.8 + rand() * 0.9, a: rand() * 6.28 }); }
  for (const t of trees) { t.y = heightAt(t.x, t.z) - 0.1; solids.push({ x: t.x, z: t.z, r: 0.5 * t.k }); }
  const rocks = [];
  for (let i = 0; i < S.scatter.rocks; i++) { const s = spot(1); if (s) rocks.push({ ...s, k: 0.4 + rand() * 1.6, a: rand() * 6.28 }); }
  for (const r of rocks) { r.ex = rand(); r.ez = rand(); r.sy = r.k * (0.6 + rand() * 0.4); r.y = heightAt(r.x, r.z) + r.k * 0.2; if (r.k > 1) solids.push({ x: r.x, z: r.z, r: r.k * 0.8 }); }

  // the quest: steps done in order (a world with only a goal has one step). Steps that can't happen here are dropped:
  // a visit to a building the world doesn't have, a talk with people who aren't there, a fight with no raiders.
  const goal = { ...S.goal }, kinds = new Set(S.places.map((p) => p.kind));
  const raiders = S.folk.filter((f) => f.mood === "hostile").reduce((n, f) => n + f.count, 0);
  let steps = (S.quest?.length ? S.quest : [{ ...goal, do: goal.type }]).map((q) => ({ ...q }))
    .filter((q) => (q.do !== "visit" || kinds.has(q.place)) && (q.do !== "talk" || S.folk.some((f) => f.race === q.race && f.mood !== "hostile")) && (q.do !== "defeat" || raiders > 0));
  steps.forEach((q) => { if (q.do === "defeat") q.count = Math.min(q.count || raiders, raiders); });
  const collect = steps.find((q) => q.do === "collect"), items = [];
  if (collect) for (let i = 0; i < collect.count; i++) { const s = spot(1, 60); if (s) items.push({ x: s.x, y: heightAt(s.x, s.z) + 1.2, z: s.z }); }
  if (collect && !items.length) collect.do = "reach"; // nowhere to put them: walk to the beacon instead
  if (!steps.length) steps = [{ do: "reach" }];
  if (goal.type === "collect" && !items.length) goal.type = "reach";
  let beacon = null;
  if (steps.some((q) => q.do === "reach")) {
    let best = null; for (let i = 0; i < 40; i++) { const s = spot(2); if (s && (!best || Math.hypot(s.x, s.z) > Math.hypot(best.x, best.z))) best = s; }
    best ||= { x: R * 0.6, z: -R * 0.6 };
    beacon = { x: best.x, y: heightAt(best.x, best.z), z: best.z };
  }

  // places stand on their pads
  const places = S.places.filter((p) => PLACES[p.kind]).map((p) => ({ ...p, y: heightAt(p.x, p.z), a: (p.turn || 0) * Math.PI / 180 }));
  const feet = places.map(footprint);
  // people and crates also keep clear of small rocks (which are solid too, but never kept trees and items apart)
  const withPlaces = [...solids, ...rocks.filter((r) => r.k <= 1).map((r) => ({ x: r.x, z: r.z, r: r.k * 0.95 }))], offPlaces = (x, z, r) => feet.every((f) => edgeDistance(f, x, z) > r + 0.4);

  // the hero starts at (0, 2) unless a big building reaches over the spawn: then the nearest clear ground
  // (searched in rings, with no random draws, so nothing else in the world moves)
  let hero = { x: 0, z: 2 };
  if (!offPlaces(hero.x, hero.z, 0.8)) {
    hero = null;
    for (let d = 1; d <= 30 && !hero; d++) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = Math.sin(a) * d, z = 2 + Math.cos(a) * d;
      if (offPlaces(x, z, 0.8) && heightAt(x, z) > waterY + 0.2 && Math.hypot(x, z) < R * 0.9) { hero = { x, z }; break; }
    }
    hero ||= { x: 0, z: 2 };
  }

  // folk: each has its own generators (outfit, spawn, wander), so load order and model details never move anyone
  const folk = [];
  S.folk.forEach((f, gi) => {
    for (let i = 0; i < f.count; i++) {
      const id = S.seed * 31 + i * 97 + f.race.length + gi * 7919, g = rng(id + 1);
      const home = places.length && f.mood !== "hostile" ? places[Math.floor(g() * places.length)] : null;
      let s = null;
      const apart = (x, z) => Math.hypot(x - hero.x, z - hero.z) > 3.5 && folk.every((o) => Math.hypot(x - o.x, z - o.z) > 1); // nobody starts inside anybody, or on the hero (other players spawn within 2.5 m)
      if (home) for (let k = 0; k < 12 && !s; k++) { const x = home.x + (g() - 0.5) * 16, z = home.z + (g() - 0.5) * 16; if (Math.hypot(x, z) < R * 0.9 && heightAt(x, z) > waterY && clearOf(x, z, 1, withPlaces) && offPlaces(x, z, 0.5) && apart(x, z)) s = { x, z }; }
      s ||= (() => { for (let k = 0; k < 200; k++) { const x = (g() * 2 - 1) * R * 0.9, z = (g() * 2 - 1) * R * 0.9; if (free(x, z, 1) && clearOf(x, z, 1, withPlaces) && offPlaces(x, z, 1) && apart(x, z)) return { x, z }; } return null; })();
      if (!s) continue; // nowhere clear to stand: leave this one out rather than stack people or put them in a wall
      folk.push({ race: f.race, mood: f.mood, armed: f.mood !== "wander", outfit: id, home: s, x: s.x, z: s.z, group: gi, rules: f.rules || [] });
    }
  });

  // the quest against who actually stands in the world (layout can leave people out)
  const placedRaiders = folk.filter((f) => f.mood === "hostile").length;
  steps = steps.filter((q) => (q.do !== "talk" || folk.some((f) => f.race === q.race && f.mood !== "hostile")) && (q.do !== "defeat" || placedRaiders > 0));
  steps.forEach((q) => { if (q.do === "defeat") q.count = Math.min(q.count, placedRaiders); });
  if (!steps.length) steps = [{ do: beacon ? "reach" : "survive", time: 60 }];

  // crates to push about: near the buildings when there are any
  const crates = [], cg = rng(S.seed + 5), n = S.scatter.crates ?? 0;
  for (let i = 0, tries = 0; crates.length < n && tries < n * 20; tries++) {
    const p = places.length ? places[i++ % places.length] : null;
    const x = p ? p.x + (cg() - 0.5) * (PLACES[p.kind].r * 2 + 8) : (cg() * 2 - 1) * R * 0.6, z = p ? p.z + (cg() - 0.5) * (PLACES[p.kind].r * 2 + 8) : (cg() * 2 - 1) * R * 0.6;
    if (Math.hypot(x, z) < 4 || Math.hypot(x, z) > R * 0.88 || heightAt(x, z) < waterY + 0.3 || !clearOf(x, z, 0.8, withPlaces) || !offPlaces(x, z, 0.8) || folk.some((f) => Math.hypot(x - f.x, z - f.z) < 1.5) || !clearOf(x, z, 0.5, crates.map((c) => ({ ...c, r: 0.7 })))) continue;
    crates.push({ x, z, y: heightAt(x, z) + 0.46, a: cg() * 6.28, k: 0.75 + cg() * 0.35 });
  }

  return { spec: S, terrain: T, trees, rocks, places, items, beacon, goal, steps, folk, crates, hero };
}

// ---- physics and rules ----
export function createSim(RAPIER, S, opts = {}) {
  const L = layoutWorld(S), { R, waterY, heightAt, SEG } = L.terrain, R9 = RAPIER;
  const world = new R9.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;

  // ground: a heightfield sampled from the same terrain the renderer draws (index = row along z + column along x)
  const N = SEG, heights = new Float32Array((N + 1) * (N + 1));
  for (let ix = 0; ix <= N; ix++) for (let iz = 0; iz <= N; iz++) heights[iz + ix * (N + 1)] = heightAt(-R + (ix / N) * S.size, -R + (iz / N) * S.size);
  world.createCollider(R9.ColliderDesc.heightfield(N, N, heights, { x: S.size, y: 1, z: S.size }).setFriction(0.8));

  // buildings: their measured footprints, extruded from below the pad to two-thirds of their height
  const placeCols = [];
  for (const p of L.places) {
    const d = PLACES[p.kind], top = Math.min(d.h * 0.66, 6), pts = [];
    for (const [x, z] of d.hull) pts.push(x, -1, z, x, top, z);
    const c = R9.ColliderDesc.convexHull(new Float32Array(pts));
    placeCols.push(c ? world.createCollider(c.setTranslation(p.x, p.y, p.z).setRotation(quatY(p.a))) : null);
  }
  // tree trunks and rocks (rocks are the drawn dodecahedron, scaled and turned the same way)
  for (const t of L.trees) {
    const hh = (TREE_OF[S.biome] === "palm" ? 2.2 * 1.9 : 2.2) * t.k / 2;
    world.createCollider(R9.ColliderDesc.cylinder(hh, Math.max(0.22, 0.3 * t.k)).setTranslation(t.x, t.y + hh, t.z));
  }
  for (const r of L.rocks) {
    const q = quatEuler(r.ex, r.a, r.ez), pts = [];
    for (const v of DODECA) pts.push(...rotate(q, [v[0] * r.k, v[1] * r.sy, v[2] * r.k]));
    const c = R9.ColliderDesc.convexHull(new Float32Array(pts));
    if (c) world.createCollider(c.setTranslation(r.x, r.y, r.z));
  }
  // crates: dynamic boxes that anyone can shove
  const crates = L.crates.map((c) => {
    const b = world.createRigidBody(R9.RigidBodyDesc.dynamic().setTranslation(c.x, c.y + 0.1, c.z).setRotation(quatY(c.a)).setLinearDamping(0.6).setAngularDamping(0.8));
    world.createCollider(R9.ColliderDesc.cuboid(0.45 * c.k, 0.45 * c.k, 0.45 * c.k).setDensity(25).setFriction(0.7), b);
    return { body: b, k: c.k };
  });
  // sensors: pickups and the beacon
  const sensor = (desc, x, y, z) => world.createCollider(desc.setTranslation(x, y, z).setSensor(true).setActiveCollisionTypes(R9.ActiveCollisionTypes.ALL));
  const items = L.items.map((it) => ({ ...it, taken: false, col: sensor(R9.ColliderDesc.ball(1.1), it.x, it.y, it.z) }));
  const beacon = L.beacon && { ...L.beacon, col: sensor(R9.ColliderDesc.cylinder(10, 2.5), L.beacon.x, L.beacon.y + 10, L.beacon.z) };

  // characters: kinematic capsules moved by one character controller
  const ctl = world.createCharacterController(0.02);
  ctl.enableAutostep(0.45, 0.25, true); ctl.enableSnapToGround(0.35);
  ctl.setMaxSlopeClimbAngle((50 * Math.PI) / 180); ctl.setMinSlopeSlideAngle((60 * Math.PI) / 180);
  ctl.setApplyImpulsesToDynamicBodies(true); ctl.setCharacterMass(70);
  const body = (x, z) => {
    const y = heightAt(x, z) + FEET + 0.05, b = world.createRigidBody(R9.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    const c = world.createCollider(R9.ColliderDesc.capsule(CAP_H, CAP_R).setFriction(0), b);
    return { b, c, vy: 0, grounded: true, yaw: 0, speed: 0, prev: { x, y: y - FEET, z, yaw: 0 }, now: { x, y: y - FEET, z, yaw: 0 } };
  };
  // Heroes: one in a single-player world, one per player in a room. Each has its own health and purse.
  const heroes = [], HERO_HP = 100;
  // MED (spawn overlap / slot reuse): spawnAt(heroes.length) can place hero N at the same angle as a
  // previously-removed hero M when M happened to have the same index after the splice.  Use a persistent
  // counter that only ever grows so every hero gets a unique spread position regardless of joins and
  // leaves.  Also avoids the overlap between the 4th spawn and the hut collider at certain world layouts.
  let spawnCounter = 0;
  const spawnAt = (n) => { const a = (n * 2.4) % (Math.PI * 2), r = n ? 2.5 : 0; return { x: L.hero.x + Math.sin(a) * r, z: L.hero.z + Math.cos(a) * r }; };
  function addHero(id = "me") {
    const at = spawnAt(spawnCounter++), h = Object.assign(body(at.x, at.z), { id, hp: HERO_HP, gold: 0, down: 0, swingAt: -9, lastSwing: 0, seq: 0 });
    heroes.push(h);
    // MED (defer start rules in server mode): fire start rules on the first hero addition in server
    // mode so give-on-start rules find a living recipient rather than being lost to the void.
    if (!startFired) { startFired = true; folk.forEach((_, i) => fire(i, "start")); }
    return h;
  }
  function removeHero(id) { const i = heroes.findIndex((h) => h.id === id); if (i < 0) return; world.removeRigidBody(heroes[i].b); heroes.splice(i, 1); }
  const folk = L.folk.map((f) => Object.assign(body(f.x, f.z), { ...f, wander: { x: f.x, z: f.z, t: 0 }, hitAt: -1, g: rng(f.outfit + 11) }));
  if (!opts.noHero) addHero(opts.heroId || "me");
  // MED (defer start rules in server mode): when noHero is true the sim is created before any player
  // joins (rooms.js begin()), so folk.forEach(fire(i,"start")) below would find no heroes and give-on-
  // start rules would award gold to nobody — the rule is marked fired and the gold is permanently lost
  // for every server round.  Defer start rules until the first addHero call and fire them then.
  let startFired = !opts.noHero; // in browser mode start rules already fire at the bottom of this scope

  const lim = R * 0.92, flags = R9.QueryFilterFlags.EXCLUDE_SENSORS;
  const move = (a, dx, dz, jump, turn = true) => {
    if (jump && a.grounded) { a.vy = JUMP; a.grounded = false; }
    a.vy = a.grounded && a.vy <= 0 ? -2 : a.vy - GRAVITY * STEP; // a small push down keeps it on the ground
    ctl.computeColliderMovement(a.c, { x: dx, y: a.vy * STEP, z: dz }, flags);
    const m = ctl.computedMovement(), p = a.b.translation();
    let nx = p.x + m.x, ny = p.y + m.y, nz = p.z + m.z;
    const d = Math.hypot(nx, nz); if (d > lim) { nx *= lim / d; nz *= lim / d; }
    const floor = heightAt(nx, nz) + FEET - 0.6; if (ny < floor) { ny = floor + 0.6; a.vy = 0; } // never fall through the ground
    a.grounded = ctl.computedGrounded();
    if (a.grounded && a.vy < 0) a.vy = 0;
    a.b.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    const h = Math.hypot(nx - p.x, nz - p.z);
    a.speed = h / STEP;
    if (turn && Math.hypot(dx, dz) > 1e-6) { const want = Math.atan2(dx, dz) + Math.PI; let t = want - a.yaw; t = Math.atan2(Math.sin(t), Math.cos(t)); a.yaw += t * Math.min(1, STEP * 12); } // face where you mean to go, even against a wall
  };
  const turnTo = (a, x, z, rate) => { const want = Math.atan2(x - a.now.x, z - a.now.z) + Math.PI; a.yaw += Math.atan2(Math.sin(want - a.yaw), Math.cos(want - a.yaw)) * Math.min(1, STEP * rate); };
  const steer = (h, input) => {
    const mx = input.x || 0, mz = input.z || 0, len = Math.hypot(mx, mz), mag = Math.min(1, len), sp = (input.run ? RUN : WALK) * STEP;
    move(h, len ? (mx / len) * mag * sp : 0, len ? (mz / len) * mag * sp : 0, !!input.jump);
  };

  // ---- rules: combat, people's own behaviour, the quest ----
  const survive = L.steps.some((q) => q.do === "survive");
  const sight = survive ? Infinity : 22; // raiders in a survive world come for you from anywhere
  let t = 0, acc = 0, got = 0, defeated = 0, over = null;
  let stepAt = 0, left = L.steps[0].do === "survive" ? L.steps[0].time : 0;
  const events = [];
  const end = (won) => { if (over) return; over = won ? "won" : "lost"; events.push({ type: over }); };
  for (const a of folk) { a.hp = a.max = a.mood === "hostile" ? 40 : a.mood === "guard" ? 60 : 30; a.raider = a.mood === "hostile"; a.push = null; a.fired = new Set(); a.inside = new Set(); }
  const alive = (a) => !a.gone && !a.dead;
  const up = () => heroes.filter((h) => !h.down);
  const nearest = (a) => { let best = null, bd = Infinity; for (const h of up()) { const d = Math.hypot(h.now.x - a.now.x, h.now.z - a.now.z); if (d < bd) { bd = d; best = h; } } return [best, bd]; };
  const say = (i, text) => text && events.push({ type: "say", who: i, text });
  // A person's rules are data from the world spec, never code: when (start, near, hit, hurt) → do (say, chase,
  // flee, guard, wander, give). They run here, so they behave the same in a browser and on a room server.
  const fire = (i, when, by, only = -1) => {
    const a = folk[i];
    a.rules.forEach((r, k) => {
      if (r.when !== when || (only >= 0 && k !== only) || (r.once !== false && a.fired.has(k))) return;
      a.fired.add(k);
      if (r.do === "say") say(i, r.text);
      else if (r.do === "chase") a.mood = "hostile";
      else if (r.do === "flee" || r.do === "guard" || r.do === "wander") a.mood = r.do;
      // MED (start/give): fire(i, "start") is called with no `by` argument, so give-on-start rules
      // never awarded gold.  For "start" triggers that have a give rule we award the gold to the first
      // living hero (there is only one at world start).  `by` from "near"/"hit"/"hurt" keeps working
      // as before because those callers always pass a hero.
      else if (r.do === "give" && !over) {
        const recipient = by || heroes.find((h) => !h.down);
        if (recipient) { recipient.gold += r.gold || 0; events.push({ type: "gold", gold: recipient.gold, by: recipient.id, from: i, amount: r.gold || 0 }); say(i, r.text); }
      }
    });
  };
  if (!opts.noHero) folk.forEach((a, i) => fire(i, "start")); // server mode: deferred to first addHero
  const strike = (hero) => {
    events.push({ type: "swing", by: hero.id });
    const h = hero.now, fx = -Math.sin(hero.yaw), fz = -Math.cos(hero.yaw); // a hero faces -Z at yaw 0
    folk.forEach((a, i) => {
      if (!alive(a)) return;
      const dx = a.now.x - h.x, dz = a.now.z - h.z, d = Math.hypot(dx, dz);
      if (d > 2.4 || Math.abs(a.now.y - h.y) > 1.6 || (d > 0.6 && (dx * fx + dz * fz) / d < 0.35)) return; // in reach (across and up or down) and in front
      a.hp -= 20; a.push = { x: (dx / (d || 1)) * 7, z: (dz / (d || 1)) * 7, t: 0.22 };
      events.push({ type: "struck", who: i, hp: Math.max(0, a.hp), by: hero.id });
      if (a.mood !== "hostile" && a.mood !== "flee") a.mood = "hostile"; // hit someone and they fight back
      fire(i, "hit", hero);
      if (a.hp <= a.max / 2) fire(i, "hurt", hero);
      if (a.hp <= 0) {
        a.dead = true; world.removeRigidBody(a.b); if (a.raider) defeated++; // "defeat N raiders" counts raiders, not townsfolk you turned on
        // MED (NPC give rule defeat reward): give rules fire when the NPC is alive; defeating them still
        // earns the standard 5-gold loot regardless of whether they had a give rule.
        const loot = 5; hero.gold += loot;
        events.push({ type: "defeat", who: i, defeated, gold: hero.gold, amount: loot, by: hero.id });
      }
    });
  };
  const stepText = (q) => q.say || ({ visit: `Go to the ${q.place}`, talk: `Talk to the ${q.race}`, collect: "Gather them all", defeat: `Defeat ${q.count} raiders`, reach: "Reach the golden beacon", survive: "Survive" })[q.do] || "";
  const nextStep = () => {
    stepAt++;
    if (stepAt >= L.steps.length) return end(true);
    const q = L.steps[stepAt]; if (q.do === "survive") left = q.time;
    events.push({ type: "step", index: stepAt, text: stepText(q) });
  };
  const stepDone = (q) => {
    if (q.do === "collect") return got >= items.length;
    if (q.do === "reach") return beacon && up().some((h) => world.intersectionPair(h.c, beacon.col));
    if (q.do === "survive") { left -= STEP; return left <= 0; }
    if (q.do === "defeat") return defeated >= q.count || !folk.some((a) => a.raider && alive(a)); // no raiders left to fight (some never stood up): done
    if (q.do === "visit") {
      const there = L.places.filter((p) => p.kind === q.place && !p.gone);
      if (!there.length) return true; // its model never loaded: move on rather than send the player to an empty spot
      return up().some((h) => there.some((p) => Math.hypot(p.x - h.now.x, p.z - h.now.z) < PLACES[p.kind].r + 3));
    }
    if (q.do === "talk") {
      const can = folk.filter((a) => alive(a) && a.race === q.race && a.mood !== "hostile");
      if (!can.length) return true; // nobody left to talk to: move on rather than strand the quest
      for (const h of up()) { const a = can.find((o) => Math.hypot(o.now.x - h.now.x, o.now.z - h.now.z) < 2.6); if (a) { say(folk.indexOf(a), q.reply); return true; } }
    }
    return false;
  };

  /** One fixed step. inputs: one input (the single-player hero) or { [heroId]: input } in a room. */
  function step(inputs = {}) {
    t += STEP;
    const solo = heroes.length === 1 && !(heroes[0].id in inputs);
    for (const h of heroes) {
      const input = (solo ? inputs : inputs[h.id]) || {};
      if (input.seq) h.seq = input.seq;
      if (h.down) { if (t >= h.down && !over) { h.down = 0; h.hp = 60; } else { move(h, 0, 0, false); continue; } } // back on their feet
      if (!over && input.attack && input.attack !== h.lastSwing) { h.lastSwing = input.attack; if (t - h.swingAt >= 0.55) { h.swingAt = t; strike(h); } } // input.attack counts presses
      if (!over) steer(h, input); else move(h, 0, 0, false);
    }
    folk.forEach((a, i) => {
      if (!alive(a)) return;
      const [h, toHero] = nearest(a);
      a.rules.forEach((r, k) => { // each near rule keeps its own distance, from the nearest hero
        if (r.when !== "near") return;
        const d = r.dist || 6;
        if (h && toHero < d) { if (!a.inside.has(k)) { a.inside.add(k); fire(i, "near", h, k); } } else if (!h || toHero > d + 2) a.inside.delete(k);
      });
      if (a.push) { a.push.t -= STEP; move(a, a.push.x * STEP, a.push.z * STEP, false, false); if (a.push.t <= 0) a.push = null; return; } // knocked back
      let tx = null, tz = null, sp = 1.6;
      if (h && a.mood === "hostile" && toHero < sight && !over) { tx = h.now.x; tz = h.now.z; sp = 3.6; if (toHero < 1.4 && Math.abs(a.now.y - h.now.y) < 1.6 && t - a.hitAt > 0.8) { a.hitAt = t; h.hp -= 12; events.push({ type: "hit", hp: h.hp, from: i, to: h.id }); } }
      else if (h && a.mood === "flee") { const d = toHero || 1; tx = a.now.x + ((a.now.x - h.now.x) / d) * 6; tz = a.now.z + ((a.now.z - h.now.z) / d) * 6; sp = 4; if (toHero > 25) a.mood = "wander"; }
      else if (a.mood === "guard") { if (h && toHero < 10) turnTo(a, h.now.x, h.now.z, 4); }
      else if (a.mood !== "hostile" && a.mood !== "flee") { a.wander.t -= STEP; if (a.wander.t <= 0) a.wander = { x: a.home.x + (a.g() - 0.5) * 18, z: a.home.z + (a.g() - 0.5) * 18, t: 3 + a.g() * 5 }; tx = a.wander.x; tz = a.wander.z; }
      let dx = 0, dz = 0;
      if (tx != null) { const ex = tx - a.now.x, ez = tz - a.now.z, d = Math.hypot(ex, ez); if (d > (a.mood === "hostile" ? 1.1 : 0.8)) { dx = (ex / d) * sp * STEP; dz = (ez / d) * sp * STEP; } }
      move(a, dx, dz, false);
    });
    world.step();
    for (const a of [...heroes, ...folk]) { if (a.gone || a.dead) continue; a.prev = a.now; const p = a.b.translation(); a.now = { x: p.x, y: p.y - FEET, z: p.z, yaw: a.yaw }; }
    if (!over) {
      // heroes brought down this step are down before the goal is checked: if that's everyone, the world is lost
      for (const h of heroes) {
        if (h.down) continue;
        if (h.now.y < waterY - 0.6) h.hp -= STEP * (S.biome === "volcanic" ? 60 : 8);
        if (h.hp <= 0) { h.hp = 0; h.down = t + 6; events.push({ type: "down", by: h.id }); }
      }
      if (heroes.length && heroes.every((h) => h.down)) end(false); // alone, or everyone down at once
      for (const it of items) if (!over && !it.taken) for (const h of up()) if (world.intersectionPair(h.c, it.col)) { it.taken = true; got++; events.push({ type: "collect", got, by: h.id }); break; }
      while (!over && stepDone(L.steps[stepAt])) nextStep();
    }
  }

  // ---- a room's client ----
  // In a room the server decides everything. This copy predicts the player's own hero, so moving answers at once,
  // and eases everyone and everything else toward the server's latest snapshot. Its own hero is checked against
  // where the server put it for the same input number, and only the difference is eased away.
  // MED (reconciliation seq): sentSeq is a per-step counter; each clientStep push has a unique index
  // into history so applySnap can find the exact predicted position that corresponds to the server's
  // snapshot seq, rather than the most-recent entry with the same client input seq (which may be many
  // steps newer because unchanged inputs reuse the same seq for ~5 steps).
  // history entry: [clientSeq, stepIndex, x, z]  — stepIndex is unique and monotonically increasing.
  const me = opts.client ? opts.heroId : null, history = []; // [clientSeq, stepIndex, x, z]
  let sentSeq = 0, stepIndex = 0;
  const teleport = (a, x, y, z, yaw = a.yaw) => { a.b.setTranslation({ x, y: y + FEET, z }, true); a.yaw = yaw; a.prev = a.now = { x, y, z, yaw }; a.fix = null; };
  const ease = (a) => {
    const g = a.target; if (!g) return;
    const p = a.now, k = 0.35, x = p.x + (g.x - p.x) * k, y = p.y + (g.y - p.y) * k, z = p.z + (g.z - p.z) * k;
    a.b.setNextKinematicTranslation({ x, y: y + FEET, z });
    a.yaw += Math.atan2(Math.sin(g.yaw - a.yaw), Math.cos(g.yaw - a.yaw)) * k; a.speed = g.speed; a.grounded = g.grounded;
  };
  function clientStep(input = {}) {
    t += STEP;
    const mine = heroes.find((h) => h.id === me);
    for (const h of heroes) {
      if (h !== mine) { ease(h); continue; }
      if (input.seq) sentSeq = input.seq;
      if (h.down || over) { move(h, 0, 0, false); continue; }
      if (input.attack && input.attack !== h.lastSwing) { h.lastSwing = input.attack; if (t - h.swingAt >= 0.55) { h.swingAt = t; events.push({ type: "swing", by: me }); } } // the server lands the blow
      steer(h, input);
      if (h.fix) { // ease away the gap between prediction and the server, a little each step
        const fx = h.fix.x * 0.12, fz = h.fix.z * 0.12, n = h.b.nextTranslation();
        h.b.setNextKinematicTranslation({ x: n.x + fx, y: n.y, z: n.z + fz });
        h.fix.x -= fx; h.fix.z -= fz; if (Math.hypot(h.fix.x, h.fix.z) < 0.01) h.fix = null;
      }
    }
    folk.forEach((a) => { if (alive(a)) ease(a); });
    world.step();
    for (const a of [...heroes, ...folk]) { if (a.gone || a.dead) continue; a.prev = a.now; const p = a.b.translation(); a.now = { x: p.x, y: p.y - FEET, z: p.z, yaw: a.yaw }; }
    if (mine) { history.push([sentSeq, stepIndex++, mine.now.x, mine.now.z]); if (history.length > 240) history.shift(); }
  }
  /** Takes in a snapshot from the room. me: this player's id. */
  function applySnap(snap) {
    const seen = new Set();
    for (const [id, x, y, z, yaw, speed, gr, hp, gold, down, seq] of snap.heroes || []) {
      seen.add(id);
      let h = heroes.find((o) => o.id === id);
      // MED (new-hero yaw): pass the server's yaw so the client hero faces the right direction from the
      // first frame; without it the hero spawns at yaw 0 and strikes in the wrong direction until the
      // first movement input arrives.
      if (!h) { h = addHero(id); teleport(h, x, y, z, yaw); }
      h.hp = hp; h.gold = gold;
      const wasDown = h.down; h.down = down ? 1 : 0;
      if (id !== me) { h.target = { x, y, z, yaw, speed, grounded: !!gr }; continue; }
      // The server echoes back the last input.seq it received for this hero (h.seq).  Match the history
      // by clientSeq (history[i][0]) — the latest history entry whose clientSeq <= seq is the best
      // available estimate of where the client was when that input was first applied.
      let past = null; for (let i = history.length - 1; i >= 0; i--) if (history[i][0] === seq) { past = history[i]; break; }
      const ex = x - (past ? past[2] : h.now.x), ez = z - (past ? past[3] : h.now.z);
      if (Math.hypot(ex, ez) > 3 || down || wasDown) { teleport(h, x, y, z); history.length = 0; }
      // history entries are [clientSeq, stepIndex, x, z]; offset columns 2 and 3 (x and z)
      else if (Math.hypot(ex, ez) > 0.15) { h.fix = { x: ex, z: ez }; for (const e of history) { e[2] += ex; e[3] += ez; } }
    }
    for (const h of [...heroes]) if (!seen.has(h.id)) removeHero(h.id);
    (snap.folk || []).forEach((f, i) => {
      const a = folk[i]; if (!a || a.gone) return;
      if (!f) return api.dropFolk(i);
      const [x, y, z, yaw, speed, gr, dead] = f;
      // MED (late joiner dead NPC): when a folk entry arrives dead and the client didn't know it yet,
      // push a synthetic "defeat" event so world.js fires the same visuals a live witness would have seen.
      if (dead) { if (!a.dead) { a.dead = true; world.removeRigidBody(a.b); events.push({ type: "defeat", who: i, defeated, gold: 0, amount: 0, by: null }); } return; }
      a.target = { x, y, z, yaw, speed, grounded: !!gr };
    });
    (snap.crates || []).forEach((c, i) => {
      const b = crates[i]?.body; if (!b) return;
      b.setTranslation({ x: c[0], y: c[1], z: c[2] }, true); b.setRotation({ x: c[3], y: c[4], z: c[5], w: c[6] }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    });
    (snap.items || []).forEach((taken, i) => { if (items[i]) items[i].taken = !!taken; });
    const q = snap.quest || {};
    if (Number.isInteger(q.step)) stepAt = Math.min(q.step, L.steps.length - 1);
    if (typeof q.left === "number") left = q.left;
    if (typeof q.defeated === "number") defeated = q.defeated;
    if (typeof q.got === "number") got = q.got;
    for (const e of snap.events || []) if (!(e.type === "swing" && e.by === me)) events.push(e); // our own swing was shown already
    if (q.over && !over) { over = q.over; if (!(snap.events || []).some((e) => e.type === q.over)) events.push({ type: over }); }
  }

  // What a room sends its players: every moving thing, rounded to the centimetre, and the shared state.
  const r2 = (v) => Math.round(v * 100) / 100;
  function snapshot() {
    return {
      time: r2(t),
      heroes: heroes.map((h) => [h.id, r2(h.now.x), r2(h.now.y), r2(h.now.z), r2(h.yaw), r2(h.speed), h.grounded ? 1 : 0, Math.max(0, Math.round(h.hp)), h.gold, h.down ? 1 : 0, h.seq]),
      folk: folk.map((a) => (a.gone ? 0 : [r2(a.now.x), r2(a.now.y), r2(a.now.z), r2(a.yaw), r2(a.speed), a.grounded ? 1 : 0, a.dead ? 1 : 0])),
      crates: crates.map((c) => { const p = c.body.translation(), q = c.body.rotation(); return [r2(p.x), r2(p.y), r2(p.z), r2(q.x), r2(q.y), r2(q.z), r2(q.w)]; }),
      items: items.map((it) => (it.taken ? 1 : 0)),
      quest: { step: stepAt, left: r2(left), defeated, got, over },
    };
  }

  const api = {
    layout: L, heightAt, waterY, R,
    /** Advance by a frame's real time in fixed steps; returns how far into the next step the frame is (0..1). */
    advance(dt, input = {}) {
      acc = Math.min(acc + dt, STEP * 8); // a slow frame catches up to 8 steps, then the world slows rather than stalls
      while (acc >= STEP) { (me ? clientStep : step)(input); acc -= STEP; }
      return acc / STEP;
    },
    step: (i) => (me ? clientStep : step)(i), snapshot, applySnap, addHero, removeHero, heroes,
    events: () => events.splice(0),
    /** Takes out what the player can't see: a person or a building whose model failed to load. */
    dropFolk(i) { const a = folk[i]; if (a && !a.gone) { a.gone = true; if (!a.dead) world.removeRigidBody(a.b); } },
    dropPlace(i) { const c = placeCols[i]; if (c) { world.removeCollider(c, false); placeCols[i] = null; } if (L.places[i]) L.places[i].gone = true; },
    folk, items, beacon,
    crates: () => crates.map((c) => ({ p: c.body.translation(), q: c.body.rotation(), k: c.k })),
    state: (id = me) => {
      const h = (id && heroes.find((x) => x.id === id)) || heroes[0] || { hp: 0, gold: 0, swingAt: -9 };
      const q = L.steps[Math.min(stepAt, L.steps.length - 1)];
      return { t, hp: h.hp, gold: h.gold, down: !!h.down, got, total: items.length, left, over, goal: q.do, step: stepAt, steps: L.steps.length, text: stepText(q), defeated, need: q.do === "defeat" ? q.count : 0, swingAt: h.swingAt, players: heroes.length };
    },
    destroy() { world.free(); },
  };
  Object.defineProperty(api, "hero", { get: () => (me && heroes.find((h) => h.id === me)) || heroes[0] }); // this player's hero (single player: the only one)
  return api;
}
