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
