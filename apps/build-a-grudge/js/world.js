// A Grudge world in 3D. ALE writes a small world spec (data, never code); sim.js lays it out and runs its physics
// and rules (Rapier, fixed 60 Hz steps, no DOM, so a room server can run the same file); this draws it from
// Grudge Studio's own models on assets.grudge-studio.com: Toon RTS race characters (one outfit each, picked from
// their modular kit), the orc settlement buildings, battle towers and bushes. Same spec, same world.
import * as THREE from "../vendor/three/three.module.min.js";
import { clone as cloneSkinned } from "../vendor/three/SkeletonUtils.js";
import { PLACES, RACES, TREE_OF, rng, createSim } from "./sim.js";
import { loadModel, loadClip, loadTracker } from "./assets.js";
import { joinRoom } from "./room.js";
export { PLACES, RACES };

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

// ---- models: normalised to a height, cloned per use ----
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
    g.userData.shared = false; g.computeVertexNormals(); // this world's own copy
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
const SLOT = /_(?:Units_)?(Body|Head|Arms|Legs|Shoulderpads)_([A-Z])$/i; // the barbarian kit names its parts without "Units_"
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


// Real animation: baked, rotation-only clips on the CDN, made for this Bip001 rig (anims/baked/…). Locomotion is one
// damped gait value that cross-blends idle, walk and run by speed, so starts and stops ramp instead of snapping;
// the jump clip takes over while airborne. If the clips can't load, the limbs are swung by hand as before.
export const CLIPS = { idle: "locomotion/idle", walk: "uploads/locomotion/walking", run: "uploads/combat/rifle_run", jump: "locomotion/jump" };
export const MOVES = { attack: "uploads/combat/Sword_And_Shield_Slash", die: "uploads/locomotion/walking_to_dying" }; // optional: worlds play without them
const WALK_SPEED = 5, RUN_SPEED = 9;
class Gait {
  constructor(model, clips) {
    this.mixer = new THREE.AnimationMixer(model);
    const act = (c, loop = true) => { const a = this.mixer.clipAction(c); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.enabled = true; a.setEffectiveWeight(0); a.play(); return a; };
    // the only baked forward run holds a rifle, so it lends its legs and body and the walk lends its swinging arms
    const ARM = /(Clavicle|UpperArm|Forearm|Hand)\.quaternion$/, part = (c, keep, name) => new THREE.AnimationClip(name, c.duration, c.tracks.filter((t) => keep(ARM.test(t.name))));
    this.idle = act(clips.idle); this.walk = act(clips.walk); this.jump = act(clips.jump, false);
    this.run = act(part(clips.run, (arm) => !arm, "run-body")); this.runArms = act(part(clips.walk, (arm) => arm, "run-arms"));
    this.runArms.timeScale = clips.walk.duration / clips.run.duration; // one arm swing per stride
    this.idle.setEffectiveWeight(1); this.g = 0; this.air = 0; this.mixer.update(Math.random() * 2); // folk don't step in unison
    this.moves = clips.moves || {}; this.over = null; this.ow = 0; this.hold = false;
  }
  // One action at a time over the locomotion (a swing, a fall). Its weight fades in, and the locomotion fades out by
  // the same amount, so the two never add up past one.
  play(name, { from = 0, speed = 1, hold = false } = {}) {
    const clip = this.moves[name]; if (!clip || this.hold) return false;
    if (this.over) this.over.stop();
    const a = this.mixer.clipAction(clip); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.time = from; a.timeScale = speed; a.enabled = true; a.setEffectiveWeight(this.ow); a.play();
    this.over = a; this.hold = hold; return true;
  }
  update(dt, speed, grounded) {
    const k = Math.min(1, dt * 9);
    this.g += (Math.min(1, speed / RUN_SPEED) - this.g) * k; // 0 idle, ~0.55 walk, 1 run
    const wasAir = this.air > 0.5;
    this.air += ((grounded ? 0 : 1) - this.air) * Math.min(1, dt * 12);
    if (!grounded && !wasAir && this.air > 0.5) { this.jump.reset(); this.jump.time = 0.35; this.jump.play(); } // skip the crouch: the body is already up
    const g = this.g, w = WALK_SPEED / RUN_SPEED;
    const done = this.over && !this.hold && (this.over.time >= this.over.getClip().duration - 0.25 || !this.over.isRunning());
    this.ow += ((this.over && !done ? 1 : 0) - this.ow) * Math.min(1, dt * (this.hold ? 6 : 14));
    if (this.over) this.over.setEffectiveWeight(this.ow);
    if (done && this.ow < 0.02) { this.over.stop(); this.over = null; }
    const idle = g < w ? 1 - g / w : 0, walk = g < w ? g / w : 1 - (g - w) / (1 - w), run = g < w ? 0 : (g - w) / (1 - w), land = (1 - this.air) * (1 - this.ow);
    this.idle.setEffectiveWeight(idle * land); this.walk.setEffectiveWeight(walk * land); this.run.setEffectiveWeight(run * land); this.runArms.setEffectiveWeight(run * land); this.jump.setEffectiveWeight(this.air * (1 - this.ow));
    this.walk.timeScale = Math.min(1.5, Math.max(0.6, speed / WALK_SPEED));
    this.mixer.update(dt);
  }
}

