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

test("a world opened while a file is downloading follows that download's progress", async () => {
  const real = globalThis.fetch; let push;
  const body = new ReadableStream({ start(c) { push = c; } });
  globalThis.fetch = async () => new Response(body, { headers: { "content-type": "application/json", "content-length": "100" } });
  try {
    const first = [], second = [];
    const p1 = loadClip("test/slow", loadTracker((s) => first.push(s)));
    await new Promise((r) => setTimeout(r, 10));
    push.enqueue(new Uint8Array(40).fill(32)); await new Promise((r) => setTimeout(r, 10));
    const p2 = loadClip("test/slow", loadTracker((s) => second.push(s))); // the player left and came back
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(second.at(-1).fraction >= 0.39, `the second bar starts where the download is (${second.at(-1).fraction})`);
    push.enqueue(new TextEncoder().encode(JSON.stringify({ name: "x", duration: 1, tracks: [] }).padEnd(60))); push.close();
    await Promise.all([p1, p2]);
    assert.equal(second.at(-1).done, 1); assert.equal(second.at(-1).failed, 0); assert.equal(second.at(-1).fraction, 1);
  } finally { globalThis.fetch = real; }
});

test("the newest request downloads first once the queue is full", async () => {
  const real = globalThis.fetch, order = [], gates = [];
  globalThis.fetch = (url) => { order.push(url.split("/").pop()); return new Promise((ok) => gates.push(() => ok(reply("{}", "application/json")))); };
  try {
    const first = Array.from({ length: 8 }, (_, i) => loadClip(`q/old${i}`));
    await new Promise((r) => setTimeout(r, 10));
    const mine = loadClip("q/new");
    await new Promise((r) => setTimeout(r, 10));
    gates.shift()(); await new Promise((r) => setTimeout(r, 10));
    assert.equal(order[6], "new.json", `queue order ${order.join(" ")}`);
    while (gates.length) { gates.shift()(); await new Promise((r) => setTimeout(r, 5)); }
    await Promise.all([...first, mine]);
  } finally { globalThis.fetch = real; }
});
