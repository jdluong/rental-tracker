import { z } from "zod";

/**
 * Travel times and routes from the selected listing to destinations (D2, D3, D7, D9, D12).
 * Pure logic shared by the browser and the server: trip settings, cache keys, the Routes API
 * request and response, and how times read.
 */

export type TravelMode = "drive" | "walk" | "transit";
/** "to": from the listing to the destination. "from": from the destination to the listing. */
export type Direction = "to" | "from";
export type TripDay = "weekday" | "saturday" | "sunday";

/** D7: one set of trip settings for every route. Remembered per device. */
export interface TripSettings {
  mode: TravelMode;
  /** Driving only. */
  avoidTolls: boolean;
  /** Leave at `time`, or arrive by it. */
  timing: "depart" | "arrive";
  day: TripDay;
  /** "HH:MM", 24-hour, in the browser's time zone. */
  time: string;
  /** Which way every route goes. */
  direction: Direction;
}

/** Decided default: drive, avoid tolls, leave the listing at 9:00 AM on a weekday. */
export const DEFAULT_TRIP: TripSettings = {
  mode: "drive",
  avoidTolls: true,
  timing: "depart",
  day: "weekday",
  time: "09:00",
  direction: "to",
};

export const directionSchema = z.enum(["to", "from"]);

export const tripSettingsSchema = z.object({
  mode: z.enum(["drive", "walk", "transit"]),
  avoidTolls: z.boolean(),
  timing: z.enum(["depart", "arrive"]),
  day: z.enum(["weekday", "saturday", "sunday"]),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  direction: directionSchema,
});

/** Saved trip settings → settings, with the default for anything missing or invalid. */
export function parseTripSettings(raw: unknown): TripSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_TRIP };
  for (const key of Object.keys(DEFAULT_TRIP) as (keyof TripSettings)[]) {
    const field = tripSettingsSchema.shape[key].safeParse(obj[key]);
    if (field.success) (out as Record<string, unknown>)[key] = field.data;
  }
  return out;
}

/** D9: the checked destinations, as saved on this device. */
export function parseChecked(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string"))] : [];
}

