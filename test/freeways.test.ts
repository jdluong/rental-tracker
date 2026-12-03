import { describe, expect, it } from "vitest";
import { freewayOverpassQuery, matchFreeways, nearestRampPoint, rampPoints, type FreewayRamps } from "@/lib/freeways";
import { googleMapsUrl } from "@/lib/destinations";

const names = (q: string) => matchFreeways(q).map((f) => f.name);

describe("D6: recognizing a freeway in the add search", () => {
  it("D6: a number and a direction, written many ways", () => {
    for (const q of [
      "405 N",
      "405 n",
      "405N",
      "405 north",
      "405 northbound",
      "405 NB",
      "N 405",
      "northbound 405",
      "I-405 N",
      "I405 N",
      "i 405 north",
      "Interstate 405 N",
      "the 405 north",
      "405 N fwy",
      "405 north freeway",
      "405 n onramp",
      "405 N on-ramp",
      "405 N on ramp",
      "405 N entrance",
      "405 nor",
    ]) {
      expect(names(q), q).toEqual(["405 N"]);
    }
    expect(names("the 10 east")).toEqual(["10 E"]);
    expect(names("US-101 SB")).toEqual(["101 S"]);
    expect(names("Route 101 north")).toEqual(["101 N"]);
    expect(names("hwy 5 s")).toEqual(["5 S"]);
  });

  it("D6: no direction, or one the freeway doesn't have, offers both of its directions", () => {
    expect(names("405")).toEqual(["405 N", "405 S"]);
    expect(names("I-10")).toEqual(["10 E", "10 W"]);
    expect(names("10 north")).toEqual(["10 E", "10 W"]);
  });

  it("D6: a direction or a freeway word puts the rows above the place results; a bare number below", () => {
    expect(matchFreeways("405 N")[0].strong).toBe(true);
    expect(matchFreeways("405 fwy")[0].strong).toBe(true);
    expect(matchFreeways("405")[0].strong).toBe(false);
    expect(matchFreeways("I-405")[0].strong).toBe(false);
  });

  it("D6: freeway names, with a freeway word", () => {
    expect(names("San Diego Fwy S")).toEqual(["405 S"]);
    expect(names("santa monica freeway east")).toEqual(["10 E"]);
    expect(names("Ventura Fwy")).toEqual(["101 N", "101 S"]);
    // Without a freeway word, a name is a place ("San Diego" the city).
    expect(names("San Diego")).toEqual([]);
  });

  it("D6: an address or a number that isn't a freeway is left to place search", () => {
    // A freeway that isn't in the list (no ramps extracted for it) isn't offered either.
    for (const q of ["405 Main St", "405 m", "123", "123 N", "Main St", "", "north", "fwy", "110 N", "Harbor Fwy"]) {
      expect(names(q), q).toEqual([]);
    }
  });

  it("D6: each option names its freeway in full for its row and for Google Maps (D15)", () => {
    const [f] = matchFreeways("405 S");
    expect(f).toMatchObject({ number: "405", networks: ["US:I"], direction: "S", label: "I-405 South" });
    expect(matchFreeways("101 N")[0].label).toBe("US-101 North");
    const url = new URL(googleMapsUrl({ name: "405 S", address: "I-405 South", lat: null, lng: null, placeId: null, freeway: f }));
    expect(url.searchParams.get("query")).toBe("I-405 South");
  });
});

