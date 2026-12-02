// A stand-in for the Google APIs the server calls, for the e2e tests.
//
// Places Text Search (New), POST /v1/places:searchText: any query finds two places named after it
// ("<query>" and "<query> Annex"), so tests can use unique names; a query containing "nowhere"
// finds nothing. Places sit just north-east of the search's bias.
//
// Routes (Compute Routes), POST /directions/v2:computeRoutes: a straight line between the two
// points. Driving north takes 12 min and south 14 min, so a listing → destination route (places
// sit north of the listing) reads "12 min" and the way back "14 min"; walking takes 40 min and
// transit 25 min.
//
// Overpass (OpenStreetMap), POST /api/interpreter (D6): a freeway going north has an on-ramp that
// joins it just north of the point asked about (so the drive there reads "12 min") and an off-ramp
// leaving it just south. Going south (or east or west), there's no entrance anywhere near.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { encodePolyline } from "../src/lib/polyline";

type LatLngBody = { location: { latLng: { latitude: number; longitude: number } } };
type RoutesBody = { origin: LatLngBody; destination: LatLngBody; travelMode: string };

function fakeRoute(body: RoutesBody) {
  const a = body.origin.location.latLng;
  const b = body.destination.location.latLng;
  const minutes = body.travelMode === "WALK" ? 40 : body.travelMode === "TRANSIT" ? 25 : b.latitude > a.latitude ? 12 : 14;
  return {
    routes: [
      {
        duration: `${minutes * 60}s`,
        distanceMeters: 8369,
        polyline: {
          encodedPolyline: encodePolyline([
            { lat: a.latitude, lng: a.longitude },
            { lat: b.latitude, lng: b.longitude },
          ]),
        },
      },
    ],
  };
}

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

function fakeOverpass(raw: string) {
  const query = new URLSearchParams(raw).get("data") ?? "";
  const around = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(query);
  if (!around || !query.includes('[direction="north"]')) return { elements: [] };
  const [lat, lng] = [Number(around[1]), Number(around[2])];
  return {
    elements: [
      { type: "node", id: 1 },
      { type: "node", id: 2 },
      // On-ramp: its last node (on the freeway) is the entrance.
      { type: "way", id: 10, nodes: [5, 1], geometry: [{ lat: lat + 0.004, lon: lng }, { lat: lat + 0.006, lon: lng }] },
      // Off-ramp: its first node is on the freeway.
      { type: "way", id: 11, nodes: [2, 6], geometry: [{ lat: lat - 0.006, lon: lng }, { lat: lat - 0.004, lon: lng }] },
    ],
  };
}

export async function startFakePlaces(): Promise<{ url: string; close: () => void }> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method === "POST" && req.url === "/api/interpreter") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(fakeOverpass(raw)));
        return;
      }
      if (req.method === "POST" && req.url === "/directions/v2:computeRoutes" && req.headers["x-goog-api-key"]) {
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(fakeRoute(JSON.parse(raw))));
        return;
      }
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
