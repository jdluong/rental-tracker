import { describe, expect, it } from "vitest";
import { sanitizeDatabaseUrl } from "@/db/client";

describe("infra: database URL", () => {
  it("keeps sslmode and drops provider-specific parameters", () => {
    const out = sanitizeDatabaseUrl(
      "postgres://postgres.abc:p%40ss@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x",
    );
    const url = new URL(out);
    expect(url.searchParams.get("sslmode")).toBe("require");
    expect(url.searchParams.has("supa")).toBe(false);
    expect(url.password).toBe("p%40ss");
    expect(url.port).toBe("6543");
    expect(url.pathname).toBe("/postgres");
  });

  it("leaves a URL without parameters unchanged", () => {
    expect(sanitizeDatabaseUrl("postgres://u:p@localhost:5432/db")).toBe("postgres://u:p@localhost:5432/db");
  });
});
