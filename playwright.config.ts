import { defineConfig, devices } from "@playwright/test";
import { iphoneSafari } from "./e2e/iphone-safari";
import { E2E_APP_PASSWORD } from "./e2e/site-password";

const PORT = Number(process.env.E2E_PORT ?? 3100);
/** A second app server, with the site password set, for the sign-in tests (sign-in.spec.ts). */
const SIGN_IN_PORT = PORT + 1;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  // A failed test runs once more, and only that rerun is recorded (see `video` below). A test
  // that then passes is reported as "flaky": investigate it, don't ignore it.
  retries: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    // Passing runs record nothing; a failure leaves test-results/<test>/video.webm.
    video: "on-first-retry",
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /sign-in\.spec/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    // The phone the app is used on: an iPhone 17 Pro, with the page area Safari leaves it.
    { name: "phone", testIgnore: /sign-in\.spec/, use: { ...devices["Desktop Chrome"], ...iphoneSafari } },
    // The site password's sign-in (X4), on the phone, against the server that has it set.
    {
      name: "sign-in",
      testMatch: /sign-in\.spec/,
      use: { ...devices["Desktop Chrome"], ...iphoneSafari, baseURL: `http://localhost:${SIGN_IN_PORT}` },
    },
  ],
  webServer: [
    {
      // A fresh real Postgres for every run, reached through postgres.js as in production (see
      // e2e/server.mts). `npm run test:e2e` builds without a Google key, so the OpenStreetMap
      // fallback map is used and no paid API is called.
      command: `npx tsx e2e/server.mts ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // The same build with APP_PASSWORD set, on its own database.
      command: `npx tsx e2e/server.mts ${SIGN_IN_PORT}`,
      url: `http://localhost:${SIGN_IN_PORT}/sign-in`,
      env: { APP_PASSWORD: E2E_APP_PASSWORD },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
