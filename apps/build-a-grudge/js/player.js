// Runs a Grudge Engine game in a sandboxed iframe.
let engineSrc = null;
async function engine() {
  if (!engineSrc) engineSrc = await (await fetch('engine/grudge.js')).text();
  return engineSrc;
}

export function gameSize(code) {
  const m = /G\.init\(\s*\{[^}]*?width\s*:\s*(\d+)[^}]*?height\s*:\s*(\d+)/.exec(code || '');
  return m ? { w: +m[1] || 800, h: +m[2] || 450 } : { w: 800, h: 450 };
}

// Saves live in the page, one entry per game (the sandboxed frame can't keep them). At most 64 keys, 16 KB.
const SAVES = 'bag.save:';
function readSaves(id) { try { return id ? JSON.parse(localStorage.getItem(SAVES + id) || '{}') : null; } catch (e) { return {}; } }
function writeSave(id, key, value) {
  if (!id || typeof key !== 'string' || key.length > 64) return;
  const all = readSaves(id) || {};
  all[key] = value;
  const text = JSON.stringify(all);
  if (Object.keys(all).length > 64 || text.length > 16384) return;
  try { localStorage.setItem(SAVES + id, text); } catch (e) { /* storage full: the game keeps it for this visit */ }
}

async function buildDoc(code, saves) {
  const eng = await engine();
  const head = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}</style></head><body>\n' +
    '<script>window.__GF_SAVES=' + (saves ? JSON.stringify(saves).replace(/</g, '\\u003c') : 'null') + ';<\/script>\n' +
    '<script>' + eng + '<\/script>\n<script>window.__GF_LINES=[@@S,@@E];<\/script>\n<script>\n';
  const start = head.split('\n').length;
  const safe = String(code || '').replace(/<\/script/gi, '<\\/script');
  const end = start + safe.split('\n').length - 1;
  return head.replace('@@S', start).replace('@@E', end) + safe + '\n<\/script></body></html>';
}

export async function createPlayer(container, code, h = {}) {
  const { w, h: gh } = gameSize(code);
  const doc = await buildDoc(code, h.id ? readSaves(h.id) : null);
  const wrap = document.createElement('div');
  wrap.className = 'player-frame absolute';
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
  iframe.setAttribute('allow', 'autoplay; fullscreen; gamepad');
  iframe.title = 'Game';
  // A real page, not srcdoc: an about:srcdoc frame inherits this page's CSP, which blocks every game script.
  iframe.src = new URL('../play.html', import.meta.url).href;
  wrap.appendChild(iframe);
  container.appendChild(wrap);

  const fit = () => {
    const cw = container.clientWidth, ch = container.clientHeight;
    if (!cw || !ch) return;
    const s = Math.min(cw / w, ch / gh);
    const W = Math.floor(w * s), H = Math.floor(gh * s);
    Object.assign(wrap.style, { width: W + 'px', height: H + 'px', left: (cw - W) / 2 + 'px', top: (ch - H) / 2 + 'px' });
  };
  const ro = new ResizeObserver(fit);
  ro.observe(container);
  fit();

  const pending = {};
  let n = 0, sent = false, loads = 0;
  // A normal start fires exactly two loads: play.html, then the game document it writes (document.close()).
  // A third means the game navigated its frame away: the frame is torn down so another page never sits there.
  iframe.addEventListener('load', () => {
    if (++loads <= 2) return;
    window.removeEventListener('message', onMsg);
    iframe.remove();
    wrap.textContent = 'This game tried to leave its frame, so it was stopped.';
    h.onError && h.onError({ message: 'The game navigated its frame away.', line: null });
  });
  const onMsg = e => {
    if (e.source !== iframe.contentWindow) return;
    const d = e.data || {};
    // one load per player: the game document goes to the first play.html that asks, never again
    if (d.type === 'grudge:frame') { if (!sent) { sent = true; iframe.contentWindow.postMessage({ type: 'grudge:load', html: doc }, '*'); } }
    else if (d.type === 'grudge:save') writeSave(h.id, d.key, d.value);
    else if (d.type === 'grudge:ready') h.onReady && h.onReady();
    else if (d.type === 'grudge:error') h.onError && h.onError(d);
    else if (d.type === 'grudge:snapshot' && pending[d.id]) { const cb = pending[d.id]; delete pending[d.id]; cb(d.data); }
  };
  window.addEventListener('message', onMsg);

  return {
    iframe, wrap,
    focus() { try { iframe.focus(); iframe.contentWindow.postMessage({ type: 'grudge:focus' }, '*'); } catch (e) {} },
    snapshot() {
      return new Promise(res => {
        const id = ++n; pending[id] = res;
        try { iframe.contentWindow.postMessage({ type: 'grudge:snapshot', id }, '*'); } catch (e) { res(null); }
        setTimeout(() => { if (pending[id]) { delete pending[id]; res(null); } }, 1500);
      });
    },
    destroy() { ro.disconnect(); window.removeEventListener('message', onMsg); wrap.remove(); }
  };
}
