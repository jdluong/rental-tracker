import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import * as repo from "@/db/repo";
import { CollectionView } from "@/components/CollectionView";
import { ButtonLink } from "@/components/ui";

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
  const [listings, destinations] = await Promise.all([
    repo.listCollectionListings(db, id),
    repo.listDestinations(db),
  ]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2">
        <h1 className="mr-auto truncate text-lg font-semibold text-slate-900">{collection.name}</h1>
        <ButtonLink href={`/c/${id}/settings`} variant="ghost">
          Fields & labels
        </ButtonLink>
        <ButtonLink href={`/c/${id}/new`} variant="primary">
          + Add listing
        </ButtonLink>
      </div>
      <CollectionView
        collectionId={id}
        fields={collection.fields}
        labels={collection.labels}
        listings={listings}
        initialListingId={typeof listing === "string" ? listing : null}
        destinations={destinations}
      />
    </div>
  );
}
