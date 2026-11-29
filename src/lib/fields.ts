import { z } from "zod";

/**
 * Custom fields belong to one collection. Each has a stable `id` that never
 * changes, so renaming a field keeps its values. Values live in
 * collection_listings.values keyed by that id.
 */

export const FIELD_TYPES = [
  "text",
  "number",
  "money",
  "boolean",
  "choice",
  "multi_choice",
  "date",
  "url",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  money: "Money ($)",
  boolean: "Yes / no",
  choice: "Choice (one)",
  multi_choice: "Choice (several)",
  date: "Date",
  url: "Link",
};

export const fieldDefSchema = z.object({
  id: z.string().regex(/^f_[a-z0-9]{4,12}$/),
  name: z.string().trim().min(1).max(60),
  type: z.enum(FIELD_TYPES),
  options: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  visible: z.boolean().default(true),
});
export type FieldDef = z.infer<typeof fieldDefSchema>;

export const fieldDefsSchema = z.array(fieldDefSchema);

export type FieldValue = string | number | boolean | string[];
export type FieldValues = Record<string, FieldValue>;

export function hasOptions(type: FieldType): boolean {
  return type === "choice" || type === "multi_choice";
}

/** Generates a field id that is not already used in `existing`. */
export function newFieldId(existing: Iterable<string> = []): string {
  const taken = new Set(existing);
  for (;;) {
    const id = "f_" + Math.random().toString(36).slice(2, 8).padEnd(6, "0");
    if (!taken.has(id)) return id;
  }
}

/** Splits a comma- or newline-separated list of options, dropping blanks and duplicates. */
export function parseOptions(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]/)) {
    const v = part.trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  }
  return out;
}

export class FieldValueError extends Error {
  constructor(
    public fieldName: string,
    message: string,
  ) {
    super(`${fieldName}: ${message}`);
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function parseNumber(raw: string): number | undefined {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (cleaned === "") return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Converts raw form input into a stored value.
 * Returns `undefined` when the input is empty (the key is then removed).
 * Throws FieldValueError when the input is invalid for the field type.
 */
export function parseFieldValue(
  def: FieldDef,
  raw: string | string[] | null | undefined,
): FieldValue | undefined {
  if (def.type === "multi_choice") {
    const list = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((s) => s.trim()).filter(Boolean);
    if (list.length === 0) return undefined;
    const allowed = new Set(def.options ?? []);
    const bad = list.find((v) => !allowed.has(v));
    if (bad) throw new FieldValueError(def.name, `"${bad}" is not one of the options`);
    return Array.from(new Set(list));
  }

  const s = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  if (s === "") return undefined;

  switch (def.type) {
    case "text":
      if (s.length > 2000) throw new FieldValueError(def.name, "is too long (2000 characters max)");
      return s;
    case "number":
    case "money": {
      const n = parseNumber(s);
      if (n === undefined) return undefined;
      if (Number.isNaN(n)) throw new FieldValueError(def.name, "must be a number");
      return n;
    }
    case "boolean":
      if (s === "yes" || s === "true") return true;
      if (s === "no" || s === "false") return false;
      throw new FieldValueError(def.name, "must be yes or no");
    case "choice":
      if (!(def.options ?? []).includes(s))
        throw new FieldValueError(def.name, `"${s}" is not one of the options`);
      return s;
    case "date":
      if (!isValidIsoDate(s)) throw new FieldValueError(def.name, "must be a date (YYYY-MM-DD)");
      return s;
    case "url":
      return parseUrl(s, def.name);
  }
}

export function parseUrl(s: string, fieldName = "Link"): string {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new FieldValueError(fieldName, "must be a valid link");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new FieldValueError(fieldName, "must start with http:// or https://");
  return url.toString();
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});
const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatMoney(n: number): string {
  return money.format(n);
}

export function formatDate(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const d = new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Human-readable value for display. Returns "" for missing values. */
export function formatFieldValue(def: FieldDef, value: FieldValue | undefined): string {
  if (value === undefined || value === null) return "";
  switch (def.type) {
    case "money":
      return typeof value === "number" ? formatMoney(value) : String(value);
    case "number":
      return typeof value === "number" ? num.format(value) : String(value);
    case "boolean":
      return value === true ? "Yes" : value === false ? "No" : String(value);
    case "multi_choice":
      return Array.isArray(value) ? value.join(", ") : String(value);
    case "date":
      return typeof value === "string" ? formatDate(value) : String(value);
    default:
      return String(value);
  }
}

/** The raw string a form input should show for a stored value. */
export function fieldValueToInput(def: FieldDef, value: FieldValue | undefined): string | string[] {
  if (value === undefined || value === null) return def.type === "multi_choice" ? [] : "";
  if (def.type === "multi_choice") return Array.isArray(value) ? value : [String(value)];
  if (def.type === "boolean") return value === true ? "yes" : value === false ? "no" : "";
  return String(value);
}

/**
 * Applies a type change to an existing value: keeps it when still valid,
 * otherwise returns undefined so the caller can drop it.
 */
export function convertValue(def: FieldDef, value: FieldValue): FieldValue | undefined {
  try {
    const raw = Array.isArray(value)
      ? value
      : typeof value === "boolean"
        ? value
          ? "yes"
          : "no"
        : String(value);
    return parseFieldValue(def, raw);
  } catch {
    return undefined;
  }
}
