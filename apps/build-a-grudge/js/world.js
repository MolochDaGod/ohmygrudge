// A Grudge world in 3D. ALE writes a small world spec (data, never code); this turns it into a walkable world
// built from Grudge Studio's own models on assets.grudge-studio.com: Toon RTS race characters (one outfit each,
// picked from their modular kit), the orc settlement buildings, battle towers and bushes. Terrain, trees, rocks,
// water and sky are generated here from the spec's seed, so the same spec always makes the same world.
import * as THREE from "../vendor/three/three.module.min.js";
import { GLTFLoader } from "../vendor/three/GLTFLoader.js";
import { clone as cloneSkinned } from "../vendor/three/SkeletonUtils.js";

const CDN = "https://assets.grudge-studio.com";
// What a spec may name. Heights in metres; r = footprint radius for collisions and clearing.
export const PLACES = {
  tavern: { url: "/models/orc_settlement/Tavern.glb", h: 9, r: 7 },
  smithy: { url: "/models/orc_settlement/Smithy.glb", h: 8, r: 6 },
  hut: { url: "/models/orc_settlement/Dwelling_Hut.glb", h: 6, r: 4.5 },
  brewery: { url: "/models/orc_settlement/Brewery.glb", h: 8, r: 6 },
  alchemist: { url: "/models/orc_settlement/Alchemist_House.glb", h: 8, r: 5.5 },
  bakery: { url: "/models/orc_settlement/Bakery.glb", h: 7, r: 5.5 },
  tent: { url: "/models/orc_settlement/Tent_Large.glb", h: 5, r: 4 },
  fountain: { url: "/models/orc_settlement/Fountain_Large.glb", h: 4, r: 3.5 },
  "tower-archer": { url: "/models/battle_towers/Archer_Tower_L1.glb", h: 13, r: 4 },
  "tower-fire": { url: "/models/battle_towers/Fire_Tower_L1.glb", h: 13, r: 4 },
  "tower-cannon": { url: "/models/battle_towers/Cannon_Tower_L1.glb", h: 12, r: 4 },
};
export const RACES = { human: "human", dwarf: "dwarf", barbarian: "barbarian", elf: "elf", orc: "orc", undead: "undead" };
const raceUrl = (r) => `/asset-packs/toon-rts-characters/glb/characters/${RACES[r] || "human"}.glb`;
const BUSH = "/models/nature/Bush_Common.glb";
export const BIOMES = {
  forest: { sky: 0x8fc6ff, fog: 0xb7d4e8, low: 0x3f7a3a, mid: 0x5a9a45, high: 0x7d7a6a, peak: 0xe8eef2, sand: 0xc8b47a, water: 0x2f6f8f, tree: "pine", leaf: 0x2f6b34 },
  meadow: { sky: 0x9ad0ff, fog: 0xcfe4f0, low: 0x6aa84f, mid: 0x86bd5c, high: 0x8f8a6e, peak: 0xdedede, sand: 0xd6c88f, water: 0x3a86a8, tree: "oak", leaf: 0x4f8f3a },
  desert: { sky: 0xf3d6a2, fog: 0xf0d9b0, low: 0xd9b26f, mid: 0xc99a56, high: 0xa9744a, peak: 0x8a5a3a, sand: 0xe6c98a, water: 0x3aa0a0, tree: "palm", leaf: 0x6f9a3a },
  snow: { sky: 0xc9dff2, fog: 0xe3edf5, low: 0xdfe8ee, mid: 0xf2f6f8, high: 0xb8c4cc, peak: 0xffffff, sand: 0xc9d3d9, water: 0x5b8fb0, tree: "pine", leaf: 0x2c4f3a },
  volcanic: { sky: 0x9a5a48, fog: 0x7a4a3a, low: 0x6a4f44, mid: 0x7a5a4a, high: 0x4f3d36, peak: 0x8a3a22, sand: 0x5a4036, water: 0xff5a1a, tree: "dead", leaf: 0x3a2a20 },
  swamp: { sky: 0x9fb39a, fog: 0x8fa38a, low: 0x4f5f36, mid: 0x5f6f3f, high: 0x6f6a4f, peak: 0x8a8a7a, sand: 0x6f6a4a, water: 0x3f5a3a, tree: "oak", leaf: 0x3f5f2f },
  island: { sky: 0x7fd0ff, fog: 0xbfe6f5, low: 0xe9d9a0, mid: 0x6fbf5a, high: 0x5f9f4a, peak: 0x8f8f80, sand: 0xf0e0a8, water: 0x1f9fc8, tree: "palm", leaf: 0x3f9f3a },
};
const SKY = { day: { sun: 1.6, hemi: 0.9, tint: 1 }, dusk: { sun: 1.25, hemi: 0.75, tint: 0.85, warm: 0xffa36a }, night: { sun: 0.6, hemi: 0.55, tint: 0.45, warm: 0x9fb4ff } };
const ITEMS = { ember: 0xff7a2a, crystal: 0x6ad8ff, coin: 0xffd34a };

