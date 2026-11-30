"use client";

import Link from "next/link";
import { formatDate, formatFieldValue, type FieldDef } from "@/lib/fields";
import { availableText, factsSummary, hostOf, priceText, propertyTypeText } from "@/lib/format";
import { listingDisplayTitle, type CollectionListing } from "@/lib/listings";
import { buttonClass } from "./ui";

export function ListingDetail({
  listing,
  fields,
  collectionId,
  onClose,
}: {
  listing: CollectionListing;
  fields: FieldDef[];
  collectionId: string;
  onClose: () => void;
}) {
  const title = listingDisplayTitle(listing);
  const facts = [priceText(listing.price), factsSummary(listing), propertyTypeText(listing.propertyType), availableText(listing.availableDate)].filter(Boolean);
  const visibleFields = fields.filter((f) => f.visible);

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby="listing-detail-title"
      className="flex h-full flex-col bg-white"
      data-testid="listing-detail"
    >
      <div className="flex items-start gap-2 border-b border-slate-200 p-4">
        <div className="min-w-0 flex-1">
          <h2 id="listing-detail-title" className="text-lg font-semibold leading-tight text-slate-900">
            {title}
          </h2>
          {/* The title defaults to the address; only repeat the address under a custom title. */}
          {listing.title?.trim() && (
            <p className="mt-0.5 text-sm text-slate-600">
              {listing.address}
              {listing.unit ? ` · Unit ${listing.unit}` : ""}
            </p>
          )}
        </div>
        <Link href={`/c/${collectionId}/l/${listing.id}/edit`} className={buttonClass.secondary}>
          Edit
        </Link>
        <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label="Close details">
          ✕
        </button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {facts.length > 0 && (
          <ul className="space-y-1 text-sm text-slate-800">
            {facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}

        {visibleFields.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Fields</h3>
            <dl className="grid grid-cols-[minmax(0,40%)_1fr] gap-x-3 gap-y-1.5 text-sm">
              {visibleFields.map((f) => {
                const v = formatFieldValue(f, listing.values[f.id]);
                return (
                  // Each name/value pair is a group named after the field, so assistive tech (and
                  // tests) can address "the value of Parking".
                  <div
                    key={f.id}
                    role="group"
                    aria-labelledby={`term-${f.id}`}
                    className="col-span-2 grid grid-cols-subgrid"
                  >
                    <dt id={`term-${f.id}`} className="text-slate-500">
                      {f.name}
                    </dt>
                    <dd className={v ? "text-slate-900" : "text-slate-400"}>
                      {f.type === "url" && v ? (
                        <a href={v} target="_blank" rel="noreferrer noopener" className="underline">
                          {hostOf(v)}
                        </a>
                      ) : (
                        v || "—"
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        )}

        {listing.notes && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Notes</h3>
            <p className="whitespace-pre-wrap text-sm text-slate-800">{listing.notes}</p>
          </section>
        )}

        {listing.urls.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Links</h3>
            <ul className="space-y-1 text-sm">
              {listing.urls.map((u) => (
                <li key={u}>
                  <a href={u} target="_blank" rel="noreferrer noopener" className="text-slate-900 underline">
                    {hostOf(u)}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {listing.description && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Description</h3>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{listing.description}</p>
          </section>
        )}

        <p className="text-xs text-slate-400">Added {formatDate(listing.addedAt.slice(0, 10))}</p>
      </div>
    </aside>
  );
}
