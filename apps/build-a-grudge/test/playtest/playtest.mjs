// Playtest: opens a few worlds made from one sentence each in headless Chromium, walks the hero, and checks that
// every world starts, the hero moves and stays on the ground, and the page logs no errors. Screenshots go to
// OUT (default ./shots) for reviewers. Run: npm install && npx playwright install chromium && node playtest.mjs
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)); // apps/build-a-grudge
const OUT = process.env.OUT || "shots";
const IDEAS = (process.env.IDEAS || "a pine forest dwarf village, collect crystals|orc raiders attack a desert camp, survive|a misty island with a pirate tavern, find the beacon").split("|");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm" };

// the app's own files, as Vercel serves them
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = path === "/" || path === "\\" ? "index.html" : path;
  try { const body = await readFile(join(ROOT, file)); res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => server.listen(0, ok));
const base = `http://127.0.0.1:${server.address().port}`;
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const results = [];
for (const [n, idea] of IDEAS.entries()) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const r = { idea, ok: false, errors };
  try {
    await page.goto(base + "/#/learn");
    r.loadMs = await page.evaluate(async (idea) => {
      const { fromIdea } = await import("/js/worldspec.js"); const { createWorld } = await import("/js/world.js");
      const box = document.createElement("div"); box.style.cssText = "position:fixed;inset:0;z-index:99"; document.body.appendChild(box);
      window.SPEC = fromIdea(idea, 1234); const t0 = performance.now(); window.W = await createWorld(box, SPEC, {}); return Math.round(performance.now() - t0);
    }, idea);
    const before = await page.evaluate(() => W.report());
    // walk for 2.5 s of the world's own time, however slowly this machine draws it (a CI runner can manage only a few
    // frames a second with software WebGL, and each frame advances the world at most 0.1 s)
    await page.keyboard.down("KeyW");
    await page.waitForFunction((s0) => W.report().steps - s0 >= 150, before.steps, { timeout: 120_000, polling: 250 });
    await page.keyboard.up("KeyW"); await page.waitForTimeout(500);
    const after = await page.evaluate(async () => {
      const r = W.report(), { layoutWorld } = await import("/js/sim.js"); // the same terrain the world stands on
      return { ...r, ground: layoutWorld(SPEC).terrain.heightAt(r.heroAt.x, r.heroAt.z) };
    });
    r.models = after.models; r.failed = after.failed; r.frames = after.frames;
    r.moved = Math.hypot(after.heroAt.x - before.heroAt.x, after.heroAt.z - before.heroAt.z);
    // a busy world can take a while to capture with software WebGL; the picture is for reviewers, not part of the verdict
    const shot = join(OUT, `world-${n + 1}.png`);
    try { await page.screenshot({ path: shot, timeout: 120_000 }); r.shot = shot; } catch (e) { r.noShot = String(e.message || e).split("\n")[0]; }
    const problems = [];
    if (!after.started || !after.hero) problems.push("the world didn't start");
    if (!Number.isFinite(r.moved) || r.moved < 1) problems.push(`the hero moved only ${r.moved} m`);
    // feet within half a metre of the terrain under them: not sunk into it, not left in the air
    const above = after.heroAt.y - after.ground;
    if (!Number.isFinite(above) || above < -0.5) problems.push(`the hero is ${Number.isFinite(above) ? (-above).toFixed(2) + " m into" : "lost from"} the ground`);
    else if (!after.grounded && above > 0.5) problems.push(`the hero is ${above.toFixed(2)} m off the ground`);
    if (errors.length) problems.push(`${errors.length} page error(s)`);
    r.problems = problems; r.ok = !problems.length;
  } catch (e) { r.problems = [String(e.message || e)]; }
  results.push(r);
  console.log(`${r.ok ? "ok  " : "FAIL"} ${idea}${r.ok ? ` · loaded in ${r.loadMs} ms · walked ${r.moved.toFixed(1)} m · ${r.models} models` : ` · ${r.problems.join("; ")}`}`);
  if (!r.ok && process.env.GITHUB_ACTIONS) console.log(`::error title=Playtest::${idea}: ${(r.problems || []).join("; ").replace(/\r?\n/g, " ")}`); // shows on the check run
  for (const e of errors) console.log("     " + e);
  if (r.noShot) console.log("     no screenshot: " + r.noShot);
  await page.close();
}
await browser.close(); server.close();

// a summary for the pull request (GitHub shows GITHUB_STEP_SUMMARY on the run's page)
const md = ["### Playtest", "", "| World | Result | Load | Walked | Models (failed) |", "| --- | --- | --- | --- | --- |",
  ...results.map((r) => `| ${r.idea} | ${r.ok ? "✅" : "❌ " + (r.problems || []).join("; ")} | ${r.loadMs ?? "–"} ms | ${r.moved?.toFixed(1) ?? "–"} m | ${r.models ?? "–"} (${r.failed?.length ?? "–"}) |`),
  "", "Screenshots are attached to this run as the `playtest-screenshots` artifact."].join("\n");
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, md + "\n", { flag: "a" });
await writeFile(join(OUT, "summary.md"), md + "\n");
process.exit(results.every((r) => r.ok) ? 0 : 1);
