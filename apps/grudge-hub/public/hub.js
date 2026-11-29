// The Grudge Hub front door, laid out like Spawn's: a top bar (Play, Make, search, account), a live strip
// (who's online and where they just went), rows of game cards, a lobby page per game, and the account page.
// Every element is built with h(): text goes in as text, never as HTML, so nothing from the server can run.
(function () {
  "use strict";
  var hub = GrudgeHub.client({ hub: location.origin, app: "grudge-hub" });
  var MAKE = "https://build.grudge-studio.com";
  var root = document.getElementById("app"), bar = document.getElementById("bar");
  var cache = { games: null, rules: null, drops: null, live: null, me: null };

  // ---- a tiny element builder ----
  function h(tag, props) {
    var el = document.createElement(tag);
    for (var k in props || {}) {
      var v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "width") el.style.width = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "href" || k === "src") { if (/^(https?:|#|\/)/.test(String(v))) el.setAttribute(k, v); }
      else el.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { add(el, k); }); return; }
    el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  function show(el) { root.replaceChildren(el); }
  var n = function (v) { return Number(v || 0).toLocaleString(); };
  var initial = function (s) { return String(s || "?").slice(0, 1).toUpperCase(); };
  var ago = function (t) { var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago"; };
  var gameById = function (id) { return (cache.games || []).find(function (g) { return g.id === id; }) || null; };
  var playing = function (id) { return (cache.live && cache.live.playing[id]) || 0; };
  var signIn = function () { hub.signIn(); };

  // ---- top bar ----
  function topBar(page) {
    var me = cache.me;
    var search = h("input", { class: "search", type: "search", placeholder: "Search Grudge games   Ctrl K", "aria-label": "Search games",
      oninput: function (e) { sessionStorage.setItem("hub.q", e.target.value); if (location.hash.indexOf("#/search") !== 0) location.hash = "#/search"; else renderSearch(e.target.value); } });
    var acct = me
      ? h("details", { class: "acct" },
          h("summary", null, h("span", { class: "av", text: initial(me.name) }), h("span", { class: "who", text: me.name || "Player" }), h("span", { class: "chip gold", text: "🪙 " + n(me.gold) })),
          h("div", { class: "menu" },
            h("a", { href: "#/account", text: "Your account" }),
            h("a", { href: "#/rules", text: "Fair play rules" }),
            h("a", { href: MAKE, text: "Make a game" }),
            h("button", { type: "button", text: "Sign out", onclick: function () { hub.signOut(); cache.me = null; route(); } })))
      : h("button", { class: "solid", type: "button", text: "Sign in", onclick: signIn });
    bar.replaceChildren(
      h("a", { class: "brand", href: "#/" }, h("span", { class: "mark", text: "♠" }), h("b", { text: "GRUDGE" })),
      h("nav", { class: "tabs" }, h("a", { href: "#/", class: page === "play" ? "on" : "", text: "Play" }), h("a", { href: MAKE, text: "Make" })),
      search,
      h("div", { class: "right" }, h("a", { class: "ghost", href: MAKE, text: "make a game" }), acct));
    if (page === "search") { search.value = sessionStorage.getItem("hub.q") || ""; search.focus(); }
    document.onkeydown = function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.focus(); } };
  }

  // ---- pieces ----
  function card(g, big) {
    var p = playing(g.id);
    return h("a", { class: "card" + (big ? " big" : ""), href: "#/game/" + encodeURIComponent(g.id) },
      h("div", { class: "cover" },
        g.cover ? h("img", { src: g.cover, alt: "", loading: "lazy" }) : h("span", { class: "glyph", text: g.icon }),
        p ? h("span", { class: "tag live", text: "● " + p + " playing" }) : g.live ? null : h("span", { class: "tag soon", text: "soon" })),
      h("div", { class: "meta" }, h("b", { text: g.name }), h("small", { text: g.by }), big && g.blurb ? h("p", { text: g.blurb }) : null));
  }
  function row(title, games) {
    if (!games.length) return null;
    return h("section", { class: "row" }, h("header", null, h("h2", { text: title })), h("div", { class: "strip" }, games.map(function (g) { return card(g); })));
  }
  function dedupe(feed) { var seen = {}; return (feed || []).filter(function (f) { if (seen[f.name]) return false; seen[f.name] = 1; return true; }); }
  function liveStrip() {
    var L = cache.live || { online: 0, feed: [] }, tab = sessionStorage.getItem("hub.feed") || "activity", me = cache.me;
    var pick = function (t) { return function () { sessionStorage.setItem("hub.feed", t); renderHome(); }; };
    var items = tab === "you"
      ? (me ? Object.keys(me.stamps || {}).sort(function (a, b) { return me.stamps[b] - me.stamps[a]; }).map(function (id) { return { name: "You", game: id, at: me.stamps[id], kind: "you" }; }) : [])
      : tab === "people" ? dedupe(L.feed) : (L.feed || []);
    var empty = tab === "you" ? (me ? "You haven't opened a Grudge game yet." : "Sign in to see your games.") : "Quiet right now. Open a game and you're first.";
    return h("section", { class: "live" },
      h("div", { class: "livehead" },
        h("span", { class: "dot" }), h("b", { text: n(L.online) + " online" }),
        h("div", { class: "pills" }, ["people", "activity", "you"].map(function (t) { return h("button", { type: "button", class: t === tab ? "on" : "", text: t[0].toUpperCase() + t.slice(1), onclick: pick(t) }); }))),
      h("div", { class: "feed" }, items.length ? items.slice(0, 8).map(function (f) {
        var g = gameById(f.game);
        return h("div", { class: "fi" },
          h("span", { class: "av", text: initial(f.name) }),
          h("span", { class: "fx" }, h("b", { text: f.name }), f.kind === "first" ? " joined " : f.kind === "you" ? " last played " : " is in ",
            h("a", { href: "#/game/" + encodeURIComponent(f.game), text: g ? g.name : f.game }), h("small", { text: " · " + ago(f.at) })),
          g && g.live && g.url ? h("a", { class: "mini", href: g.url, text: f.kind === "you" ? "Play" : "Join" }) : null);
      }) : h("p", { class: "dim", text: empty })));
  }

  // ---- pages ----
  function renderHome() {
    var gs = cache.games || [], filter = sessionStorage.getItem("hub.filter") || "for you";
    var live = gs.filter(function (g) { return g.live; });
    var now = live.filter(function (g) { return playing(g.id); }).sort(function (a, b) { return playing(b.id) - playing(a.id); });
    var top = live.slice().sort(function (a, b) { return (b.paid + playing(b.id) * 1000) - (a.paid + playing(a.id) * 1000); });
    var list = filter === "top" ? top : filter === "new" ? live.slice().reverse() : filter === "carries purse" ? live.filter(function (g) { return g.carries; }) : live;
    var make = h("a", { class: "card big make", href: MAKE },
      h("div", { class: "cover" }, h("span", { class: "glyph", text: "🛠" })),
      h("div", { class: "meta" }, h("b", { text: "Make anything" }), h("small", { text: "Build a Grudge · with ALE" }), h("p", { text: "Say the game in one sentence. ALE writes it, a bot playtests it, and it opens in the room." })));
    show(h("div", { class: "page" },
      liveStrip(),
      h("div", { class: "filters" }, ["for you", "top", "new", "carries purse"].map(function (f) {
        return h("button", { type: "button", class: f === filter ? "on" : "", text: f, onclick: function () { sessionStorage.setItem("hub.filter", f); renderHome(); } });
      })),
      h("section", { class: "row" }, h("header", null, h("h2", { text: "start here" })), h("div", { class: "strip wide" }, make, list.slice(0, 2).map(function (g) { return card(g, true); }))),
      row("playing now", now),
      row(filter === "for you" ? "every Grudge game" : filter, list),
      row("coming soon", gs.filter(function (g) { return !g.live; }))));
  }
  function renderSearch(q) {
    sessionStorage.setItem("hub.q", q || "");
    q = String(q || "").toLowerCase().trim();
    var hits = (cache.games || []).filter(function (g) { return !q || (g.name + " " + g.by + " " + g.blurb).toLowerCase().indexOf(q) >= 0; });
    show(h("div", { class: "page" }, h("section", { class: "row" },
      h("header", null, h("h2", { text: q ? "results for “" + q + "”" : "all games" })),
      hits.length ? h("div", { class: "grid" }, hits.map(function (g) { return card(g); })) : h("p", { class: "dim", text: "No Grudge game matches that." }))));
  }
  function renderGame(id) {
    show(h("p", { class: "dim pad", text: "Opening the lobby…" }));
    hub.call("GET", "/v1/games/" + encodeURIComponent(id) + "/lobby").then(function (L) {
      var g = gameById(id) || L.game, me = cache.me, mine = me && me.stamps && me.stamps[id];
      var drops = (cache.drops || []).filter(function (d) { return d.game === id; });
      var play = g.live && g.url ? h("a", { class: "play", href: g.url, text: "▶  Play" }) : h("span", { class: "play off", text: "Coming soon" });
      show(h("div", { class: "page lobby" },
        h("section", { class: "hero" },
          h("div", { class: "cover" }, g.cover ? h("img", { src: g.cover, alt: "" }) : h("span", { class: "glyph", text: g.icon })),
          h("div", { class: "info" },
            h("h1", { text: g.name }), h("p", { class: "by", text: "by " + g.by }),
            g.blurb ? h("p", { text: g.blurb }) : null,
            h("div", { class: "chips" },
              L.here.length ? h("span", { class: "chip live", text: "● " + L.here.length + " playing now" }) : h("span", { class: "chip", text: "nobody in right now" }),
              h("span", { class: "chip", text: g.carries ? "carries your purse" : "keeps its own sheet" }),
              h("span", { class: "chip", text: "🃏 " + n(L.packsLeft) + " packs left" })),
            play)),
        h("div", { class: "cols" },
          h("section", { class: "panel" }, h("h3", { text: "In the lobby" }),
            L.here.length ? h("ul", { class: "people" }, L.here.map(function (p) { return h("li", null, h("span", { class: "av", text: initial(p.name) }), h("b", { text: p.name }), h("small", { text: ago(p.at) })); }))
              : h("p", { class: "dim", text: "Be the first one in." })),
          h("section", { class: "panel" }, h("h3", { text: "Top earners here" }),
            L.top.length ? h("ol", { class: "board" }, L.top.map(function (r, i) { return h("li", null, h("span", { class: "rk", text: i + 1 }), h("b", { text: r.name }), h("span", { class: "gold", text: "🪙 " + n(r.earned) })); }))
              : h("p", { class: "dim", text: "No gold paid here yet." })),
          h("section", { class: "panel" }, h("h3", { text: "You here" }),
            me ? h("dl", null, h("dt", { text: "Last played" }), h("dd", { text: mine ? ago(mine) : "never" }), h("dt", { text: "Your purse" }), h("dd", { text: "🪙 " + n(me.gold) + " · level " + n(me.level) }))
              : h("button", { type: "button", class: "solid", text: "Sign in with Grudge ID", onclick: signIn }))),
        h("section", { class: "panel" }, h("h3", { text: "This game's purse" }),
          h("p", null, "Treasury ", h("b", { class: "gold", text: "🪙 " + n(L.treasury) }), "  ·  paid to players ", h("b", { class: "gold", text: "🪙 " + n(L.paid) })),
          drops.length ? h("ul", { class: "drops" }, drops.map(function (d) { return h("li", null, h("span", { text: "Studio reward · " + d.why }), h("span", { text: "🪙 " + n(d.amount) }), h("span", { class: d.on ? "up" : "dim", text: d.on ? "ON" : "dormant" })); })) : null,
          h("p", { class: "dim", text: "Gold is earned here by play, at one rate for everyone, out of this treasury. It is never sold." }))));
    }).catch(function (e) { show(h("div", { class: "page" }, h("p", { class: "down", text: e.message }), h("a", { href: "#/", text: "Back to Play" }))); });
  }
  function renderAccount() {
    if (!hub.signedIn()) {
      show(h("div", { class: "page" }, h("section", { class: "panel intro" }, h("h2", { text: "One purse, every game." }),
        h("p", { text: "Your Grudge character and gold live on Grudge Studio's own server. Open any Grudge game, by its door or by a plain link, and it reads the same you." }),
        h("button", { type: "button", class: "solid", text: "Sign in with Grudge ID", onclick: signIn }))));
      return;
    }
    show(h("p", { class: "dim pad", text: "Loading your account…" }));
    Promise.all([hub.me(), hub.ledger()]).then(function (r) {
      var a = r[0], ledger = r[1], pct = Math.min(100, Math.round((a.xp / a.xpToNext) * 100));
      cache.me = a; topBar("account");
      show(h("div", { class: "page" },
        h("section", { class: "panel acctcard" },
          h("div", { class: "lvl", text: n(a.level) }),
          h("div", { class: "grow" }, h("h1", { text: a.name || "Grudge player" }), h("div", { class: "xp" }, h("s", { width: pct + "%" })), h("small", { class: "dim", text: n(a.xp) + " / " + n(a.xpToNext) + " xp · level " + n(a.level) })),
          h("div", { class: "purse" }, h("span", { text: "🪙" }), h("b", { text: n(a.gold) }), h("small", { text: "gold" }))),
        h("div", { class: "cols two" },
          h("section", { class: "panel" }, h("h3", { text: "Character" }), Object.keys(a.attrs).map(function (k) {
            return h("div", { class: "attr" }, h("b", { text: k }), h("i", null, h("s", { width: Math.round((Number(a.attrs[k]) / 60) * 100) + "%" })), h("span", { text: n(a.attrs[k]) }));
          })),
          h("section", { class: "panel" }, h("h3", { text: "ID" }), h("dl", null,
            h("dt", { text: "Grudge ID" }), h("dd", { class: "mono", text: a.uid }),
            h("dt", { text: "Studio rewards" }), h("dd", { text: n(a.dropsTotal) + " / " + n(a.dropsCap) }),
            h("dt", { text: "Games played" }), h("dd", null, Object.keys(a.stamps || {}).length ? Object.keys(a.stamps).map(function (id) { var g = gameById(id); return h("a", { class: "chip", href: "#/game/" + encodeURIComponent(id), text: g ? g.icon + " " + g.name : id }); }) : h("span", { class: "dim", text: "none yet" })),
            Object.keys(a.packs || {}).length ? [h("dt", { text: "Prizes" }), h("dd", null, Object.values(a.packs).map(function (p) { return h("span", { class: "chip cyan", text: "🃏 Pack #" + n(p.n) + " of " + n(p.of) + " · " + p.why }); }))] : null))),
        h("section", { class: "panel" }, h("h3", { text: "Ledger" }),
          ledger.length ? h("ul", { class: "ledger" }, ledger.map(function (l) { var g = gameById(l.game); return h("li", null, h("span", { class: l.delta > 0 ? "up" : "down", text: (l.delta > 0 ? "+" : "") + n(l.delta) }), h("span", { text: l.why }), h("span", { class: "dim", text: (g ? g.name : l.game || "hub") + " · " + ago(l.at) })); }))
            : h("p", { class: "dim", text: "No gold moved yet." }))));
    }).catch(function (e) { show(h("div", { class: "page" }, h("p", { class: "down", text: e.message }))); });
  }
  function renderRules() {
    var r = cache.rules || { rules: [] };
    show(h("div", { class: "page" }, h("section", { class: "panel" }, h("h2", { text: "Merit · fair play" }),
      r.rules.map(function (x, i) { return h("div", { class: "rule" }, h("span", { text: i + 1 }), h("div", null, h("b", { text: x[0] }), h("p", { text: x[1] }))); }),
      h("h3", { text: "Studio rewards" }),
      h("ul", { class: "drops" }, (cache.drops || []).map(function (d) { var g = gameById(d.game); return h("li", null, h("span", { text: d.why + (g ? " · " + g.name : "") }), h("span", { text: "🪙 " + n(d.amount) }), h("span", { class: d.on ? "up" : "dim", text: d.on ? "ON" : "dormant" })); })))));
  }

  // ---- routing ----
  function route() {
    var parts = (location.hash || "#/").replace(/^#\/?/, "").split("/"), page = parts[0] || "play";
    topBar(page);
    window.scrollTo(0, 0);
    if (page === "game") renderGame(decodeURIComponent(parts[1] || ""));
    else if (page === "account") renderAccount();
    else if (page === "rules") renderRules();
    else if (page === "search") renderSearch(sessionStorage.getItem("hub.q") || "");
    else renderHome();
  }
  function load() {
    return Promise.all([hub.games(), hub.rules(), hub.drops(), hub.call("GET", "/v1/live"), hub.signedIn() ? hub.me().catch(function () { return null; }) : null])
      .then(function (r) { cache.games = r[0]; cache.rules = r[1]; cache.drops = r[2]; cache.live = r[3]; cache.me = r[4]; });
  }
  window.addEventListener("hashchange", route);
  load().then(route, function (e) { topBar("play"); show(h("div", { class: "page" }, h("p", { class: "down", text: e.message }), h("button", { type: "button", text: "Try again", onclick: function () { load().then(route); } }))); });
  setInterval(function () {
    if (document.hidden) return;
    hub.call("GET", "/v1/live").then(function (L) { cache.live = L; if ((location.hash || "#/") === "#/") renderHome(); }).catch(function () {});
  }, 30000);
})();