// ---- seeded noise ----
function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function noise2(seed) {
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

// ---- models: loaded once per URL, normalised to a height, cloned per use ----
function modelCache(onFail) {
  const loader = new GLTFLoader(), cache = new Map();
  return (path) => {
    if (!cache.has(path)) cache.set(path, new Promise((ok) => loader.load(CDN + path, (g) => ok(g.scene), undefined, (e) => { onFail(path, e); ok(null); })));
    return cache.get(path);
  };
}
function fitHeight(obj, h) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
  const s = size.y > 0 ? h / size.y : 1;
  obj.scale.multiplyScalar(s);
  obj.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(obj), c = b2.getCenter(new THREE.Vector3());
  obj.position.x -= c.x; obj.position.z -= c.z; obj.position.y -= b2.min.y;
  const holder = new THREE.Group(); holder.add(obj);
  return holder;
}
// The orc settlement and tower GLBs on the CDN lost their texture maps (one plain white material each), so until the
// textures are uploaded again they are painted here: roof faces (pointing up, upper part) in roof colour, a stone
// base, timber walls between, with a little per-vertex variation.
const PAINT = {
  orc: { roof: 0x8a3b2a, wall: 0x8b6a45, base: 0x77736b, trim: 0x4a3524 },
  stone: { roof: 0x55606e, wall: 0x9a958a, base: 0x6e6a62, trim: 0x4a4640 },
};
function paintUntextured(obj, pal, h) {
  const roof = new THREE.Color(pal.roof), wall = new THREE.Color(pal.wall), base = new THREE.Color(pal.base), trim = new THREE.Color(pal.trim), c = new THREE.Color(), n = new THREE.Vector3(), v = new THREE.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse((m) => {
    if (!m.isMesh || m.material?.map) return;
    const g = m.geometry = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, col = new Float32Array(P.count * 3), nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      const y = v.y / h, jitter = (Math.sin(v.x * 3.1) * Math.cos(v.z * 2.7)) * 0.04;
      if (n.y > 0.45 && y > 0.35) c.copy(roof); else if (y < 0.12) c.copy(base); else if (Math.abs(n.y) > 0.85) c.copy(trim); else c.copy(wall);
      c.offsetHSL(0, 0, jitter);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  });
}
function shadows(o) { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (m.material) m.material.side = THREE.FrontSide; } }); }

// One outfit from the modular Toon RTS kit: one body, head, arms, legs, maybe shoulder pads, one weapon.
const SLOT = /_Units_(Body|Head|Arms|Legs|Shoulderpads)_([A-Z])$/i;
function dress(model, pick, armed = true) {
  const slots = {}, weapons = [];
  model.traverse((m) => {
    if (!m.isMesh && !m.isSkinnedMesh) return;
    const n = m.name || "", s = SLOT.exec(n);
    if (s) (slots[s[1].toLowerCase()] ??= []).push(m);
    else if (/_weapon_(sword|axe|hammer|mace)/i.test(n)) weapons.push(m);
    m.visible = false;
  });
  for (const [slot, list] of Object.entries(slots)) {
    if (slot === "shoulderpads" && pick() < 0.5) continue;
    list[Math.floor(pick() * list.length)].visible = true;
  }
  if (armed && weapons.length) weapons[Math.floor(pick() * weapons.length)].visible = true;
  return model;
}
// The kit ships without animations. Its rig is a 3ds Max biped (Bip001 …), so limbs are swung by hand.
function rigOf(model) {
  const b = {}; model.traverse((o) => { if (o.isBone || /^Bip001/.test(o.name)) b[o.name.replace(/[\s_]+/g, " ")] = o; }); // GLTFLoader writes "Bip001_L_Thigh"
  const pick = (n) => b[`Bip001 ${n}`] || null, out = {};
  for (const k of ["L Thigh", "R Thigh", "L Calf", "R Calf", "L UpperArm", "R UpperArm", "Spine"]) { const o = pick(k); if (o) out[k] = { o, q: o.quaternion.clone() }; }
  return out;
}
const tmpQ = new THREE.Quaternion(), AX = new THREE.Vector3(0, 0, 1);
function swing(rig, phase, amt) {
  const set = (k, a) => { const r = rig[k]; if (!r) return; tmpQ.setFromAxisAngle(AX, a); r.o.quaternion.copy(r.q).multiply(tmpQ); };
  const s = Math.sin(phase) * amt;
  set("L Thigh", s); set("R Thigh", -s); set("L Calf", Math.max(0, -s) * 1.2); set("R Calf", Math.max(0, s) * 1.2);
  set("L UpperArm", -s * 0.8); set("R UpperArm", s * 0.8);
}

