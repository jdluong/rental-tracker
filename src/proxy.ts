import { NextResponse, type NextRequest } from "next/server";
import { safeNext, SESSION_COOKIE, SIGN_IN_PATH, signInHref, verifySession } from "@/lib/session";

/**
 * The site password, until accounts (A1) ship: when APP_PASSWORD is set, every request needs the
 * signed session cookie the sign-in page sets (src/lib/session.ts). Pages without it go to the
 * sign-in page, which returns to them afterwards (e.g. /new?url=… from the Shortcut, X4); anything
 * else (server actions, photos) gets a 401. Leave APP_PASSWORD unset for local development.
 */
export async function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const signedIn = await verifySession(request.cookies.get(SESSION_COOKIE)?.value, password);
  if (pathname === SIGN_IN_PATH) {
    // Already signed in: carry on to where the sign-in would have gone.
    if (signedIn && request.method === "GET") {
      return NextResponse.redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url));
    }
    return NextResponse.next();
  }
  if (signedIn) return NextResponse.next();

  // A page loaded in the browser (not a server action, photo or client-side data fetch).
  const isPage = request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
  if (isPage) return NextResponse.redirect(new URL(signInHref(`${pathname}${search}`), request.url));
  return new NextResponse("Sign in required", { status: 401 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
