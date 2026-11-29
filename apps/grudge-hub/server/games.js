// Every Grudge Studio game the hub knows. `id` is the hub's own slug (used in URLs and game keys);
// `spawnId` is the old Spawn world id, kept so presence and old stamps still read.
// live = a player can walk in; carries = the game reads and writes the shared character and purse.
// A game is paid only by its server, with its game key (GAME_KEYS), never by a player's browser.
export const GAMES = [
  { id: "grudge-links", name: "Grudge Links", icon: "⛳", url: "https://www.spawn.co/@survival/grudge-links/play", spawnId: "6377c9c1e86c4ca281762c91cee1bb96", live: true, carries: true },
  { id: "spawn-poker", name: "Spawn Poker", icon: "♠", url: "https://www.spawn.co/@survival/spawn-poker/play", spawnId: "26a956c8bb3046088b8bfaadb9b9e5f0", live: true, carries: true },
  { id: "reality-ink", name: "Reality Ink", icon: "✒", url: "https://www.spawn.co/@racalvin/reality-ink/play", spawnId: "", live: true, carries: false },
  { id: "nexus-nemesis", name: "Nexus Nemesis", icon: "🃏", url: "https://www.spawn.co/@survival/nexus-nemesis-season-1/play", spawnId: "f2c4834958904a2ba3fac411c4c5d2a2", live: true, carries: true },
  { id: "pirate-king", name: "Pirate King: Cloud Tide", icon: "🏴‍☠️", url: "", spawnId: "ab86ccfc2ab444f3b4cfcac99dcac3bd", live: false, carries: true },
  { id: "thc-da-streets", name: "THC Da Streets", icon: "🛹", url: "https://www.spawn.co/@survival/thc-da-streets/play", spawnId: "49bc009a1fdc40fb9fc5401ab468e7a9", live: true, carries: true },
  { id: "grudges", name: "Grudges", icon: "⚔", url: "", spawnId: "", live: false, carries: true },
  { id: "grudge-warlords", name: "Grudge Warlords", icon: "🏴", url: "https://grudgewarlords.com", spawnId: "591fc04cb7fc4d47a1bb040de3321d27", live: true, carries: false },
  { id: "warlords-open-water", name: "Warlords: Open Water", icon: "⚓", url: "", spawnId: "", live: false, carries: true },
  { id: "ashline", name: "ASHLINE", icon: "🎯", url: "", spawnId: "", live: false, carries: true },
  { id: "airship-capital", name: "Airship Capital", icon: "🎈", url: "", spawnId: "efa1465776874da3b6f026eb8548355c", live: false, carries: true },
  { id: "build-a-grudge", name: "Build a Grudge", icon: "🛠", url: "https://build.grudge-studio.com", spawnId: "", live: true, carries: true },
];
export const gameOf = (id) => {
  const k = String(id || "").replace(/^world:/, "").replace(/-/g, "").toLowerCase();
  return GAMES.find((g) => g.id === id || (g.spawnId && g.spawnId === k)) || null;
};
export const publicGame = (g) => ({ id: g.id, name: g.name, icon: g.icon, url: g.url, live: g.live, carries: g.carries });
