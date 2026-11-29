import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import * as repo from "@/db/repo";

let db: Db;
beforeEach(async () => {
  db = await openDb({ url: "", pgliteDir: "memory://" });
});

describe("repo", () => {
  it("migrations are idempotent", async () => {
    const { migrate } = await import("@/db/client");
    await migrate(db);
    await migrate(db);
    const rows = await db.query<{ n: number }>("select count(*)::int as n from schema_migrations");
    expect(rows[0].n).toBe(1);
  });

  it("reorders fields", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addField(db, c, { name: "One", type: "text" });
    const [, two] = await repo.addField(db, c, { name: "Two", type: "text" });
    const out = await repo.moveField(db, c, two.id, -1);
    expect(out.map((f) => f.name)).toEqual(["Two", "One"]);
  });
});
