// ALE makes the game. One sentence from the player becomes a new, original Grudge Engine game:
//   1. promise  — ALE pins the idea to one line: the verb, the goal, how you win, how you lose
//   2. build    — ALE writes the whole game against the real engine API
//   3. playtest — a bot plays it in the stage for a few seconds; hard gates: no error, it starts,
//                 frames advance, something is on screen, input reaches it
//   4. fix      — a failed gate goes back to ALE with the reason and the line, up to twice
// The method follows the game-generalist skill (codepawl/creator-generalist, MIT): promise first,
// a playable greybox before polish, and bots that prove it runs, ends and restarts. Fun is the player's call.
import { STARTERS } from "../engine/starters.js";
import { WORLD_PROMPT, readSpec, salvageSpec, fromIdea, clean } from "./worldspec.js";

const WRITERS = [
  ["https://build-agent.grudge-studio.com/chat", (b) => b],                    // catsot: ALE's own waterfall
  ["https://grok-builder-agent.grudge.workers.dev/chat", (b) => b],            // catsot, direct worker
  ["https://forge.grudge-studio.com/api/free-ai/chat?provider=grudge-ai", (b) => ({ messages: b.messages })], // the forge's free hands
];
const MADE = "bag.made";
const KEEP = 24;

const ENGINE = `GRUDGE ENGINE (global G, 2D canvas). Entities are centre-positioned. Write plain JavaScript, no imports, no HTML, no DOM.
G.init({ width, height, bg })  call first. 800x450 landscape or 450x800 portrait.
G.scene(name, { start(data){}, update(dt){}, draw(){}, hud(){} })  this = the scene. G.start(name) once at the end. G.go(name, data) switches. G.restart().
G.add({ tag, x, y, w, h, r, shape:'rect'|'circle', color, vx, vy, ax, ay, gravity, drag, maxSpeed, angle, spin, alpha, z, radius, glow,
  bounded, bounce, wrap, cull, solid, collide, oneWay, life, fade, text, size, fixed, update(dt){} }) -> entity. e.destroy(), e.is(tag), e.onGround.
  solid: true makes a platform; collide: true makes an entity stop on solids (set gravity for platformers). bounded keeps it on screen. cull removes it off screen.
G.all(tag) G.first(tag) G.count(tag) G.clear(tag) G.each(tag, fn) G.remove(e)
G.hit(a, b) G.hits(e, tag) -> first hit entity or null. G.hitAll(e, tag) -> array. G.onHit(tagA, tagB, (a, b) => {}) G.pointIn(x, y, e)
Input: G.key(...names) held, G.pressed(...names) this frame, G.released(...). Names: 'left','right','up','down','space','enter','a'..'z','mouse'.
  G.axisX() G.axisY() -> -1..1 from arrows/WASD. G.action() = space/enter/z/j/click pressed. G.actionHeld(). G.jump(). G.mouse.x, G.mouse.y, G.mouse.down, G.mouse.clicked.
Draw (inside draw or hud): G.rect(x, y, w, h, color, { radius, alpha }) G.circle(x, y, r, color) G.line(x1, y1, x2, y2, color, width)
  G.text(str, x, y, { size, color, align, alpha }) G.bar(x, y, w, h, pct, color, back). hud() draws in screen space, draw() in world space.
Feel: G.shake(i, d) G.flash(color, d) G.burst(x, y, { count, colors, speed, life, gravity }) G.tween(obj, { x: 10 }, dur, 'outQuad', done)
Time: G.after(seconds, fn) G.every(seconds, fn) G.time G.frame. Sound: G.sound('jump'|'coin'|'shoot'|'laser'|'hit'|'explode'|'powerup'|'win'|'lose'|'click'|'bounce'|'step').
Math: G.rand(a, b) G.randInt(a, b) G.pick(arr) G.chance(p) G.clamp G.lerp G.approach G.dist(a, b) G.angleTo(a, b) G.hsl(h, s, l)
Save: G.save(key, v) G.load(key, default). State: G.state. Camera: G.camera.follow(e).`;

