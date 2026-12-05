import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getCollection, listCollections } from "@/db/repo";
import { CollectionPicker } from "@/components/CollectionPicker";
import { ListingForm } from "@/components/ListingForm";
import { fillFromTextAvailable } from "@/lib/fill-from-text-service";
import { LAST_COLLECTION_COOKIE, shareTarget, sharedListingUrl } from "@/lib/last-collection";

/**
 * X4: /new?url=<listing URL>, opened by the "Add to Rental Tracker" Shortcut from Safari's share
 * sheet. The add-listing form with Link filled, in the collection last opened on this device.
 */
export default function NewFromLinkPage(props: PageProps<"/new">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-100" />}>
        <NewFromLink {...props} />
      </Suspense>
    </div>
  );
}

const param = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function NewFromLink({ searchParams }: PageProps<"/new">) {
  await connection();
  const query = await searchParams;
  const { url, extra } = sharedListingUrl(param(query.url));
  const db = await getDb();
  const collections = await listCollections(db);
  const target = shareTarget(collections, {
    url,
    requested: param(query.collection),
    last: (await cookies()).get(LAST_COLLECTION_COOKIE)?.value,
  });
  if ("redirect" in target) redirect(target.redirect);
  const collection = await getCollection(db, target.collection.id);
  if (!collection) redirect("/");

  return (
    <>
      <h1 className="mb-4 text-xl font-semibold text-slate-900">Add listing</h1>
      {extra && (
        <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {url
            ? "The shared link came with other text, so only its web address went into Link."
            : "The shared link wasn't a web address, so Link is empty."}{" "}
          Check the Shortcut&apos;s URL Encode step: its input should be only the Shortcut Input&apos;s URL.
        </p>
      )}
      <div className="mb-6">
        <CollectionPicker collections={collections} selectedId={collection.id} url={url} />
      </div>
      {/* A new form per collection: its fields and labels differ. */}
      <ListingForm
        key={collection.id}
        collectionId={collection.id}
        canFillFromText={fillFromTextAvailable()}
        fields={collection.fields}
        labels={collection.labels}
        listing={null}
        initialUrl={url}
      />
    </>
  );
}
