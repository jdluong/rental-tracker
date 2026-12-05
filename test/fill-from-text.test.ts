import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import type { FieldDef } from "@/lib/fields";
import { extractionPrompt, extractionSchema, extractionToForm, MAX_PASTED_TEXT, mergeFilled } from "@/lib/fill-from-text";
import { fillFromText, fillFromTextAvailable, type MessagesClient } from "@/lib/fill-from-text-service";

const fields: FieldDef[] = [
  { id: "f_park01", name: "Parking", type: "choice", options: ["none", "street", "Garage"], visible: true },
  { id: "f_laun01", name: "In-unit laundry", type: "boolean", visible: true },
  { id: "f_pets01", name: "Pets", type: "multi_choice", options: ["cats", "dogs"], visible: true },
  { id: "f_comm01", name: "Commute (min)", type: "number", visible: true },
  { id: "f_dep001", name: "Deposit", type: "money", visible: true },
  { id: "f_tour01", name: "Tour date", type: "date", visible: true },
  { id: "f_link01", name: "Floor plan", type: "url", visible: true },
];

describe("X1: the model's answer is checked against the form's schemas", () => {
  it("turns valid facts and field values into form inputs", () => {
    const form = extractionToForm(
      {
        facts: [
          { key: "address", value: "500 Oak St, Oakland, CA 94607" },
          { key: "price", value: "$2,450" },
          { key: "beds", value: "2" },
          { key: "baths", value: "1.5" },
          { key: "sqft", value: "900" },
          { key: "propertyType", value: "Condo" },
          { key: "availableDate", value: "2027-01-15" },
          { key: "url", value: "example.com/l/1" },
          { key: "description", value: "  Sunny corner unit.\n\nQuiet street.  " },
        ],
        fields: [
          { id: "f_park01", values: ["garage"] },
          { id: "f_laun01", values: ["Yes"] },
          { id: "f_pets01", values: ["cats", "dogs"] },
          { id: "f_comm01", values: ["25"] },
          { id: "f_dep001", values: ["$3,000"] },
          { id: "f_tour01", values: ["2027-01-10"] },
          { id: "f_link01", values: ["https://example.com/plan.pdf"] },
        ],
      },
      fields,
    );
    expect(form).toEqual({
      address: "500 Oak St, Oakland, CA 94607",
      price: "2450",
      beds: "2",
      baths: "1.5",
      sqft: "900",
      propertyType: "condo",
      availableDate: "2027-01-15",
      url: "https://example.com/l/1",
      description: "Sunny corner unit.\n\nQuiet street.",
      "field:f_park01": "Garage",
      "field:f_laun01": "yes",
      "field:f_pets01": ["cats", "dogs"],
      "field:f_comm01": "25",
      "field:f_dep001": "3000",
      "field:f_tour01": "2027-01-10",
      "field:f_link01": "https://example.com/plan.pdf",
    });
  });

  it("drops values that don't fit their field's type, and choices that aren't options", () => {
    const form = extractionToForm(
      {
        facts: [
          { key: "price", value: "call for price" },
          { key: "beds", value: "2.5x" },
          { key: "propertyType", value: "castle" },
          { key: "availableDate", value: "next month" },
          { key: "url", value: "ftp://example.com" },
          { key: "sqft", value: "850" },
          { key: "lat", value: "37.7" }, // not a key the model may fill
        ],
        fields: [
          { id: "f_park01", values: ["valet"] },
          { id: "f_laun01", values: ["shared"] },
          { id: "f_pets01", values: ["cats", "birds"] },
          { id: "f_comm01", values: ["about twenty"] },
          { id: "f_tour01", values: ["Jan 10"] },
          { id: "f_gone01", values: ["x"] }, // not one of this collection's fields
        ],
      },
      fields,
    );
    expect(form).toEqual({ sqft: "850", "field:f_pets01": ["cats"] });
  });

  it("ignores an answer that isn't the expected shape", () => {
    expect(extractionToForm(null, fields)).toEqual({});
    expect(extractionToForm({ facts: "price: 2000", fields: [{ id: "f_comm01", values: "5" }] }, fields)).toEqual({});
  });

  it("asks for one entry per fact and per field, with this collection's field ids as the only keys", () => {
    const schema = extractionSchema(fields) as {
      properties: { fields: { items: { properties: { id: { enum: string[] } } } } };
    };
    expect(schema.properties.fields.items.properties.id.enum).toEqual(fields.map((f) => f.id));
    // No fields: no "fields" list at all (an enum can't be empty).
    expect(extractionSchema([])).not.toHaveProperty("properties.fields");
  });
});

