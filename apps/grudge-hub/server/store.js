// Stores. Every change runs inside store.tx(fn): fn gets get(kind, id) / put(kind, id, data) / ledger(row),
// and either all of it lands or none of it does. Kinds: account, game, contract, flag, idem.
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const clone = (v) => (v == null ? null : structuredClone(v));

export class MemoryStore {
  constructor(seed) {
    this.docs = new Map(Object.entries(seed?.docs || {}));
    this.rows = seed?.rows || [];
    this.chain = Promise.resolve();
  }
  key(kind, id) { return `${kind}:${id}`; }
  async read(kind, id) { return clone(this.docs.get(this.key(kind, id))); }
  async history(uid, limit = 50) { return this.rows.filter((r) => r.uid === uid).slice(-limit).reverse(); }
  async gameHistory(game, limit = 50) { return this.rows.filter((r) => r.game === game).slice(-limit).reverse(); }
  // top earners in one game: gold paid to each player there, all time
  async board(game, limit = 10) {
    const sum = new Map();
    for (const r of this.rows) if (r.game === game && r.uid && r.delta > 0) sum.set(r.uid, (sum.get(r.uid) || 0) + r.delta);
    return [...sum].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([uid, earned]) => ({ uid, earned }));
  }
  tx(fn) {
    const run = this.chain.then(async () => {
      const over = new Map(), rows = [];
      const t = {
        get: async (kind, id) => { const k = this.key(kind, id); return clone(over.has(k) ? over.get(k) : this.docs.get(k)); },
        put: async (kind, id, data) => { over.set(this.key(kind, id), clone(data)); },
        ledger: async (row) => { rows.push({ ...row }); },
      };
      const out = await fn(t);
      if (!over.size && !rows.length) return out;
      const was = new Map([...over.keys()].map((k) => [k, this.docs.get(k)])), n0 = this.rows.length;
      for (const [k, v] of over) this.docs.set(k, v);
      for (const r of rows) this.rows.push({ seq: this.rows.length + 1, ...r });
      try { this.saved?.(); }
      catch (e) { // the file didn't take it, so neither does memory: all or nothing
        for (const [k, v] of was) v === undefined ? this.docs.delete(k) : this.docs.set(k, v);
        this.rows.length = n0;
        throw e;
      }
      return out;
    });
    this.chain = run.catch(() => {});
    return run;
  }
  async close() {}
}

// One JSON file: fine for one process on a dev box or a small VPS. Use Postgres for anything shared.
export class FileStore extends MemoryStore {
  constructor(path) {
    super(existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
    this.saved = () => {
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify({ docs: Object.fromEntries(this.docs), rows: this.rows }));
      renameSync(tmp, path);
    };
  }
}

// Postgres (Railway, Supabase, Neon …). An advisory lock per document serializes writers, even for rows
// that don't exist yet, so two calls with the same idempotency key can never both pay.
export class PgStore {
  static async open(url) {
    const { default: pg } = await import("pg");
    const s = new PgStore();
    s.pool = new pg.Pool({ connectionString: url, max: 10 });
    await s.pool.query(`
      CREATE TABLE IF NOT EXISTS hub_docs (kind TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL, PRIMARY KEY (kind, id));
      CREATE TABLE IF NOT EXISTS hub_ledger (seq BIGSERIAL PRIMARY KEY, uid TEXT, game TEXT, delta BIGINT NOT NULL, gold BIGINT, why TEXT, ref TEXT, at BIGINT NOT NULL);
      CREATE INDEX IF NOT EXISTS hub_ledger_uid ON hub_ledger (uid, seq DESC);
      CREATE INDEX IF NOT EXISTS hub_ledger_game ON hub_ledger (game, seq DESC);`);
    return s;
  }
  async read(kind, id) { const r = await this.pool.query("SELECT data FROM hub_docs WHERE kind=$1 AND id=$2", [kind, id]); return r.rows[0]?.data ?? null; }
  async history(uid, limit = 50) { return (await this.pool.query("SELECT * FROM hub_ledger WHERE uid=$1 ORDER BY seq DESC LIMIT $2", [uid, limit])).rows.map(num); }
  async gameHistory(game, limit = 50) { return (await this.pool.query("SELECT * FROM hub_ledger WHERE game=$1 ORDER BY seq DESC LIMIT $2", [game, limit])).rows.map(num); }
  async board(game, limit = 10) {
    const r = await this.pool.query("SELECT uid, SUM(delta) AS earned FROM hub_ledger WHERE game=$1 AND uid IS NOT NULL AND delta > 0 GROUP BY uid ORDER BY earned DESC LIMIT $2", [game, limit]);
    return r.rows.map((x) => ({ uid: x.uid, earned: Number(x.earned) }));
  }
  async tx(fn) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const t = {
        get: async (kind, id) => {
          await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${kind}:${id}`]);
          return (await c.query("SELECT data FROM hub_docs WHERE kind=$1 AND id=$2", [kind, id])).rows[0]?.data ?? null;
        },
        put: async (kind, id, data) => {
          await c.query("INSERT INTO hub_docs (kind, id, data) VALUES ($1,$2,$3) ON CONFLICT (kind, id) DO UPDATE SET data=EXCLUDED.data", [kind, id, data]);
        },
        ledger: async (r) => {
          await c.query("INSERT INTO hub_ledger (uid, game, delta, gold, why, ref, at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [r.uid ?? null, r.game ?? null, r.delta, r.gold ?? null, r.why ?? null, r.ref ?? null, r.at]);
        },
      };
      const out = await fn(t);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { c.release(); }
  }
  async close() { await this.pool.end(); }
}
const num = (r) => ({ ...r, seq: Number(r.seq), delta: Number(r.delta), gold: r.gold == null ? null : Number(r.gold), at: Number(r.at) });

export async function openStore(env = process.env) {
  if (env.DATABASE_URL) return PgStore.open(env.DATABASE_URL);
  if (env.HUB_DATA_FILE) return new FileStore(env.HUB_DATA_FILE);
  return new MemoryStore();
}