// ---- the world ----
export async function createWorld(container, spec, hooks = {}) {
  const S = spec, B = BIOMES[S.biome] || BIOMES.forest, T = SKY[S.sky] || SKY.day, R = S.size / 2;
  const rand = rng(S.seed), noise = noise2(S.seed), report = { models: 0, failed: [], frames: 0, moved: 0, started: false, error: null };
  const fail = (path) => report.failed.push(path);
  const get = modelCache(fail);

  // renderer, scene, light
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const wrap = document.createElement("div"); wrap.className = "world"; wrap.tabIndex = 0;
  wrap.appendChild(renderer.domElement); container.appendChild(wrap);
  const scene = new THREE.Scene();
  const sky = new THREE.Color(B.sky).multiplyScalar(T.tint);
  scene.background = sky; scene.fog = new THREE.Fog(new THREE.Color(B.fog).multiplyScalar(T.tint), 30, 40 + (1 - S.fog) * 160);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
  scene.add(new THREE.HemisphereLight(0xffffff, new THREE.Color(B.low).multiplyScalar(0.6), T.hemi));
  const sun = new THREE.DirectionalLight(T.warm || 0xfff3dd, T.sun);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
  scene.add(sun, sun.target);
  if (S.biome === "volcanic") scene.add(new THREE.HemisphereLight(0x000000, 0xff6a2a, 0.6));

  // terrain: fbm hills, an edge falloff (an island if asked), flat pads under every place and the spawn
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
  const SEG = 160, geo = new THREE.PlaneGeometry(S.size, S.size, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  const lo = new THREE.Color(B.low), mi = new THREE.Color(B.mid), hi = new THREE.Color(B.high), pk = new THREE.Color(B.peak), sd = new THREE.Color(B.sand);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = heightAt(x, z); pos.setY(i, y);
    const t = (y + 4) / (amp * 1.4 + 6);
    if (y < waterY + 0.6) c.copy(sd); else if (t < 0.35) c.copy(lo).lerp(mi, t / 0.35); else if (t < 0.7) c.copy(mi).lerp(hi, (t - 0.35) / 0.35); else c.copy(hi).lerp(pk, Math.min(1, (t - 0.7) / 0.3));
    c.offsetHSL(0, 0, (noise(x * 0.3, z * 0.3)) * 0.04);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
  ground.receiveShadow = true; scene.add(ground);
  if (waterY > -999) {
    const water = new THREE.Mesh(new THREE.PlaneGeometry(S.size * 3, S.size * 3), new THREE.MeshStandardMaterial({ color: B.water, transparent: true, opacity: S.biome === "volcanic" ? 0.95 : 0.78, roughness: 0.15, metalness: 0.1, emissive: S.biome === "volcanic" ? 0xff3a0a : 0x000000, emissiveIntensity: S.biome === "volcanic" ? 0.6 : 0 }));
    water.rotation.x = -Math.PI / 2; water.position.y = waterY; scene.add(water);
  }
  const free = (x, z, r) => heightAt(x, z) > waterY + 0.4 && Math.hypot(x, z) < R * 0.92 && pads.every((p) => Math.hypot(x - p.x, z - p.z) > p.r + r);
  const solids = []; // { x, z, r }

  // trees and rocks: instanced, generated from the seed
  const clearOf = (x, z, r) => solids.every((s) => Math.hypot(x - s.x, z - s.z) > s.r + r + 0.6);
  // every caller passes its own seeded generator, so async model loads can't reorder the world
  const spot = (r, tries = 30, g = rand) => { for (let i = 0; i < tries; i++) { const x = (g() * 2 - 1) * R * 0.9, z = (g() * 2 - 1) * R * 0.9; if (free(x, z, r) && clearOf(x, z, r)) return { x, z }; } return null; };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const trees = [];
  for (let i = 0; i < S.scatter.trees; i++) { const s = spot(1.5); if (s) trees.push({ ...s, k: 0.8 + rand() * 0.9, a: rand() * 6.28 }); }
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 2.2, 6); trunkGeo.translate(0, 1.1, 0);
  const crown = B.tree === "pine" ? new THREE.ConeGeometry(1.5, 4.2, 7) : B.tree === "palm" ? new THREE.ConeGeometry(2.2, 0.9, 7) : B.tree === "dead" ? new THREE.ConeGeometry(0.25, 2.2, 5) : new THREE.IcosahedronGeometry(1.7, 0);
  crown.translate(0, B.tree === "pine" ? 3.8 : B.tree === "palm" ? 4.2 : 3.3, 0);
  if (B.tree === "palm") trunkGeo.scale(0.8, 1.9, 0.8);
  const trunkI = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: B.tree === "dead" ? 0x2a1f1a : 0x6b4a2f, flatShading: true }), Math.max(1, trees.length));
  const crownI = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: B.leaf, flatShading: true }), Math.max(1, trees.length));
  trees.forEach((t, i) => { q.setFromAxisAngle(up, t.a); sc.setScalar(t.k); m4.compose(new THREE.Vector3(t.x, heightAt(t.x, t.z) - 0.1, t.z), q, sc); trunkI.setMatrixAt(i, m4); crownI.setMatrixAt(i, m4); solids.push({ x: t.x, z: t.z, r: 0.5 * t.k }); });
  trunkI.count = crownI.count = trees.length; [trunkI, crownI].forEach((m) => { m.castShadow = m.receiveShadow = true; scene.add(m); });
  const rocks = []; for (let i = 0; i < S.scatter.rocks; i++) { const s = spot(1); if (s) rocks.push({ ...s, k: 0.4 + rand() * 1.6, a: rand() * 6.28 }); }
  const rockI = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: new THREE.Color(B.high).offsetHSL(0, -0.1, -0.05), flatShading: true }), Math.max(1, rocks.length));
  rocks.forEach((r, i) => { q.setFromEuler(new THREE.Euler(rand(), r.a, rand())); sc.set(r.k, r.k * (0.6 + rand() * 0.4), r.k); m4.compose(new THREE.Vector3(r.x, heightAt(r.x, r.z) + r.k * 0.2, r.z), q, sc); rockI.setMatrixAt(i, m4); if (r.k > 1) solids.push({ x: r.x, z: r.z, r: r.k * 0.8 }); });
  rockI.count = rocks.length; rockI.castShadow = rockI.receiveShadow = true; scene.add(rockI);

  // places, bushes, folk and the hero: Grudge models from the CDN, in parallel
  const loads = [];
  for (const p of S.places) {
    const def = PLACES[p.kind]; if (!def) continue;
    loads.push(get(def.url).then((src) => {
      if (!src) return; report.models++;
      const o = fitHeight(src.clone(true), def.h); paintUntextured(o, p.kind.startsWith("tower") || p.kind === "fountain" ? PAINT.stone : PAINT.orc, def.h); shadows(o);
      o.position.set(p.x, heightAt(p.x, p.z), p.z); o.rotation.y = (p.turn || 0) * Math.PI / 180; scene.add(o);
      solids.push({ x: p.x, z: p.z, r: def.r * 0.8 });
    }));
  }
  if (S.scatter.bushes) loads.push(get(BUSH).then((src) => {
    if (!src) return; report.models++;
    const base = fitHeight(src.clone(true), 1.1), br = rng(S.seed + 3);
    for (let i = 0; i < S.scatter.bushes; i++) { const s = spot(0.8, 30, br); if (!s) continue; const b = base.clone(true); b.position.set(s.x, heightAt(s.x, s.z), s.z); b.rotation.y = br() * 6.28; b.scale.setScalar(0.7 + br() * 0.8); shadows(b); scene.add(b); }
  }));
  const actors = [];
  const makeActor = async (race, armed, pick) => {
    const src = await get(raceUrl(race)); if (!src) return null; report.models++;
    const m = dress(cloneSkinned(src), pick, armed); m.rotation.y = Math.PI; // the kit faces +Z; the world's forward is -Z
    const o = fitHeight(m, 1.8); shadows(o);
    return { o, rig: rigOf(m), phase: 0, vy: 0 };
  };
  const heroP = makeActor(S.hero, true, rng(S.seed + 7)).then((a) => { if (a) { a.o.position.set(0, heightAt(0, 2), 2); scene.add(a.o); } return a; });
  for (const f of S.folk) {
    for (let i = 0; i < f.count; i++) {
      const pickR = rng(S.seed * 31 + i * 97 + f.race.length);
      loads.push(makeActor(f.race, f.mood !== "wander", pickR).then((a) => {
        if (!a) return;
        const home = S.places.length && f.mood !== "hostile" ? S.places[Math.floor(pickR() * S.places.length)] : null;
        const s = home ? { x: home.x + (pickR() - 0.5) * 16, z: home.z + (pickR() - 0.5) * 16 } : spot(1, 30, pickR) || { x: 20, z: 20 };
        a.o.position.set(s.x, heightAt(s.x, s.z), s.z); a.home = { x: s.x, z: s.z }; a.mood = f.mood; a.race = f.race; a.wander = { x: s.x, z: s.z, t: 0 }; a.hitAt = 0;
        scene.add(a.o); actors.push(a);
      }));
    }
  }

  // goal: things to collect, a beacon to reach, or a time to survive
  const G = { ...S.goal }, items = [];
  if (G.type === "collect") {
    const col = ITEMS[G.item] || ITEMS.ember, geoI = G.item === "coin" ? new THREE.CylinderGeometry(0.45, 0.45, 0.1, 16).rotateX(Math.PI / 2) : G.item === "crystal" ? new THREE.OctahedronGeometry(0.5, 0) : new THREE.IcosahedronGeometry(0.42, 0);
    for (let i = 0; i < G.count; i++) {
      const s = spot(1, 60); if (!s) continue;
      const m = new THREE.Mesh(geoI, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.4, roughness: 0.3 }));
      const glow = new THREE.PointLight(col, 4, 7); m.add(glow);
      m.position.set(s.x, heightAt(s.x, s.z) + 1.2, s.z); m.userData.y = m.position.y; scene.add(m); items.push(m);
    }
  }
  if (G.type === "collect" && !items.length) G.type = "reach"; // nowhere to put them: walk to the beacon instead
  let beacon = null;
  if (G.type === "reach") {
    let best = null; for (let i = 0; i < 40; i++) { const s = spot(2); if (s && (!best || Math.hypot(s.x, s.z) > Math.hypot(best.x, best.z))) best = s; }
    best ||= { x: R * 0.6, z: -R * 0.6 };
    beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 40, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    beacon.position.set(best.x, heightAt(best.x, best.z) + 20, best.z); scene.add(beacon);
  }

  // HUD (text only, built as elements) and input
  const hud = document.createElement("div"); hud.className = "world-hud";
  const line = (cls) => { const d = document.createElement("div"); d.className = cls; hud.appendChild(d); return d; };
  const hTitle = line("wh-title"), hGoal = line("wh-goal"), hHp = line("wh-hp"), hKeys = line("wh-keys");
  const hpFill = document.createElement("i"); hHp.appendChild(hpFill);
  Object.entries({ role: "progressbar", "aria-label": "Health", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "100" }).forEach(([k, v]) => hHp.setAttribute(k, v));
  let shownHp = 100;
  hTitle.textContent = S.title; hKeys.textContent = matchMedia("(pointer: coarse)").matches ? "Left thumb moves · right thumb looks" : "WASD / arrows move · Shift run · Space jump · drag to look";
  wrap.appendChild(hud);
  const keys = new Set(), down = (e) => { keys.add(e.code); if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault(); }, upk = (e) => keys.delete(e.code);
  wrap.addEventListener("keydown", down); wrap.addEventListener("keyup", upk); wrap.addEventListener("blur", () => keys.clear());
  // mouse: drag to look. Touch: the left half is a thumbstick (drag from where you touch), the right half looks.
  let yaw = 0, pitch = 0.32, drag = null, stick = null;
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target.closest?.(".world-end")) return; // let "Play again" get its own click
    wrap.focus(); try { wrap.setPointerCapture(e.pointerId); } catch { /* synthetic or already released */ }
    const r = wrap.getBoundingClientRect();
    if (e.pointerType === "touch" && e.clientX - r.left < r.width / 2 && !stick) stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    else drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  wrap.addEventListener("pointermove", (e) => {
    if (stick && e.pointerId === stick.id) { stick.dx = Math.max(-1, Math.min(1, (e.clientX - stick.x) / 50)); stick.dy = Math.max(-1, Math.min(1, (e.clientY - stick.y) / 50)); return; }
    if (!drag || e.pointerId !== drag.id) return;
    yaw -= (e.clientX - drag.x) * 0.005; pitch = Math.min(1.1, Math.max(0.05, pitch + (e.clientY - drag.y) * 0.004)); drag = { id: drag.id, x: e.clientX, y: e.clientY };
  });
  const lift = (e) => { if (stick && e.pointerId === stick.id) stick = null; if (drag && e.pointerId === drag.id) drag = null; };
  wrap.addEventListener("pointerup", lift); wrap.addEventListener("pointercancel", lift);

  const fit = () => { const w = container.clientWidth || 800, h = container.clientHeight || 450; renderer.setSize(w, h, false); renderer.domElement.style.width = w + "px"; renderer.domElement.style.height = h + "px"; camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const ro = new ResizeObserver(fit); ro.observe(container); fit();

  const hero = await heroP;
  await Promise.all(loads);
  if (!hero || hooks.signal?.aborted) {
    ro.disconnect(); renderer.dispose(); wrap.remove();
    if (hooks.signal?.aborted) return null;
    throw new Error("The hero couldn't load from the Grudge asset server. Try again in a moment.");
  }
  report.started = true;

  let hp = 100, got = 0, left = G.type === "survive" ? G.time : 0, over = null, last = performance.now(), alive = true, prevHero = null;
  const end = (won) => {
    if (over) return; over = won ? "won" : "lost";
    const box = document.createElement("div"); box.className = "world-end " + over;
    const h = document.createElement("h2"); h.textContent = won ? "You did it." : "Down you go."; box.appendChild(h);
    const p = document.createElement("p"); p.textContent = won ? (S.promise || "The world is yours.") : "Try again: the world comes back the same."; box.appendChild(p);
    const b = document.createElement("button"); b.type = "button"; b.textContent = "Play again"; b.onclick = () => hooks.onRestart?.(); box.appendChild(b);
    wrap.appendChild(box); hooks.onEvent?.({ type: over });
  };
  const collide = (o) => { for (const s of solids) { const dx = o.position.x - s.x, dz = o.position.z - s.z, d = Math.hypot(dx, dz), r = s.r + 0.45; if (d < r && d > 1e-4) { o.position.x = s.x + dx / d * r; o.position.z = s.z + dz / d * r; } } const lim = R * 0.92, dd = Math.hypot(o.position.x, o.position.z); if (dd > lim) { o.position.x *= lim / dd; o.position.z *= lim / dd; } };
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();

  function tick(now) {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now; report.frames++;
    const t = now / 1000;
    if (hero && !over) {
      const o = hero.o, sx = stick && Math.hypot(stick.dx, stick.dy) > 0.2 ? stick : null;
      const fx = sx ? sx.dx : (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0), fz = sx ? sx.dy : (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
      const run = keys.has("ShiftLeft") || keys.has("ShiftRight") || (sx && Math.hypot(sx.dx, sx.dy) > 0.9), speed = run ? 9 : 5;
      if (fx || fz) {
        const a = Math.atan2(fx, fz) + yaw, vx = Math.sin(a) * speed * dt, vz = Math.cos(a) * speed * dt;
        o.position.x += vx; o.position.z += vz; collide(o);
        const want = Math.atan2(vx, vz) + Math.PI; let d = want - o.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); o.rotation.y += d * Math.min(1, dt * 12);
        hero.phase += dt * (run ? 13 : 9); swing(hero.rig, hero.phase, run ? 0.75 : 0.5);
      } else { hero.phase *= 0.9; swing(hero.rig, hero.phase, 0.15 * Math.sin(t * 2) * 0); }
      const gy = heightAt(o.position.x, o.position.z);
      if (keys.has("Space") && o.position.y <= gy + 0.05) hero.vy = 6.5;
      hero.vy -= 18 * dt; o.position.y = Math.max(gy, o.position.y + hero.vy * dt); if (o.position.y === gy) hero.vy = 0;
      if (o.position.y < waterY - 0.6) { hp -= dt * (S.biome === "volcanic" ? 60 : 8); }
      if (prevHero) report.moved += Math.hypot(o.position.x - prevHero.x, o.position.z - prevHero.z);
      prevHero = { x: o.position.x, z: o.position.z };
      // goal
      for (const it of items) { if (!it.visible) continue; it.rotation.y += dt * 2; it.position.y = it.userData.y + Math.sin(t * 2 + it.position.x) * 0.25; if (it.position.distanceTo(o.position) < 1.6) { it.visible = false; got++; hooks.onEvent?.({ type: "collect", got }); } }
      if (G.type === "collect" && items.length && got >= items.length) end(true);
      if (beacon) { beacon.material.opacity = 0.25 + Math.sin(t * 3) * 0.1; if (Math.hypot(beacon.position.x - o.position.x, beacon.position.z - o.position.z) < 2.5) end(true); }
      if (G.type === "survive") { left -= dt; if (left <= 0) end(true); }
      if (hp <= 0) end(false);
      // camera: behind and above, orbit by drag
      look.set(o.position.x, o.position.y + 1.4, o.position.z);
      const dist = 7.5; camPos.set(look.x + Math.sin(yaw) * Math.cos(pitch) * dist, look.y + Math.sin(pitch) * dist, look.z + Math.cos(yaw) * Math.cos(pitch) * dist);
      camPos.y = Math.max(camPos.y, heightAt(camPos.x, camPos.z) + 0.6);
      camera.position.lerp(camPos, Math.min(1, dt * 8)); camera.lookAt(look);
      sun.position.set(o.position.x + 30, o.position.y + 50, o.position.z + 20); sun.target.position.copy(o.position);
    }
    // folk
    for (const a of actors) {
      const o = a.o; let tx = null, tz = null, sp = 1.6;
      const toHero = hero ? Math.hypot(hero.o.position.x - o.position.x, hero.o.position.z - o.position.z) : 1e9;
      if (a.mood === "hostile" && hero && toHero < 22 && !over) { tx = hero.o.position.x; tz = hero.o.position.z; sp = 3.6; if (toHero < 1.4 && t - a.hitAt > 0.8) { a.hitAt = t; hp -= 12; hooks.onEvent?.({ type: "hit", hp }); } }
      else if (a.mood === "guard") { if (hero && toHero < 10) { const want = Math.atan2(hero.o.position.x - o.position.x, hero.o.position.z - o.position.z) + Math.PI; o.rotation.y += Math.atan2(Math.sin(want - o.rotation.y), Math.cos(want - o.rotation.y)) * Math.min(1, dt * 4); } }
      else { a.wander.t -= dt; if (a.wander.t <= 0) { a.wander = { x: a.home.x + (Math.random() - 0.5) * 18, z: a.home.z + (Math.random() - 0.5) * 18, t: 3 + Math.random() * 5 }; } tx = a.wander.x; tz = a.wander.z; }
      if (tx != null) {
        const dx = tx - o.position.x, dz = tz - o.position.z, d = Math.hypot(dx, dz);
        if (d > 0.8) { o.position.x += dx / d * sp * dt; o.position.z += dz / d * sp * dt; collide(o); const want = Math.atan2(dx, dz) + Math.PI; o.rotation.y += Math.atan2(Math.sin(want - o.rotation.y), Math.cos(want - o.rotation.y)) * Math.min(1, dt * 6); a.phase += dt * sp * 2.2; swing(a.rig, a.phase, 0.45); }
      }
      o.position.y = heightAt(o.position.x, o.position.z);
    }
    // HUD
    hGoal.textContent = G.type === "collect" ? `${G.item === "coin" ? "Coins" : G.item === "crystal" ? "Crystals" : "Embers"} ${got} / ${items.length}` : G.type === "reach" ? "Reach the golden beacon" : `Survive ${Math.max(0, Math.ceil(left))} s`;
    const hpNow = Math.max(0, Math.round(hp));
    if (hpNow !== shownHp) { shownHp = hpNow; hpFill.style.width = hpNow + "%"; hHp.setAttribute("aria-valuenow", String(hpNow)); }
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  hooks.onReady?.();
  wrap.focus();

  return {
    report: () => ({ ...report, hp, got, over, actors: actors.length, hero: !!hero }),
    press: (code, ms = 400) => { keys.add(code); setTimeout(() => keys.delete(code), ms); },
    destroy() {
      alive = false; ro.disconnect();
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose()); });
      renderer.dispose(); wrap.remove();
    },
  };
}
