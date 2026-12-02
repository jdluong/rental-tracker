// Takes a screenshot of a page as it looks on the iPhone 17 Pro in Safari: laid out in Safari's page
// area and framed with its status bar and toolbar (see e2e/iphone-safari.ts).
//
//   npm run shot:phone -- [path] [out.png]
//
// The app must be running (`npm run dev`); BASE_URL overrides http://localhost:3000. For a screen
// that needs clicks first (a listing selected, a panel open), import `iphoneSafari` and
// `frameAsIphone` into a script of your own.
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { frameAsIphone, iphoneSafari } from "../e2e/iphone-safari";

const [path = "/", out = "phone-shot.png"] = process.argv.slice(2);
const base = process.env.BASE_URL ?? "http://localhost:3000";

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext(iphoneSafari)).newPage();
  await page.goto(new URL(path, base).toString(), { waitUntil: "networkidle" });
  writeFileSync(out, await frameAsIphone(browser, await page.screenshot()));
  console.log(`Saved ${out}`);
} finally {
  await browser.close();
}
