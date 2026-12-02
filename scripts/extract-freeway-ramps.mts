// D6: extracts every freeway entrance and exit in Southern California from OpenStreetMap, through
// the public Overpass API, into src/lib/freeway-ramps.json, which the app searches instead of
// asking Overpass while someone waits. Run it again when FREEWAYS changes, or every few months to
// pick up new ramps: npm run freeways:extract
//
// One query per freeway and direction, one at a time, with a pause between them and retries when
// the server is busy (it often is). The file is saved after each one, and a run that stops picks up
// where it left off; pass --fresh to extract everything again. OVERPASS_API_URL picks another
// Overpass server. Behind a proxy, run with NODE_USE_ENV_PROXY=1.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { FREEWAYS, freewayOverpassQuery, rampPoints, type FreewayRamps } from "../src/lib/freeways";

const url = process.env.OVERPASS_API_URL || "https://overpass-api.de/api/interpreter";
const out = new URL("../src/lib/freeway-ramps.json", import.meta.url);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function query(data: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "rental-tracker/0.1 (personal, low-volume)",
        },
        body: new URLSearchParams({ data }),
        signal: AbortSignal.timeout(200_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt >= 10) throw e;
      const wait = Math.min(15_000 * attempt, 90_000);
      console.warn(`  busy (${e instanceof Error ? e.message : e}); retrying in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
}

const fresh = process.argv.includes("--fresh") || !existsSync(out);
const result: FreewayRamps = fresh
  ? { generatedAt: new Date().toISOString(), freeways: {} }
  : JSON.parse(readFileSync(out, "utf8"));
result.generatedAt = new Date().toISOString();
const empty: string[] = [];
// Freeway numbers given on the command line limit the run to those: npm run freeways:extract -- 405 5
const only = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
for (const f of FREEWAYS.filter((x) => only.length === 0 || only.includes(x.number))) {
  for (const direction of f.directions) {
    const name = `${f.number} ${direction}`;
    if (result.freeways[f.number]?.[direction]) {
      console.log(`${name}: already extracted`);
      continue;
    }
    const points = rampPoints(await query(freewayOverpassQuery({ ...f, direction })));
    console.log(`${name}: ${points.entrances.length} entrances, ${points.exits.length} exits`);
    if (points.entrances.length === 0) empty.push(name);
    (result.freeways[f.number] ??= {})[direction] = points;
    writeFileSync(out, JSON.stringify(result) + "\n");
    await sleep(3000);
  }
}
console.log(`Wrote ${out.pathname}`);
if (empty.length) console.warn(`No entrances found for: ${empty.join(", ")}. Check how OpenStreetMap tags them.`);
