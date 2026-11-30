import { chmod, mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    /** A real Postgres server for the "postgres" test project (see test/db.ts). */
    postgresUrl: string;
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer().listen(0, () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

/**
 * Starts a throwaway Postgres server (the same major version as Supabase) for the database tests,
 * so they also run through postgres.js, the driver production uses. Set TEST_DATABASE_URL to use
 * a server you already have instead.
 */
export default async function setup(project: TestProject) {
  if (process.env.TEST_DATABASE_URL) {
    project.provide("postgresUrl", process.env.TEST_DATABASE_URL);
    return;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), "rental-tracker-pg-"));
  // When run as root (e.g. in a container), Postgres runs as another user, who must be able to create the data folder here.
  await chmod(root, 0o777);
  const dir = path.join(root, "data");
  const port = await freePort();
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  project.provide("postgresUrl", `postgres://postgres:postgres@127.0.0.1:${port}/postgres`);
  return async () => {
    await pg.stop();
    await rm(root, { recursive: true, force: true });
  };
}
