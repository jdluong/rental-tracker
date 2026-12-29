// A stand-in for the property managers' sites (W1), for the e2e tests. The app asks for
// <this server>/<host>/<path> (WATCH_BASE_URL) and gets the real pages saved in test/fixtures/watch.
//
// - LA Management answers with a Cloudflare challenge, so one site is always "blocked".
// - Every photo is the same small house.
// - A test puts a unit of its own on Stern's page with POST /test-units {address, unit, amenities}:
//   once a unit is added or deleted it never comes back, so tests can't share one.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

/** Next to the app's own port, so tests can reach it. */
export const fakeSitesPort = (appPort: number) => appPort + 20;

export interface TestUnit {
  address: string;
  /** Default: in-unit laundry. */
  amenities?: string;
}

const page = (name: string) => readFileSync(`test/fixtures/watch/${name}.html`, "utf8");
const CARD = '<div class="listing-item result';

/** A copy of a real matching card (11155 Huston St, 2 bd / 2 ba, $3,295) with its own id and address. */
function sternCard(stern: string, unit: TestUnit): string {
  const card = stern.split(CARD).find((c) => c.includes("11155 Huston St - 301"))!;
  const id = /\/listings\/detail\/([\w-]+)/.exec(card)![1];
  return (
    CARD +
    card
      .replaceAll(id, randomUUID())
      .replaceAll("11155 Huston St - 301, North Hollywood, CA 91601", unit.address)
      .replace(/(Amenities:<\/span>)[^<]*/, `$1 ${unit.amenities ?? "In Unit Washer &amp; Dryer"}`)
      .replace(/(js-listing-description">)[^<]*/, "$1")
  );
}

export async function startFakeSites(port: number): Promise<{ url: string; close: () => void }> {
  const stern = page("stern-listings");
  const cards: string[] = [];
  const server = createServer((req, res) => {
    const html = (body: string, status = 200) =>
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" }).end(body);
    const path = req.url ?? "/";
    if (req.method === "POST" && path === "/test-units") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        cards.push(sternCard(stern, JSON.parse(raw) as TestUnit));
        res.writeHead(204).end();
      });
      return;
    }
    const cwpUnit = /^\/rentcwp\.com\/apartment-for-rent\/[^/]+\/(\d+)$/.exec(path)?.[1];
    if (cwpUnit) return html(page(`cwp-unit-${cwpUnit}`));
    if (path === "/rentcwp.com/apartments-for-rent") return html(page("cwp-listings"));
    if (path === "/sternproperty.appfolio.com/listings") return html(stern.replace(CARD, cards.join("") + CARD));
    if (path === "/rstrents.com/search") return html(page("rst-search"));
    if (path.startsWith("/www.lamanagement.org/")) return html("<title>Just a moment...</title>", 403);
    if (/^\/(rentcwp\.com\/pictures|images\.cdn\.appfolio\.com|cdn\.it49\.com)\//.test(path)) {
      return res.writeHead(200, { "Content-Type": "image/png" }).end(readFileSync("e2e/fixtures/house.png"));
    }
    return html("Not found", 404);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}
