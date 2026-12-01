import { describe, expect, it } from "vitest";
import {
  computeRoutesBody,
  DEFAULT_TRIP,
  distanceText,
  durationText,
  nextTripTime,
  parseChecked,
  parseComputeRoutesResponse,
  parseTripSettings,
  tripKey,
  tripSummary,
  validTimeZone,
  type TripSettings,
} from "@/lib/routes";
import { decodePolyline, encodePolyline } from "@/lib/polyline";
import { isRouteHighlighted, pathMidpoint, routeLabelName, routeLineName, routeLineStyle } from "@/components/map/types";

const trip = (over: Partial<TripSettings> = {}): TripSettings => ({ ...DEFAULT_TRIP, ...over });
const LA = "America/Los_Angeles";

describe("D7: trip settings", () => {
  it("defaults to driving, avoiding tolls, leaving the listing at 9:00 AM on a weekday", () => {
    expect(parseTripSettings(undefined)).toEqual({
      mode: "drive",
      avoidTolls: true,
      timing: "depart",
      day: "weekday",
      time: "09:00",
      direction: "to",
    });
  });

  it("keeps saved settings, and replaces only the ones that aren't valid", () => {
    expect(
      parseTripSettings({ mode: "transit", avoidTolls: false, timing: "arrive", day: "sunday", time: "25:00", direction: "up" }),
    ).toEqual({ mode: "transit", avoidTolls: false, timing: "arrive", day: "sunday", time: "09:00", direction: "to" });
  });

  it("reads as one line", () => {
    expect(tripSummary(DEFAULT_TRIP)).toBe("Drive, avoid tolls · leave 9:00 AM on a weekday");
    expect(tripSummary(trip({ mode: "transit", timing: "arrive", time: "17:30", day: "saturday" }))).toBe(
      "Transit · arrive by 5:30 PM on Saturday",
    );
    expect(tripSummary(trip({ mode: "walk" }))).toBe("Walk");
    expect(tripSummary(trip({ avoidTolls: false, time: "00:05" }))).toBe("Drive · leave 12:05 AM on a weekday");
  });
});

describe("D9: checked destinations", () => {
  it("reads the saved ids, ignoring anything else", () => {
    expect(parseChecked(["a", "b", "a", 3, null])).toEqual(["a", "b"]);
    expect(parseChecked({ a: true })).toEqual([]);
    expect(parseChecked(undefined)).toEqual([]);
  });
});

