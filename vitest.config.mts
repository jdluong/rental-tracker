import { defineConfig } from "vitest/config";
import path from "node:path";

const alias = {
  "@": path.resolve(import.meta.dirname, "src"),
  // `server-only` throws outside React Server Components; tests run in plain Node.
  "server-only": path.resolve(import.meta.dirname, "test/server-only-stub.ts"),
};

/** Tests that touch the database. They run on both drivers. */
const databaseTests = [
  "test/repo.test.ts",
  "test/photos.test.ts",
  "test/favorites.test.ts",
  "test/labels.test.ts",
  "test/destinations-db.test.ts",
  "test/routes-db.test.ts",
  "test/routes-action.test.ts",
  "test/copy.test.ts",
  "test/watch-db.test.ts",
];

export default defineConfig({
  resolve: { alias },
  test: {
    testTimeout: 30_000,
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["test/**/*.test.{ts,tsx}"],
          // Logic and database tests run in Node. Component tests opt into a browser-like DOM
          // with a `// @vitest-environment jsdom` comment at the top of the file.
          environment: "node",
          setupFiles: ["test/setup.ts"],
          testTimeout: 30_000,
        },
      },
      {
        // The database tests again, on real Postgres through postgres.js, as in production.
        resolve: { alias },
        test: {
          name: "postgres",
          include: databaseTests,
          environment: "node",
          setupFiles: ["test/setup.ts"],
          globalSetup: ["test/postgres-server.ts"],
          env: { VITEST_DB: "postgres" },
          testTimeout: 30_000,
        },
      },
    ],
  },
});
