// Runs the built app for the end-to-end tests on a fresh, throwaway real Postgres server, through
// postgres.js as in production. Stops both when Playwright stops it.
//
// Place search (destinations, D11) and routes (D2, D3) go to a local stand-in for Google's Places
// and Routes APIs, so the app's Google code path runs without calling a paid API. Freeway entrances
// (D6) go to a stand-in for OpenStreetMap's Overpass API. Fill from text (X1) goes to a stand-in for
// the Anthropic API, with a fake key, so no test ever calls the real model.
import { spawn } from "node:child_process";
import { startPostgres } from "../test/postgres";
import { startFakePlaces } from "./fake-places";
import { startFakeAnthropic } from "./fake-anthropic";

const port = process.argv[2] ?? "3100";
const pg = await startPostgres();
const places = await startFakePlaces();
const anthropic = await startFakeAnthropic();
const app = spawn("npx", ["next", "start", "-p", port], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: pg.url,
    POSTGRES_URL: "",
    GOOGLE_MAPS_SERVER_KEY: "e2e-fake-key",
    PLACES_API_BASE_URL: places.url,
    ROUTES_API_BASE_URL: places.url,
    OVERPASS_API_URL: `${places.url}/api/interpreter`,
    ANTHROPIC_API_KEY: "e2e-fake-key",
    ANTHROPIC_BASE_URL: anthropic.url,
    ANTHROPIC_AUTH_TOKEN: "",
  },
});

let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  app.kill("SIGTERM");
  places.close();
  anthropic.close();
  await pg.stop();
  process.exit(code);
}
app.on("exit", (code) => void stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop(0));
