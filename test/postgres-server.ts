import type { TestProject } from "vitest/node";
import { startPostgres } from "./postgres";

declare module "vitest" {
  export interface ProvidedContext {
    /** A real Postgres server for the "postgres" test project (see test/db.ts). */
    postgresUrl: string;
  }
}

/** Vitest global setup: a real Postgres server for the database tests, or TEST_DATABASE_URL's. */
export default async function setup(project: TestProject) {
  if (process.env.TEST_DATABASE_URL) {
    project.provide("postgresUrl", process.env.TEST_DATABASE_URL);
    return;
  }
  const { url, stop } = await startPostgres();
  project.provide("postgresUrl", url);
  return stop;
}
