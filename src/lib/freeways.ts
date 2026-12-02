import { z } from "zod";

/**
 * Freeway entrances (D6): a destination like "405 N" resolves, for each listing, to the nearest
 * point where a ramp joins that freeway in that direction (from OpenStreetMap ramps extracted
 * ahead of time, see FreewayRamps).
 *
 * The freeways are a fixed list in code, not database data: it ships with the page, so the add
 * search recognizes a freeway as it's typed with no request, and changes only with the code. Saved
 * destinations keep their own copy of what they need (FreewayRef), so editing this list never
 * breaks one.
 */

export type FreewayDirection = "N" | "S" | "E" | "W";

/** OpenStreetMap route networks: Interstate, US route, California state route. */
export type FreewayNetwork = "US:I" | "US:US" | "US:CA";

export interface Freeway {
  /** The route number, as signed: "405". */
  number: string;
  /** Some freeways change systems along the way (the 110 is I-110 south of the 10, CA-110 north). */
  networks: FreewayNetwork[];
  directions: [FreewayDirection, FreewayDirection];
  /** Names, without "Freeway": "San Diego". */
  names: string[];
}

const NS: [FreewayDirection, FreewayDirection] = ["N", "S"];
const EW: [FreewayDirection, FreewayDirection] = ["E", "W"];

/** Southern California's freeways. */
export const FREEWAYS: Freeway[] = [
  { number: "2", networks: ["US:CA"], directions: NS, names: ["Glendale"] },
  { number: "5", networks: ["US:I"], directions: NS, names: ["Golden State", "Santa Ana"] },
  { number: "10", networks: ["US:I"], directions: EW, names: ["Santa Monica", "San Bernardino"] },
  { number: "14", networks: ["US:CA"], directions: NS, names: ["Antelope Valley"] },
  { number: "15", networks: ["US:I"], directions: NS, names: ["Escondido", "Ontario"] },
  { number: "22", networks: ["US:CA"], directions: EW, names: ["Garden Grove"] },
  { number: "55", networks: ["US:CA"], directions: NS, names: ["Costa Mesa"] },
  { number: "57", networks: ["US:CA"], directions: NS, names: ["Orange"] },
  { number: "60", networks: ["US:CA"], directions: EW, names: ["Pomona", "Moreno Valley"] },
  { number: "71", networks: ["US:CA"], directions: NS, names: ["Chino Valley"] },
  { number: "90", networks: ["US:CA"], directions: EW, names: ["Marina"] },
  { number: "91", networks: ["US:CA"], directions: EW, names: ["Artesia", "Gardena", "Riverside"] },
  { number: "101", networks: ["US:US"], directions: NS, names: ["Hollywood", "Ventura"] },
  { number: "105", networks: ["US:I"], directions: EW, names: ["Century", "Glenn Anderson"] },
  { number: "110", networks: ["US:I", "US:CA"], directions: NS, names: ["Harbor", "Pasadena", "Arroyo Seco"] },
  { number: "118", networks: ["US:CA"], directions: EW, names: ["Ronald Reagan", "Simi Valley"] },
  { number: "134", networks: ["US:CA"], directions: EW, names: ["Ventura"] },
  { number: "170", networks: ["US:CA"], directions: NS, names: ["Hollywood"] },
  { number: "210", networks: ["US:I", "US:CA"], directions: EW, names: ["Foothill"] },
  { number: "215", networks: ["US:I"], directions: NS, names: ["Escondido"] },
  { number: "405", networks: ["US:I"], directions: NS, names: ["San Diego"] },
  { number: "605", networks: ["US:I"], directions: NS, names: ["San Gabriel River"] },
  { number: "710", networks: ["US:I"], directions: NS, names: ["Long Beach"] },
];

/** What a saved freeway destination needs, kept with it (not a reference into FREEWAYS). */
export const freewayRefSchema = z.object({
  number: z.string().regex(/^\d{1,4}$/),
  networks: z.array(z.enum(["US:I", "US:US", "US:CA"])).min(1).max(3),
  direction: z.enum(["N", "S", "E", "W"]),
});
export type FreewayRef = z.output<typeof freewayRefSchema>;

/** A freeway the add search offers (D6). */
export interface FreewayOption extends FreewayRef {
  /** The name it's saved under: "405 N". */
  name: string;
  /** Spelled out, for its row and for Google Maps: "I-405 South". */
  label: string;
  /**
   * The query clearly asks for a freeway (a direction or a word like "fwy"): its rows go above the
   * place results. A bare number ("405") may be the start of an address: they go below.
   */
  strong: boolean;
}

const DIRECTION_WORDS: Record<FreewayDirection, string[]> = {
  N: ["north", "northbound", "nb"],
  S: ["south", "southbound", "sb"],
  E: ["east", "eastbound", "eb"],
  W: ["west", "westbound", "wb"],
};
const DIRECTION_TEXT: Record<FreewayDirection, string> = { N: "North", S: "South", E: "East", W: "West" };
const NETWORK_PREFIX: Record<FreewayNetwork, string> = { "US:I": "I", "US:US": "US", "US:CA": "CA" };

