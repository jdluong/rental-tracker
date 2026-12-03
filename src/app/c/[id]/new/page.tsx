import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getCollection } from "@/db/repo";
import { ListingForm } from "@/components/ListingForm";
import { fillFromTextAvailable } from "@/lib/fill-from-text-service";

export default function NewListingPage(props: PageProps<"/c/[id]/new">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-100" />}>
        <NewListing {...props} />
      </Suspense>
    </div>
  );
}

async function NewListing({ params }: PageProps<"/c/[id]/new">) {
  await connection();
  const { id } = await params;
  const collection = await getCollection(await getDb(), id);
  if (!collection) notFound();
  return (
    <>
      <h1 className="mb-6 text-xl font-semibold text-slate-900">
        Add listing <span className="font-normal text-slate-500">to {collection.name}</span>
      </h1>
      <ListingForm
        collectionId={id}
        canFillFromText={fillFromTextAvailable()} fields={collection.fields} labels={collection.labels} listing={null} />
    </>
  );
}
