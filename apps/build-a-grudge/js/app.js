import { STARTERS } from "../engine/starters.js";
import { createPlayer } from "./player.js";
import { askAle, pickGame } from "./ale.js";
import { makeGame, makeWorld, madeGames, keepGame, forgetGame } from "./maker.js";
import { createWorld } from "./world.js";
import { ingest, session, startLogin, signOut } from "./auth.js";

const PENDING = "bag.pending";
const view = document.querySelector("main");
const nav = document.querySelector("nav");
let player = null;
let making = false;

ingest();

function gameById(id) {
  return STARTERS.find((g) => g.id === id) || madeGames().find((g) => g.id === id) || null;
}

function destroyPlayer() {
  if (player) {
    player.destroy();
    player = null;
  }
}

function shell() {
  const s = session();
  nav.innerHTML = `
    <a href="#/">Make</a>
    <a href="#/talk">ALE</a>
    <a href="#/learn">How it plays</a>
    ${s.signedIn
      ? `<button type="button" id="out">Sign out</button>`
      : `<button type="button" id="in">Sign in</button>`}
  `;
  document.getElementById("in")?.addEventListener("click", startLogin);
  document.getElementById("out")?.addEventListener("click", () => { signOut(); route(); });
  const here = location.hash.split("?")[0] || "#/";
  for (const a of nav.querySelectorAll("a")) {
    if (a.getAttribute("href") === here) a.setAttribute("aria-current", "page");
  }
}

function rail() {
  const links = (list) => list.map((g) => `<a href="#/play/${escapeHtml(g.id)}">${escapeHtml(g.title)}</a>`).join("<span aria-hidden='true'>·</span>");
  const mine = madeGames();
  return (mine.length ? `<p class="rail mine"><span class="label">Made here</span>${links(mine.slice(0, 8))}</p>` : "")
    + `<p class="rail"><span class="label">Starters</span>${links(STARTERS)}</p>`;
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
  view.innerHTML = `
    <div class="stage testing" id="stage"><p class="veil" id="veil">ALE is writing your game.</p></div>
    <footer class="dock">
      <div><a class="leave" href="#/">Leave</a><strong id="mk-title">New game</strong><span id="mk-step">${escapeHtml(text)}</span></div>
    </footer>`;
  const stage = document.getElementById("stage");
  const step = (_k, msg, made) => {
    const el = document.getElementById("mk-step"), v = document.getElementById("veil"), t = document.getElementById("mk-title");
    if (el) el.textContent = msg;
    if (v) v.textContent = msg;
    if (t && made?.title) t.textContent = made.title;
  };
  if (mode === "world") {
    // a 3D world: ALE lays it out as a spec, world.js builds it from Grudge models
    const v = document.getElementById("veil"); if (v) v.textContent = "ALE is laying out your world.";
    const made = await makeWorld(text, { onStep: step });
    const row = keepGame(made);
    sessionStorage.setItem("bag.speech", made.say || made.promise || "Here's your world. Tell me what to change.");
    making = false;
    location.hash = "#/play/" + row.id;
    return;
  }
  try {
    const game = await makeGame(text, { onStep: step, playtest: (code) => playtest(stage, code) });
    const row = keepGame(game);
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
  view.innerHTML = `
    <section class="hero">
      <p class="kicker">Grudge Studio</p>
      <h1>Say the world. It starts here.</h1>
      <form class="ask" id="make">
        <label class="sr" for="idea">The world or game</label>
        <input id="idea" name="idea" maxlength="240" placeholder="An orc camp on a snowy ridge, collect the crystals" required autocomplete="off">
        <button type="submit">Make it</button>
        <fieldset class="mode"><legend class="sr">What to make</legend>
          <label><input type="radio" name="mode" value="world" checked> 3D world</label>
          <label><input type="radio" name="mode" value="game"> 2D arcade</label>
        </fieldset>
      </form>
      ${rail()}
      <p class="quiet">${signed
        ? "ALE lays out a 3D world from your sentence and builds it from Grudge Studio's own characters and buildings. Pick 2D arcade for a quick canvas game."
        : "Sign in with Grudge ID. That is the only step before ALE builds."}</p>
    </section>`;
  view.querySelector("#make").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target), mode = f.get("mode") === "game" ? "game" : "world";
    sessionStorage.setItem("bag.mode", mode);
    void make(String(f.get("idea") || ""), mode);
  });
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function play(id) {
  const game = gameById(id);
  document.body.classList.remove("playing");
  if (!game) {
    destroyPlayer();
    view.innerHTML = `<section class="hero"><h1>That game is not here.</h1><p><a class="go" href="#/">Back</a></p></section>`;
    return;
  }
  const speech = sessionStorage.getItem("bag.speech") || "";
  sessionStorage.removeItem("bag.speech");
  destroyPlayer();
  document.body.classList.add("playing");
  view.innerHTML = `
    <div class="stage" id="stage"></div>
    <footer class="dock">
      <div>
        <a class="leave" href="#/">Leave</a>
        <strong>${escapeHtml(game.title)}</strong>
        <span>${speech ? escapeHtml(speech) : escapeHtml(game.description || "")}</span>
      </div>
      ${game.made ? `<button type="button" class="leave" id="forget">Remove</button>` : ""}
      ${game.kind === "world" ? "" : `<a class="walk" href="https://builder.grudge-studio.com/">Walk this in 3D</a>`}
    </footer>`;
  document.getElementById("forget")?.addEventListener("click", () => { forgetGame(game.id); location.hash = "#/"; });
  const stage = document.getElementById("stage");
  if (game.kind === "world" && game.spec) {
    try {
      player = await createWorld(stage, game.spec, { onRestart: () => play(id) });
    } catch (e) {
      stage.textContent = "This device couldn't open a 3D world (WebGL is off or unsupported).";
    }
    return;
  }
  player = await createPlayer(stage, game.code, { id: game.id });
  player.focus();
}

