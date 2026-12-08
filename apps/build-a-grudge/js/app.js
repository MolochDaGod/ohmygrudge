import { STARTERS } from "../engine/starters.js";
import { createPlayer } from "./player.js";
import { askAle, pickGame } from "./ale.js";
import { makeGame, makeWorld, madeGames, keepGame, forgetGame } from "./maker.js";
import { createWorld } from "./world.js";
import { roomsUrl } from "./room.js";
import { ingest, session, startLogin, signOut } from "./auth.js";

const PENDING = "bag.pending";
const view = document.querySelector("main");
const nav = document.querySelector("nav");
let player = null;
let making = false;
let showing = 0; // which play() is current: a world that finishes loading after you left is torn down, not shown
const unsaved = new Map(); // games that couldn't be stored (browser storage full) still open this visit

ingest();

// Every view is built from elements: text goes in as text, so nothing a writer or a saved game says can run.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "href") { if (/^(https?:|#|\/)/.test(String(v))) el.setAttribute(k, v); }
    else el.setAttribute(k, v === true ? "" : v);
  }
  const add = (kid) => { if (kid == null || kid === false) return; if (Array.isArray(kid)) kid.forEach(add); else el.append(kid instanceof Node ? kid : String(kid)); };
  kids.forEach(add);
  return el;
}
const show = (...els) => view.replaceChildren(...els);

function gameById(id) {
  return STARTERS.find((g) => g.id === id) || madeGames().find((g) => g.id === id) || unsaved.get(id) || null;
}
// keep a made game; if storage refuses it, it still plays this visit
function keep(made) {
  try { return keepGame(made); }
  catch { const row = { ...made, id: "made-" + Date.now().toString(36), description: made.promise || "", kind: made.spec ? "world" : "game", made: true }; unsaved.set(row.id, row); return row; }
}

function destroyPlayer() {
  showing++;
  if (player) {
    player.destroy();
    player = null;
  }
}

function shell() {
  const signed = session().signedIn, here = location.hash.split("?")[0] || "#/";
  const link = (href, text) => h("a", { href, text, "aria-current": href === here ? "page" : null });
  nav.replaceChildren(
    link("#/", "Make"), link("#/talk", "ALE"), link("#/learn", "How it plays"),
    signed
      ? h("button", { type: "button", text: "Sign out", onclick: () => { signOut(); route(); } })
      : h("button", { type: "button", text: "Sign in", onclick: startLogin }));
}

function rail() {
  const links = (list) => list.flatMap((g, i) => [i ? h("span", { "aria-hidden": "true", text: "·" }) : null, h("a", { href: "#/play/" + encodeURIComponent(g.id), text: g.title })]);
  const mine = madeGames();
  return [
    mine.length ? h("p", { class: "rail mine" }, h("span", { class: "label", text: "Made here" }), links(mine.slice(0, 8))) : null,
    h("p", { class: "rail" }, h("span", { class: "label", text: "Starters" }), links(STARTERS)),
  ];
}

// One bot run of a game in the stage. Resolves with the bot's report, or { error } when the game throws.
function playtest(stage, code) {
  destroyPlayer();
  return new Promise((done) => {
    let over = false;
    const finish = (r) => { if (over) return; over = true; clearTimeout(t); done(r); };
    const t = setTimeout(() => finish(null), 9000);
    createPlayer(stage, code, {
      bot: true,
      onTest: (r) => finish(r),
      onError: (d) => finish({ error: d.message, line: d.line }),
    }).then((p) => { player = p; });
  });
}

