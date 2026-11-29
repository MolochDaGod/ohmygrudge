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


// The playtest bot, appended after the game's own script. 1 s idle, then 3 s of keys and clicks; it reports
// whether the game started, kept running, drew something, and answered input (feedback or movement beyond idle).
const BOT = `(function () {
  var send = function (r) { try { parent.postMessage({ type: 'grudge:test', report: r }, '*'); } catch (_) {} };
  if (!window.G || !G.canvas) { send({ error: null, scene: null, frames: 0 }); return; }
  var fb = 0, scenes = 0, wrap = function (k) { var f = G[k]; if (typeof f !== 'function') return; G[k] = function () { fb++; return f.apply(G, arguments); }; };
  ['tone', 'noise', 'burst', 'shake', 'flash'].forEach(wrap);
  var go = G.go; G.go = function () { scenes++; return go.apply(G, arguments); };
  var hero = /player|hero|ship|pad|paddle|you|car|bird|ball/i, last = null;
  var move = function () { var m = 0, now = {}; G.entities.forEach(function (e, i) { if (!hero.test(String(e.tag || ''))) return; now[i] = [e.x, e.y]; if (last && last[i]) m += Math.abs(e.x - last[i][0]) + Math.abs(e.y - last[i][1]); }); last = now; return m; };
  var drew = function () { try { var c = G.canvas, x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data, a = d[0] + d[1] + d[2], step = Math.max(4, (d.length / 400) | 0) * 4; for (var i = 0; i < d.length; i += step) if (Math.abs(d[i] + d[i + 1] + d[i + 2] - a) > 30) return true; } catch (_) {} return false; };
  var keys = ['ArrowRight', ' ', 'ArrowLeft', 'ArrowUp', 'Enter', 'ArrowDown', 'd', 'a', 'w', 'z'], f0 = G.frame, phase = 0, A = { fb: 0, mv: 0 }, B = { fb: 0, mv: 0 }, n = 0;
  var tick = setInterval(function () {
    var mv = move();
    if (phase === 0) { A.mv += mv; return; }
    B.mv += mv;
    var k = keys[n++ % keys.length];
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    setTimeout(function () { window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true })); }, 90);
    if (n % 4 === 0) { var r = G.canvas.getBoundingClientRect(), o = { clientX: r.left + r.width * (0.3 + Math.random() * 0.4), clientY: r.top + r.height * (0.3 + Math.random() * 0.4), pointerId: 1, bubbles: true };
      G.canvas.dispatchEvent(new PointerEvent('pointerdown', o)); setTimeout(function () { G.canvas.dispatchEvent(new PointerEvent('pointerup', o)); }, 80); }
  }, 120);
  setTimeout(function () { A.fb = fb; fb = 0; scenes = 0; phase = 1; }, 1000);
  setTimeout(function () {
    clearInterval(tick); B.fb = fb;
    var answered = scenes > 0 || B.fb > A.fb * 3 + 1 || B.mv > A.mv * 3 + 8;
    send({ scene: G.sceneName || null, frames: G.frame - f0, ents: G.entities.length, drew: drew(), answered: answered, idle: A, input: B, scenes: scenes });
  }, 4000);
})();`;

async function buildDoc(code, withBot) {
  const eng = await engine();
  const head = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}</style></head><body>\n' +
    '<script>' + eng + '<\/script>\n<script>window.__GF_LINES=[@@S,@@E];<\/script>\n<script>\n';
  const start = head.split('\n').length;
  const safe = String(code || '').replace(/<\/script/gi, '<\\/script');
  const end = start + safe.split('\n').length - 1;
  return head.replace('@@S', start).replace('@@E', end) + safe + '\n<\/script>' + (withBot ? '\n<script>' + BOT + '<\/script>' : '') + '</body></html>';
}

export async function createPlayer(container, code, h = {}) {
  const { w, h: gh } = gameSize(code);
  const doc = await buildDoc(code, !!h.bot);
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
  let n = 0;
  const onMsg = e => {
    if (e.source !== iframe.contentWindow) return;
    const d = e.data || {};
    if (d.type === 'grudge:frame') iframe.contentWindow.postMessage({ type: 'grudge:load', html: doc }, '*');
    else if (d.type === 'grudge:ready') h.onReady && h.onReady();
    else if (d.type === 'grudge:error') h.onError && h.onError(d);
    else if (d.type === 'grudge:test') h.onTest && h.onTest(d.report);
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
