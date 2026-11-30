// Runs the built app for the end-to-end tests on a fresh, throwaway real Postgres server, through
// postgres.js as in production. Stops both when Playwright stops it.
import { spawn } from "node:child_process";
import { startPostgres } from "../test/postgres";

const port = process.argv[2] ?? "3100";
const pg = await startPostgres();
const app = spawn("npx", ["next", "start", "-p", port], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: pg.url, POSTGRES_URL: "" },
});

let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  app.kill("SIGTERM");
  await pg.stop();
  process.exit(code);
}
app.on("exit", (code) => void stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop(0));
