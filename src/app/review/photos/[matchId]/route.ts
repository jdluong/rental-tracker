import { getDb } from "@/db/client";
import { getWatchMatch } from "@/db/repo";
import { fetchMatchPhoto } from "@/lib/watch/fetch";

/**
 * A match's photo, passed through from its site (W4). Being on our own address lets the browser
 * compress it into a listing photo when the match is added (W5).
 */
export async function GET(_: Request, ctx: RouteContext<"/review/photos/[matchId]">) {
  const { matchId } = await ctx.params;
  const match = await getWatchMatch(await getDb(), matchId);
  const photo = match && (await fetchMatchPhoto(match));
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(photo.body, {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
