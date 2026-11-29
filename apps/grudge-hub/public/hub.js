// The hub page: your Grudge card (character, gold, ledger, rewards), every Grudge game with its treasury, and the rules.
(function () {
  "use strict";
  var app = document.getElementById("app"), who = document.getElementById("who");
  var esc = function (t) { return String(t == null ? "" : t).replace(/[<>&"']/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var n = function (v) { return Number(v || 0).toLocaleString(); };
  var ago = function (t) { var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago"; };
  var hub = GrudgeHub.client({ hub: location.origin, app: "grudge-hub" });

  function bars(root) { root.querySelectorAll("[data-w]").forEach(function (el) { el.style.width = el.getAttribute("data-w") + "%"; }); }

  function header(acct) {
    who.innerHTML = acct
      ? '<span class="dim">' + esc(acct.name || acct.uid) + '</span> <button id="out" class="ghost">Sign out</button>'
      : '<button id="in">Sign in with Grudge ID</button>';
    var i = document.getElementById("in"), o = document.getElementById("out");
    if (i) i.onclick = function () { hub.signIn(); };
    if (o) o.onclick = function () { hub.signOut(); render(); };
  }

  function card(a, ledger, games) {
    var byId = {}; games.forEach(function (g) { byId[g.id] = g; });
    var pct = Math.min(100, Math.round((a.xp / a.xpToNext) * 100));
    var attrs = Object.keys(a.attrs).map(function (k) {
      return '<div class="attr"><b>' + esc(k) + '</b><i><s data-w="' + Math.round((Number(a.attrs[k]) / 60) * 100) + '"></s></i><span>' + n(a.attrs[k]) + "</span></div>";
    }).join("");
    var stamps = Object.keys(a.stamps || {}).map(function (id) { var g = byId[id]; return '<span class="chip">' + (g ? esc(g.icon + " " + g.name) : esc(id)) + "</span>"; }).join("") || '<span class="dim">no games yet</span>';
    var rows = ledger.map(function (r) {
      return '<li><span class="' + (r.delta > 0 ? "up" : "down") + '">' + (r.delta > 0 ? "+" : "") + n(r.delta) + "</span><span>" + esc(r.why) + '</span><span class="dim">' + esc(byId[r.game] ? byId[r.game].name : r.game || "hub") + " · " + ago(r.at) + "</span></li>";
    }).join("") || '<li class="dim">no gold moved yet</li>';
    var packs = Object.values(a.packs || {}).map(function (p) { return '<span class="chip cyan">🃏 Pack #' + n(p.n) + " of " + n(p.of) + " · " + esc(p.why) + "</span>"; }).join("");
    return '<section class="card hero">' +
      '<div class="lvl">' + n(a.level) + '</div><div class="grow"><h2>' + esc(a.name || "Grudge player") + '</h2><div class="xp"><s data-w="' + pct + '"></s></div><small class="dim">' + n(a.xp) + " / " + n(a.xpToNext) + " xp · level " + n(a.level) + "</small></div>" +
      '<div class="gold"><span>🪙</span><b>' + n(a.gold) + "</b><small>gold</small></div></section>" +
      '<div class="grid2"><section class="card"><h3>Character</h3>' + attrs + '</section>' +
      '<section class="card"><h3>ID</h3><dl><dt>Grudge ID</dt><dd class="mono">' + esc(a.uid) + "</dd><dt>Studio rewards</dt><dd>" + n(a.dropsTotal) + " / " + n(a.dropsCap) + "</dd><dt>Games played</dt><dd>" + stamps + "</dd>" + (packs ? "<dt>Prizes</dt><dd>" + packs + "</dd>" : "") + "</dl></section></div>" +
      '<section class="card"><h3>Ledger</h3><ul class="ledger">' + rows + "</ul></section>";
  }

  function gameList(games) {
    return '<section class="card"><h3>Grudge Studio games</h3><div class="games">' + games.map(function (g) {
      var go = g.live && g.url ? '<a class="go" href="' + esc(g.url) + '" target="_blank" rel="noopener">PLAY</a>' : '<span class="soon">SOON</span>';
      return '<div class="game"><span class="ic">' + esc(g.icon) + '</span><div class="grow"><b>' + esc(g.name) + '</b><small class="dim">' + (g.carries ? "carries your purse" : "keeps its own sheet") + " · treasury " + n(g.treasury) + " · paid " + n(g.paid) + "</small></div>" + go + "</div>";
    }).join("") + "</div></section>";
  }

  function rules(r, drops) {
    return '<section class="card"><h3>Merit · fair play</h3>' + r.rules.map(function (x, i) { return '<div class="rule"><span>' + (i + 1) + "</span><div><b>" + esc(x[0]) + "</b><p>" + esc(x[1]) + "</p></div></div>"; }).join("") +
      '<h4>Studio drops</h4><ul class="drops">' + drops.map(function (d) { return "<li><span>" + esc(d.why) + "</span><span>" + n(d.amount) + '</span><span class="' + (d.on ? "up" : "dim") + '">' + (d.on ? "ON" : "dormant") + "</span></li>"; }).join("") + "</ul></section>";
  }

  function render() {
    app.innerHTML = '<p class="dim">Loading…</p>';
    Promise.all([hub.games(), hub.rules(), hub.drops()]).then(function (pub) {
      var games = pub[0], r = pub[1], drops = pub[2];
      if (!hub.signedIn()) {
        header(null);
        app.innerHTML = '<section class="card intro"><h2>One purse, every game.</h2><p>Your Grudge character and gold live here, on Grudge Studio\'s own server. Open any Grudge game, by its door or by a plain link, and it reads the same you.</p><button id="in2">Sign in with Grudge ID</button></section>' + gameList(games) + rules(r, drops);
        document.getElementById("in2").onclick = function () { hub.signIn(); };
        return;
      }
      return Promise.all([hub.me(), hub.ledger()]).then(function (mine) {
        header(mine[0]);
        app.innerHTML = card(mine[0], mine[1], games) + gameList(games) + rules(r, drops);
        bars(app);
      });
    }).catch(function (e) {
      if (e.status === 401) return render();
      app.innerHTML = '<section class="card"><p class="down">' + esc(e.message) + '</p><button id="retry">Try again</button></section>';
      document.getElementById("retry").onclick = render;
    });
  }
  render();
})();
