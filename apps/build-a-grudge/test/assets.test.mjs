// The asset queue: progress counts each file once, and the CDN's HTML page for a missing file counts as a failure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTracker, loadClip, loadModel } from "../js/assets.js";

const reply = (body, type) => new Response(body, { headers: { "content-type": type, "content-length": String(new TextEncoder().encode(body).length) } });

test("a missing file (the CDN answers with a page) is a failure, not a crash", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => reply("<!DOCTYPE html><html></html>", "text/html");
  try {
    const seen = [];
    const t = loadTracker((s) => seen.push(s));
    assert.equal(await loadClip("nope/missing", t), null);
    assert.equal(await loadModel("/models/nope.glb", t), null);
    const last = seen.at(-1);
    assert.equal(last.total, 2); assert.equal(last.done, 2); assert.equal(last.failed, 2);
  } finally { globalThis.fetch = real; }
});

test("a clip is parsed once, kept rotation-only, and counted once per world however often it is asked for", async () => {
  const real = globalThis.fetch; let calls = 0;
  const clip = { name: "x", duration: 1, tracks: [
    { name: "Bip001_L_Thigh.quaternion", type: "quaternion", times: [0, 1], values: [0, 0, 0, 1, 0, 0, 0, 1] },
    { name: "Bip001_Pelvis.position", type: "vector", times: [0, 1], values: [0, 0, 0, 0, 1, 0] }] };
  globalThis.fetch = async () => { calls++; return reply(JSON.stringify(clip), "application/json"); };
  try {
    const seen = [];
    const t = loadTracker((s) => seen.push(s));
    const [a, b] = await Promise.all([loadClip("test/walk", t), loadClip("test/walk", t)]);
    assert.equal(a, b); assert.equal(calls, 1);
    assert.deepEqual(a.tracks.map((k) => k.name), ["Bip001_L_Thigh.quaternion"]);
    assert.equal(seen.at(-1).total, 1); assert.equal(seen.at(-1).fraction, 1);
  } finally { globalThis.fetch = real; }
});
