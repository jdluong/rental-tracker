import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import * as repo from "@/db/repo";
import { listingFactsSchema } from "@/lib/listings";

let db: Db;
beforeEach(async () => {
  db = await openDb({ url: "", pgliteDir: "memory://" });
});

const facts = (over: Record<string, string> = {}) =>
  listingFactsSchema.parse({
    title: "",
    address: "123 Main St, San Francisco, CA",
    unit: "#4",
    lat: "37.77",
    lng: "-122.42",
    price: "$2,400",
    beds: "1",
    baths: "1.5",
    sqft: "650",
    propertyType: "apartment",
    availableDate: "2027-01-15",
    urls: "zillow.com/homedetails/123",
    description: "",
    ...over,
  });

describe("database", () => {
  it("infra: migrations are idempotent", async () => {
    const { migrate } = await import("@/db/client");
    await migrate(db);
    await migrate(db);
    const rows = await db.query<{ n: number }>("select count(*)::int as n from schema_migrations");
    expect(rows[0].n).toBe(1);
  });

  it("L1: creates a collection, fields and a listing with values", async () => {
    const c = await repo.createCollection(db, "SF search");
    let fields = await repo.addField(db, c, { name: "Parking", type: "choice", options: ["none", "street", "garage"] });
    fields = await repo.addField(db, c, { name: "Laundry", type: "boolean" });
    const [parking, laundry] = fields;

    const f = facts();
    expect(f.unit).toBe("4");
    expect(f.price).toBe(2400);
    expect(f.urls).toEqual(["https://zillow.com/homedetails/123"]);

    const id = await repo.createListingInCollection(db, c, f, { [parking.id]: "garage", [laundry.id]: true }, "nice");
    const list = await repo.listCollectionListings(db, c);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id,
      address: "123 Main St, San Francisco, CA",
      unit: "4",
      lat: 37.77,
      baths: 1.5,
      availableDate: "2027-01-15",
      notes: "nice",
      values: { [parking.id]: "garage", [laundry.id]: true },
    });
    expect(list[0].addedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await repo.listCollections(db))[0]).toMatchObject({ name: "SF search", listingCount: 1 });
  });

  it("L2: merges values on update and removes cleared keys", async () => {
    const c = await repo.createCollection(db, "A");
    const [a, b] = await repo.addField(db, c, { name: "A", type: "text" }).then(() =>
      repo.addField(db, c, { name: "B", type: "number" }),
    );
    const id = await repo.createListingInCollection(db, c, facts(), { [a.id]: "x", [b.id]: 1 }, null);
    await repo.updateListingInCollection(db, c, id, facts({ price: "2500" }), { [b.id]: 2 }, [a.id], "n");
    const l = await repo.getCollectionListing(db, c, id);
    expect(l?.values).toEqual({ [b.id]: 2 });
    expect(l?.price).toBe(2500);
    expect(l?.notes).toBe("n");
  });

  it("F1: converts or drops values when a field's type changes, and deletes values with the field", async () => {
    const c = await repo.createCollection(db, "A");
    const [f] = await repo.addField(db, c, { name: "Size", type: "text" });
    const id1 = await repo.createListingInCollection(db, c, facts(), { [f.id]: "700" }, null);
    const id2 = await repo.createListingInCollection(db, c, facts(), { [f.id]: "big" }, null);
    await repo.updateField(db, c, f.id, { type: "number", name: "Size (sq ft)" });
    expect((await repo.getCollectionListing(db, c, id1))?.values).toEqual({ [f.id]: 700 });
    expect((await repo.getCollectionListing(db, c, id2))?.values).toEqual({});
    expect((await repo.getCollection(db, c))?.fields[0]).toMatchObject({ name: "Size (sq ft)", type: "number" });

    await repo.deleteField(db, c, f.id);
    expect((await repo.getCollection(db, c))?.fields).toEqual([]);
    expect((await repo.getCollectionListing(db, c, id1))?.values).toEqual({});
  });

  it("L1: stores listings without a location", async () => {
    const c = await repo.createCollection(db, "A");
    const id = await repo.createListingInCollection(db, c, facts({ lat: "", lng: "" }), {}, null);
    expect(await repo.getCollectionListing(db, c, id)).toMatchObject({ lat: null, lng: null });
  });

  it("F1: rejects duplicate field names and handles bad ids", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addField(db, c, { name: "Parking", type: "text" });
    await expect(repo.addField(db, c, { name: "parking", type: "text" })).rejects.toThrow(/already exists/);
    expect(await repo.getCollection(db, "not-a-uuid")).toBeNull();
    expect(await repo.listCollectionListings(db, "nope")).toEqual([]);
  });

  it("F1: reorders fields", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addField(db, c, { name: "One", type: "text" });
    const [, two] = await repo.addField(db, c, { name: "Two", type: "text" });
    const out = await repo.moveField(db, c, two.id, -1);
    expect(out.map((f) => f.name)).toEqual(["Two", "One"]);
  });
});
