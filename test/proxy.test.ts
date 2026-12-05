import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { SESSION_COOKIE, signSession } from "@/lib/session";

const PASSWORD = "s3cret-pass";
const HTML = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

function request(path: string, { cookie, accept = HTML, method = "GET" }: { cookie?: string; accept?: string; method?: string } = {}) {
  const headers = new Headers({ accept });
  if (cookie !== undefined) headers.set("cookie", `${SESSION_COOKIE}=${cookie}`);
  return new NextRequest(`https://rentals.example.com${path}`, { headers, method });
}

beforeEach(() => vi.stubEnv("APP_PASSWORD", PASSWORD));
afterEach(() => vi.unstubAllEnvs());

describe("X4/A1: the site password's sign-in", () => {
  it("lets every request through when no password is configured", async () => {
    vi.stubEnv("APP_PASSWORD", "");
    const res = await proxy(request("/c/1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("sends a signed-out page to the sign-in page, remembering the address asked for", async () => {
    const shared = "/new?url=" + encodeURIComponent("https://example.com/home?id=1&b=2");
    const res = await proxy(request(shared));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("next")).toBe(shared);
    // No Basic-auth prompt any more.
    expect(res.headers.get("www-authenticate")).toBeNull();
  });

  it("answers 401 to signed-out requests that aren't pages: server actions, photos, data fetches", async () => {
    expect((await proxy(request("/c/1", { method: "POST", accept: "text/x-component" }))).status).toBe(401);
    expect((await proxy(request("/photos/abc", { accept: "image/*" }))).status).toBe(401);
  });

  it("lets a request with a valid session cookie through without signing in", async () => {
    const cookie = await signSession(PASSWORD);
    const page = await proxy(request("/new?url=x", { cookie }));
    expect(page.status).toBe(200);
    expect(page.headers.get("location")).toBeNull();
    expect((await proxy(request("/c/1", { cookie, method: "POST", accept: "text/x-component" }))).status).toBe(200);
  });

  it("rejects a cookie that's tampered with, expired, or signed with another password", async () => {
    const valid = await signSession(PASSWORD);
    const [expires, signature] = valid.split(".");
    const tampered = `${Number(expires) + 86_400}.${signature}`;
    const expired = await signSession(PASSWORD, Date.now() - 91 * 24 * 60 * 60 * 1000);
    const otherPassword = await signSession("old-password");
    for (const cookie of [tampered, expired, otherPassword, "", "garbage", PASSWORD]) {
      const res = await proxy(request("/c/1", { cookie }));
      expect(res.status, cookie).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/sign-in");
    }
  });

  it("shows the sign-in page when signed out, and skips it when already signed in", async () => {
    expect((await proxy(request("/sign-in?next=%2Fc%2F1"))).status).toBe(200);
    const res = await proxy(request("/sign-in?next=%2Fc%2F1", { cookie: await signSession(PASSWORD) }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://rentals.example.com/c/1");
  });
});
