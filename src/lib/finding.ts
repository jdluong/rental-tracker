import { z } from "zod";
import { formatFieldValue, isValidIsoDate, parseNumber, type FieldDef } from "./fields";
import { labelsOf, type LabelDef } from "./labels";
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS, type CollectionListing } from "./listings";

/**
 * Finding listings in a collection (S1 filter and sort, S2 search). Everything happens in the
 * browser on the collection's listings; the list and the map both show the result.
 */

export type AttrKind = "number" | "date" | "options" | "boolean" | "text";
type Value = number | string | boolean | string[] | null;

/** Something a listing can be filtered or sorted by: a built-in fact or one of the collection's fields. */
export interface Attr {
  /** Stable key: a built-in name ("price", "added", ...) or "f:<field id>". */
  key: string;
  name: string;
  kind: AttrKind;
  money?: boolean;
  /** For "options": the values and how to show them. */
  options?: { value: string; label: string }[];
  /** Whether the filter panel offers it (text is only searched and sorted). */
  filterable: boolean;
  value: (l: CollectionListing) => Value;
  /** What it sorts by, when finer than `value` (e.g. the full time, not just the day). */
  sortValue?: (l: CollectionListing) => Value;
}

/** The attributes for a collection: built-in facts, then its visible custom fields in order. */
export function attributes(fields: FieldDef[]): Attr[] {
  const builtIn: Attr[] = [
    { key: "price", name: "Rent", kind: "number", money: true, filterable: true, value: (l) => l.price },
    { key: "beds", name: "Bedrooms", kind: "number", filterable: true, value: (l) => l.beds },
    { key: "baths", name: "Bathrooms", kind: "number", filterable: true, value: (l) => l.baths },
    { key: "sqft", name: "Sq ft", kind: "number", filterable: true, value: (l) => l.sqft },
    {
      key: "propertyType",
      name: "Type",
      kind: "options",
      options: PROPERTY_TYPES.map((t) => ({ value: t, label: PROPERTY_TYPE_LABELS[t] })),
      filterable: true,
      value: (l) => l.propertyType,
    },
    { key: "available", name: "Available", kind: "date", filterable: true, value: (l) => l.availableDate },
    {
      key: "added",
      name: "Date added",
      kind: "date",
      filterable: true,
      value: (l) => l.addedAt.slice(0, 10),
      sortValue: (l) => l.addedAt,
    },
    {
      key: "created",
      name: "Date created",
      kind: "date",
      filterable: true,
      value: (l) => l.createdAt.slice(0, 10),
      sortValue: (l) => l.createdAt,
    },
  ];
  const custom = fields
    .filter((f) => f.visible)
    .map((f): Attr => {
      const raw = (l: CollectionListing) => l.values[f.id] ?? null;
      const base = { key: `f:${f.id}`, name: f.name };
      switch (f.type) {
        case "number":
        case "money":
          return { ...base, kind: "number", money: f.type === "money", filterable: true, value: (l) => num(raw(l)) };
        case "date":
          return { ...base, kind: "date", filterable: true, value: (l) => str(raw(l)) };
        case "boolean":
          return { ...base, kind: "boolean", filterable: true, value: (l) => (typeof raw(l) === "boolean" ? raw(l) : null) };
        case "choice":
        case "multi_choice":
          return {
            ...base,
            kind: "options",
            options: (f.options ?? []).map((o) => ({ value: o, label: o })),
            filterable: true,
            value: (l) => {
              const v = raw(l);
              return Array.isArray(v) ? v : typeof v === "string" ? v : null;
            },
          };
        default:
          return { ...base, kind: "text", filterable: false, value: (l) => str(raw(l)) };
      }
    });
  return [...builtIn, ...custom];
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);

// ---------- state ----------

const rangeSchema = z.object({ min: z.string().optional(), max: z.string().optional() });

export const findStateSchema = z.object({
  query: z.string().default(""),
  favoritesOnly: z.boolean().default(false),
  /** Show listings with any of these labels. */
  labelIds: z.array(z.string()).default([]),
  /** Include listings that are no longer available in filtered results (L6). */
  showUnavailable: z.boolean().default(false),
  ranges: z.record(z.string(), rangeSchema).default({}),
  options: z.record(z.string(), z.array(z.string())).default({}),
  booleans: z.record(z.string(), z.boolean()).default({}),
  sort: z
    .object({ key: z.string(), dir: z.enum(["asc", "desc"]) })
    .default({ key: "added", dir: "desc" }),
});
export type FindState = z.infer<typeof findStateSchema>;

export const DEFAULT_FIND: FindState = findStateSchema.parse({});

/** Reads saved state, falling back to the defaults for anything missing or malformed. */
export function readFindState(raw: unknown): FindState {
  const parsed = findStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_FIND;
}

/** How many filters are set (search and sort aren't counted). */
export function activeFilterCount(s: FindState): number {
  return (
    (s.favoritesOnly ? 1 : 0) +
    (s.labelIds.length ? 1 : 0) +
    Object.values(s.ranges).filter((r) => r.min?.trim() || r.max?.trim()).length +
    Object.values(s.options).filter((o) => o.length > 0).length +
    Object.keys(s.booleans).length
  );
}

