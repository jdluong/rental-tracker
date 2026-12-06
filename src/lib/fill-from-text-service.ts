import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { FieldDef } from "./fields";
import type { RawListingForm } from "./listing-form";
import {
  EXTRACTION_SYSTEM_PROMPT,
  extractionPrompt,
  extractionSchema,
  extractionToForm,
  MAX_PASTED_TEXT,
} from "./fill-from-text";

/** A small, cheap model is plenty for pulling facts out of a listing's text. */
export const FILL_MODEL = "claude-haiku-5-5";

/** X1 is available only with a server key. Never NEXT_PUBLIC_: the key must not reach the browser. */
export function fillFromTextAvailable(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export class FillFromTextError extends Error {}

/** The part of the SDK client this uses, so tests can pass a stand-in. */
export type MessagesClient = Pick<Anthropic["messages"], "create">;

function defaultClient(): MessagesClient {
  // Reads ANTHROPIC_API_KEY (and ANTHROPIC_BASE_URL, which only the e2e tests set) from the environment.
  return new Anthropic({ timeout: 45_000, maxRetries: 1 }).messages;
}

/**
 * One model call: reads the pasted text with the collection's field definitions and returns the
 * values found, as form inputs, already checked against each field's type and options.
 */
export async function fillFromText(
  text: string,
  fields: FieldDef[],
  { client = defaultClient(), today = new Date().toISOString().slice(0, 10) }: { client?: MessagesClient; today?: string } = {},
): Promise<RawListingForm> {
  const pasted = text.trim().slice(0, MAX_PASTED_TEXT);
  if (!pasted) throw new FillFromTextError("Paste the listing's text first.");
  if (!fillFromTextAvailable()) throw new FillFromTextError("Fill from text needs ANTHROPIC_API_KEY on the server.");

  let response: Anthropic.Message;
  try {
    response = await client.create({
      model: FILL_MODEL,
      // Room for a long description copied out word for word (up to 10,000 characters).
      max_tokens: 8192,
      // Extraction needs no reasoning: thinking off and low effort keep it quick and cheap.
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: { type: "json_schema", schema: extractionSchema(fields) } },
      system: EXTRACTION_SYSTEM_PROMPT,
      messages: [{ role: "user", content: extractionPrompt(pasted, fields, today) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
      throw new FillFromTextError("The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.");
    if (e instanceof Anthropic.RateLimitError) throw new FillFromTextError("Too many requests right now. Try again in a minute.");
    if (e instanceof Anthropic.APIError) throw new FillFromTextError("The model couldn't be reached. Try again.");
    throw e;
  }

  // The real token counts show in the server logs (e.g. Vercel's), to see what a fill costs.
  console.info(
    `Fill from text: ${response.usage.input_tokens} input + ${response.usage.output_tokens} output tokens (${pasted.length} characters of text)`,
  );
  if (response.stop_reason === "refusal") throw new FillFromTextError("The model declined to read this text.");
  if (response.stop_reason === "max_tokens") throw new FillFromTextError("The model's answer was cut off. Try a shorter text.");
  const json = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let answer: unknown;
  try {
    answer = JSON.parse(json);
  } catch {
    throw new FillFromTextError("The model's answer couldn't be read. Try again.");
  }
  return extractionToForm(answer, fields);
}
