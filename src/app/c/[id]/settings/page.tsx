import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getCollection, listCollectionListings, listFieldSuggestions, listLabelSuggestions } from "@/db/repo";
import { DeleteCollection, DuplicateCollection, RenameCollectionForm } from "@/components/CollectionForms";
import { FieldsManager } from "@/components/FieldsManager";
import { LabelsManager } from "@/components/LabelsManager";

export default function SettingsPage(props: PageProps<"/c/[id]/settings">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-100" />}>
        <Settings {...props} />
      </Suspense>
    </div>
  );
}

async function Settings({ params }: PageProps<"/c/[id]/settings">) {
  await connection();
  const { id } = await params;
  const db = await getDb();
  const collection = await getCollection(db, id);
  if (!collection) notFound();
  const [suggestions, labelSuggestions, listings] = await Promise.all([
    listFieldSuggestions(db, id),
    listLabelSuggestions(db, id),
    listCollectionListings(db, id),
  ]);
  return (
    <div className="space-y-8">
      <div>
        <Link href={`/c/${id}`} className="text-sm text-slate-600 underline">
          ← Back to {collection.name}
        </Link>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">Collection settings</h1>
      </div>
      <RenameCollectionForm collectionId={id} name={collection.name} />
      <FieldsManager collectionId={id} fields={collection.fields} suggestions={suggestions} />
      <LabelsManager collectionId={id} labels={collection.labels} suggestions={labelSuggestions} />
      <DuplicateCollection collectionId={id} name={collection.name} />
      <DeleteCollection collectionId={id} name={collection.name} listingCount={listings.length} />
    </div>
  );
}