async function make(text, mode = sessionStorage.getItem("bag.mode") || "world") {
  if (!session().signedIn) {
    sessionStorage.setItem(PENDING, text);
    sessionStorage.setItem("bag.mode", mode);
    startLogin();
    return;
  }
  if (making) return;
  making = true;
  destroyPlayer();
  document.body.classList.add("playing");
  location.hash = "#/make";
  const veil = h("p", { class: "veil", text: mode === "world" ? "ALE is laying out your world." : "ALE is writing your game." });
  const stage = h("div", { class: "stage testing", id: "stage" }, veil);
  const title = h("strong", { text: mode === "world" ? "New world" : "New game" }), stepText = h("span", { text });
  show(stage, h("footer", { class: "dock" }, h("div", null, h("a", { class: "leave", href: "#/", text: "Leave" }), title, stepText)));
  const step = (_k, msg, made) => {
    stepText.textContent = msg;
    veil.textContent = msg;
    if (made?.title) title.textContent = made.title;
  };
  if (mode === "world") {
    // a 3D world: ALE lays it out as a spec, world.js builds it from Grudge models
    const made = await makeWorld(text, { onStep: step });
    const row = keep(made);
    sessionStorage.setItem("bag.speech", made.say || made.promise || "Here's your world. Tell me what to change.");
    making = false;
    location.hash = "#/play/" + row.id;
    return;
  }
  try {
    const game = await makeGame(text, { onStep: step, playtest: (code) => playtest(stage, code) });
    const row = keep(game);
    sessionStorage.setItem("bag.speech", game.passed
      ? (game.say || game.promise || "Here it is. Tell me what to change.")
      : `It runs, but one check still fails: ${game.why} Try it, then tell me what to change.`);
    making = false;
    location.hash = "#/play/" + row.id;
  } catch {
    // ALE couldn't write a playable game this time: open the closest starter, as the room always did, and say so
    making = false;
    destroyPlayer();
    sessionStorage.setItem("bag.speech", "I couldn't finish a new game for that just now, so here's the closest one you can play. Ask again in a moment and I'll write it.");
    location.hash = "#/play/" + pickGame(text);
  }
}

function home() {
  destroyPlayer();
  document.body.classList.remove("playing");
  const signed = session().signedIn;
  const radio = (value, label, checked) => h("label", null, h("input", { type: "radio", name: "mode", value, checked }), " " + label);
  const form = h("form", { class: "ask", id: "make", onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(e.target), mode = f.get("mode") === "game" ? "game" : "world";
      sessionStorage.setItem("bag.mode", mode);
      void make(String(f.get("idea") || ""), mode);
    } },
    h("label", { class: "sr", for: "idea", text: "The world or game" }),
    h("input", { id: "idea", name: "idea", maxlength: "240", placeholder: "An orc camp on a snowy ridge, collect the crystals", required: true, autocomplete: "off" }),
    h("button", { type: "submit", text: "Make it" }),
    h("fieldset", { class: "mode" }, h("legend", { class: "sr", text: "What to make" }), radio("world", "3D world", true), radio("game", "2D arcade", false)));
  show(h("section", { class: "hero" },
    h("p", { class: "kicker", text: "Grudge Studio" }),
    h("h1", { text: "Say the world. It starts here." }),
    form,
    rail(),
    h("p", { class: "quiet", text: signed
      ? "ALE lays out a 3D world from your sentence and builds it from Grudge Studio's own characters and buildings. Pick 2D arcade for a quick canvas game."
      : "Sign in with Grudge ID. That is the only step before ALE builds." })));
}

