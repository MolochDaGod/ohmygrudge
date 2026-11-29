// Every Grudge Studio game the hub knows. `id` is the hub's own slug (used in URLs and game keys);
// `spawnId` is the old Spawn world id, kept so presence and old stamps still read.
// live = a player can walk in; carries = the game reads and writes the shared character and purse.
// A game is paid only by its server, with its game key (GAME_KEYS), never by a player's browser.
export const GAMES = [
  { id: "grudge-links", cover: "/cdn/value.5e05a6f8b9c84789aa6757904b875317fe95a76b6322e1d0ba460762cf66f596.webp", by: "@survival", blurb: "Three holes of mini golf. Putts pay from the Links purse.", name: "Grudge Links", icon: "⛳", url: "https://www.spawn.co/@survival/grudge-links/play", spawnId: "6377c9c1e86c4ca281762c91cee1bb96", live: true, carries: true },
  { id: "spawn-poker", cover: "/cdn/value.5610708ba7231906d8500a7088994a3a859a1fad4cb6cef24616c0384c427f1e.webp", by: "@survival", blurb: "Hold'em tables and a casino putting green.", name: "Spawn Poker", icon: "♠", url: "https://www.spawn.co/@survival/spawn-poker/play", spawnId: "26a956c8bb3046088b8bfaadb9b9e5f0", live: true, carries: true },
  { id: "reality-ink", cover: "/cdn/value.f244ef30eb829eb088ae62b292b886118de0c831806f10575fcf7ca8e449d58c.webp", by: "@racalvin", blurb: "Ink a world into being.", name: "Reality Ink", icon: "✒", url: "https://www.spawn.co/@racalvin/reality-ink/play", spawnId: "", live: true, carries: false },
  { id: "nexus-nemesis", cover: "/cdn/value.bf96bf5636f11f841eb8b04cc8ae8a788aa5b52d29734c2a7f7d20c6d2cd5cb8.webp", by: "@survival", blurb: "A card duel. Prize packs from every Grudge game open here.", name: "Nexus Nemesis", icon: "🃏", url: "https://www.spawn.co/@survival/nexus-nemesis-season-1/play", spawnId: "f2c4834958904a2ba3fac411c4c5d2a2", live: true, carries: true },
  { id: "pirate-king", cover: "/cdn/value.cd538b91d53b10eb49ff0e1d3b8c1243b04eeb644b7e17d3e1790f220b2dd7d0.webp", by: "@survival", blurb: "Sail the cloud tide.", name: "Pirate King: Cloud Tide", icon: "🏴‍☠️", url: "", spawnId: "ab86ccfc2ab444f3b4cfcac99dcac3bd", live: false, carries: true },
  { id: "thc-da-streets", cover: "/cdn/value.fed7fc59c1f37457eda5bbf9ce028ee4c4a404d2b00f07f0cc8ce8bedb3387d6.webp", by: "@survival", blurb: "Skate the streets.", name: "THC Da Streets", icon: "🛹", url: "https://www.spawn.co/@survival/thc-da-streets/play", spawnId: "49bc009a1fdc40fb9fc5401ab468e7a9", live: true, carries: true },
  { id: "grudges", cover: "/cdn/value.4e890d2d843ecd998c15092d4d5bab00d21187408807b8de41c4d77316cb4b18.webp", by: "@survival", blurb: "Traits, perks and gear tiers.", name: "Grudges", icon: "⚔", url: "", spawnId: "", live: false, carries: true },
  { id: "grudge-warlords", cover: "/cdn/value.49e951123a89174795bd7f8fb2f0554f1cc6a196efb4973a5dc3ef42e080ac8f.webp", by: "@racalvin", blurb: "The souls-like flagship: four factions, one war.", name: "Grudge Warlords", icon: "🏴", url: "https://grudgewarlords.com", spawnId: "591fc04cb7fc4d47a1bb040de3321d27", live: true, carries: false },
  { id: "warlords-open-water", cover: "/cdn/value.6ddd570541ee61b2048deaca6f3e7f2dc349e1d067025328cabdfbf2ccc66cff.webp", by: "@survival", blurb: "Warlords at sea.", name: "Warlords: Open Water", icon: "⚓", url: "", spawnId: "", live: false, carries: true },
  { id: "ashline", cover: "/cdn/value.1a9755befe0802c8b34a082c0b73a17423c0923e5da565303782f889812f92f8.webp", by: "@survival", blurb: "Hold the line.", name: "ASHLINE", icon: "🎯", url: "", spawnId: "", live: false, carries: true },
  { id: "airship-capital", cover: "/cdn/value.4b53631fc6e17e7ab6c923b79a0c351808aa0ae68eed0fd896a3c91d34349649.webp", by: "@survival", blurb: "The Warlords den above the clouds.", name: "Airship Capital", icon: "🎈", url: "", spawnId: "efa1465776874da3b6f026eb8548355c", live: false, carries: true },
  { id: "build-a-grudge", cover: "", by: "Grudge Studio", blurb: "Say a game. ALE writes it, tests it and opens it.", name: "Build a Grudge", icon: "🛠", url: "https://build.grudge-studio.com", spawnId: "", live: true, carries: true },
];
export const gameOf = (id) => {
  const k = String(id || "").replace(/^world:/, "").replace(/-/g, "").toLowerCase();
  return GAMES.find((g) => g.id === id || (g.spawnId && g.spawnId === k)) || null;
};
// covers are the studio's own uploaded art, still served from Spawn's CDN until they move to assets.grudge-studio.com
export const COVER_BASE = "https://www.spawn.co";
export const publicGame = (g) => ({ id: g.id, name: g.name, icon: g.icon, url: g.url, live: g.live, carries: g.carries, by: g.by || "Grudge Studio", blurb: g.blurb || "", cover: g.cover ? COVER_BASE + g.cover : "" });
