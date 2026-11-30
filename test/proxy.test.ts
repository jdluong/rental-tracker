import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const request = (auth?: string) =>
  new NextRequest("https://rentals.example.com/c/1", auth ? { headers: { authorization: auth } } : undefined);
const basic = (user: string, pass: string) => "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

afterEach(() => vi.unstubAllEnvs());

describe("A1: site password until sign-in ships", () => {
  it("lets every request through when no password is configured", () => {
    vi.stubEnv("APP_PASSWORD", "");
    expect(proxy(request()).status).toBe(200);
  });

  it("asks for the password when one is configured", () => {
    vi.stubEnv("APP_PASSWORD", "s3cret-pass");
    const res = proxy(request());
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Basic /);
  });

  it("rejects a wrong password, and accepts the right one with any username", () => {
    vi.stubEnv("APP_PASSWORD", "s3cret-pass");
    expect(proxy(request(basic("john", "wrong"))).status).toBe(401);
    expect(proxy(request(basic("john", "s3cret-pass"))).status).toBe(200);
    expect(proxy(request(basic("", "s3cret-pass"))).status).toBe(200);
    // Partial matches don't count: a prefix, or the right password with extra characters.
    expect(proxy(request(basic("john", "s3cret"))).status).toBe(401);
    expect(proxy(request(basic("john", "s3cret-pass!"))).status).toBe(401);
  });

  it("handles passwords containing a colon and malformed headers", () => {
    vi.stubEnv("APP_PASSWORD", "a:b:c");
    expect(proxy(request(basic("x", "a:b:c"))).status).toBe(200);
    expect(proxy(request("Basic not-base64!!")).status).toBe(401);
  });
});
