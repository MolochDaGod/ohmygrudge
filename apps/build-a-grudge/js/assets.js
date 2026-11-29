// Loading Grudge assets: one queue for the whole page, a few downloads at a time, with progress in bytes.
// Each model and animation clip is fetched and parsed once per page and shared by every world after that
// (the CDN also lets the browser keep files for 30 days). The CDN answers a missing path with an HTML page,
// not a 404, so anything that doesn't parse counts as failed instead of breaking the world.
import * as THREE from "../vendor/three/three.module.min.js";
import { GLTFLoader } from "../vendor/three/GLTFLoader.js";

export const CDN = "https://assets.grudge-studio.com";
const loader = new GLTFLoader();
const parsed = new Map(); // url -> Promise<value | null>
const MAX_AT_ONCE = 6;
let running = 0;
const waiting = [];

function slot() {
  if (running < MAX_AT_ONCE) { running++; return Promise.resolve(); }
  return new Promise((ok) => waiting.push(ok));
}
// Newest first: a world opened after leaving another mid-load gets its files ahead of the ones it left queued
// (those still download after, and stay cached for when that world is opened again).
function release() { const next = waiting.pop(); if (next) next(); else running--; }

/** Downloads a URL as bytes, reporting progress; never more than six at once. */
async function fetchBytes(url, onBytes, signal) {
  await slot();
  try {
    const res = await fetch(url, { signal, mode: "cors" });
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    const total = Number(res.headers.get("content-length")) || 0;
    if (!res.body || !total) { const b = new Uint8Array(await res.arrayBuffer()); onBytes?.(b.length, b.length); return b; }
    const reader = res.body.getReader(), parts = [];
    let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes?.(got, total); }
    const out = new Uint8Array(got); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  } finally { release(); }
}

const isHtml = (b) => b.length > 0 && b[0] === 0x3c; // "<": the CDN's page for a missing file

/**
 * A tracker for one world's loading: every asset it asks for is counted, with its bytes as they arrive
 * (an asset already in the page counts as done at once). onChange gets { done, total, fraction, failed }.
 */
export function loadTracker(onChange) {
  const items = new Map(); // one entry per file, however many things in the world use it
  const emit = () => {
    let got = 0, size = 0, done = 0, failed = 0;
    for (const it of items.values()) { size += it.size || 150_000; got += it.done ? (it.size || 150_000) : Math.min(it.got, it.size || 150_000); if (it.done) done++; if (it.failed) failed++; }
    onChange?.({ done, total: items.size, failed, fraction: size ? got / size : 1 });
  };
  const none = { bytes() {}, finish() {} };
  const track = (key) => { if (items.has(key)) return none; const it = { got: 0, size: 0, done: false, failed: false }; items.set(key, it); emit(); return {
    bytes: (g, s) => { it.got = g; it.size = s; emit(); },
    finish: (ok) => { it.done = true; it.failed = !ok; emit(); },
  }; };
  return { track };
}

// Bytes arriving for a file go to every world waiting on it, not only the one that started the download: leave a
// world mid-load and open it again, and the new world's bar follows the download already under way.
const live = new Map(); // url -> { got, size, subs: Set<track> }
function watch(url, t) {
  if (!t || (parsed.has(url) && !live.has(url))) return; // already downloaded: nothing to follow
  let e = live.get(url); if (!e) live.set(url, (e = { got: 0, size: 0, subs: new Set() }));
  e.subs.add(t); if (e.size) t.bytes(e.got, e.size);
}
const progress = (url) => (g, s) => { const e = live.get(url); if (!e) return; e.got = g; e.size = s; for (const t of e.subs) t.bytes(g, s); };

function once(url, make) {
  if (!parsed.has(url)) parsed.set(url, make().catch(() => { parsed.delete(url); return null; }).finally(() => live.delete(url))); // a failure can be retried later
  return parsed.get(url);
}

/** A glTF scene (the shared original: clone it before use), or null if it can't be had. */
export function loadModel(url, tracker) {
  const full = /^https?:/.test(url) ? url : CDN + url; // a full URL (the app's own files), or a path on the CDN
  const t = tracker?.track(url);
  watch(full, t);
  const p = once(full, async () => {
    const bytes = await fetchBytes(full, progress(full));
    if (isHtml(bytes)) throw new Error("not a model: " + full);
    const base = full.slice(0, full.lastIndexOf("/") + 1);
    const gltf = await new Promise((ok, no) => loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), base, ok, no));
    // shared by every world that uses it (a world's teardown releases only its GPU copies; see world.js)
    gltf.scene.traverse((o) => { if (o.geometry) o.geometry.userData.shared = true; for (const m of [o.material].flat()) if (m) m.userData.shared = true; });
    return gltf.scene;
  });
  return p.then((v) => { t?.finish(!!v); return v; });
}

/** A baked, rotation-only animation clip from the CDN (anims/baked/<rel>.json), or null. */
export function loadClip(rel, tracker) {
  const full = `${CDN}/anims/baked/${rel}.json`, t = tracker?.track(rel);
  watch(full, t);
  const p = once(full, async () => {
    const bytes = await fetchBytes(full, progress(full));
    if (isHtml(bytes)) throw new Error("not a clip: " + full);
    const clip = THREE.AnimationClip.parse(JSON.parse(new TextDecoder().decode(bytes)));
    clip.tracks = clip.tracks.filter((k) => k.name.endsWith(".quaternion")); // rotation only: fits every race's bone lengths
    clip.name = rel;
    return clip;
  });
  return p.then((v) => { t?.finish(!!v); return v; });
}
