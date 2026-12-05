// X1: fill a listing from pasted text. The pure half: what the model is asked for, and how its
// answer is checked before it reaches the form. The model call itself is in fill-from-text-service.ts.
import { fieldValueToInput, parseFieldValue, type FieldDef } from "./fields";
import { fieldInputName, type RawListingForm } from "./listing-form";
import { listingFactsSchema, PROPERTY_TYPES } from "./listings";

/**
 * Pasted text beyond this is cut off before it is sent (about 15,000 tokens): enough for a whole
 * listing page's visible text (X4), not just its description.
 */
export const MAX_PASTED_TEXT = 60_000;

/** Description holds at most this much (listingFactsSchema). */
const DESCRIPTION_MAX = 10_000;

/** The built-in facts the model may fill. Location comes from the address search; notes are the user's own. */
export const EXTRACTED_FACT_KEYS = [
  "address",
  "unit",
  "title",
  "price",
  "beds",
  "baths",
  "sqft",
  "propertyType",
  "availableDate",
  "url",
  "description",
] as const;
export type ExtractedFactKey = (typeof EXTRACTED_FACT_KEYS)[number];

const FACT_HINTS: Record<ExtractedFactKey, string> = {
  address: "street address with city, state and ZIP when given, without the unit",
  unit: "unit or apartment number, e.g. 4B",
  title: "the building's or community's name, only if the text names one",
  price: "monthly rent in US dollars, digits only",
  beds: "bedrooms as a number; 0 for a studio",
  baths: "bathrooms as a number, e.g. 1.5",
  sqft: "interior square feet, digits only",
  propertyType: `one of ${PROPERTY_TYPES.join(", ")}`,
  availableDate: "move-in date as YYYY-MM-DD",
  url: "the listing's web address",
  description:
    "the listing's own description, copied word for word: the paragraphs written about this place. Not the page's menus, buttons, photo captions, fact lists, other listings, ads or reviews",
};

/**
 * The JSON schema the model's answer must follow. Its shape is fixed (key/value lists with the
 * keys as enums), so it stays within the API's schema limits however many fields a collection has.
 */
export function extractionSchema(fields: FieldDef[]): Record<string, unknown> {
  const item = (keyName: string, keys: readonly string[], value: Record<string, unknown>) => ({
    type: "array",
    items: {
      type: "object",
      additionalProperties: false,
      required: [keyName, "value" in value ? "value" : "values"],
      properties: { [keyName]: { type: "string", enum: keys }, ...value },
    },
  });
  const properties: Record<string, unknown> = {
    facts: item("key", EXTRACTED_FACT_KEYS, { value: { type: "string" } }),
  };
  if (fields.length) properties.fields = item("id", fields.map((f) => f.id), { values: { type: "array", items: { type: "string" } } });
  return { type: "object", additionalProperties: false, required: Object.keys(properties), properties };
}

export const EXTRACTION_SYSTEM_PROMPT = `You read text that someone pasted about one rental listing (its description, or all the visible text of its page on a listing site) and pull out facts for a form.

Report only what the text states or clearly implies. A whole page also holds menus, buttons, other listings and ads: use only what is about this listing. Leave out anything it doesn't mention rather than guessing; an empty list is a fine answer. Never make up an address, a price or a date.

Answer with "facts" (built-in facts, each a key and a value written as plain text) and, when the user lists custom fields, "fields" (each a field id and its values). For a custom field:
- text: one value, copied or briefly summarized from the text
- number or money: one value, digits only (no $ or commas)
- yes/no: one value, "yes" or "no"
- choice (one): one value, exactly one of the listed options
- choice (several): every listed option that applies, each exactly as listed
- date: one value, YYYY-MM-DD
- link: one value, a full URL`;

const TYPE_HINTS: Record<FieldDef["type"], string> = {
  text: "text",
  number: "number",
  money: "money",
  boolean: "yes/no",
  choice: "choice (one)",
  multi_choice: "choice (several)",
  date: "date",
  url: "link",
};