const RULES = `You are ALE, the game maker of Build a Grudge (Grudge Studio). You write ONE new, original, complete, playable game.
Reply in exactly this shape and nothing else:
TITLE: <2-4 words, original, never an existing game's name>
PROMISE: <one sentence: what you do, the goal, how you win, how you lose>
SAY: <one or two short everyday-English sentences to the player about what you made and the keys>
\`\`\`js
<the whole game>
\`\`\`
Game rules:
- Use only the engine below. Start straight in a 'play' scene (no title screen), so the first key press already does something.
- Every press answers within a frame: movement, a sound, particles or a flash.
- A clear way to lose and a game over scene; Space, Enter or a click on game over restarts with G.go('play').
- Show the score or goal in hud(). Keep it short: about 70 to 100 lines, compact code, no comments. Never touch document, window, fetch or localStorage directly.
- An idea "like" a famous game keeps the mechanics only: new name, new theme, new art.`;

const example = () => {
  const g = STARTERS.find((s) => s.id === "starter-neon-dodge") || STARTERS[0];
  return `A finished game in this engine, for style:\n\`\`\`js\n${g.code}\n\`\`\``;
};

// The writers cap each reply (about 2-6 KB), so a game can stop mid-code. When a reply is cut at its length or
// its code fence is still open, ask the same writer to carry on from the exact point and stitch the pieces, up to four times.
const open = (t) => (t.match(/```/g) || []).length % 2 === 1;
async function ask(url, shape, messages) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(shape({ model: "auto", product: "build-a-grudge", tool_choice: "none", temperature: 0.7, max_tokens: 6000, messages })),
  });
  const data = await res.json().catch(() => ({}));
  const c = data.choices?.[0];
  if (!res.ok) throw new Error(`writer said ${res.status}`);
  return { text: String(c?.message?.content || data.response || data.text || ""), cut: c?.finish_reason === "length" };
}

async function write(messages, reader = read, { tries = 1, onMiss } = {}) {
  let last;
  for (const [url, shape] of WRITERS) for (let attempt = 0; attempt < tries; attempt++) {
    try {
      let r = await ask(url, shape, messages), text = r.text;
      for (let i = 0; (r.cut || open(text)) && i < 4; i++) {
        r = await ask(url, shape, [...messages, { role: "assistant", content: text }, { role: "user", content: "Continue exactly where you stopped, mid-line if needed. No repeat, no preface, no new code fence." }]);
        if (!r.text) break;
        text += r.text.replace(/^\s*```(?:js|javascript)?\s*\n/i, "");
      }
      const made = reader(text);
      if (made) return made;
      onMiss?.(text);
      last = new Error("no game in the reply");
    } catch (e) { last = e; }
  }
  throw last || new Error("ALE could not be reached");
}

