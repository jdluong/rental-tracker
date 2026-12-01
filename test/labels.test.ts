import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { listingFactsSchema } from "@/lib/listings";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const facts = () =>
  listingFactsSchema.parse({
    title: "", address: "1 Main St", unit: "", lat: "", lng: "", price: "", beds: "", baths: "", sqft: "",
    propertyType: "", availableDate: "", url: "", description: "",
  });

const labelIds = async (c: string, l: string) => (await repo.getCollectionListing(db, c, l))?.labelIds;

describe("F2: labels", () => {
  it("adds labels with stable ids; renaming and recoloring keeps them on listings", async () => {
    const c = await repo.createCollection(db, "A");
    const [toured] = await repo.addLabel(db, c, { name: "Toured", color: "green" });
    expect(toured).toMatchObject({ name: "Toured", color: "green" });
    expect(toured.id).toMatch(/^lb_/);
    const id = await repo.createListingInCollection(db, c, facts(), {}, null, [toured.id]);

    await repo.updateLabel(db, c, toured.id, { name: "Visited", color: "teal" });
    expect((await repo.getCollection(db, c))?.labels).toEqual([{ id: toured.id, name: "Visited", color: "teal" }]);
    expect(await labelIds(c, id)).toEqual([toured.id]);
  });

  it("rejects a second label with the same name, ignoring case", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addLabel(db, c, { name: "Toured", color: "green" });
    const [, applied] = await repo.addLabel(db, c, { name: "Applied", color: "blue" });
    await expect(repo.addLabel(db, c, { name: "toured", color: "red" })).rejects.toThrow(/already exists/);
    await expect(repo.updateLabel(db, c, applied.id, { name: "TOURED", color: "blue" })).rejects.toThrow(
      /already exists/,
    );
    // Keeping its own name while changing color is fine.
    await repo.updateLabel(db, c, applied.id, { name: "Applied", color: "violet" });
    expect((await repo.getCollection(db, c))?.labels.map((l) => l.name)).toEqual(["Toured", "Applied"]);
  });

  it("reorders labels; moving past either end changes nothing", async () => {
    const c = await repo.createCollection(db, "A");
    for (const name of ["One", "Two", "Three"]) await repo.addLabel(db, c, { name, color: "gray" });
    const [one, two] = (await repo.getCollection(db, c))!.labels;
    await repo.moveLabel(db, c, two.id, -1);
    await repo.moveLabel(db, c, two.id, -1);
    await repo.moveLabel(db, c, one.id, 1);
    expect((await repo.getCollection(db, c))?.labels.map((l) => l.name)).toEqual(["Two", "Three", "One"]);
  });

  it("puts a label on a listing or takes it off, leaving its other labels alone", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addLabel(db, c, { name: "Toured", color: "green" });
    const [toured, applied] = await repo.addLabel(db, c, { name: "Applied", color: "blue" });
    const id = await repo.createListingInCollection(db, c, facts(), {}, null, [toured.id]);

    await repo.setListingLabel(db, c, id, applied.id, true);
    await repo.setListingLabel(db, c, id, applied.id, true); // twice: still once
    expect(await labelIds(c, id)).toEqual([toured.id, applied.id]);
    await repo.setListingLabel(db, c, id, toured.id, false);
    expect(await labelIds(c, id)).toEqual([applied.id]);
  });

  it("a label from another collection can't be put on a listing", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const [other] = await repo.addLabel(db, b, { name: "Toured", color: "green" });
    const id = await repo.createListingInCollection(db, a, facts(), {}, null);
    await expect(repo.setListingLabel(db, a, id, other.id, true)).rejects.toThrow(repo.NotFoundError);
    expect(await labelIds(a, id)).toEqual([]);
  });

  it("saving a listing sets its labels; leaving them out keeps them", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addLabel(db, c, { name: "Toured", color: "green" });
    const [toured, applied] = await repo.addLabel(db, c, { name: "Applied", color: "blue" });
    const id = await repo.createListingInCollection(db, c, facts(), {}, null, [toured.id]);

    await repo.updateListingInCollection(db, c, id, facts(), {}, [], null, [applied.id]);
    expect(await labelIds(c, id)).toEqual([applied.id]);
    await repo.updateListingInCollection(db, c, id, facts(), {}, [], "note");
    expect(await labelIds(c, id)).toEqual([applied.id]);
  });

  it("deleting a label takes it off listings in that collection only", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    await repo.addLabel(db, a, { name: "Toured", color: "green" });
    const [toured, keep] = await repo.addLabel(db, a, { name: "Keep", color: "blue" });
    const id = await repo.createListingInCollection(db, a, facts(), {}, null, [toured.id, keep.id]);
    // The same id in another collection's row (e.g. copied data) must survive.
    await db.query(`insert into collection_listings (collection_id, listing_id, label_ids) values ($1, $2, $3::text::jsonb)`, [
      b,
      id,
      JSON.stringify([toured.id]),
    ]);

    await repo.deleteLabel(db, a, toured.id);
    expect((await repo.getCollection(db, a))?.labels.map((l) => l.name)).toEqual(["Keep"]);
    expect(await labelIds(a, id)).toEqual([keep.id]);
    expect(await labelIds(b, id)).toEqual([toured.id]);
  });

  it("suggests labels from other collections, once per name, with their color", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const current = await repo.createCollection(db, "Current");
    await repo.addLabel(db, a, { name: "Toured", color: "green" });
    await repo.addLabel(db, b, { name: "toured", color: "red" });
    await repo.addLabel(db, b, { name: "Applied", color: "blue" });
    await repo.addLabel(db, current, { name: "Mine", color: "gray" });

    const out = await repo.listLabelSuggestions(db, current);
    expect(out.map((l) => l.name.toLowerCase()).sort()).toEqual(["applied", "toured"]);
    expect(out.find((l) => l.name === "Applied")?.color).toBe("blue");
  });
});