/** Words that say "freeway": with one of them, a query clearly asks for a freeway. */
const FREEWAY_WORDS = new Set(["freeway", "freeways", "fwy", "highway", "hwy", "expressway", "parkway", "pkwy"]);
/** Words that only describe what's wanted. */
const ENTRANCE_WORDS = new Set(["entrance", "entrances", "entry", "onramp", "onramps", "ramp", "ramps", "on"]);
/** Route-system prefixes ("I-405", "US 101", "SR 2", "Route 2"), and "the" ("the 405"). */
const PREFIX_WORDS = new Set(["i", "interstate", "us", "ca", "sr", "state", "route", "rte", "the"]);

/** The direction a word (or the start of one, while typing) names, if any. */
function directionOf(word: string): FreewayDirection | null {
  for (const [dir, words] of Object.entries(DIRECTION_WORDS) as [FreewayDirection, string[]][]) {
    if (word === dir.toLowerCase() || words.some((w) => w.startsWith(word))) return dir;
  }
  return null;
}

const byNumber = new Map(FREEWAYS.map((f) => [f.number, f]));

/** "I-405 South"; "I-110 / CA-110 North" for a freeway in two systems. */
export function freewayLabel(f: Pick<FreewayRef, "number" | "networks" | "direction">): string {
  return `${f.networks.map((n) => `${NETWORK_PREFIX[n]}-${f.number}`).join(" / ")} ${DIRECTION_TEXT[f.direction]}`;
}

function options(f: Freeway, dirs: FreewayDirection[], strong: boolean): FreewayOption[] {
  return dirs.map((direction) => ({
    number: f.number,
    networks: f.networks,
    direction,
    name: `${f.number} ${direction}`,
    label: freewayLabel({ ...f, direction }),
    strong,
  }));
}

/**
 * The freeways a search query asks for (D6), matched by a fixed pattern, no model: a known freeway's
 * number or name, an optional direction (before or after) and optional words like "fwy", "onramp",
 * "I-" or "the". "405 N", "I-405 south", "the 10 east", "101 NB", "SB 405", "san diego fwy s".
 * A bare number offers both directions; a direction the freeway doesn't have ("10 north") does too.
 * Anything else in the query ("405 Main St") means it isn't a freeway.
 */
export function matchFreeways(query: string): FreewayOption[] {
  const words = query
    .toLowerCase()
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return [];

  let freewayWord = false;
  const rest: string[] = [];
  for (const w of words) {
    if (FREEWAY_WORDS.has(w)) freewayWord = true;
    else if (!ENTRANCE_WORDS.has(w) && !PREFIX_WORDS.has(w)) rest.push(w);
  }

  // A direction: a direction word (or "n", "s"...) at the start or the end.
  let direction: FreewayDirection | null = null;
  const take = (i: number) => {
    const d = rest.length > 1 ? directionOf(rest[i]) : null;
    if (d) {
      direction = d;
      rest.splice(i, 1);
    }
    return d;
  };
  if (!take(rest.length - 1)) take(0);

  // What's left must be a known freeway's number, or (with a freeway word) one of its names.
  let found: Freeway[] = [];
  if (rest.length === 1 && /^\d+$/.test(rest[0])) {
    const f = byNumber.get(rest[0]);
    if (f) found = [f];
  } else if (freewayWord && rest.length > 0) {
    const name = rest.join(" ");
    found = FREEWAYS.filter((f) => f.names.some((n) => n.toLowerCase() === name));
  }
  if (found.length === 0) return [];

  const strong = freewayWord || direction !== null;
  return found.flatMap((f) => {
    const dir = direction as FreewayDirection | null;
    return options(f, dir && f.directions.includes(dir) ? [dir] : f.directions, strong);
  });
}

// ---------- finding the entrance (OpenStreetMap ramps, extracted ahead of time) ----------

/** How far from the listing to look for an entrance. */
export const FREEWAY_SEARCH_RADIUS_M = 5000;

/** Which point to find: where a ramp joins the freeway (to it), or where one leaves it (from it). */
export type FreewayEnd = "entrance" | "exit";

/** [lat, lng], rounded to 5 decimals (about 1 m). */
export type RampPoint = [number, number];

/**
 * Every point where a ramp joins (entrance) or leaves (exit) each freeway in each direction, by
 * freeway number. Extracted once from OpenStreetMap by `npm run freeways:extract` and kept in
 * `freeway-ramps.json`, so finding a listing's entrance needs no request to a public server.
 */
export interface FreewayRamps {
  generatedAt: string;
  freeways: Record<string, Partial<Record<FreewayDirection, { entrances: RampPoint[]; exits: RampPoint[] }>>>;
}

