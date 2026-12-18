import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { getDb } from "@/db/client";
import * as repo from "@/db/repo";
import { CollectionView } from "@/components/CollectionView";
import { RememberCollection } from "@/components/RememberCollection";
import { ButtonLink } from "@/components/ui";
import { CollectionTitle } from "@/components/CollectionForms";

export default function CollectionPage(props: PageProps<"/c/[id]">) {
  return (
    <Suspense fallback={<div className="m-4 h-full animate-pulse rounded-xl bg-slate-100" />}>
      <Collection {...props} />
    </Suspense>
  );
}

async function Collection({ params, searchParams }: PageProps<"/c/[id]">) {
  await connection();
  const { id } = await params;
  const { listing } = await searchParams;
  const db = await getDb();
  const collection = await repo.getCollection(db, id);
  if (!collection) notFound();
  const [listings, destinations, collections] = await Promise.all([
    repo.listCollectionListings(db, id),
    repo.listDestinations(db),
    repo.listCollections(db),
  ]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RememberCollection id={id} />
      <div className="shrink-0 border-b border-slate-200 px-4 py-2">
        <Link
          href="/"
          className="mb-1.5 hidden items-center gap-1 rounded-md text-sm text-slate-600 hover:text-slate-900 md:inline-flex"
        >
          ← Back to home
        </Link>
        <div className="flex items-center gap-2 md:gap-3">
          <CollectionTitle collectionId={id} name={collection.name} listingCount={listings.length} />
          <ButtonLink href={`/c/${id}/new`} variant="primary" className="shrink-0 max-md:px-2.5">
            + Add<span className="hidden md:inline"> listing</span>
          </ButtonLink>
          {/* Shorter on the phone, where the header must fit on one row. */}
          <ButtonLink href={`/c/${id}/settings`} variant="secondary" className="shrink-0 max-md:px-2.5">
            <span className="hidden md:inline">Manage fields and labels</span>
            <span className="md:hidden">Fields &amp; labels</span>
          </ButtonLink>
        </div>
      </div>
      <CollectionView
        collectionId={id}
        fields={collection.fields}
        labels={collection.labels}
        listings={listings}
        initialListingId={typeof listing === "string" ? listing : null}
        destinations={destinations}
        otherCollections={collections.filter((c) => c.id !== id).map((c) => ({ id: c.id, name: c.name }))}
      />
    </div>
  );
}
