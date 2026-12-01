import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { newDestinationSchema } from "@/lib/destinations";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const place = (over: Record<string, unknown> = {}) =>
  newDestinationSchema.parse({
    name: "Corner Grocery",
    address: "10 Market St, San Francisco, CA",
    lat: 37.79,
    lng: -122.39,
    category: "grocery_store",
    placeId: "ChIJgrocery",
    ...over,
  });

describe("D1/D4: destinations", () => {
  it("D4/D15: saves a place as a concrete destination with its address, location, category and Google place id", async () => {
    const saved = await repo.createDestination(db, place());
    expect(await repo.listDestinations(db)).toEqual([
      {
        id: saved.id,
        name: "Corner Grocery",
        kind: "concrete",
        address: "10 Market St, San Francisco, CA",
        lat: 37.79,
        lng: -122.39,
        category: "grocery_store",
        placeId: "ChIJgrocery",
        direction: null,
      },
    ]);
  });

  it("D1: one flat list, sorted by name regardless of case, shared by every collection", async () => {
    await repo.createCollection(db, "SF search");
    for (const name of ["work", "Gym", "airport"]) await repo.createDestination(db, place({ name }));
    expect((await repo.listDestinations(db)).map((d) => d.name)).toEqual(["airport", "Gym", "work"]);
  });

  it("D1: a missing category is stored as none", async () => {
    await repo.createDestination(db, place({ category: "" }));
    const [d] = await repo.listDestinations(db);
    expect(d.category).toBeNull();
  });

  it("D15: an OpenStreetMap place has no Google place id", async () => {
    await repo.createDestination(db, place({ placeId: null }));
    const [d] = await repo.listDestinations(db);
    expect(d.placeId).toBeNull();
  });

  it("D10: renames a destination and leaves the others alone", async () => {
    const work = await repo.createDestination(db, place({ name: "Office" }));
    await repo.createDestination(db, place({ name: "Gym" }));
    await repo.renameDestination(db, work.id, "Work");
    expect((await repo.listDestinations(db)).map((d) => d.name)).toEqual(["Gym", "Work"]);
  });

  it("D10: renaming a destination that doesn't exist fails", async () => {
    await expect(repo.renameDestination(db, crypto.randomUUID(), "Work")).rejects.toThrow("Destination not found");
    await expect(repo.renameDestination(db, "not-a-uuid", "Work")).rejects.toThrow("Destination not found");
  });

  it("D10: deletes only the chosen destination", async () => {
    const gym = await repo.createDestination(db, place({ name: "Gym" }));
    await repo.createDestination(db, place({ name: "Work" }));
    await repo.deleteDestination(db, gym.id);
    expect((await repo.listDestinations(db)).map((d) => d.name)).toEqual(["Work"]);
  });

  it("D4: the database refuses a concrete destination without a location", async () => {
    await expect(
      db.query("insert into destinations (name, kind, address) values ('Nowhere', 'concrete', '1 Main St')"),
    ).rejects.toThrow();
  });
});