/** The user turn: today's date (for "available Jan 1"), the fields to fill and the pasted text. */
export function extractionPrompt(text: string, fields: FieldDef[], today: string): string {
  const facts = EXTRACTED_FACT_KEYS.map((k) => `- ${k}: ${FACT_HINTS[k]}`).join("\n");
  const custom = fields.length
    ? fields
        .map((f) => {
          const options = f.options?.length ? `; options: ${f.options.map((o) => JSON.stringify(o)).join(", ")}` : "";
          return `- ${f.id}: "${f.name}", ${TYPE_HINTS[f.type]}${options}`;
        })
        .join("\n")
    : "(none)";
  return `Today is ${today}.

Built-in facts:
${facts}

Custom fields:
${custom}

<listing_text>
${text.slice(0, MAX_PASTED_TEXT)}
</listing_text>`;
}

/**
 * Checks the model's answer against the form's own schemas and turns it into form input values,
 * keyed by input name (e.g. "price", "field:f_ab12cd"). Anything that doesn't fit its field is
 * dropped, as are keys the answer shouldn't have. Values come out as the form would show them.
 */
export function extractionToForm(answer: unknown, fields: FieldDef[]): RawListingForm {
  const out: RawListingForm = {};
  if (!answer || typeof answer !== "object") return out;
  const { facts, fields: found } = answer as { facts?: unknown; fields?: unknown };

  for (const entry of Array.isArray(facts) ? facts : []) {
    const key = entry?.key as ExtractedFactKey;
    if (!EXTRACTED_FACT_KEYS.includes(key) || typeof entry.value !== "string" || key in out) continue;
    const raw =
      key === "propertyType"
        ? entry.value.trim().toLowerCase()
        : key === "description"
          ? entry.value.trim().slice(0, DESCRIPTION_MAX)
          : entry.value;
    const parsed = listingFactsSchema.shape[key].safeParse(raw);
    if (parsed.success && parsed.data !== null) out[key] = String(parsed.data);
  }

  const byId = new Map(fields.map((f) => [f.id, f]));
  for (const entry of Array.isArray(found) ? found : []) {
    const def = byId.get(entry?.id);
    const name = def && fieldInputName(def.id);
    if (!def || !name || name in out || !Array.isArray(entry.values)) continue;
    const values = (entry.values as unknown[]).filter((v): v is string => typeof v === "string");
    try {
      const value = parseFieldValue(def, def.type === "multi_choice" ? matchOptions(def, values) : matchOption(def, values[0]));
      if (value !== undefined) out[name] = fieldValueToInput(def, value);
    } catch {
      // Doesn't fit the field (e.g. a choice that isn't one of its options): leave the field alone.
    }
  }
  return out;
}

/** The field's own spelling of an option, matched without regard to case (the API doesn't guarantee it). */
function matchOption(def: FieldDef, value: string | undefined): string | undefined {
  if (value === undefined || (def.type !== "choice" && def.type !== "boolean")) return value;
  const v = value.trim().toLowerCase();
  if (def.type === "boolean") return v;
  return def.options?.find((o) => o.toLowerCase() === v) ?? value;
}

/** For several-choice fields, keeps the values that are options and drops the rest. */
function matchOptions(def: FieldDef, values: string[]): string[] {
  const options = new Map((def.options ?? []).map((o) => [o.toLowerCase(), o]));
  return values.flatMap((v) => options.get(v.trim().toLowerCase()) ?? []);
}

const isEmpty = (v: string | string[] | undefined) => (Array.isArray(v) ? v.length === 0 : !v?.trim());

/**
 * Puts what the text gave into the form: only into empty inputs, never over a value already
 * there. The description is the listing's own, as the model copied it out (X4: never the whole
 * pasted page). Returns the new form values and the names of the inputs that were filled (to mark
 * them "From text").
 */
export function mergeFilled(current: RawListingForm, found: RawListingForm): { raw: RawListingForm; filled: string[] } {
  const raw = { ...current };
  const filled: string[] = [];
  for (const [name, value] of Object.entries(found)) {
    if (!isEmpty(current[name]) || isEmpty(value)) continue;
    raw[name] = value;
    filled.push(name);
  }
  return { raw, filled };
}
