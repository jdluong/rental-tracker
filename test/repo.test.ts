import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";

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

});
