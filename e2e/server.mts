// Runs the built app for the end-to-end tests on a fresh, throwaway real Postgres server, through
// postgres.js as in production. Stops both when Playwright stops it.
//
// Place search (destinations, D11) and routes (D2, D3) go to a local stand-in for Google's Places
// and Routes APIs, so the app's Google code path runs without calling a paid API. Fill from text (X1)
// goes to a stand-in for the Anthropic API, with a fake key, so no test ever calls the real model.
//
// The property manager watch (W3) reads a stand-in for the managers' sites, fed by the saved pages in
// test/fixtures/watch, so no test ever touches a live site.
//
// The app is built with its empty map centered on Palms, Los Angeles (see test:e2e in package.json),
// so listings placed in tests have real freeway entrances nearby (D6).
import { spawn } from "node:child_process";
import { startPostgres } from "../test/postgres";
import { startFakePlaces } from "./fake-places";
import { startFakeAnthropic } from "./fake-anthropic";
import { fakeSitesPort, startFakeSites } from "./fake-sites";

const port = process.argv[2] ?? "3100";
const pg = await startPostgres();
const places = await startFakePlaces();
const anthropic = await startFakeAnthropic();
const sites = await startFakeSites(fakeSitesPort(Number(port)));
const app = spawn("npx", ["next", "start", "-p", port], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: pg.url,
    POSTGRES_URL: "",
    GOOGLE_MAPS_SERVER_KEY: "e2e-fake-key",
    PLACES_API_BASE_URL: places.url,
    ROUTES_API_BASE_URL: places.url,
    ANTHROPIC_API_KEY: "e2e-fake-key",
    ANTHROPIC_BASE_URL: anthropic.url,
    ANTHROPIC_AUTH_TOKEN: "",
    WATCH_BASE_URL: sites.url,
  },
});

let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  app.kill("SIGTERM");
  places.close();
  anthropic.close();
  sites.close();
  await pg.stop();
  process.exit(code);
}
app.on("exit", (code) => void stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop(0));
