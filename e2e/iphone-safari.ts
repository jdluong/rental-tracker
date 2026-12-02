// The phone the app is used on: an iPhone 17 Pro in iOS 26 Safari, measured from real screenshots.
// The screen is 402×874pt. Safari gives the page 402×714 of it: from 62pt below the top (status bar
// and Dynamic Island) to 776pt, where its floating toolbar area begins (three pills at 792–840pt).
// The page is laid out in that area only, so `100dvh`, percentages and the map all size to it.
//
// The e2e "phone" project uses `iphoneSafari` (in Chromium: this checks sizes and layout, not
// Safari's own rendering), and `npm run shot:phone` frames screenshots with `frameAsIphone`.
import type { Browser } from "@playwright/test";

export const IPHONE_SCREEN = { width: 402, height: 874 };
/** Where the page sits on the screen. */
export const IPHONE_PAGE = { top: 62, height: 714 };

/** Playwright context options that lay the page out the way Safari does on the phone. */
export const iphoneSafari = {
  viewport: { width: IPHONE_SCREEN.width, height: IPHONE_PAGE.height },
  screen: IPHONE_SCREEN,
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
};

/**
 * Wraps a screenshot of the page (taken with `iphoneSafari`) in a drawn status bar and Safari
 * toolbar, so it looks the way the phone shows it. Returns the framed PNG.
 */
export async function frameAsIphone(browser: Browser, png: Buffer): Promise<Buffer> {
  const page = await browser.newPage({ viewport: IPHONE_SCREEN, deviceScaleFactor: 3 });
  const pill = (left: number, width: number) =>
    `<span style="position:absolute;left:${left}px;top:16px;width:${width}px;height:48px;border-radius:24px;background:rgba(150,150,150,.55)"></span>`;
  await page.setContent(`<!doctype html><html><body style="margin:0;width:${IPHONE_SCREEN.width}px;height:${IPHONE_SCREEN.height}px;position:relative;background:#fff;font-family:-apple-system,system-ui,sans-serif;overflow:hidden">
    <div style="position:absolute;top:0;left:0;right:0;height:${IPHONE_PAGE.top}px">
      <span style="position:absolute;left:46px;top:20px;font-weight:600;font-size:17px">9:41</span>
      <span style="position:absolute;left:50%;top:11px;transform:translateX(-50%);width:124px;height:36px;border-radius:18px;background:#000"></span>
      <span style="position:absolute;right:30px;top:22px;font-size:12px;font-weight:600">▂▄▆ ◠ ▭</span>
    </div>
    <img src="data:image/png;base64,${png.toString("base64")}" style="position:absolute;top:${IPHONE_PAGE.top}px;left:0;width:${IPHONE_SCREEN.width}px;height:${IPHONE_PAGE.height}px">
    <div style="position:absolute;left:0;right:0;top:${IPHONE_PAGE.top + IPHONE_PAGE.height}px;bottom:0;background:#fff">
      ${pill(34, 48)}${pill(90, 222)}${pill(320, 48)}
      <span style="position:absolute;left:50%;bottom:8px;transform:translateX(-50%);width:140px;height:5px;border-radius:3px;background:#000"></span>
    </div>
  </body></html>`);
  const framed = await page.screenshot();
  await page.close();
  return framed;
}
