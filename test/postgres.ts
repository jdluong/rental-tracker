import { chmod, mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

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
 * Starts a throwaway Postgres server (the same major version as Supabase) in a temporary folder.
 * Used by the database tests and the end-to-end tests, so both go through postgres.js, the driver
 * production uses.
 */
export async function startPostgres(): Promise<{ url: string; stop: () => Promise<void> }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "rental-tracker-pg-"));
  // When run as root (e.g. in a container), Postgres runs as another user, who must be able to
  // create the data folder here.
  await chmod(root, 0o777);
  const port = await freePort();
  const pg = new EmbeddedPostgres({
    databaseDir: path.join(root, "data"),
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    stop: async () => {
      await pg.stop();
      await rm(root, { recursive: true, force: true });
    },
  };
}
