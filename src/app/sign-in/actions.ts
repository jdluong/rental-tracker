"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  passwordMatches,
  safeNext,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  signSession,
} from "@/lib/session";

export type SignInState = { error: string } | undefined;

/**
 * Checks the site password; when it matches, sets the 90-day session cookie (HttpOnly, Secure,
 * SameSite=Lax; a signed expiry, never the password) and returns to the address first asked for.
 */
export async function signInAction(_: SignInState, fd: FormData): Promise<SignInState> {
  const password = process.env.APP_PASSWORD;
  const next = safeNext(fd.get("next"));
  if (!password) redirect(next);
  const supplied = fd.get("password");
  if (typeof supplied !== "string" || !passwordMatches(supplied, password)) {
    // A short pause makes guessing slow.
    await new Promise((r) => setTimeout(r, 400));
    return { error: "That password isn't right." };
  }
  (await cookies()).set(SESSION_COOKIE, await signSession(password), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  redirect(next);
}
