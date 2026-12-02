import { describe, expect, it } from "vitest";
import { freewayOverpassQuery, matchFreeways, nearestFreewayPoint } from "@/lib/freeways";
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
    expect(names("SR 2 S")).toEqual(["2 S"]);
    expect(names("Route 2 north")).toEqual(["2 N"]);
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

  it("D6: freeway names, with a freeway word; a name on two freeways offers both", () => {
    expect(names("San Diego Fwy S")).toEqual(["405 S"]);
    expect(names("santa monica freeway east")).toEqual(["10 E"]);
    expect(names("Ventura Fwy")).toEqual(["101 N", "101 S", "134 E", "134 W"]);
    // Without a freeway word, a name is a place ("San Diego" the city).
    expect(names("San Diego")).toEqual([]);
  });

  it("D6: an address or a number that isn't a freeway is left to place search", () => {
    for (const q of ["405 Main St", "405 m", "123", "123 N", "Main St", "", "north", "fwy"]) {
      expect(names(q), q).toEqual([]);
    }
  });

  it("D6: each option names its freeway in full for its row and for Google Maps (D15)", () => {
    const [f] = matchFreeways("405 S");
    expect(f).toMatchObject({ number: "405", networks: ["US:I"], direction: "S", label: "I-405 South" });
    expect(matchFreeways("110 N")[0].label).toBe("I-110 / CA-110 North");
    const url = new URL(googleMapsUrl({ name: "405 S", address: "I-405 South", lat: null, lng: null, placeId: null, freeway: f }));
    expect(url.searchParams.get("query")).toBe("I-405 South");
  });
});

describe("D6: finding a listing's nearest entrance", () => {
  const listing = { lat: 34.02, lng: -118.41 };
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
  const far = { nodes: [10, 1], at: [[34.05, -118.4], [34.06, -118.4]] as [number, number][] };
  const near = { nodes: [11, 12, 2], at: [[34.021, -118.41], [34.022, -118.41], [34.025, -118.41]] as [number, number][] };
  const exit = { nodes: [3, 13], at: [[34.019, -118.41], [34.018, -118.41]] as [number, number][] };

  it("D6: the nearest point where a ramp joins the freeway, in a straight line", () => {
    expect(nearestFreewayPoint(overpass([far, near, exit]), listing, "entrance")).toEqual({ lat: 34.025, lng: -118.41 });
  });

  it("D6: for trips from the destination, the nearest point where a ramp leaves the freeway", () => {
    expect(nearestFreewayPoint(overpass([far, near, exit]), listing, "exit")).toEqual({ lat: 34.019, lng: -118.41 });
  });

  it("D6: a ramp drawn backwards (oneway=-1) is read in its direction of travel", () => {
    const backwards = { nodes: [2, 12, 11], at: [...near.at].reverse(), oneway: "-1" };
    expect(nearestFreewayPoint(overpass([far, backwards]), listing, "entrance")).toEqual({ lat: 34.025, lng: -118.41 });
  });

  it("D6: a ramp on the freeway at both ends is neither; none at all means none", () => {
    const both = { nodes: [1, 2], at: [[34.03, -118.41], [34.04, -118.41]] as [number, number][] };
    expect(nearestFreewayPoint(overpass([both]), listing, "entrance")).toBeNull();
    expect(nearestFreewayPoint({ elements: [] }, listing, "entrance")).toBeNull();
    expect(nearestFreewayPoint("not json", listing, "entrance")).toBeNull();
  });

  it("D6: the Overpass query asks for that freeway, in that direction, near the listing", () => {
    const q = freewayOverpassQuery({ number: "110", networks: ["US:I", "US:CA"], direction: "S" }, listing);
    expect(q).toContain('[ref="110"][network~"^(US\\:I|US\\:CA)$"]');
    expect(q).toContain('[direction="south"]');
    expect(q).toContain('way(r.all:"south")');
    expect(q).toContain("(around:5000,34.020000,-118.410000)");
  });
});
