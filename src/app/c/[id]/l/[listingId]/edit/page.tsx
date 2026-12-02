import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getCollection, getCollectionListing } from "@/db/repo";
import { ListingForm } from "@/components/ListingForm";
import { fillFromTextAvailable } from "@/lib/fill-from-text-service";
import { listingDisplayTitle } from "@/lib/listings";

export default function EditListingPage(props: PageProps<"/c/[id]/l/[listingId]/edit">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-100" />}>
        <EditListing {...props} />
      </Suspense>
    </div>
  );
}

async function EditListing({ params }: PageProps<"/c/[id]/l/[listingId]/edit">) {
  await connection();
  const { id, listingId } = await params;
  const db = await getDb();
  const [collection, listing] = await Promise.all([getCollection(db, id), getCollectionListing(db, id, listingId)]);
  if (!collection || !listing) notFound();
  return (
    <>
      <h1 className="mb-6 text-xl font-semibold text-slate-900">Edit {listingDisplayTitle(listing)}</h1>
      <ListingForm
        collectionId={id}
        canFillFromText={fillFromTextAvailable()} fields={collection.fields} labels={collection.labels} listing={listing} />
    </>
  );
}
