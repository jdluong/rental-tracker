import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// The sign-in server action, with Next's cookie store and redirect stubbed.
const jar = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
const { signInAction } = await import("@/app/sign-in/actions");

const PASSWORD = "s3cret-pass";
const form = (password: string, next: string) => {
  const fd = new FormData();
  fd.set("password", password);
  fd.set("next", next);
  return fd;
};
const SHARED = "/new?url=" + encodeURIComponent("https://example.com/listing?id=7");

beforeEach(() => {
  vi.stubEnv("APP_PASSWORD", PASSWORD);
  jar.set.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("X4/A1: sign in with the site password", () => {
  it("sets a signed 90-day HttpOnly, Secure, SameSite=Lax cookie and returns to the original address", async () => {
    await expect(signInAction(undefined, form(PASSWORD, SHARED))).rejects.toEqual(new Redirect(SHARED));
    expect(jar.set).toHaveBeenCalledOnce();
    const [name, value, options] = jar.set.mock.calls[0];
    expect(name).toBe(SESSION_COOKIE);
    expect(value).not.toContain(PASSWORD);
    expect(await verifySession(value, PASSWORD)).toBe(true);
    expect(options).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 90 * 24 * 60 * 60 });
  });

  it("rejects a wrong password and sets no cookie", async () => {
    expect(await signInAction(undefined, form("s3cret", SHARED))).toEqual({ error: "That password isn't right." });
    expect(await signInAction(undefined, form("", SHARED))).toEqual({ error: "That password isn't right." });
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("never returns to another site", async () => {
    await expect(signInAction(undefined, form(PASSWORD, "https://evil.example/"))).rejects.toEqual(new Redirect("/"));
  });
});
