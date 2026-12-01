import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { countFavorites, listCollections } from "@/db/repo";
import { NewCollectionForm } from "@/components/CollectionForms";

export default function HomePage() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Collections</h1>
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
      <NewCollectionForm />
    </div>
  );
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