async function play(id) {
  const game = gameById(id);
  document.body.classList.remove("playing");
  if (!game) {
    destroyPlayer();
    show(h("section", { class: "hero" }, h("h1", { text: "That game is not here." }), h("p", null, h("a", { class: "go", href: "#/", text: "Back" }))));
    return;
  }
  const speech = sessionStorage.getItem("bag.speech") || "";
  sessionStorage.removeItem("bag.speech");
  destroyPlayer();
  document.body.classList.add("playing");
  const stage = h("div", { class: "stage", id: "stage" });
  show(stage, h("footer", { class: "dock" },
    h("div", null, h("a", { class: "leave", href: "#/", text: "Leave" }), h("strong", { text: game.title }), h("span", { text: speech || game.description || "" })),
    game.made ? h("button", { type: "button", class: "leave", text: "Remove", onclick: () => { forgetGame(game.id); location.hash = "#/"; } }) : null,
    game.kind === "world" ? null : h("a", { class: "walk", href: "https://builder.grudge-studio.com/", text: "Walk this in 3D" })));
  if (game.kind === "world" && game.spec) {
    const mine = showing, abort = new AbortController();
    try {
      const url = roomsUrl(), token = session().token; // every world is a live room when there is a room server and a sign-in
      const w = await createWorld(stage, game.spec, { onRestart: () => play(id), signal: abort.signal, room: url && token ? { url, token } : null });
      if (mine !== showing) { w?.destroy(); return; } // you left while it loaded
      player = w;
    } catch (e) {
      if (mine === showing) stage.textContent = /WebGL|context/i.test(String(e?.message)) || !e?.message ? "This device couldn't open a 3D world (WebGL is off or unsupported)." : e.message;
    }
    return;
  }
  player = await createPlayer(stage, game.code, { id: game.id });
  player.focus();
}

function talk() {
  destroyPlayer();
  document.body.classList.remove("playing");
  const signed = session().signedIn, box = h("div", { id: "reply" });
  const form = h("form", { id: "talk", onsubmit: async (e) => {
      e.preventDefault();
      const line = String(new FormData(e.target).get("line") || "");
      if (!session().signedIn) {
        sessionStorage.setItem(PENDING, line);
        startLogin();
        return;
      }
      box.replaceChildren(h("p", { class: "speech", text: "Working on it." }));
      const speech = await askAle(line);
      box.replaceChildren(
        h("p", { class: "speech", text: speech }),
        h("p", { class: "rail" },
          h("button", { class: "go", type: "button", text: "Make this world", onclick: () => void make(line, "world") }),
          h("button", { class: "go", type: "button", text: "Make a 2D game", onclick: () => void make(line, "game") })));
    } },
    h("label", { class: "sr", for: "line", text: "Message" }),
    h("textarea", { id: "line", name: "line", maxlength: "500", placeholder: "An elf village by a lake, find the beacon", required: true }),
    h("div", { class: "rail" }, h("button", { class: "go", type: "submit", text: "Send" })));
  show(h("section", { class: "hero" },
    h("p", { class: "kicker", text: "ALE" }),
    h("h1", { text: "Tell me the world." }),
    h("p", { class: "quiet", text: signed ? "I answer in everyday English. The world opens in this room." : "Sign in with Grudge ID. That is the only step." }),
    form, box));
}

function learn() {
  destroyPlayer();
  document.body.classList.remove("playing");
  show(h("section", { class: "hero" },
    h("p", { class: "kicker", text: "How it plays" }),
    h("h1", { text: "Play starts in the first moment." }),
    h("p", { text: "Say a world and ALE lays it out: the land, the weather, a settlement of Grudge buildings, your hero and the folk around them, what those folk say and do, and a quest. You walk it in 3D straight away." }),
    h("p", { text: "Everything is solid: walls stop you, crates shove, slopes and steps take a climb. Strike raiders down for gold; anyone you hit fights back." }),
    h("p", { class: "quiet", text: "WASD or arrows move, Shift runs, Space jumps, F or a click strikes, drag to look. On a phone, the left thumb moves, the right thumb looks, and the Strike button swings. Heroes and bags stay on your Grudge account." }),
    h("p", { class: "rail" }, h("a", { href: "https://builder.grudge-studio.com/", text: "Open the full 3D builder" }))));
}

function route() {
  shell();
  const hash = location.hash || "#/";
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const page = parts[0] || "";
  if (page === "make") { if (!making) location.hash = "#/"; return; }
  if (page === "play") void play(decodeURIComponent(parts[1] || ""));
  else if (page === "talk") talk();
  else if (page === "learn") learn();
  else home();
  const pending = sessionStorage.getItem(PENDING);
  if (pending && session().signedIn && page !== "play") {
    sessionStorage.removeItem(PENDING);
    void make(pending);
  }
}

window.addEventListener("hashchange", route);
route();