export function read(text) {
  const code = /```(?:js|javascript)?\s*\n([\s\S]*?)```/i.exec(String(text || ""))?.[1]?.trim();
  if (!code || !/G\.init\s*\(/.test(code) || !/G\.start\s*\(/.test(code)) return null;
  const line = (k) => new RegExp(`^\\s*\\**${k}\\**\\s*:\\s*(.+)$`, "im").exec(text)?.[1]?.trim().replace(/\*+$/, "") || "";
  return { title: line("TITLE").slice(0, 40) || "Untitled Grudge", promise: (line("PROMISE") || line("PROM[A-Z]*")).slice(0, 240), say: line("SAY").slice(0, 300), code };
}

// The hard gates, read from the bot's report. Returns null when it passes, else the reason ALE gets back.
export function gate(r) {
  if (!r) return "The game never reported back: it likely froze or threw before G.init ran.";
  if (r.error) return `It threw an error${r.line ? ` on line ${r.line}` : ""}: ${r.error}`;
  if (!r.scene) return "No scene started. Call G.start('play') once at the end, after the scenes are defined.";
  if (r.frames < 30) return `Only ${r.frames} frames ran in the test: the loop stalls.`;
  if (!r.ents && !r.drew) return "Nothing was drawn: add entities with G.add or draw in draw()/hud().";
  if (!r.answered) return "The bot pressed keys and clicked, and nothing in the game changed. Every press must move, spawn, sound or flash something.";
  return null;
}

export async function makeGame(idea, { onStep, playtest }) {
  const base = [{ role: "system", content: `${RULES}\n\n${ENGINE}\n\n${example()}` }];
  onStep?.("promise", "ALE is pinning the idea to one promise and writing the game…");
  let made = await write([...base, { role: "user", content: `Make this game: ${idea}` }]);
  let report = null, why = null;
  for (let round = 0; round < 3; round++) {
    onStep?.("playtest", round ? `Playtesting the fix (${round} of 2)…` : `Playtesting “${made.title}”…`, made);
    report = await playtest(made.code);
    why = gate(report);
    if (!why) break;
    if (round === 2) break;
    onStep?.("fix", `Fixing: ${why}`, made);
    const fixed = await write([...base,
      { role: "user", content: `Make this game: ${idea}` },
      { role: "assistant", content: `TITLE: ${made.title}\nPROMISE: ${made.promise}\nSAY: ${made.say}\n\`\`\`js\n${made.code}\n\`\`\`` },
      { role: "user", content: `The playtest bot failed it. ${why}\nReturn the whole fixed game in the same shape. Keep the title and promise.` }]).catch(() => null);
    if (!fixed) break;
    made = { ...fixed, title: made.title, promise: made.promise || fixed.promise };
  }
  return { ...made, report, passed: !why, why };
}

// A 3D world: ALE writes the world spec (data), built from Grudge models by world.js. A spec is a few hundred
// characters, so it fits every writer's length limit; no answer at all still makes a world from the sentence.
export async function makeWorld(idea, { onStep } = {}) {
  onStep?.("promise", "ALE is laying out your world…");
  const seed = 1 + Math.floor(Math.random() * 2147483000);
  // The writers' replies vary from call to call, so each gets a second try before the next writer. A reply in the
  // wrong shape still lends its title, description and anything else usable to the sentence's own world.
  let salvage = null;
  let spec = await write([{ role: "system", content: WORLD_PROMPT }, { role: "user", content: `Make this world: ${idea}\nUse seed ${seed}. Reply with the JSON object only.` }], readSpec,
    { tries: 2, onMiss: (text) => { salvage ||= salvageSpec(text); } }).catch(() => null);
  const byAle = !!spec || !!salvage;
  if (!spec) spec = salvage ? clean({ ...fromIdea(idea, seed), ...salvage, seed }) : fromIdea(idea, seed);
  if (!spec.places.length) spec = { ...spec, places: fromIdea(idea, spec.seed).places };
  return { title: spec.title, promise: spec.promise, say: spec.say, spec, byAle };
}

// Made games stay in this browser: newest first, at most KEEP.
export function madeGames() { try { return JSON.parse(localStorage.getItem(MADE) || "[]"); } catch { return []; } }
export function keepGame(g) {
  const id = "made-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const row = { id, title: g.title, description: g.promise || g.say || "", promise: g.promise, code: g.code, spec: g.spec, kind: g.spec ? "world" : "game", passed: g.passed, at: Date.now(), made: true };
  const all = [row, ...madeGames()].slice(0, KEEP);
  try { localStorage.setItem(MADE, JSON.stringify(all)); } catch { all.length = Math.max(1, all.length - 4); localStorage.setItem(MADE, JSON.stringify(all)); }
  return row;
}
export function forgetGame(id) { localStorage.setItem(MADE, JSON.stringify(madeGames().filter((g) => g.id !== id))); }
