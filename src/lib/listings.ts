import { z } from "zod";
import { isValidIsoDate, parseNumber, parseUrl, FieldValueError } from "./fields";
import type { FieldValues } from "./fields";

export const PROPERTY_TYPES = ["apartment", "house", "condo", "townhouse", "room", "other"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  apartment: "Apartment",
  house: "House",
  condo: "Condo",
  townhouse: "Townhouse",
  room: "Room",
  other: "Other",
};

/** Built-in facts about a place: shared by every collection the listing is in. */
export interface ListingFacts {
  title: string | null;
  address: string;
  unit: string | null;
  /** Map position; optional until the map ships. */
  lat: number | null;
  lng: number | null;
  price: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  propertyType: PropertyType | null;
  availableDate: string | null;
  /** The listing's page, e.g. on Zillow. */
  url: string | null;
  description: string | null;
}

export interface Listing extends ListingFacts {
  id: string;
  /** No longer available (e.g. rented). Set from the details panel, not the form. */
  unavailable: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A listing as seen inside one collection. */
export interface CollectionListing extends Listing {
  collectionId: string;
  values: FieldValues;
  notes: string | null;
  isFavorite: boolean;
  /** Ids of this collection's labels that the listing has (F2). */
  labelIds: string[];
  addedAt: string;
  /** How many collections this listing is in, including this one. */
  collectionCount: number;
  /** Changes whenever the photo does (for cache-busting URLs); null when there's no photo. */
  photoVersion: string | null;
}

export function listingDisplayTitle(l: Pick<ListingFacts, "title" | "address" | "unit">): string {
  if (l.title?.trim()) return l.title.trim();
  return l.unit ? `${l.address} #${l.unit.replace(/^#/, "")}` : l.address;
}

/**
 * A Google Maps link for a listing's address (V5). A plain Maps URL: no API key, no charge; on a
 * phone it opens the Google Maps app. The unit is left out, since Maps searches for the building.
 */
export function listingMapsUrl(l: Pick<ListingFacts, "address" | "lat" | "lng">): string {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  const address = l.address.trim();
  url.searchParams.set("query", address || (l.lat !== null && l.lng !== null ? `${l.lat},${l.lng}` : ""));
  return url.toString();
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s));

const optionalNumber = (label: string, opts: { int?: boolean; max: number }) =>
  z.string().transform((s, ctx) => {
    const n = parseNumber(s);
    if (n === undefined) return null;
    if (Number.isNaN(n) || n < 0 || n > opts.max || (opts.int && !Number.isInteger(n))) {
      ctx.addIssue({
        code: "custom",
        message: `${label} must be ${opts.int ? "a whole number" : "a number"} from 0 to ${opts.max.toLocaleString("en-US")}`,
      });
      return z.NEVER;
    }
    return n;
  });

const coordinate = (limit: number) =>
  z.string().transform((s, ctx) => {
    if (s.trim() === "") return null;
    const n = Number(s);
    if (!Number.isFinite(n) || Math.abs(n) > limit) {
      ctx.addIssue({ code: "custom", message: "Location is invalid" });
      return z.NEVER;
    }
    return n;
  });

