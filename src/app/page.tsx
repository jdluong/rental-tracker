import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { countFavorites, countWatchMatches, listCollections, listDestinations } from "@/db/repo";
import { NewCollectionForm } from "@/components/CollectionForms";
import { HomeDestinations } from "@/components/HomeDestinations";

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    // D13: destinations sit beside the collections on desktop, below them on a phone.
    <div className="mx-auto grid w-full max-w-5xl gap-10 px-4 py-8 md:grid-cols-[3fr_2fr]">
      <section aria-labelledby="collections-heading" className="min-w-0 space-y-8">
        <div>
          <h1 id="collections-heading" className="text-2xl font-semibold text-slate-900">
            Collections
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Group listings by search, e.g. &quot;SF 2027&quot; or &quot;Backup
            options&quot;.
          </p>
        </div>
        <Suspense
          fallback={
            <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
          }
        >
          <CollectionList />
        </Suspense>
        <Suspense>
          <AddNotice searchParams={searchParams} />
        </Suspense>
        <NewCollectionForm />
        <Suspense fallback={<div className="h-12 animate-pulse rounded-xl bg-slate-100" />}>
          <ReviewLink />
        </Suspense>
      </section>
      <section aria-labelledby="destinations-heading" className="min-w-0 space-y-4">
        <div>
          <h2 id="destinations-heading" className="text-2xl font-semibold text-slate-900">
            Destinations
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Places you go often, shared by every collection. Travel times show on a
            collection&apos;s map.
          </p>
        </div>
        <Suspense
          fallback={
            <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
          }
        >
          <DestinationList />
        </Suspense>
      </section>
    </div>
  );
}

/** X4: /new?url=… sends here when there's no collection yet; the new collection then gets the listing. */
async function AddNotice({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const { add } = await searchParams;
  if (typeof add !== "string" || !add) return null;
  return (
    <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      Create a collection first, then add the listing you shared to it.
    </p>
  );
}

/** W4: the property manager watch's Review page, with how many matches wait there. */
async function ReviewLink() {
  await connection();
  const matches = await countWatchMatches(await getDb());
  return (
    <Link
      href="/review"
      className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50"
    >
      <span className="font-medium text-slate-900">Review</span>
      <span className="text-sm text-slate-500">
        {matches} {matches === 1 ? "match" : "matches"}
      </span>
    </Link>
  );
}

async function DestinationList() {
  await connection();
  return <HomeDestinations destinations={await listDestinations(await getDb())} />;
}

async function CollectionList() {
  await connection();
  const db = await getDb();
  const [collections, favorites] = await Promise.all([
    listCollections(db),
    countFavorites(db),
  ]);
  if (collections.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
        No collections yet. Create one below to start adding listings.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <Link
        href="/favorites"
        className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50"
      >
        <span className="font-medium text-slate-900">
          <span aria-hidden="true" className="mr-1.5 text-rose-600">
            ♥
          </span>
          Favorites
        </span>
        <span className="text-sm text-slate-500">
          {favorites} {favorites === 1 ? "listing" : "listings"}
        </span>
      </Link>
      <ul
        className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200"
        aria-label="Collections"
      >
        {collections.map((c) => (
          <li key={c.id}>
            <Link
              href={`/c/${c.id}`}
              className="flex items-center justify-between px-4 py-3 hover:bg-slate-50"
            >
              <span className="font-medium text-slate-900">{c.name}</span>
              <span className="text-sm text-slate-500">
                {c.listingCount} {c.listingCount === 1 ? "listing" : "listings"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
