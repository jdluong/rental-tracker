import { inject } from "vitest";
import { openDb, type Db } from "@/db/client";

/**
 * A fresh, fully migrated, empty database for one test.
 *
 * Database tests run twice (see vitest.config.ts): in the "unit" project on an in-memory PGlite
 * (the local driver), and in the "postgres" project on a real Postgres server through postgres.js
 * (the production driver), each test in a database of its own. The two drivers have differed
 * before in ways that only showed in production.
 */
export async function freshDb(opts: { skipMigrations?: boolean } = {}): Promise<Db> {
  const url = await freshDatabaseUrl();
  return url ? openDb({ url, ...opts }) : openDb({ url: "", pgliteDir: "memory://", ...opts });
}

/** In the "postgres" project, the URL of a new empty database on the real server; else undefined. */
export async function freshDatabaseUrl(): Promise<string | undefined> {
  const server = postgresUrl();
  if (!server) return undefined;
  const name = `test_${crypto.randomUUID().replaceAll("-", "")}`;
  const admin = await openDb({ url: server, skipMigrations: true });
  await admin.exec(`create database ${name}`);
  await admin.close();
  const url = new URL(server);
  url.pathname = `/${name}`;
  return url.toString();
}

/** The real Postgres server's URL when running in the "postgres" project, else undefined. */
export function postgresUrl(): string | undefined {
  return process.env.VITEST_DB === "postgres" ? inject("postgresUrl") : undefined;
}