// Rapier is 4 MB with its WebAssembly inlined, so it loads only when a 3D world opens, once per page.
let physics = null;
const loadPhysics = () => (physics ||= import("../vendor/rapier/rapier.mjs").then(async (m) => { await m.default.init({}); return m.default; })
  .catch((e) => { physics = null; throw new Error("The physics engine couldn't start in this browser (" + (e?.message || e) + ")."); }));

// ---- the world ----
export async function createWorld(container, spec, hooks = {}) {
  const S = spec, B = BIOMES[S.biome] || BIOMES.forest, T = SKY[S.sky] || SKY.day;
  const report = { models: 0, failed: [], frames: 0, moved: 0, started: false, error: null, physics: "rapier", steps: 0, clips: 0, loading: null };

  // renderer, scene, light
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const wrap = document.createElement("div"); wrap.className = "world"; wrap.tabIndex = 0;
  wrap.appendChild(renderer.domElement); container.appendChild(wrap);
  // the loading bar: every model and clip this world needs, by bytes as they arrive
  const veil = document.createElement("div"); veil.className = "world-load"; veil.setAttribute("role", "progressbar"); veil.setAttribute("aria-label", "Loading the world");
  const vText = document.createElement("p"), vBar = document.createElement("div"), vFill = document.createElement("i");
  vText.textContent = "Starting the physics…"; vBar.appendChild(vFill); veil.append(vText, vBar); wrap.appendChild(veil);
  const tracker = loadTracker((st) => {
    report.loading = st; const pct = Math.round(st.fraction * 100);
    vFill.style.width = pct + "%"; veil.setAttribute("aria-valuenow", String(pct));
    vText.textContent = `Loading Grudge models · ${st.done} of ${st.total}`;
  });
  const get = (path) => loadModel(path, tracker).then((v) => { if (!v) report.failed.push(path); return v; });
  const ro = new ResizeObserver(() => fit());
  const quit = () => { ro.disconnect(); renderer.dispose(); wrap.remove(); };

  let RAPIER, sim;
  try { RAPIER = await loadPhysics(); } catch (e) { quit(); throw e; }
  if (hooks.signal?.aborted) { quit(); return null; }
  // a live room when there's a room server and a sign-in: the server runs the world, this page predicts its hero
  let room = null, alone = "";
  if (hooks.room?.url && hooks.room?.token) {
    vText.textContent = "Opening the room…";
    try { room = await joinRoom(hooks.room.url, hooks.room.token, S); } catch (e) { alone = e.message; }
    if (hooks.signal?.aborted) { room?.close(); quit(); return null; }
  }
  sim = createSim(RAPIER, S, room ? { client: true, heroId: room.you } : {});
  report.room = room ? room.key : null;
  const L = sim.layout, { heightAt, waterY, R } = sim;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(B.sky).multiplyScalar(T.tint);
  scene.fog = new THREE.Fog(new THREE.Color(B.fog).multiplyScalar(T.tint), 30, 40 + (1 - S.fog) * 160);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
  scene.add(new THREE.HemisphereLight(0xffffff, new THREE.Color(B.low).multiplyScalar(0.6), T.hemi));
  const sun = new THREE.DirectionalLight(T.warm || 0xfff3dd, T.sun);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
  scene.add(sun, sun.target);
  if (S.biome === "volcanic") scene.add(new THREE.HemisphereLight(0x000000, 0xff6a2a, 0.6));

  // ground: the same grid the physics heightfield samples
  const { amp, noise, SEG } = L.terrain;
  const geo = new THREE.PlaneGeometry(S.size, S.size, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  const lo = new THREE.Color(B.low), mi = new THREE.Color(B.mid), hi = new THREE.Color(B.high), pk = new THREE.Color(B.peak), sd = new THREE.Color(B.sand);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = heightAt(x, z); pos.setY(i, y);
    const t = (y + 4) / (amp * 1.4 + 6);
    if (y < waterY + 0.6) c.copy(sd); else if (t < 0.35) c.copy(lo).lerp(mi, t / 0.35); else if (t < 0.7) c.copy(mi).lerp(hi, (t - 0.35) / 0.35); else c.copy(hi).lerp(pk, Math.min(1, (t - 0.7) / 0.3));
    c.offsetHSL(0, 0, noise(x * 0.3, z * 0.3) * 0.04);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
  ground.receiveShadow = true; scene.add(ground);
  if (waterY > -999) {
    const lava = S.biome === "volcanic";
    const water = new THREE.Mesh(new THREE.PlaneGeometry(S.size * 3, S.size * 3), new THREE.MeshStandardMaterial({ color: B.water, transparent: true, opacity: lava ? 0.95 : 0.78, roughness: 0.15, metalness: 0.1, emissive: lava ? 0xff3a0a : 0x000000, emissiveIntensity: lava ? 0.6 : 0 }));
    water.rotation.x = -Math.PI / 2; water.position.y = waterY; scene.add(water);
  }

  const loads = [];
  // trees and rocks, instanced, where the layout put them
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), kind = TREE_OF[S.biome] || B.tree;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 2.2, 6); trunkGeo.translate(0, 1.1, 0);
  const crown = kind === "pine" ? new THREE.ConeGeometry(1.5, 4.2, 7) : kind === "palm" ? new THREE.ConeGeometry(2.2, 0.9, 7) : kind === "dead" ? new THREE.ConeGeometry(0.25, 2.2, 5) : new THREE.IcosahedronGeometry(1.7, 0);
  crown.translate(0, kind === "pine" ? 3.8 : kind === "palm" ? 4.2 : 3.3, 0);
  if (kind === "palm") trunkGeo.scale(0.8, 1.9, 0.8);
  const nT = Math.max(1, L.trees.length);
  const trunkI = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: kind === "dead" ? 0x2a1f1a : 0x6b4a2f, flatShading: true }), nT);
  const crownI = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: B.leaf, flatShading: true }), nT);
  L.trees.forEach((t, i) => { q.setFromAxisAngle(up, t.a); sc.setScalar(t.k); m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, sc); trunkI.setMatrixAt(i, m4); crownI.setMatrixAt(i, m4); });
  trunkI.count = crownI.count = L.trees.length; [trunkI, crownI].forEach((m) => { m.castShadow = m.receiveShadow = true; scene.add(m); });
  // pine and broadleaf biomes get Grudge's own tree models (compressed copies in assets/nature/); palms and dead
  // trees stay generated. The generated ones show until the models arrive, and stay if they don't.
  const TREE_MODELS = { pine: ["Pine_1", "Pine_2"], oak: ["CommonTree_1", "CommonTree_2"] }[kind];
  if (TREE_MODELS && L.trees.length) loads.push(Promise.all(TREE_MODELS.map((n) => get(new URL(`../assets/nature/${n}.glb`, import.meta.url).href))).then((srcs) => {
    if (srcs.some((x) => !x)) return;
    // each tree is a few thousand triangles, so they go in a 4 x 4 grid of instanced meshes: the camera and the sun's
    // shadow only draw the cells they can see
    const tall = kind === "pine" ? 6.6 : 6.2, cell = S.size / 4, groups = new Map();
    L.trees.forEach((t, i) => { const key = `${i % srcs.length}:${Math.floor((t.x + R) / cell)}:${Math.floor((t.z + R) / cell)}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(t); });
    const parts = srcs.map((src) => { const o = fitHeight(src.clone(true), tall), out = []; o.updateMatrixWorld(true); o.traverse((m) => { if (m.isMesh) out.push(m); }); return out; });
    for (const [key, list] of groups) {
      for (const m of parts[Number(key.split(":")[0])]) {
        const inst = new THREE.InstancedMesh(m.geometry, m.material, list.length), local = m.matrixWorld;
        list.forEach((t, i) => { q.setFromAxisAngle(up, t.a); sc.setScalar(t.k); m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, sc).multiply(local); inst.setMatrixAt(i, m4); });
        inst.computeBoundingSphere(); inst.castShadow = inst.receiveShadow = true; scene.add(inst);
      }
    }
    scene.remove(trunkI, crownI); report.models += srcs.length;
  }));
  const rockI = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: new THREE.Color(B.high).offsetHSL(0, -0.1, -0.05), flatShading: true }), Math.max(1, L.rocks.length));
  L.rocks.forEach((r, i) => { q.setFromEuler(new THREE.Euler(r.ex, r.a, r.ez)); sc.set(r.k, r.sy, r.k); m4.compose(new THREE.Vector3(r.x, r.y, r.z), q, sc); rockI.setMatrixAt(i, m4); });
  rockI.count = L.rocks.length; rockI.castShadow = rockI.receiveShadow = true; scene.add(rockI);

  // crates: one box shape, moved by the physics every frame
  const crateGeo = new THREE.BoxGeometry(0.9, 0.9, 0.9), crateMat = new THREE.MeshStandardMaterial({ color: 0x9a6a3a, roughness: 0.9, flatShading: true });
  const crateMs = L.crates.map((cr) => { const m = new THREE.Mesh(crateGeo, crateMat); m.scale.setScalar(cr.k); m.castShadow = m.receiveShadow = true; scene.add(m); return m; });

  // places, bushes, folk and the hero: Grudge models from the CDN, in parallel
  L.places.forEach((p, i) => {
    const def = PLACES[p.kind];
    loads.push(get(def.url).then((src) => {
      if (!src) return sim.dropPlace(i); // no invisible walls
      report.models++;
      const o = fitHeight(src.clone(true), def.h); paintUntextured(o, p.kind.startsWith("tower") || p.kind === "fountain" ? PAINT.stone : PAINT.orc, def.h); shadows(o);
      o.position.set(p.x, p.y, p.z); o.rotation.y = p.a; scene.add(o);
    }));
  });
  if (S.scatter.bushes) loads.push(get(BUSH).then((src) => {
    if (!src) return; report.models++;
    const base = fitHeight(src.clone(true), 1.1), br = rng(S.seed + 3);
    for (let i = 0; i < S.scatter.bushes; i++) {
      for (let k = 0; k < 30; k++) {
        const x = (br() * 2 - 1) * R * 0.9, z = (br() * 2 - 1) * R * 0.9;
        if (heightAt(x, z) <= waterY + 0.4 || Math.hypot(x, z) > R * 0.92 || L.terrain.pads.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 0.8)) continue;
        const b = base.clone(true); b.position.set(x, heightAt(x, z), z); b.rotation.y = br() * 6.28; b.scale.setScalar(0.7 + br() * 0.8); shadows(b); scene.add(b); break;
      }
    }
  }));
  const clipsP = Promise.all([...Object.entries(CLIPS), ...Object.entries(MOVES)].map(([k, rel]) => loadClip(rel, tracker).then((c) => [k, c])))
    .then((list) => {
      const o = Object.fromEntries(list); report.clips = list.filter(([, c]) => c).length;
      if (!Object.keys(CLIPS).every((k) => o[k])) return null;
      o.moves = Object.fromEntries(Object.keys(MOVES).filter((k) => o[k]).map((k) => [k, o[k]]));
      return o;
    });
  const makeActor = async (race, armed, pick) => {
    const src = await get(raceUrl(race)); if (!src) return null; report.models++;
    const m = dress(cloneSkinned(src), pick, armed); m.rotation.y = Math.PI; // the kit faces +Z; the world's forward is -Z
    const o = fitHeight(m, 1.8); shadows(o); scene.add(o);
    const clips = await clipsP;
    return { o, rig: rigOf(m), phase: 0, gait: clips ? new Gait(m, clips) : null };
  };
  const heroP = makeActor(S.hero, true, rng(S.seed + 7));
  const looks = new Array(sim.folk.length).fill(null);
  sim.folk.forEach((f, i) => loads.push(makeActor(f.race, f.armed, rng(f.outfit)).then((a) => { looks[i] = a; if (!a) sim.dropFolk(i); }))); // no invisible raiders

  // the goal's things
  const collect = L.steps.find((q) => q.do === "collect"), itemKind = collect?.item || S.goal.item, itemMs = [];
  if (collect) {
    const col = ITEMS[itemKind] || ITEMS.ember, geoI = itemKind === "coin" ? new THREE.CylinderGeometry(0.45, 0.45, 0.1, 16).rotateX(Math.PI / 2) : itemKind === "crystal" ? new THREE.OctahedronGeometry(0.5, 0) : new THREE.IcosahedronGeometry(0.42, 0);
    for (const it of sim.items) {
      const m = new THREE.Mesh(geoI, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.4, roughness: 0.3 }));
      m.add(new THREE.PointLight(col, 4, 7)); m.position.set(it.x, it.y, it.z); scene.add(m); itemMs.push(m);
    }
  }
  let beacon = null;
  if (sim.beacon) {
    beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 40, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    beacon.position.set(sim.beacon.x, sim.beacon.y + 20, sim.beacon.z); scene.add(beacon);
  }

  // HUD (text only, built as elements) and input
  const hud = document.createElement("div"); hud.className = "world-hud";
  const line = (cls) => { const d = document.createElement("div"); d.className = cls; hud.appendChild(d); return d; };
  const hTitle = line("wh-title"), hGoal = line("wh-goal"), hHp = line("wh-hp"), hGold = line("wh-gold"), hKeys = line("wh-keys");
  const hpFill = document.createElement("i"); hHp.appendChild(hpFill);
  Object.entries({ role: "progressbar", "aria-label": "Health", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "100" }).forEach(([k, v]) => hHp.setAttribute(k, v));
  let shownHp = 100;
  hTitle.textContent = S.title; const touch = matchMedia("(pointer: coarse)").matches;
  hKeys.textContent = touch ? "Left thumb moves · right thumb looks · tap Strike" : "WASD / arrows move · Shift run · Space jump · F or click to strike · drag to look";
  wrap.appendChild(hud);
  // strikes are counted, not held: the simulation acts once per new press, however many steps a frame runs
  let strikes = 0;
  const strikeBtn = document.createElement("button"); strikeBtn.type = "button"; strikeBtn.className = "world-strike"; strikeBtn.textContent = "Strike";
  strikeBtn.addEventListener("pointerdown", (e) => { e.stopPropagation(); strikes++; });
  if (touch) wrap.appendChild(strikeBtn);
  const talk = document.createElement("div"); talk.className = "world-talk"; wrap.appendChild(talk); // speech over people's heads
  const flash = document.createElement("div"); flash.className = "world-flash"; wrap.appendChild(flash);
  const keys = new Set(), down = (e) => { if (e.code === "KeyF" && !e.repeat) strikes++; keys.add(e.code); if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault(); }, upk = (e) => keys.delete(e.code);
  wrap.addEventListener("keydown", down); wrap.addEventListener("keyup", upk); wrap.addEventListener("blur", () => keys.clear());
  // mouse: drag to look. Touch: the left half is a thumbstick (drag from where you touch), the right half looks.
  let yaw = 0, pitch = 0.32, drag = null, stick = null;
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target.closest?.(".world-end")) return; // let "Play again" get its own click
    wrap.focus(); try { wrap.setPointerCapture(e.pointerId); } catch { /* synthetic or already released */ }
    const r = wrap.getBoundingClientRect();
    if (e.pointerType === "touch" && e.clientX - r.left < r.width / 2 && !stick) stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    else drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, at: performance.now(), mouse: e.pointerType === "mouse" };
  });
  wrap.addEventListener("pointermove", (e) => {
    if (stick && e.pointerId === stick.id) { stick.dx = Math.max(-1, Math.min(1, (e.clientX - stick.x) / 50)); stick.dy = Math.max(-1, Math.min(1, (e.clientY - stick.y) / 50)); return; }
    if (!drag || e.pointerId !== drag.id) return;
    yaw -= (e.clientX - drag.x) * 0.005; pitch = Math.min(1.1, Math.max(0.05, pitch + (e.clientY - drag.y) * 0.004)); drag = { id: drag.id, x: e.clientX, y: e.clientY };
  });
  const lift = (e) => {
    if (stick && e.pointerId === stick.id) stick = null;
    if (drag && e.pointerId === drag.id) { if (e.type === "pointerup" && drag.mouse && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6 && performance.now() - drag.at < 350) strikes++; drag = null; } // a click strikes; a drag looks
  };
  wrap.addEventListener("pointerup", lift); wrap.addEventListener("pointercancel", lift);

  function fit() { const w = container.clientWidth || 800, h = container.clientHeight || 450; renderer.setSize(w, h, false); renderer.domElement.style.width = w + "px"; renderer.domElement.style.height = h + "px"; camera.aspect = w / h; camera.updateProjectionMatrix(); }
  ro.observe(container); fit();

  const hero = await heroP;
  await Promise.all(loads);
  if (!hero || hooks.signal?.aborted) {
    room?.close(); sim.destroy(); quit();
    if (hooks.signal?.aborted) return null;
    throw new Error("The hero couldn't load from the Grudge asset server. Try again in a moment.");
  }
  report.started = true; veil.remove();
  if (alone) setTimeout(() => toast(`Playing alone: ${alone}`), 50);
  const names = room ? { ...room.names } : {};
  let roundSeen = room?.round || 0, seq = 0, sentAt = 0, lastSent = "";
  room?.on((m) => {
    if (m.t === "snap") sim.applySnap(m);
    else if (m.t === "joined" || m.t === "left") { Object.assign(names, m.names); if (m.who !== room.you) toast(m.t === "joined" ? `${m.names?.[m.who] || "Someone"} joined` : "A player left"); }
    else if (m.t === "round" && m.round > roundSeen) { roundSeen = m.round; hooks.onRestart?.(); } // a new round: everyone starts over together
    else if (m.t === "paid") toast(m.gold ? `+${m.gold} gold to your Grudge purse` : m.error || "");
    else if (m.t === "closed" && alive && !over) toast("Lost the room. Play again to rejoin.");
  });
  // other players: drawn as the world's hero race, each in their own outfit
  const others = new Map(); // id -> look (null while loading)
  const outfitOf = (id) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

  let over = null, last = performance.now(), alive = true;
  const end = (won) => {
    if (over) return; over = won ? "won" : "lost";
    const box = document.createElement("div"); box.className = "world-end " + over;
    const h = document.createElement("h2"); h.textContent = won ? "You did it." : "Down you go."; box.appendChild(h);
    const p = document.createElement("p"); p.textContent = won ? (S.promise || "The world is yours.") : "Try again: the world comes back the same."; box.appendChild(p);
    const b = document.createElement("button"); b.type = "button"; b.textContent = "Play again"; b.onclick = () => hooks.onRestart?.(); box.appendChild(b);
    wrap.appendChild(box); hooks.onEvent?.({ type: over });
  };
  const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
  const place = (look, a, alpha) => { const p = a.prev, n = a.now; look.o.position.set(p.x + (n.x - p.x) * alpha, p.y + (n.y - p.y) * alpha, p.z + (n.z - p.z) * alpha); look.o.rotation.y = lerpAngle(p.yaw, n.yaw, alpha); };
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();
  const animate = (lk, a, dt) => {
    if (lk.gait) return lk.gait.update(dt, a.speed, a.grounded);
    if (a.speed > 0.5 && a.grounded) { lk.phase += dt * a.speed * 1.6; swing(lk.rig, lk.phase, a.speed > 7 ? 0.75 : 0.5); } else { lk.phase *= 0.9; swing(lk.rig, lk.phase, 0); }
  };

  // speech and gold over people's heads: text placed each frame where the head is on screen
  const bubbles = [], head = new THREE.Vector3();
  function bubble(who, text, gold = false) {
    if (!text) return;
    const el = document.createElement("div"); el.className = "bubble" + (gold ? " gold" : ""); el.textContent = text; talk.appendChild(el);
    bubbles.push({ who, el, at: performance.now() / 1000 });
  }
  function drawBubbles(t) {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i], lk = b.who === -1 ? hero : looks[b.who], age = t - b.at;
      if (!lk || age > 3.5) { b.el.remove(); bubbles.splice(i, 1); continue; }
      head.copy(lk.o.position); head.y += 2.3 + age * (b.el.classList.contains("gold") ? 0.4 : 0); head.project(camera);
      const off = head.z > 1 || Math.abs(head.x) > 1.1 || Math.abs(head.y) > 1.1;
      b.el.style.display = off ? "none" : ""; b.el.style.transform = `translate(${((head.x + 1) / 2) * w}px, ${((1 - head.y) / 2) * h}px) translate(-50%, -100%)`;
      b.el.style.opacity = String(Math.min(1, (3.5 - age) * 2));
    }
  }
  const toast = (text) => { if (!text) return; const el = document.createElement("div"); el.className = "world-toast"; el.textContent = text; wrap.appendChild(el); setTimeout(() => el.remove(), 3200); };
  { const st = sim.state(); if (st.steps > 1) toast(st.text); }

  function input() {
    const sx = stick && Math.hypot(stick.dx, stick.dy) > 0.2 ? stick : null;
    const fx = sx ? sx.dx : (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const fz = sx ? sx.dy : (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
    const mag = Math.min(1, Math.hypot(fx, fz)), a = Math.atan2(fx, fz) + yaw;
    return { x: mag ? Math.sin(a) * mag : 0, z: mag ? Math.cos(a) * mag : 0, run: keys.has("ShiftLeft") || keys.has("ShiftRight") || !!(sx && Math.hypot(sx.dx, sx.dy) > 0.9), jump: keys.has("Space"), attack: strikes };
  }

  function tick(now) {
    if (!alive) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now; report.frames++;
    const t = now / 1000, before = sim.hero.now;
    let inp = input();
    if (room) { // send what changed, and at least five times a second so the server knows we're here
      const key = JSON.stringify(inp);
      if (key !== lastSent || now - sentAt > 200) { lastSent = key; sentAt = now; room.send({ t: "input", ...inp, seq: ++seq }); }
      inp = { ...inp, seq };
    }
    const alpha = sim.advance(dt, inp);
    report.moved += Math.hypot(sim.hero.now.x - before.x, sim.hero.now.z - before.z);
    for (const e of sim.events()) {
      if (e.type === "won" || e.type === "lost") { end(e.type === "won"); continue; }
      if (e.type === "swing") (e.by && room && e.by !== room.you ? others.get(e.by) : hero)?.gait?.play("attack", { from: 0.15, speed: 1.6 });
      if (e.type === "down" && room && e.by === room.you) toast("You're down. Back on your feet in 6 s.");
      if (e.type === "hit" && room && e.to && e.to !== room.you) { looks[e.from]?.gait?.play("attack", { from: 0.15, speed: 1.6 }); hooks.onEvent?.(e); continue; }
      if (e.type === "hit") { looks[e.from]?.gait?.play("attack", { from: 0.15, speed: 1.6 }); flash.classList.remove("on"); void flash.offsetWidth; flash.classList.add("on"); }
      if (e.type === "defeat") { const lk = looks[e.who]; if (lk) { lk.diedAt = t; if (!lk.gait?.play("die", { from: 1.3, speed: 1.2, hold: true })) lk.o.rotation.z = Math.PI / 2; } bubble(e.who, e.amount ? `+${e.amount} gold` : "", true); }
      if (e.type === "say") bubble(e.who, e.text);
      if (e.type === "gold" && e.amount) bubble(e.from, `+${e.amount} gold`, true);
      if (e.type === "step") toast(e.text);
      hooks.onEvent?.(e);
    }
    // characters follow their bodies, a fraction of a step behind so motion is smooth at any frame rate
    place(hero, sim.hero, alpha);
    const hs = sim.hero.speed;
    animate(hero, sim.hero, dt);
    sim.folk.forEach((a, i) => {
      const lk = looks[i]; if (!lk) return;
      if (lk.diedAt != null) { lk.gait?.update(dt, 0, true); if (t - lk.diedAt > 4) { lk.o.position.y -= dt * 0.6; if (t - lk.diedAt > 7) lk.o.visible = false; } return; } // fall, lie a while, sink away
      place(lk, a, alpha); animate(lk, a, dt);
    });
    if (room) {
      const here = new Set();
      for (const h of sim.heroes) {
        if (h.id === room.you) continue;
        here.add(h.id);
        if (!others.has(h.id)) { others.set(h.id, null); makeActor(S.hero, true, rng(outfitOf(h.id))).then((lk) => { if (!alive || !others.has(h.id)) { if (lk) scene.remove(lk.o); return; } others.set(h.id, lk); }); }
        const lk = others.get(h.id); if (lk) { place(lk, h, alpha); animate(lk, h, dt); lk.o.visible = !h.down; }
      }
      for (const [id, lk] of others) if (!here.has(id)) { if (lk) scene.remove(lk.o); others.delete(id); }
    }
    drawBubbles(t);
    sim.crates().forEach((cr, i) => { crateMs[i].position.set(cr.p.x, cr.p.y, cr.p.z); crateMs[i].quaternion.set(cr.q.x, cr.q.y, cr.q.z, cr.q.w); });
    sim.items.forEach((it, i) => { const m = itemMs[i]; m.visible = !it.taken; if (m.visible) { m.rotation.y += dt * 2; m.position.y = it.y + Math.sin(t * 2 + it.x) * 0.25; } });
    if (beacon) beacon.material.opacity = 0.25 + Math.sin(t * 3) * 0.1;
    // camera: behind and above, orbit by drag
    const o = hero.o;
    look.set(o.position.x, o.position.y + 1.4, o.position.z);
    const dist = 7.5; camPos.set(look.x + Math.sin(yaw) * Math.cos(pitch) * dist, look.y + Math.sin(pitch) * dist, look.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camPos.y = Math.max(camPos.y, heightAt(camPos.x, camPos.z) + 0.6);
    camera.position.lerp(camPos, Math.min(1, dt * 8)); camera.lookAt(look);
    sun.position.set(o.position.x + 30, o.position.y + 50, o.position.z + 20); sun.target.position.copy(o.position);
    // HUD
    const st = sim.state();
    const progress = st.goal === "collect" ? ` · ${st.got} / ${st.total}` : st.goal === "survive" ? ` · ${Math.max(0, Math.ceil(st.left))} s` : st.goal === "defeat" ? ` · ${Math.min(st.defeated, st.need)} / ${st.need}` : "";
    const goalText = (st.steps > 1 ? `${st.step + 1}/${st.steps} · ` : "") + (st.goal === "collect" && !L.steps[st.step]?.say ? (itemKind === "coin" ? "Coins" : itemKind === "crystal" ? "Crystals" : "Embers") : st.text) + progress;
    if (hGoal.textContent !== goalText) hGoal.textContent = goalText;
    const goldText = st.gold ? `Gold ${st.gold}` : ""; if (hGold.textContent !== goldText) hGold.textContent = goldText;
    const hpNow = Math.max(0, Math.round(st.hp));
    if (hpNow !== shownHp) { shownHp = hpNow; hpFill.style.width = hpNow + "%"; hHp.setAttribute("aria-valuenow", String(hpNow)); }
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  hooks.onReady?.();
  wrap.focus();

  return {
    report: () => { const st = sim.state(); return { ...report, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, hp: st.hp, got: st.got, over, actors: looks.filter(Boolean).length, hero: !!hero, crates: crateMs.length, steps: Math.round(st.t * 60), heroAt: { ...sim.hero.now }, grounded: sim.hero.grounded, players: sim.heroes.length, others: [...others.values()].filter(Boolean).length }; },
    press: (code, ms = 400) => { keys.add(code); setTimeout(() => keys.delete(code), ms); },
    strike: () => { strikes++; },
    sim, // for tests and the playtest bot: read-only use
    destroy() {
      alive = false; room?.close(); sim.destroy(); ro.disconnect();
      // free this world's GPU copies; models and clips stay parsed for the next world
      // dispose() in Three.js frees what the GPU holds for this renderer and leaves the data, so a model shared with
      // the next world is uploaded again there; skipping shared ones would keep this renderer (and its WebGL context)
      // alive through their dispose listeners
      const done = new Set(), free = (x) => { if (x && !done.has(x)) { done.add(x); x.dispose(); } };
      scene.traverse((o) => {
        free(o.geometry);
        for (const m of [o.material].flat()) { if (!m) continue; for (const v of Object.values(m)) if (v?.isTexture) free(v); free(m); }
      });
      renderer.dispose(); renderer.forceContextLoss(); wrap.remove();
    },
  };
}
