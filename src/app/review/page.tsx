import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { listCollections, listWatchMatches } from "@/db/repo";
import { companyName } from "@/lib/watch/sites";
import { ReviewMatches } from "@/components/review/ReviewMatches";

/** Matches from property managers' own sites, to add to a collection or delete (W4). */
export default function ReviewPage() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <div>
        <Link href="/" className="text-sm text-slate-600 underline">
          ← Collections
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Review</h1>
        <p className="mt-1 text-sm text-slate-600">
          Units on property managers&apos; own sites with 2 bedrooms, 1.5 or more baths, rent up to $3,800, dogs
          allowed and in-unit laundry, from Culver City to Sawtelle and Century City.
        </p>
      </div>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-slate-100" />}>
        <Matches />
      </Suspense>
    </div>
  );
}

async function Matches() {
  await connection();
  const db = await getDb();
  const [matches, collections] = await Promise.all([listWatchMatches(db), listCollections(db)]);
  return (
    <ReviewMatches
      matches={matches.map((m) => ({ ...m, company: companyName(m.site) }))}
      collections={collections.map(({ id, name }) => ({ id, name }))}
    />
  );
}
