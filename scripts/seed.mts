/**
 * Adds an example collection with custom fields and two listings.
 *
 *   npm run db:seed              # seeds the configured database (DATABASE_URL, else local PGlite)
 *   tsx ... seed.mts --if-empty   # only when there are no collections yet (used by `npm run dev`)
 *   tsx ... seed.mts --local-only # skip when DATABASE_URL/POSTGRES_URL points at a real database
 *
 * Safe to run repeatedly: it does nothing if the example collection already exists.
 * Run with `--conditions=react-server` so the `server-only` guard resolves to a no-op.
 */
import { existsSync } from "node:fs";
import { databaseUrl, openDb } from "@/db/client";
import * as repo from "@/db/repo";
import { listingFactsSchema } from "@/lib/listings";

const EXAMPLE_COLLECTION = "Example: SF search";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const args = new Set(process.argv.slice(2));
if (args.has("--local-only") && databaseUrl()) {
  console.log("seed: skipped (DATABASE_URL is set; run `npm run db:seed` to seed it explicitly)");
  process.exit(0);
}

const db = await openDb();
try {
  const existing = await repo.listCollections(db);
  if (args.has("--if-empty") && existing.length > 0) {
    console.log("seed: skipped (collections already exist)");
  } else if (existing.some((c) => c.name === EXAMPLE_COLLECTION)) {
    console.log(`seed: "${EXAMPLE_COLLECTION}" already exists`);
  } else {
    const collectionId = await repo.createCollection(db, EXAMPLE_COLLECTION);
    await repo.addField(db, collectionId, { name: "Parking", type: "choice", options: ["none", "street", "garage"] });
    await repo.addField(db, collectionId, { name: "In-unit laundry", type: "boolean" });
    await repo.addField(db, collectionId, { name: "Pets allowed", type: "multi_choice", options: ["cats", "dogs"] });
    const fields = await repo.addField(db, collectionId, { name: "Commute (min)", type: "number" });
    const id = Object.fromEntries(fields.map((f) => [f.name, f.id]));

    // Example data only: made-up listings, no real units or links.
    const facts = (over: Record<string, string>) =>
      listingFactsSchema.parse({
        title: "",
        address: "",
        unit: "",
        lat: "",
        lng: "",
        price: "",
        beds: "",
        baths: "",
        sqft: "",
        propertyType: "",
        availableDate: "",
        urls: "",
        description: "",
        ...over,
      });

    await repo.createListingInCollection(
      db,
      collectionId,
      facts({
        title: "Example: sunny 1BR in the Mission",
        address: "Valencia St, San Francisco, CA",
        unit: "3",
        lat: "37.7495",
        lng: "-122.4205",
        price: "3250",
        beds: "1",
        baths: "1",
        sqft: "720",
        propertyType: "apartment",
        availableDate: "2027-02-01",
        description: "Example listing. Corner unit with south-facing windows, hardwood floors, close to BART.",
      }),
      { [id["Parking"]]: "street", [id["In-unit laundry"]]: true, [id["Pets allowed"]]: ["cats"], [id["Commute (min)"]]: 25 },
      "Example note: ask whether the street parking permit is included.",
    );
    await repo.createListingInCollection(
      db,
      collectionId,
      facts({
        title: "Example: 2BR condo near Golden Gate Park",
        address: "Clayton St, San Francisco, CA",
        lat: "37.7691",
        lng: "-122.4492",
        price: "4100",
        beds: "2",
        baths: "1.5",
        sqft: "980",
        propertyType: "condo",
        availableDate: "2027-03-15",
        description: "Example listing. Garage spot included, shared yard, steep hill.",
      }),
      { [id["Parking"]]: "garage", [id["In-unit laundry"]]: true, [id["Pets allowed"]]: ["cats", "dogs"], [id["Commute (min)"]]: 40 },
      null,
    );
    console.log(`seed: created "${EXAMPLE_COLLECTION}" with 2 listings`);
  }
} finally {
  await db.close();
}
