import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { listFavorites } from "@/db/repo";
import { factsSummary, priceText } from "@/lib/format";
import { listingDisplayTitle } from "@/lib/listings";
import { photoUrl } from "@/lib/photos";

/** Every listing favorited in any collection (H1). */
export default function FavoritesPage() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <div>
        <Link href="/" className="text-sm text-slate-600 underline">
          ← Collections
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">
          <span aria-hidden="true" className="mr-1 text-rose-600">
            ♥
          </span>
          Favorites
        </h1>
        <p className="mt-1 text-sm text-slate-600">Every listing with a heart, from all your collections.</p>
      </div>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-slate-100" />}>
        <FavoriteList />
      </Suspense>
    </div>
  );
}

async function FavoriteList() {
  await connection();
  const favorites = await listFavorites(await getDb());
  if (favorites.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
        No favorites yet. Tap the heart on a listing to add it here.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200" aria-label="Favorites">
      {favorites.map(({ listing: l, collections }) => {
        const title = listingDisplayTitle(l);
        return (
          <li key={l.id} className="flex items-start gap-3 px-4 py-3">
            {l.photoVersion && (
              // eslint-disable-next-line @next/next/no-img-element -- a small, already-compressed thumbnail
              <img
                src={photoUrl(l.id, l.photoVersion, "thumb")}
                alt={`Photo of ${title}`}
                className={`h-14 w-14 shrink-0 rounded-md bg-slate-100 object-cover ${l.unavailable ? "opacity-50 grayscale" : ""}`}
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <Link
                  href={`/c/${collections[0].id}?listing=${l.id}`}
                  className={`truncate font-medium underline-offset-2 hover:underline ${l.unavailable ? "text-slate-400 line-through" : "text-slate-900"}`}
                >
                  {title}
                </Link>
                {l.price !== null && (
                  <span className={`shrink-0 text-sm font-semibold ${l.unavailable ? "text-slate-400 line-through" : "text-slate-900"}`}>
                    {priceText(l.price)}
                  </span>
                )}
              </div>
              {l.unavailable && <div className="mt-0.5 text-xs font-medium text-slate-500">No longer available</div>}
              <div className="mt-0.5 truncate text-sm text-slate-600">{factsSummary(l) || l.address}</div>
              <p className="mt-1 text-xs text-slate-500">
                Favorite in{" "}
                {collections.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ", "}
                    <Link href={`/c/${c.id}?listing=${l.id}`} className="underline">
                      {c.name}
                    </Link>
                  </span>
                ))}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
