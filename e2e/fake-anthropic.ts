// A stand-in for the Anthropic Messages API (POST /v1/messages), for the e2e tests of X1 (fill a
// listing from pasted text). It reads the pasted text with a few fixed patterns instead of a model:
//
// - "$2,450" → price; "2 bed" / "2 BR" → beds; "1.5 bath" / "1 ba" → baths; "900 sq ft" → sqft
// - a line "Address: <text>" → address; "Available 2027-01-15" → availableDate;
//   a line "Description: <text>" → description
// - a line "<custom field name>: <value>" → that field ("Pets: cats, dogs" gives two values).
//   Values go through unchanged, so "Parking: valet" (not an option) tests that the app drops it.
// - text containing "model error" → HTTP 500, as if the API were down.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Body = { messages: { content: string }[] };

function listingText(prompt: string): string {
  return /<listing_text>\n([\s\S]*)\n<\/listing_text>/.exec(prompt)?.[1] ?? "";
}

/** Custom fields as the prompt lists them: `- f_ab12cd: "Parking", choice (one)...`. */
function customFields(prompt: string): { id: string; name: string }[] {
  return [...prompt.matchAll(/^- (f_[a-z0-9]+): "([^"]+)"/gm)].map((m) => ({ id: m[1], name: m[2] }));
}

export function fakeExtraction(prompt: string) {
  const text = listingText(prompt);
  const facts: { key: string; value: string }[] = [];
  const find = (key: string, re: RegExp) => {
    const m = re.exec(text);
    if (m) facts.push({ key, value: m[1].trim() });
  };
  find("address", /^Address:\s*(.+)$/im);
  find("price", /\$([\d,]+)/);
  find("beds", /(\d+)\s*(?:bed|br)\b/i);
  find("baths", /([\d.]+)\s*(?:bath|ba)\b/i);
  find("sqft", /([\d,]+)\s*sq\.?\s*ft/i);
  find("availableDate", /available\s+(\d{4}-\d{2}-\d{2})/i);
  find("description", /^Description:\s*(.+)$/im);
  const fields = customFields(prompt).flatMap(({ id, name }) => {
    const m = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*(.+)$`, "im").exec(text);
    return m ? [{ id, values: m[1].split(",").map((v) => v.trim()) }] : [];
  });
  return { facts, fields };
}

export async function startFakeAnthropic(): Promise<{ url: string; close: () => void }> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      // The SDK sends the key as x-api-key or, in newer versions, as an Authorization header.
      const hasKey = Boolean(req.headers["x-api-key"] || req.headers.authorization);
      if (req.method !== "POST" || req.url !== "/v1/messages" || !hasKey) {
        res.writeHead(404).end();
        return;
      }
      const prompt = (JSON.parse(raw) as Body).messages[0]?.content ?? "";
      if (/model error/i.test(listingText(prompt))) {
        res.writeHead(500, { "Content-Type": "application/json" }).end(
          JSON.stringify({ type: "error", error: { type: "api_error", message: "Fake outage" } }),
        );
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          id: "msg_fake",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: [{ type: "text", text: JSON.stringify(fakeExtraction(prompt)) }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}
