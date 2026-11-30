import { getDb } from "@/db/client";
import { getListingPhoto } from "@/db/repo";

/**
 * Serves a listing's photo: `/photos/<listingId>?v=<version>` or `...&size=thumb`.
 * The version in the URL changes whenever the photo does, so browsers may cache it for good.
 * It's `private` so shared caches never store it (the site is behind a password).
 * Reading the request (`?size=`) already makes this handler dynamic, so it never prerenders.
 */
export async function GET(req: Request, ctx: RouteContext<"/photos/[listingId]">) {
  const { listingId } = await ctx.params;
  const size = new URL(req.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
  const photo = await getListingPhoto(await getDb(), listingId, size);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.bytes), {
    headers: {
      "Content-Type": photo.contentType,
      "Content-Length": String(photo.bytes.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