describe("D12: route cache keys", () => {
  const key = (over: Partial<TripSettings> = {}, tz = LA) => tripKey(trip(over), tz);

  it("differ by everything that changes the route", () => {
    const keys = [
      key(),
      key({ mode: "transit" }),
      key({ avoidTolls: false }),
      key({ timing: "arrive" }),
      key({ day: "saturday" }),
      key({ time: "08:30" }),
      key({ direction: "from" }),
      key({}, "America/New_York"),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("ignore what doesn't change the route: tolls off the road, the time on foot", () => {
    expect(key({ mode: "transit", avoidTolls: true })).toBe(key({ mode: "transit", avoidTolls: false }));
    expect(key({ mode: "walk", time: "07:00", day: "sunday" })).toBe(key({ mode: "walk" }));
    expect(key({ mode: "walk", direction: "from" })).not.toBe(key({ mode: "walk" }));
  });

  it("an unknown time zone falls back to UTC", () => {
    expect(validTimeZone("Mars/Olympus")).toBe("UTC");
    expect(validTimeZone(undefined)).toBe("UTC");
    expect(validTimeZone(LA)).toBe(LA);
  });
});

describe("D12: the next matching trip date", () => {
  it("is the next weekday at the trip's time, in the user's time zone", () => {
    // Friday Dec 4, 2026, 10:00 in Los Angeles (UTC-8): today's 9:00 has passed, so Monday.
    const friday = new Date("2026-12-04T18:00:00Z");
    expect(nextTripTime(trip(), LA, friday).toISOString()).toBe("2026-12-07T17:00:00.000Z");
    // Monday 8:00: later today.
    const monday = new Date("2026-12-07T16:00:00Z");
    expect(nextTripTime(trip(), LA, monday).toISOString()).toBe("2026-12-07T17:00:00.000Z");
  });

  it("can be a Saturday or Sunday", () => {
    const tuesday = new Date("2026-12-01T20:00:00Z");
    expect(nextTripTime(trip({ day: "saturday", time: "14:30" }), LA, tuesday).toISOString()).toBe(
      "2026-12-05T22:30:00.000Z",
    );
    expect(nextTripTime(trip({ day: "sunday" }), "UTC", tuesday).toISOString()).toBe("2026-12-06T09:00:00.000Z");
  });

  it("follows daylight saving time", () => {
    // Clocks in Los Angeles go forward on Sunday Mar 14, 2027: Monday 9:00 is UTC-7.
    const saturday = new Date("2027-03-13T20:00:00Z");
    expect(nextTripTime(trip(), LA, saturday).toISOString()).toBe("2027-03-15T16:00:00.000Z");
  });

  it("uses the date in the user's time zone, not UTC's", () => {
    // Saturday 23:00 UTC is still Saturday 15:00 in Los Angeles: Sunday 9:00 there is tomorrow.
    const now = new Date("2026-12-05T23:00:00Z");
    expect(nextTripTime(trip({ day: "sunday" }), LA, now).toISOString()).toBe("2026-12-06T17:00:00.000Z");
  });
});

describe("D2/D7: Google Routes requests", () => {
  const listing = { lat: 37.76, lng: -122.43 };
  const gym = { lat: 37.78, lng: -122.41 };
  const when = new Date("2026-12-07T17:00:00Z");

  it("driving uses traffic at the trip's time and avoids tolls when asked", () => {
    expect(computeRoutesBody(listing, gym, trip(), when)).toEqual({
      origin: { location: { latLng: { latitude: 37.76, longitude: -122.43 } } },
      destination: { location: { latLng: { latitude: 37.78, longitude: -122.41 } } },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_AWARE",
      departureTime: "2026-12-07T17:00:00.000Z",
      routeModifiers: { avoidTolls: true },
    });
    expect(computeRoutesBody(listing, gym, trip({ avoidTolls: false }), when).routeModifiers).toEqual({
      avoidTolls: false,
    });
  });

  it("transit can arrive by a time; walking has no time", () => {
    const transit = computeRoutesBody(listing, gym, trip({ mode: "transit", timing: "arrive" }), when);
    expect(transit).toMatchObject({ travelMode: "TRANSIT", arrivalTime: "2026-12-07T17:00:00.000Z" });
    expect(transit).not.toHaveProperty("routingPreference");
    expect(transit).not.toHaveProperty("routeModifiers");
    const walk = computeRoutesBody(listing, gym, trip({ mode: "walk" }), when);
    expect(walk).toEqual({ origin: expect.anything(), destination: expect.anything(), travelMode: "WALK" });
  });

  it("reads the route's time, distance and line", () => {
    expect(
      parseComputeRoutesResponse({
        routes: [{ duration: "754s", distanceMeters: 8369, polyline: { encodedPolyline: "abc" } }],
      }),
    ).toEqual({ durationS: 754, distanceM: 8369, polyline: "abc" });
  });

  it("no route (or an unexpected answer) reads as none", () => {
    expect(parseComputeRoutesResponse({})).toBeNull();
    expect(parseComputeRoutesResponse({ routes: [] })).toBeNull();
    expect(parseComputeRoutesResponse({ routes: [{ duration: "soon" }] })).toBeNull();
    expect(parseComputeRoutesResponse("nope")).toBeNull();
  });
});

describe("D2: how travel times read", () => {
  it("in minutes, then hours and minutes", () => {
    expect(durationText(754)).toBe("13 min");
    expect(durationText(20)).toBe("1 min");
    expect(durationText(3600)).toBe("1 h");
    expect(durationText(3900)).toBe("1 h 5 min");
  });

  it("distances in miles", () => {
    expect(distanceText(8369)).toBe("5.2 mi");
    expect(distanceText(482)).toBe("0.3 mi");
    expect(distanceText(40_000)).toBe("25 mi");
  });
});

describe("D3: route lines", () => {
  it("decodes Google's encoded polylines", () => {
    // Google's documented example.
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]);
    expect(encodePolyline([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }])).toBe(
      "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
    );
  });

  it("stops at a malformed polyline instead of inventing points", () => {
    expect(decodePolyline("_p~iF~ps|U_ulL")).toEqual([{ lat: 38.5, lng: -120.2 }]);
    expect(decodePolyline("")).toEqual([]);
  });

  it("each line and its time label are named after the destination and direction", () => {
    expect(routeLineName({ title: "Gym", direction: "to" })).toBe("Route to Gym");
    expect(routeLineName({ title: "Gym", direction: "from" })).toBe("Route from Gym");
    expect(routeLabelName({ title: "Gym", direction: "to", label: "12 min" })).toBe("12 min to Gym");
    expect(routeLabelName({ title: "Gym", direction: "from", label: "1 h 5 min" })).toBe("1 h 5 min from Gym");
  });

  it("faint routes stay easy to see, and the highlighted one stands out from them", () => {
    const faint = routeLineStyle(false);
    const bold = routeLineStyle(true);
    expect(faint.opacity).toBeGreaterThanOrEqual(0.5);
    expect(faint.weight).toBeGreaterThanOrEqual(5);
    expect(bold.weight).toBeGreaterThan(faint.weight);
    expect(bold.opacity).toBeGreaterThan(faint.opacity);
    expect(bold.zIndex).toBeGreaterThan(faint.zIndex);
  });

  it("a route is highlighted when pressed in the panel or pointed at", () => {
    expect(isRouteHighlighted({ id: "a", highlighted: false }, null)).toBe(false);
    expect(isRouteHighlighted({ id: "a", highlighted: false }, "a")).toBe(true);
    expect(isRouteHighlighted({ id: "a", highlighted: false }, "b")).toBe(false);
    expect(isRouteHighlighted({ id: "a", highlighted: true }, "b")).toBe(true);
  });

  it("the time label sits halfway along the route, by distance", () => {
    expect(pathMidpoint([{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }])).toEqual({ lat: 0, lng: 1 });
    // A short first leg and a long second one: halfway is on the second leg.
    expect(
      pathMidpoint([
        { lat: 0, lng: 0 },
        { lat: 0, lng: 1 },
        { lat: 0, lng: 5 },
      ]),
    ).toEqual({ lat: 0, lng: 2.5 });
    expect(pathMidpoint([{ lat: 1, lng: 1 }])).toEqual({ lat: 1, lng: 1 });
  });
});