/** The area the ramps are extracted for: Southern California, Santa Barbara to the border. */
export const SOCAL_BOUNDS = { south: 32.5, west: -120.0, north: 35.1, east: -114.4 };

const OSM_DIRECTION: Record<FreewayDirection, string> = { N: "north", S: "south", E: "east", W: "west" };

/**
 * The Overpass query for a freeway's ramps in one direction within an area: the freeway's ways
 * (from a route per direction, `direction=south`, or one route with "south" roles), their nodes,
 * and the ramps (`motorway_link`) that touch them.
 */
export function freewayOverpassQuery(
  f: Pick<FreewayRef, "number" | "networks" | "direction">,
  b: { south: number; west: number; north: number; east: number } = SOCAL_BOUNDS,
) {
  const network = f.networks.map((n) => n.replace(":", "\\:")).join("|");
  const bbox = `(${b.south},${b.west},${b.north},${b.east})`;
  const route = `rel[type=route][route=road][ref="${f.number}"][network~"^(${network})$"]`;
  const dir = OSM_DIRECTION[f.direction];
  return [
    "[out:json][timeout:180];",
    `${route}[direction="${dir}"]->.dir;`,
    `${route}[!direction]->.all;`,
    `(way(r.dir)${bbox};way(r.all:"${dir}")${bbox};)->.fw;`,
    "node(w.fw)->.fn;",
    "way(bn.fn)[highway=motorway_link]->.links;",
    ".fn out ids;",
    ".links out body geom;",
  ].join("\n");
}

const overpassSchema = z.object({
  elements: z.array(
    z.union([
      z.object({ type: z.literal("node"), id: z.number() }),
      z.object({
        type: z.literal("way"),
        id: z.number(),
        nodes: z.array(z.number()),
        geometry: z.array(z.object({ lat: z.number(), lon: z.number() }).nullable()),
        tags: z.record(z.string(), z.string()).optional(),
      }),
      z.object({ type: z.string() }).passthrough(),
    ]),
  ),
});

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

/**
 * From an Overpass answer, the points where a ramp joins the freeway (entrances: the ramp's last
 * node is on it) and leaves it (exits: its first node is). Ramps from other freeways count: the
 * point is where you're on this one. A ramp on the freeway at both ends is neither. Throws when the
 * answer isn't an Overpass answer.
 */
export function rampPoints(json: unknown): { entrances: RampPoint[]; exits: RampPoint[] } {
  const data = overpassSchema.parse(json);
  const freewayNodes = new Set<number>();
  const entrances = new Map<string, RampPoint>();
  const exits = new Map<string, RampPoint>();
  for (const e of data.elements) if (e.type === "node" && "id" in e) freewayNodes.add(e.id as number);
  for (const e of data.elements) {
    if (e.type !== "way" || !("nodes" in e)) continue;
    const w = e as { nodes: number[]; geometry: ({ lat: number; lon: number } | null)[]; tags?: Record<string, string> };
    const reversed = w.tags?.oneway === "-1";
    const nodes = reversed ? [...w.nodes].reverse() : w.nodes;
    const geometry = reversed ? [...w.geometry].reverse() : w.geometry;
    if (nodes.length < 2 || geometry.length !== nodes.length) continue;
    const first = freewayNodes.has(nodes[0]);
    const last = freewayNodes.has(nodes[nodes.length - 1]);
    const add = (to: Map<string, RampPoint>, p: { lat: number; lon: number } | null) => {
      if (!p) return;
      const point: RampPoint = [round5(p.lat), round5(p.lon)];
      to.set(point.join(","), point);
    };
    if (last && !first) add(entrances, geometry[geometry.length - 1]);
    if (first && !last) add(exits, geometry[0]);
  }
  const sorted = (m: Map<string, RampPoint>) => [...m.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { entrances: sorted(entrances), exits: sorted(exits) };
}

/** Distance in meters between two points (haversine). */
export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * A listing's nearest entrance onto a freeway in its direction (or exit off it), in a straight
 * line, within the search radius; null when there's none (or the freeway isn't in the data).
 */
export function nearestRampPoint(
  ramps: FreewayRamps,
  f: Pick<FreewayRef, "number" | "direction">,
  from: { lat: number; lng: number },
  end: FreewayEnd,
  radiusM = FREEWAY_SEARCH_RADIUS_M,
): { lat: number; lng: number } | null {
  const points = ramps.freeways[f.number]?.[f.direction]?.[end === "entrance" ? "entrances" : "exits"] ?? [];
  let best: { lat: number; lng: number; m: number } | null = null;
  for (const [lat, lng] of points) {
    const m = metersBetween(from, { lat, lng });
    if (m <= radiusM && (!best || m < best.m)) best = { lat, lng, m };
  }
  return best && { lat: best.lat, lng: best.lng };
}

/** A freeway destination's category: shown as "Freeway entrance" (see categoryText). */
export const FREEWAY_CATEGORY = "freeway_entrance";
