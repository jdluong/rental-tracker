import { parseFieldValue, FieldValueError, type FieldDef, type FieldValues } from "./fields";
import { listingFactsSchema, notesSchema, LISTING_FACT_KEYS, type ListingFacts } from "./listings";

export const fieldInputName = (fieldId: string) => `field:${fieldId}`;

export type RawListingForm = Record<string, string | string[]>;

export type ListingFormResult =
  | { ok: true; facts: ListingFacts; values: FieldValues; cleared: string[]; notes: string | null }
  | { ok: false; errors: string[]; raw: RawListingForm };

/** Reads and validates the listing form: built-in facts, the collection's custom fields, and notes. */
export function parseListingForm(fd: FormData, fields: FieldDef[]): ListingFormResult {
  const raw: RawListingForm = {};
  for (const key of [...LISTING_FACT_KEYS, "notes"]) raw[key] = String(fd.get(key) ?? "");
  for (const f of fields) {
    const name = fieldInputName(f.id);
    raw[name] = f.type === "multi_choice" ? fd.getAll(name).map(String) : String(fd.get(name) ?? "");
  }

  const errors: string[] = [];
  const factsResult = listingFactsSchema.safeParse(
    Object.fromEntries(LISTING_FACT_KEYS.map((k) => [k, raw[k] as string])),
  );
  if (!factsResult.success) errors.push(...factsResult.error.issues.map((i) => i.message));

  const values: FieldValues = {};
  const cleared: string[] = [];
  for (const f of fields) {
    try {
      const v = parseFieldValue(f, raw[fieldInputName(f.id)]);
      if (v === undefined) cleared.push(f.id);
      else values[f.id] = v;
    } catch (e) {
      errors.push(e instanceof FieldValueError ? e.message : `${f.name}: invalid value`);
    }
  }

  const notes = notesSchema.safeParse(raw.notes);
  if (!notes.success) errors.push("Notes are too long (5,000 characters max)");

  if (errors.length || !factsResult.success || !notes.success) return { ok: false, errors, raw };
  return { ok: true, facts: factsResult.data, values, cleared, notes: notes.data };
}
