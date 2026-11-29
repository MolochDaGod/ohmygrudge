// A live room on Grudge Studio's room server (apps/grudge-rooms): every world is a room, the way Spawn runs a
// world on its servers. The server runs the world; this page sends its player's input and gets everyone's state.
// Without a room server, or if it can't be reached in time, the world is played alone in the page instead.

/** The room server's WebSocket URL from the page's <meta name="grudge-rooms">, or "" when there is none. */
export function roomsUrl() {
  const v = document.querySelector('meta[name="grudge-rooms"]')?.content?.trim() || "";
  return /^wss?:\/\//.test(v) ? v : "";
}

/**
 * Joins the room for this world. Resolves to { you, round, names, send, on, close } once the server welcomes us,
 * or rejects (no server, a sign-in it won't take, or no answer within `wait` ms).
 */
export function joinRoom(url, token, world, { wait = 4000 } = {}) {
  return new Promise((ok, no) => {
    let sock, settled = false;
    try { sock = new WebSocket(url); } catch (e) { return no(e); }
    const handlers = new Set();
    const timer = setTimeout(() => finish(new Error("the room server didn't answer")), wait);
    const finish = (err, value) => {
      if (settled) return; settled = true; clearTimeout(timer);
      if (err) { try { sock.close(); } catch {} no(err); } else ok(value);
    };
    sock.onopen = () => sock.send(JSON.stringify({ t: "join", token, world }));
    sock.onerror = () => finish(new Error("couldn't reach the room server"));
    sock.onclose = (e) => { finish(new Error(e.reason || "the room closed")); for (const h of handlers) h({ t: "closed", reason: e.reason }); };
    sock.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!settled) {
        if (m.t === "welcome") finish(null, room(m));
        else if (m.t === "error") finish(new Error(m.error || "the room said no"));
        return;
      }
      for (const h of handlers) h(m);
    };
    const room = (w) => ({
      you: w.you, round: w.round, names: w.names || {}, key: w.room,
      send: (msg) => { if (sock.readyState === 1) sock.send(JSON.stringify(msg)); },
      on: (h) => { handlers.add(h); return () => handlers.delete(h); },
      close: () => { handlers.clear(); try { sock.close(1000, "left"); } catch {} },
    });
  });
}