describe("D6: extracting ramps from OpenStreetMap", () => {
  // Freeway nodes 1–3; ramps as OpenStreetMap draws them, in their direction of travel.
  const overpass = (ways: { nodes: number[]; at: [number, number][]; oneway?: string }[]) => ({
    elements: [
      ...[1, 2, 3].map((id) => ({ type: "node", id })),
      ...ways.map((w, i) => ({
        type: "way",
        id: 100 + i,
        nodes: w.nodes,
        geometry: w.at.map(([lat, lon]) => ({ lat, lon })),
        tags: { highway: "motorway_link", ...(w.oneway ? { oneway: w.oneway } : {}) },
      })),
    ],
  });
  const onRamp = { nodes: [11, 12, 2], at: [[34.021, -118.41], [34.022, -118.41], [34.0250001, -118.41]] as [number, number][] };
  const offRamp = { nodes: [3, 13], at: [[34.019, -118.41], [34.018, -118.41]] as [number, number][] };

  it("D6: an entrance is where a ramp joins the freeway; an exit, where one leaves it", () => {
    expect(rampPoints(overpass([onRamp, offRamp]))).toEqual({
      entrances: [[34.025, -118.41]],
      exits: [[34.019, -118.41]],
    });
  });

  it("D6: a ramp drawn backwards (oneway=-1) is read in its direction of travel", () => {
    const backwards = { nodes: [2, 12, 11], at: [...onRamp.at].reverse(), oneway: "-1" };
    expect(rampPoints(overpass([backwards])).entrances).toEqual([[34.025, -118.41]]);
  });

  it("D6: a ramp on the freeway at both ends, or at neither, is neither", () => {
    const both = { nodes: [1, 2], at: [[34.03, -118.41], [34.04, -118.41]] as [number, number][] };
    const neither = { nodes: [20, 21], at: [[34.05, -118.41], [34.06, -118.41]] as [number, number][] };
    expect(rampPoints(overpass([both, neither]))).toEqual({ entrances: [], exits: [] });
  });

  it("D6: an answer that isn't from Overpass is refused, not read as no ramps", () => {
    expect(() => rampPoints("Too many requests")).toThrow();
  });

  it("D6: the query asks for that freeway in that direction, within Southern California", () => {
    const q = freewayOverpassQuery({ number: "110", networks: ["US:I", "US:CA"], direction: "S" });
    expect(q).toContain('[ref="110"][network~"^(US\\:I|US\\:CA)$"]');
    expect(q).toContain('[direction="south"]');
    expect(q).toContain('way(r.all:"south")');
    expect(q).toContain("(32.5,-120,35.1,-114.4)");
  });
});

describe("D6: finding a listing's nearest entrance", () => {
  const listing = { lat: 34.02, lng: -118.41 };
  const ramps: FreewayRamps = {
    generatedAt: "2026-12-02",
    freeways: {
      "405": {
        // About 5.6 km, 0.6 km and 1.1 km from the listing.
        N: { entrances: [[34.07, -118.41], [34.025, -118.41], [34.03, -118.41]], exits: [[34.019, -118.41]] },
        S: { entrances: [[34.1, -118.41]], exits: [] },
      },
    },
  };
  const n405 = { number: "405", direction: "N" as const };

  it("D6: the nearest entrance in a straight line", () => {
    expect(nearestRampPoint(ramps, n405, listing, "entrance")).toEqual({ lat: 34.025, lng: -118.41 });
  });

  it("D6: for trips from the destination, the nearest exit", () => {
    expect(nearestRampPoint(ramps, n405, listing, "exit")).toEqual({ lat: 34.019, lng: -118.41 });
  });

  it("D6: looks up to 5 miles away: a ramp about 7 km off is found, one about 8.3 km off isn't", () => {
    const at = (lat: number): FreewayRamps => ({
      generatedAt: "2026-12-02",
      freeways: { "110": { N: { entrances: [[lat, -118.41]], exits: [] } } },
    });
    const n110 = { number: "110", direction: "N" as const };
    expect(nearestRampPoint(at(34.083), n110, listing, "entrance")).toEqual({ lat: 34.083, lng: -118.41 });
    expect(nearestRampPoint(at(34.095), n110, listing, "entrance")).toBeNull();
  });

  it("D6: none within 5 miles, or a freeway or direction not in the data, is none", () => {
    expect(nearestRampPoint(ramps, { number: "405", direction: "S" }, listing, "entrance")).toBeNull();
    expect(nearestRampPoint(ramps, { number: "605", direction: "N" }, listing, "entrance")).toBeNull();
    expect(nearestRampPoint(ramps, { number: "405", direction: "S" }, listing, "exit")).toBeNull();
  });
});

describe("D6: the extracted Southern California ramps", () => {
  it("D6: a listing in Palms has a 405 South entrance within reach", async () => {
    const data = (await import("@/lib/freeway-ramps.json")).default as unknown as FreewayRamps;
    const palms = { lat: 34.0202, lng: -118.4136 };
    expect(nearestRampPoint(data, { number: "405", direction: "S" }, palms, "entrance")).not.toBeNull();
    expect(nearestRampPoint(data, { number: "405", direction: "N" }, palms, "exit")).not.toBeNull();
  });

  it("D6: every freeway in the list has entrances in both directions", async () => {
    const { FREEWAYS } = await import("@/lib/freeways");
    const data = (await import("@/lib/freeway-ramps.json")).default as unknown as FreewayRamps;
    const missing = FREEWAYS.flatMap((f) =>
      f.directions.filter((d) => !data.freeways[f.number]?.[d]?.entrances.length).map((d) => `${f.number} ${d}`),
    );
    expect(missing).toEqual([]);
  });
});