/** A time zone the runtime knows, else UTC. */
export function validTimeZone(tz: unknown): string {
  if (typeof tz !== "string" || !tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/**
 * The part of a route's cache key that comes from the trip (D12): everything that changes the
 * answer. The time is the setting (e.g. weekday 09:00), not a date, so a cached route stays valid
 * day to day. Walking ignores the time and tolls, so those leave the key.
 */
export function tripKey(s: TripSettings, timeZone: string): string {
  if (s.mode === "walk") return ["walk", s.direction].join("|");
  return [
    s.mode,
    s.mode === "drive" && s.avoidTolls ? "notolls" : "tolls",
    s.timing,
    s.day,
    s.time,
    timeZone,
    s.direction,
  ].join("|");
}

const DAY_TEXT: Record<TripDay, string> = { weekday: "a weekday", saturday: "Saturday", sunday: "Sunday" };
const MODE_TEXT: Record<TravelMode, string> = { drive: "Drive", walk: "Walk", transit: "Transit" };

/** "9:00 AM" from "09:00". */
export function clockText(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** One line for the panel: "Drive, avoid tolls · leave 9:00 AM on a weekday". */
export function tripSummary(s: TripSettings): string {
  const mode = s.mode === "drive" && s.avoidTolls ? "Drive, avoid tolls" : MODE_TEXT[s.mode];
  if (s.mode === "walk") return mode;
  return `${mode} · ${s.timing === "depart" ? "leave" : "arrive by"} ${clockText(s.time)} on ${DAY_TEXT[s.day]}`;
}

// ---------- when the trip happens ----------

/** The wall-clock parts of an instant in a time zone. */
function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** How far a time zone is ahead of UTC at an instant, in milliseconds. */
function zoneOffset(at: number, timeZone: string): number {
  const p = zonedParts(new Date(at), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

/** A wall-clock time in a time zone → the instant. */
function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let utc = guess - zoneOffset(guess, timeZone);
  // Once more, in case the guess and the answer sit on different sides of a clock change.
  utc = guess - zoneOffset(utc, timeZone);
  return new Date(utc);
}

const MATCHES: Record<TripDay, (weekday: number) => boolean> = {
  weekday: (d) => d >= 1 && d <= 5,
  saturday: (d) => d === 6,
  sunday: (d) => d === 0,
};

/**
 * The next date matching the trip's day and time, in the user's time zone (D12): the server asks
 * Google about that date, so a cached route stays valid day to day. Always in the future.
 */
export function nextTripTime(s: Pick<TripSettings, "day" | "time">, timeZone: string, now: Date = new Date()): Date {
  const [hour, minute] = s.time.split(":").map(Number);
  const today = zonedParts(now, timeZone);
  for (let i = 0; i <= 8; i++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    if (!MATCHES[s.day](date.getUTCDay())) continue;
    const at = zonedToUtc(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hour, minute, timeZone);
    if (at.getTime() > now.getTime() + 60_000) return at;
  }
  throw new Error("No matching trip date"); // unreachable: every day kind recurs within a week
}

// ---------- Google Routes API (Compute Routes) ----------

export interface LatLngPoint {
  lat: number;
  lng: number;
}

/** A route as cached and shown: time, distance and its line on the map. */
export interface RouteResult {
  durationS: number;
  distanceM: number;
  /** Google's encoded polyline. */
  polyline: string;
  /**
   * The destination's end of the route, when a destination has no fixed place: a freeway
   * destination's entrance (or exit) for this listing (D6).
   */
  place?: LatLngPoint;
}

/** The fields Compute Routes returns; Google bills by the fields asked for. */
export const COMPUTE_ROUTES_FIELD_MASK = "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline";

const TRAVEL_MODE: Record<TravelMode, string> = { drive: "DRIVE", walk: "WALK", transit: "TRANSIT" };

/**
 * Compute Routes request body for one route. Google takes an arrival time only for transit, so
 * driving to arrive by a time uses the traffic at that time. Walking ignores the time.
 */
export function computeRoutesBody(origin: LatLngPoint, destination: LatLngPoint, s: TripSettings, when: Date) {
  const waypoint = (p: LatLngPoint) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  const body: Record<string, unknown> = {
    origin: waypoint(origin),
    destination: waypoint(destination),
    travelMode: TRAVEL_MODE[s.mode],
  };
  if (s.mode === "drive") {
    body.routingPreference = "TRAFFIC_AWARE";
    body.departureTime = when.toISOString();
    body.routeModifiers = { avoidTolls: s.avoidTolls };
  } else if (s.mode === "transit") {
    body[s.timing === "arrive" ? "arrivalTime" : "departureTime"] = when.toISOString();
  }
  return body;
}

const computeRoutesResponseSchema = z.object({
  routes: z
    .array(
      z.object({
        duration: z.string().regex(/^\d+(\.\d+)?s$/).optional(),
        distanceMeters: z.number().optional(),
        polyline: z.object({ encodedPolyline: z.string() }).optional(),
      }),
    )
    .optional(),
});

/** Compute Routes response → the first route, or null when Google found none. */
export function parseComputeRoutesResponse(json: unknown): RouteResult | null {
  const parsed = computeRoutesResponseSchema.safeParse(json);
  const route = parsed.success ? parsed.data.routes?.[0] : undefined;
  if (!route?.duration) return null;
  return {
    durationS: Math.round(parseFloat(route.duration)),
    distanceM: Math.round(route.distanceMeters ?? 0),
    polyline: route.polyline?.encodedPolyline ?? "",
  };
}

// ---------- how times read ----------

/** 754 → "13 min"; 3900 → "1 h 5 min". */
export function durationText(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Meters → "5.2 mi" (or "0.3 mi"). */
export function distanceText(meters: number): string {
  const mi = meters / 1609.344;
  return `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}