function talk() {
  destroyPlayer();
  document.body.classList.remove("playing");
  const signed = session().signedIn;
  view.innerHTML = `
    <section class="hero">
      <p class="kicker">ALE</p>
      <h1>Tell me the game.</h1>
      <p class="quiet">${signed
        ? "I answer in everyday English. The game opens in this room."
        : "Sign in with Grudge ID. That is the only step."}</p>
      <form id="talk">
        <label class="sr" for="line">Message</label>
        <textarea id="line" name="line" maxlength="500" placeholder="Make a small dodge game" required></textarea>
        <div class="rail"><button class="go" type="submit">Send</button></div>
      </form>
      <div id="reply"></div>
    </section>`;
  view.querySelector("#talk").addEventListener("submit", async (e) => {
    e.preventDefault();
    const line = String(new FormData(e.target).get("line") || "");
    if (!session().signedIn) {
      sessionStorage.setItem(PENDING, line);
      startLogin();
      return;
    }
    const box = document.getElementById("reply");
    box.innerHTML = `<p class="speech">Working on it.</p>`;
    const speech = await askAle(line);
    box.innerHTML = `<p class="speech">${escapeHtml(speech)}</p><p class="rail"><button class="go" type="button" id="build">Make this world</button><button class="go" type="button" id="build2d">Make a 2D game</button></p>`;
    document.getElementById("build").addEventListener("click", () => void make(line, "world"));
    document.getElementById("build2d").addEventListener("click", () => void make(line, "game"));
  });
}

function learn() {
  destroyPlayer();
  document.body.classList.remove("playing");
  view.innerHTML = `
    <section class="hero">
      <p class="kicker">How it plays</p>
      <h1>Play starts in the first moment.</h1>
      <p>ALE is the companion. You are the player. Heroes and bags stay on your Grudge account.</p>
      <p class="quiet">When the game in this room is the one you meant, open the builder and walk it.</p>
      <p class="rail"><a href="https://builder.grudge-studio.com/">Open the builder</a></p>
    </section>`;
}

function route() {
  shell();
  const hash = location.hash || "#/";
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const page = parts[0] || "";
  if (page === "make") { if (!making) location.hash = "#/"; return; }
  if (page === "play") void play(parts[1]);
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