describe("X4: the description is the listing's own, not the whole page", () => {
  it("asks the model to copy the listing's description out, word for word", () => {
    expect(extractionPrompt("text", [], "2026-12-05")).toMatch(/- description: the listing's own description, copied word for word/);
    const keys = (extractionSchema([]) as { properties: { facts: { items: { properties: { key: { enum: string[] } } } } } })
      .properties.facts.items.properties.key.enum;
    expect(keys).toContain("description");
  });

  it("keeps at most 10,000 characters of the description the model copied", () => {
    const form = extractionToForm({ facts: [{ key: "description", value: "d".repeat(12_000) }] }, []);
    expect(form.description).toHaveLength(10_000);
  });
});

describe("X1: only empty inputs are filled", () => {
  const current = {
    address: "",
    price: "2300",
    beds: "",
    description: "",
    "field:f_park01": "street",
    "field:f_pets01": [],
    label: [],
  };

  it("fills empty inputs and keeps existing values; the description is the one the model found", () => {
    const { raw, filled } = mergeFilled(current, {
      address: "1 Elm St",
      price: "2450",
      beds: "2",
      description: "Sunny 2 bed",
      "field:f_park01": "Garage",
      "field:f_pets01": ["cats"],
    });
    expect(raw).toEqual({
      ...current,
      address: "1 Elm St",
      beds: "2",
      description: "Sunny 2 bed",
      "field:f_pets01": ["cats"],
    });
    expect(filled.sort()).toEqual(["address", "beds", "description", "field:f_pets01"]);
  });

  it("leaves a description that already has text", () => {
    const { raw, filled } = mergeFilled({ ...current, description: "Mine" }, { description: "Theirs" });
    expect(raw.description).toBe("Mine");
    expect(filled).toEqual([]);
  });

  it("X4: never puts the pasted text in the description when the model found none", () => {
    const { raw, filled } = mergeFilled(current, { beds: "2" });
    expect(raw.description).toBe("");
    expect(filled).toEqual(["beds"]);
  });
});

describe("X1: one model call per fill", () => {
  const answer = { facts: [{ key: "price", value: "2450" }], fields: [{ id: "f_park01", values: ["street"] }] };
  const message = (over: Partial<Anthropic.Message> = {}) =>
    ({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [{ type: "text", text: JSON.stringify(answer), citations: null }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
      ...over,
    }) as Anthropic.Message;

  const fakeClient = (reply: () => Promise<Anthropic.Message>) => {
    const create = vi.fn<(req: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>>(reply);
    return { client: { create } as unknown as MessagesClient, create };
  };

  beforeEach(() => vi.stubEnv("ANTHROPIC_API_KEY", "test-key"));
  afterEach(() => vi.unstubAllEnvs());

  it("sends the text and the collection's fields to Claude Haiku and returns the checked values", async () => {
    const { client, create } = fakeClient(async () => message());
    const values = await fillFromText("Garage parking, $2,450/mo", fields, { client, today: "2026-12-02" });
    expect(values).toEqual({ price: "2450", "field:f_park01": "street" });

    expect(create).toHaveBeenCalledTimes(1);
    const req = create.mock.calls[0][0];
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.output_config?.format?.type).toBe("json_schema");
    const prompt = req.messages[0].content as string;
    expect(prompt).toContain("Today is 2026-12-02");
    expect(prompt).toContain('f_park01: "Parking", choice (one); options: "none", "street", "Garage"');
    expect(prompt).toContain("Garage parking, $2,450/mo");
  });

  it("X1/X4: sends at most 60,000 characters of text", async () => {
    const { client, create } = fakeClient(async () => message());
    await fillFromText("a".repeat(MAX_PASTED_TEXT) + "TAIL", fields, { client });
    const prompt = (create.mock.calls[0][0]).messages[0]
      .content as string;
    expect(prompt).toContain("a".repeat(MAX_PASTED_TEXT));
    expect(prompt).not.toContain("TAIL");
  });

  it("fails with a message when the API call fails, the model declines or its answer is unreadable", async () => {
    const apiError = fakeClient(async () => {
      throw new Anthropic.InternalServerError(500, { type: "error" }, "boom", new Headers());
    });
    await expect(fillFromText("text", fields, { client: apiError.client })).rejects.toThrow("couldn't be reached");

    const refusal = fakeClient(async () => message({ stop_reason: "refusal" }));
    await expect(fillFromText("text", fields, { client: refusal.client })).rejects.toThrow("declined");

    const garbled = fakeClient(async () => message({ content: [{ type: "text", text: "{not json", citations: null }] }));
    await expect(fillFromText("text", fields, { client: garbled.client })).rejects.toThrow("couldn't be read");
  });

  it("is unavailable without ANTHROPIC_API_KEY, and then makes no call", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(fillFromTextAvailable()).toBe(false);
    const { client, create } = fakeClient(async () => message());
    await expect(fillFromText("text", fields, { client })).rejects.toThrow("ANTHROPIC_API_KEY");
    expect(create).not.toHaveBeenCalled();
  });
});
