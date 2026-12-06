// The site password's sign-in (X4; stands in for A1's accounts). Signing in sets a cookie that lasts
// 90 days. Its value is the expiry and an HMAC-SHA256 signature of it, keyed by APP_PASSWORD: it
// never holds the password, it can't be forged or extended without it, and changing the password
// signs everyone out. Web Crypto only, so the proxy and server actions share it.

export const SESSION_COOKIE = "rt_session";
export const SESSION_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
export const SIGN_IN_PATH = "/sign-in";

const encoder = new TextEncoder();

function key(password: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(password), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

const message = (expires: number) => encoder.encode(`rental-tracker session v1 ${expires}`);

function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** A session cookie value, valid for 90 days from `now` (ms). */
export async function signSession(password: string, now = Date.now()): Promise<string> {
  const expires = Math.floor(now / 1000) + SESSION_MAX_AGE_SECONDS;
  const signature = await crypto.subtle.sign("HMAC", await key(password), message(expires));
  return `${expires}.${toBase64Url(signature)}`;
}

/** True when `value` was signed with `password` and hasn't expired. */
export async function verifySession(value: string | undefined, password: string, now = Date.now()): Promise<boolean> {
  if (!value || !password) return false;
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]+)$/.exec(value);
  if (!match) return false;
  const expires = Number(match[1]);
  const nowSeconds = Math.floor(now / 1000);
  if (expires <= nowSeconds || expires > nowSeconds + SESSION_MAX_AGE_SECONDS) return false;
  const signature = fromBase64Url(match[2]);
  if (!signature) return false;
  // subtle.verify compares in constant time.
  return crypto.subtle.verify("HMAC", await key(password), signature, message(expires));
}

/** Compares a typed password with the site's, in time that doesn't depend on where they differ. */
export function passwordMatches(supplied: string, password: string): boolean {
  let diff = supplied.length ^ password.length;
  for (let i = 0; i < Math.max(supplied.length, password.length); i++) {
    diff |= (supplied.charCodeAt(i) || 0) ^ (password.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/**
 * Where to go after signing in: the address first asked for, if it's a path on this site. Anything
 * else (another site, "//host", the sign-in page itself) goes home.
 */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const url = new URL(next, "http://app.invalid");
    if (url.origin !== "http://app.invalid" || url.pathname === SIGN_IN_PATH) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

/** The sign-in address that returns to `next` afterwards. */
export function signInHref(next: string): string {
  const back = safeNext(next);
  return back === "/" ? SIGN_IN_PATH : `${SIGN_IN_PATH}?${new URLSearchParams({ next: back })}`;
}