/** Whether a search or any filter narrows the list. */
export const isNarrowed = (s: FindState) => s.query.trim() !== "" || activeFilterCount(s) > 0;

/** The state with every filter and the search cleared; the sort stays. */
export const clearedFindState = (s: FindState): FindState => ({ ...DEFAULT_FIND, sort: s.sort });

// ---------- search (S2) ----------

/**
 * The text a listing is searched by: title, address, visible field values, labels, notes and
 * description. Hidden fields are left out, as everywhere else they'd show.
 */
export function searchText(l: CollectionListing, fields: FieldDef[], labels: LabelDef[]): string {
  return [
    l.title,
    l.address,
    l.unit,
    ...fields.filter((f) => f.visible).map((f) => formatFieldValue(f, l.values[f.id])),
    ...labelsOf(labels, l.labelIds).map((x) => x.name),
    l.notes,
    l.description,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

/** Every word of the query must appear somewhere (case-insensitive). */
export function matchesQuery(text: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => text.includes(w));
}

// ---------- filter (S1) ----------

function bound(kind: AttrKind, raw: string | undefined): number | string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  if (kind === "date") return isValidIsoDate(s) ? s : undefined;
  const n = parseNumber(s);
  return n === undefined || Number.isNaN(n) ? undefined : n;
}

function passesFilters(l: CollectionListing, s: FindState, attrs: Map<string, Attr>): boolean {
  if (s.favoritesOnly && !l.isFavorite) return false;
  if (s.labelIds.length && !s.labelIds.some((id) => l.labelIds.includes(id))) return false;
  for (const [key, r] of Object.entries(s.ranges)) {
    const a = attrs.get(key);
    if (!a || (a.kind !== "number" && a.kind !== "date")) continue;
    const min = bound(a.kind, r.min);
    const max = bound(a.kind, r.max);
    if (min === undefined && max === undefined) continue;
    const v = a.value(l);
    if (v === null || typeof v === "boolean" || Array.isArray(v)) return false;
    if (min !== undefined && v < min) return false;
    if (max !== undefined && v > max) return false;
  }
  for (const [key, wanted] of Object.entries(s.options)) {
    const a = attrs.get(key);
    if (!a || a.kind !== "options" || wanted.length === 0) continue;
    const v = a.value(l);
    const have = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
    if (!have.some((x) => wanted.includes(x))) return false;
  }
  for (const [key, wanted] of Object.entries(s.booleans)) {
    const a = attrs.get(key);
    if (!a || a.kind !== "boolean") continue;
    if (a.value(l) !== wanted) return false;
  }
  return true;
}

// ---------- sort (S1) ----------

function compareValues(a: Value, b: Value): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  const sa = Array.isArray(a) ? a.join(", ") : String(a);
  const sb = Array.isArray(b) ? b.join(", ") : String(b);
  return sa.localeCompare(sb, "en", { sensitivity: "base", numeric: true });
}

const isMissing = (v: Value) => v === null || (Array.isArray(v) && v.length === 0);

/** The words for each sort direction, e.g. "Low to high" for rent, "Newest first" for dates. */
export function directionLabel(kind: AttrKind, dir: "asc" | "desc"): string {
  const words: Record<AttrKind, [string, string]> = {
    number: ["Low to high", "High to low"],
    date: ["Oldest first", "Newest first"],
    text: ["A to Z", "Z to A"],
    options: ["A to Z", "Z to A"],
    boolean: ["No first", "Yes first"],
  };
  return words[kind][dir === "asc" ? 0 : 1];
}

// ---------- all together ----------

/**
 * The listings to show, in order: searched, filtered and sorted. Listings missing the sort value
 * come after those with one, and listings no longer available always come last. While a search
 * or filter is on, listings no longer available are left out unless `showUnavailable` is set.
 * Ties keep the given order (newest added first).
 */
export function findListings(
  listings: CollectionListing[],
  s: FindState,
  fields: FieldDef[],
  labels: LabelDef[],
): CollectionListing[] {
  const attrs = new Map(attributes(fields).map((a) => [a.key, a]));
  const narrowed = isNarrowed(s);
  const kept = listings.filter(
    (l) =>
      (!narrowed || s.showUnavailable || !l.unavailable) &&
      passesFilters(l, s, attrs) &&
      matchesQuery(searchText(l, fields, labels), s.query),
  );
  const sortAttr = attrs.get(s.sort.key) ?? attrs.get("added")!;
  const dir = attrs.has(s.sort.key) ? s.sort.dir : "desc";
  const position = new Map(listings.map((l, i) => [l.id, i]));
  return [...kept].sort((a, b) => {
    if (a.unavailable !== b.unavailable) return a.unavailable ? 1 : -1;
    const by = sortAttr.sortValue ?? sortAttr.value;
    const va = by(a);
    const vb = by(b);
    const ma = isMissing(va);
    const mb = isMissing(vb);
    if (ma !== mb) return ma ? 1 : -1;
    if (!ma && !mb) {
      const c = compareValues(va, vb);
      if (c !== 0) return dir === "asc" ? c : -c;
    }
    return position.get(a.id)! - position.get(b.id)!;
  });
}