/** Parses the built-in part of the listing form. All inputs arrive as strings. */
export const listingFactsSchema = z.object({
  title: optionalText(120),
  address: z.string().trim().min(1, "Address is required").max(300),
  unit: optionalText(20).transform((s) => (s ? s.replace(/^#\s*/, "") : s)),
  lat: coordinate(90),
  lng: coordinate(180),
  price: optionalNumber("Price", { int: true, max: 10_000_000 }),
  beds: optionalNumber("Bedrooms", { max: 50 }),
  baths: optionalNumber("Bathrooms", { max: 50 }),
  sqft: optionalNumber("Square feet", { int: true, max: 1_000_000 }),
  propertyType: z
    .union([z.enum(PROPERTY_TYPES), z.literal("")])
    .transform((s) => (s === "" ? null : s)),
  availableDate: z.string().transform((s, ctx) => {
    const v = s.trim();
    if (v === "") return null;
    if (!isValidIsoDate(v)) {
      ctx.addIssue({ code: "custom", message: "Available date must be a valid date" });
      return z.NEVER;
    }
    return v;
  }),
  url: z.string().transform((s, ctx) => {
    const v = s.trim();
    if (v === "") return null;
    if (v.length > 2000) {
      ctx.addIssue({ code: "custom", message: "Link is too long" });
      return z.NEVER;
    }
    try {
      return parseUrl(v, "Link");
    } catch (e) {
      ctx.addIssue({ code: "custom", message: e instanceof FieldValueError ? e.message : "Invalid link" });
      return z.NEVER;
    }
  }),
  description: optionalText(10_000),
}).refine((f) => (f.lat === null) === (f.lng === null), {
  message: "Location needs both latitude and longitude",
}) satisfies z.ZodType<ListingFacts, Record<keyof ListingFacts, string>>;

export const LISTING_FACT_KEYS: (keyof ListingFacts)[] = [
  "title",
  "address",
  "unit",
  "lat",
  "lng",
  "price",
  "beds",
  "baths",
  "sqft",
  "propertyType",
  "availableDate",
  "url",
  "description",
];

export const notesSchema = optionalText(5_000);

// ---------- matching (C4; also what "Add a listing" will use with C2) ----------

/** Query parameters that only track where a click came from; they never pick a different listing. */
const TRACKING_PARAM = /^(utm_.*|fbclid|gclid|msclkid|mc_[a-z]+|ref|ref_src|referrer|source|src|share|shared)$/i;

/**
 * A listing link reduced to what identifies the page: no scheme, "www." or fragment, no
 * tracking parameters, the rest sorted, the host lower-cased and no trailing slash. Two links with
 * the same normalized form open the same listing. Null for an empty or unreadable link.
 */
export function normalizeListingUrl(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  if (!s) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  const params = [...url.searchParams].filter(([k]) => !TRACKING_PARAM.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  return `${host}${url.port ? `:${url.port}` : ""}${path}${query}`;
}

const ADDRESS_WORDS: Record<string, string> = {
  street: "st", avenue: "ave", av: "ave", boulevard: "blvd", drive: "dr", road: "rd", lane: "ln",
  place: "pl", court: "ct", terrace: "ter", parkway: "pkwy", highway: "hwy", circle: "cir", square: "sq",
  north: "n", south: "s", east: "e", west: "w", northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw",
};

/** An address in a form that ignores case, punctuation, spacing and common abbreviations. */
export function normalizeAddress(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLowerCase()
    .replace(/[.,#'’]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ADDRESS_WORDS[w] ?? w)
    .join(" ");
}

/** A unit number without "#", "Apt", "Unit" or spacing: "Apt #4B" → "4b". */
export function normalizeUnit(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLowerCase()
    .replace(/^\s*(apartment|apt|unit|suite|ste|no)\.?\s*/, "")
    .replace(/[#\s.-]/g, "");
}

export type ListingMatchReason = "url" | "address";

/**
 * The first of `others` that is the same place as `candidate`: the same normalized link, or the
 * same address and unit. Null when none is.
 */
export function findMatchingListing<T extends Pick<ListingFacts, "address" | "unit" | "url">>(
  candidate: Pick<ListingFacts, "address" | "unit" | "url">,
  others: T[],
): { listing: T; reason: ListingMatchReason } | null {
  const url = normalizeListingUrl(candidate.url);
  if (url) {
    const byUrl = others.find((o) => normalizeListingUrl(o.url) === url);
    if (byUrl) return { listing: byUrl, reason: "url" };
  }
  const address = normalizeAddress(candidate.address);
  const unit = normalizeUnit(candidate.unit);
  if (!address) return null;
  const byAddress = others.find((o) => normalizeAddress(o.address) === address && normalizeUnit(o.unit) === unit);
  return byAddress ? { listing: byAddress, reason: "address" } : null;
}
