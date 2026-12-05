import { describe, expect, it } from "vitest";
import {
  passwordMatches,
  safeNext,
  SESSION_MAX_AGE_SECONDS,
  signInHref,
  signSession,
  verifySession,
} from "@/lib/session";

const PASSWORD = "correct horse battery";
const DAY = 24 * 60 * 60 * 1000;

describe("X4/A1: the signed session cookie", () => {
  it("is a signed expiry 90 days out that never holds the password", async () => {
    const now = Date.UTC(2026, 11, 5);
    const value = await signSession(PASSWORD, now);
    expect(value).not.toContain(PASSWORD);
    expect(value).not.toContain(Buffer.from(PASSWORD).toString("base64"));
    expect(Number(value.split(".")[0])).toBe(now / 1000 + SESSION_MAX_AGE_SECONDS);
    expect(SESSION_MAX_AGE_SECONDS).toBe(90 * 24 * 60 * 60);
  });

  it("is valid for 90 days, then expires", async () => {
    const now = Date.UTC(2026, 11, 5);
    const value = await signSession(PASSWORD, now);
    expect(await verifySession(value, PASSWORD, now)).toBe(true);
    expect(await verifySession(value, PASSWORD, now + 89 * DAY)).toBe(true);
    expect(await verifySession(value, PASSWORD, now + 90 * DAY)).toBe(false);
  });

  it("can't be extended, forged, or used after the password changes", async () => {
    const value = await signSession(PASSWORD);
    const [expires, signature] = value.split(".");
    expect(await verifySession(`${Number(expires) + 1}.${signature}`, PASSWORD)).toBe(false);
    expect(await verifySession(`${expires}.${signature.slice(0, -2)}AA`, PASSWORD)).toBe(false);
    expect(await verifySession(value, "a new password")).toBe(false);
    // A far-future expiry is refused even with a valid signature.
    const tooLong = await signSession(PASSWORD, Date.now() + 365 * DAY);
    expect(await verifySession(tooLong, PASSWORD)).toBe(false);
    for (const junk of [undefined, "", "abc", "123.", ".abc", "123.a+b/c=", PASSWORD])
      expect(await verifySession(junk, PASSWORD)).toBe(false);
  });

  it("compares passwords exactly", () => {
    expect(passwordMatches(PASSWORD, PASSWORD)).toBe(true);
    expect(passwordMatches("correct horse", PASSWORD)).toBe(false);
    expect(passwordMatches(`${PASSWORD}!`, PASSWORD)).toBe(false);
    expect(passwordMatches("", PASSWORD)).toBe(false);
  });
});

describe("X4/A1: returning after sign-in", () => {
  it("returns to a path on this site, query included", () => {
    expect(safeNext("/new?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1")).toBe("/new?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1");
    expect(safeNext("/c/123?listing=9")).toBe("/c/123?listing=9");
  });

  it("goes home instead of to another site or back to sign-in", () => {
    for (const next of ["https://evil.example", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "", null, "/sign-in?next=/c/1"])
      expect(safeNext(next), String(next)).toBe("/");
  });

  it("builds the sign-in address that returns to the original one", () => {
    const href = signInHref("/new?url=https%3A%2F%2Fexample.com");
    expect(new URL(href, "https://app.test").searchParams.get("next")).toBe("/new?url=https%3A%2F%2Fexample.com");
    expect(signInHref("/")).toBe("/sign-in");
  });
});
