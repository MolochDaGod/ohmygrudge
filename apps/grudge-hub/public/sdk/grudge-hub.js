/*!
 * Grudge Hub SDK — one Grudge ID, one character, one gold purse in every Grudge game.
 * <script src="https://HUB/sdk/grudge-hub.js"></script>
 *   const hub = await GrudgeHub.connect({ hub: "https://HUB", game: "spawn-poker" });
 *   hub.account  → { uid, name, level, xp, attrs, gold, stamps, log, ... }   hub.rewards → studio drops paid on this visit
 *   await hub.spend(20, "club upgrade", "upgrade-123")   await hub.stake("table-7", 40)   await hub.ledger()
 * A browser can only read, spend and stake its own player's gold. Paying gold is the game SERVER's job (game key).
 */
(function () {
  "use strict";
  var ID = "https://id.grudge-studio.com", TOKEN = "grudge_auth_token";

  function takeTokenFromUrl() {
    var url = new URL(location.href), hash = new URLSearchParams(url.hash.replace(/^#/, ""));
    var t = hash.get("sso_token") || hash.get("grudge_token") || hash.get("token") || url.searchParams.get("sso_token") || url.searchParams.get("grudge_token") || url.searchParams.get("token");
    if (!t) return;
    try { localStorage.setItem(TOKEN, t); } catch (e) {}
    ["sso_token", "grudge_token", "token", "grudge_id", "grudgeId", "username"].forEach(function (k) { url.searchParams.delete(k); hash.delete(k); });
    var h = hash.toString();
    history.replaceState(null, "", url.pathname + url.search + (h ? "#" + h : ""));
  }
  function token() { try { return localStorage.getItem(TOKEN) || ""; } catch (e) { return ""; } }

  function HubError(status, body) {
    var e = new Error((body && body.message) || "the Grudge Hub said no (" + status + ")");
    e.status = status; e.code = body && body.error; return e;
  }

  function Client(opts) {
    this.base = String(opts.hub || "").replace(/\/+$/, "");
    this.game = opts.game;
    this.app = opts.app || opts.game || "grudge-hub";
    this.account = null; this.rewards = [];
  }
  Client.prototype.call = function (method, path, body) {
    var t = token(), self = this;
    return fetch(this.base + path, {
      method: method,
      headers: Object.assign({ "Content-Type": "application/json" }, t ? { Authorization: "Bearer " + t } : {}),
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && j.error === "unauthorized") { try { localStorage.removeItem(TOKEN); } catch (e) {} self.account = null; }
        if (!r.ok) throw HubError(r.status, j);
        return j;
      });
    });
  };
  Client.prototype.signedIn = function () { return !!token(); };
  Client.prototype.signIn = function () {
    var u = new URL(ID + "/login");
    u.searchParams.set("redirect_uri", location.origin + location.pathname);
    u.searchParams.set("app", this.app);
    location.href = u.toString();
  };
  Client.prototype.signOut = function () { try { localStorage.removeItem(TOKEN); } catch (e) {} this.account = null; };
  Client.prototype.me = function () { var s = this; return this.call("GET", "/v1/me").then(function (j) { return (s.account = j.account); }); };
  Client.prototype.visit = function () {
    var s = this;
    if (!this.game) return this.me().then(function (a) { return { account: a, rewards: [] }; });
    return this.call("POST", "/v1/me/visit", { game: this.game }).then(function (j) { s.account = j.account; s.rewards = j.rewards || []; return j; });
  };
  Client.prototype.spend = function (n, why, idem) {
    var s = this;
    return this.call("POST", "/v1/me/spend", { game: this.game, n: n, why: why, idem: idem }).then(function (j) { if (s.account) s.account.gold = j.gold; return j; });
  };
  Client.prototype.stake = function (contract, n, idem) {
    var s = this;
    return this.call("POST", "/v1/me/stake", { game: this.game, contract: contract, n: n, idem: idem }).then(function (j) { if (s.account) s.account.gold = j.gold; return j; });
  };
  Client.prototype.ledger = function () { return this.call("GET", "/v1/me/ledger").then(function (j) { return j.ledger; }); };
  Client.prototype.games = function () { return this.call("GET", "/v1/games").then(function (j) { return j.games; }); };
  Client.prototype.rules = function () { return this.call("GET", "/v1/rules"); };
  Client.prototype.drops = function () { return this.call("GET", "/v1/drops").then(function (j) { return j.drops; }); };

  window.GrudgeHub = {
    version: "0.1.0",
    // Signs the player in if they already are (or just came back from Grudge ID), stamps this game, cashes any studio drop.
    connect: function (opts) {
      takeTokenFromUrl();
      var c = new Client(opts || {});
      if (!c.signedIn()) return Promise.resolve(c);
      return c.visit().then(function () { return c; }, function (e) { if (e.status !== 401) throw e; return c; });
    },
    client: function (opts) { takeTokenFromUrl(); return new Client(opts || {}); },
  };
})();
