// A stand-in for Google Places Text Search (New), POST /v1/places:searchText, for the e2e tests.
// Any query finds two places named after it ("<query>" and "<query> Annex"), so tests can use
// unique names; a query containing "nowhere" finds nothing. Places sit near the search's bias.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Body = {
  textQuery?: string;
  locationBias?: {
    circle?: { center: { latitude: number; longitude: number } };
    rectangle?: { low: { latitude: number; longitude: number }; high: { latitude: number; longitude: number } };
  };
};

function near(body: Body): { latitude: number; longitude: number } {
  const c = body.locationBias?.circle?.center;
  if (c) return c;
  const r = body.locationBias?.rectangle;
  if (r) return { latitude: (r.low.latitude + r.high.latitude) / 2, longitude: (r.low.longitude + r.high.longitude) / 2 };
  return { latitude: 37.77, longitude: -122.42 };
}

export async function startFakePlaces(): Promise<{ url: string; close: () => void }> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method !== "POST" || req.url !== "/v1/places:searchText" || !req.headers["x-goog-api-key"]) {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(raw || "{}") as Body;
      const q = (body.textQuery ?? "").trim();
      const at = near(body);
      const places = /nowhere/i.test(q)
        ? []
        : [q, `${q} Annex`].map((name, i) => ({
            id: `fake-${i}-${name}`,
            displayName: { text: name },
            formattedAddress: `${10 + i} Example St, Testville, CA`,
            location: { latitude: at.latitude + 0.01 * (i + 1), longitude: at.longitude + 0.01 },
            primaryType: i === 0 ? "grocery_store" : "gym",
          }));
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(places.length ? { places } : {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}
