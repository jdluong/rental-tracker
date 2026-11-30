import "server-only";
import { migrations } from "./migrations";

/**
 * Minimal database interface shared by both drivers:
 * - Postgres (Supabase in production) via `postgres`, when DATABASE_URL or POSTGRES_URL is set.
 * - PGlite (embedded Postgres, no install) otherwise, stored in .data/pglite.
 *
 * Queries use $1-style placeholders. Pass jsonb values as JSON strings with an
 * `::text::jsonb` cast: postgres.js would otherwise encode the string again, storing a JSON string.
 */
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs one or more statements with no parameters. */
  exec(text: string): Promise<void>;
}

export interface Db extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  /** Closes the connection. Only scripts need this; the server keeps one open. */
  close(): Promise<void>;
}

const MIGRATION_LOCK_KEY = 724_001;

/**
 * postgres.js sends any query parameter it doesn't recognize to the server as a startup setting,
 * and Postgres rejects unknown ones. Provider URLs carry extras (Supabase adds `supa=...`), so keep
 * only the SSL mode.
 */
export function sanitizeDatabaseUrl(raw: string): string {
  const url = new URL(raw);
  const sslmode = url.searchParams.get("sslmode");
  url.search = "";
  if (sslmode) url.searchParams.set("sslmode", sslmode);
  return url.toString();
}

async function createPostgresDb(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  // prepare:false keeps us compatible with Supabase's transaction pooler.
  const sql = postgres(sanitizeDatabaseUrl(url), { prepare: false, max: 5 });
  type Sql = typeof sql;
  const wrap = (s: Sql): Queryable => ({
    query: async <T,>(text: string, params: unknown[] = []) =>
      (await s.unsafe(text, params as never[])) as unknown as T[],
    exec: async (text: string) => {
      await s.unsafe(text);
    },
  });
  return {
    ...wrap(sql),
    transaction: (fn) => sql.begin((tx) => fn(wrap(tx as unknown as Sql))) as never,
    close: () => sql.end(),
  };
}

async function createPgliteDb(dataDir: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (!dataDir.includes("://")) {
    // PGlite won't create missing parent folders (e.g. .data/ on a fresh clone).
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dataDir, { recursive: true });
  }
  const pg = await PGlite.create(dataDir);
  type Tx = Pick<typeof pg, "query" | "exec">;
  const wrap = (t: Tx): Queryable => ({
    query: async <T,>(text: string, params: unknown[] = []) =>
      (await t.query<T>(text, params)).rows,
    exec: async (text: string) => {
      await t.exec(text);
    },
  });
  return {
    ...wrap(pg),
    transaction: (fn) => pg.transaction((tx) => fn(wrap(tx))),
    close: () => pg.close(),
  };
}

export async function migrate(db: Db, list = migrations): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock($1)", [MIGRATION_LOCK_KEY]);
    await tx.exec(
      "create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())",
    );
    const applied = new Set(
      (await tx.query<{ id: string }>("select id from schema_migrations")).map((r) => r.id),
    );
    for (const m of list) {
      if (applied.has(m.id)) continue;
      await tx.exec(m.sql);
      await tx.query("insert into schema_migrations (id) values ($1)", [m.id]);
    }
  });
}

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

export async function openDb(
  opts: { url?: string; pgliteDir?: string; /** Tests only: start from an empty schema. */ skipMigrations?: boolean } = {},
): Promise<Db> {
  const url = opts.url ?? databaseUrl();
  const db = url
    ? await createPostgresDb(url)
    : await createPgliteDb(opts.pgliteDir ?? process.env.PGLITE_DIR ?? ".data/pglite");
  if (!opts.skipMigrations) await migrate(db);
  return db;
}

// One connection per server process. Stored on globalThis so dev hot reloads
// don't open a new PGlite instance (which would fight over the data directory).
const g = globalThis as unknown as { __rentalDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!g.__rentalDb) {
    g.__rentalDb = openDb().catch((err) => {
      g.__rentalDb = undefined;
      throw err;
    });
  }
  return g.__rentalDb;
}
