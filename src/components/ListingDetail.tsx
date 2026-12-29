"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  deleteListingAction,
  removeListingFromCollectionAction,
  removeListingPhotoAction,
  setListingPhotoAction,
  setListingUnavailableAction,
} from "@/app/actions";
import { appendPhoto } from "@/lib/compress-image";
import { photoUrl } from "@/lib/photos";
import { PhotoPicker } from "./PhotoPicker";
import { CopyListing, type CopyNotice } from "./CopyListing";
import { FavoriteButton } from "./FavoriteButton";
import { ChevronDownIcon } from "./icons";
import { LabelToggles } from "./Labels";
import type { LabelDef } from "@/lib/labels";
import { formatDate, formatFieldValue, type FieldDef } from "@/lib/fields";
import { factsSummary, hostOf, priceText, propertyTypeText, shortAddress } from "@/lib/format";
import { listingDisplayTitle, type CollectionListing } from "@/lib/listings";
import { buttonClass, ViewInGoogleMaps } from "./ui";
import { StreetView } from "./map";
import { TrashIcon } from "./icons";

export function ListingDetail({
  listing,
  fields,
  labels = [],
  collectionId,
  onClose,
  onRemoved = onClose,
  collapsed = false,
  onToggleCollapsed,
  collections = [],
  onCopied,
}: {
  listing: CollectionListing;
  fields: FieldDef[];
  labels?: LabelDef[];
  collectionId: string;
  onClose: () => void;
  /** Called after the listing is deleted or removed from this collection. */
  onRemoved?: () => void;
  /** Desktop: folded down to its header, the listing still selected. */
  collapsed?: boolean;
  /** Desktop: shows a button that folds the details down to their header and back. */
  onToggleCollapsed?: () => void;
  /** The other collections, for Copy to… and Move to… (C4). */
  collections?: { id: string; name: string }[];
  /** Called after the listing is copied or moved (C4); without it, those aren't offered. */
  onCopied?: (notice: CopyNotice) => void;
}) {
  const title = listingDisplayTitle(listing);
  // The title defaults to the address; only repeat the address under a custom title.
  const where = listing.title?.trim()
    ? `${shortAddress(listing.address)}${listing.unit ? ` · Unit ${listing.unit}` : ""}`
    : listing.unit
      ? `Unit ${listing.unit}`
      : null;
  const summary = [priceText(listing.price), factsSummary(listing)].filter(Boolean).join(" · ");
  // The built-in facts, named like the custom fields.
  const builtIn = (
    [
      ["Rent", priceText(listing.price)],
      ["Bedrooms", listing.beds === null ? null : listing.beds === 0 ? "Studio" : String(listing.beds)],
      ["Bathrooms", listing.baths === null ? null : String(listing.baths)],
      ["Sq ft", listing.sqft === null ? null : listing.sqft.toLocaleString("en-US")],
      ["Type", propertyTypeText(listing.propertyType)],
      ["Available", listing.availableDate ? formatDate(listing.availableDate) : null],
    ] as [string, string | null][]
  ).filter((row): row is [string, string] => row[1] !== null);
  const visibleFields = fields.filter((f) => f.visible);

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby="listing-detail-title"
      className={`flex flex-col bg-white ${collapsed ? "h-full md:h-auto" : "h-full"}`}
      data-testid="listing-detail"
    >
      <div className="border-b border-slate-200 p-4">
        <div className="flex items-start gap-2">
          <h2 id="listing-detail-title" className="min-w-0 flex-1 self-center text-lg font-semibold leading-tight text-slate-900">
            {listing.url ? (
              <a
                href={listing.url}
                target="_blank"
                rel="noreferrer noopener"
                title={`Open on ${hostOf(listing.url)}`}
                className="underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
              >
                {title}
                <span aria-hidden="true" className="ml-1 text-sm text-slate-400">
                  ↗
                </span>
              </a>
            ) : (
              title
            )}
          </h2>
        <FavoriteButton collectionId={collectionId} listingId={listing.id} title={title} isFavorite={listing.isFavorite} />
        <Link href={`/c/${collectionId}/l/${listing.id}/edit`} className={buttonClass.secondary}>
          Edit
        </Link>
        {onToggleCollapsed && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            // Desktop only: a phone's details are full screen, with nothing to fold to. max-md:hidden,
            // not hidden + md:inline-flex, which the ghost style's own inline-flex overrides.
            className={`${buttonClass.ghost} max-md:hidden`}
            aria-label={collapsed ? "Expand details" : "Collapse details"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand details" : "Collapse details"}
          >
            <ChevronDownIcon className={`h-4 w-4 ${collapsed ? "" : "rotate-180"}`} />
          </button>
        )}
        {/* Bigger on a phone (UI26), where it's the header's last button. */}
        <button
          type="button"
          onClick={onClose}
          className={`${buttonClass.ghost} max-md:-mr-1 max-md:h-11 max-md:w-11 max-md:p-0 max-md:text-[1.35rem]`}
          aria-label="Close details"
        >
          ✕
        </button>
        </div>
        {/* Below the title and its buttons, across the card's full width: where, then the rent and size. */}
        {where && <p className="mt-1 text-sm text-slate-600">{where}</p>}
        {summary && <p className={`${where ? "" : "mt-1 "}text-sm text-slate-600`}>{summary}</p>}
      </div>

      <div className={`flex-1 space-y-6 overflow-y-auto p-4 ${collapsed ? "md:hidden" : ""}`}>
        <ListingPhoto listing={listing} title={title} />

        {listing.lat !== null && listing.lng !== null && (
          <StreetView location={{ lat: listing.lat, lng: listing.lng }} title={title} />
        )}
        <ViewInGoogleMaps listing={listing} />

        {listing.unavailable && (
          <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700">
            No longer available
          </p>
        )}

        {builtIn.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Details</h3>
            <dl className="grid grid-cols-[minmax(0,40%)_1fr] gap-x-3 gap-y-1.5 text-sm">
              {builtIn.map(([name, value]) => (
                <div key={name} role="group" aria-label={name} className="col-span-2 grid grid-cols-subgrid">
                  <dt className="text-slate-500">{name}</dt>
                  <dd className="font-medium text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Labels</h3>
          {labels.length > 0 ? (
            // Keyed by listing: the panel stays mounted while the selection changes.
            <LabelToggles
              key={listing.id}
              collectionId={collectionId}
              listingId={listing.id}
              labels={labels}
              labelIds={listing.labelIds}
            />
          ) : (
            <p className="text-sm text-slate-500">
              No labels yet.{" "}
              <Link href={`/c/${collectionId}/settings`} className="underline">
                Create labels
              </Link>{" "}
              like Toured or Applied.
            </p>
          )}
        </section>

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
                    <dd className={v ? "font-medium text-slate-900" : "text-slate-400"}>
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

        {listing.description && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Description</h3>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{listing.description}</p>
          </section>
        )}

        <p className="text-xs text-slate-400">Added {formatDate(listing.addedAt.slice(0, 10))}</p>

        <ListingActions
          listing={listing}
          collectionId={collectionId}
          onRemoved={onRemoved}
          collections={collections}
          onCopied={onCopied}
        />
      </div>
    </aside>
  );
}

/** Changes to the listing itself, as opposed to its fields (Edit). */
function ListingActions({
  listing,
  collectionId,
  onRemoved,
  collections,
  onCopied,
}: {
  listing: CollectionListing;
  collectionId: string;
  onRemoved: () => void;
  collections: { id: string; name: string }[];
  onCopied?: (notice: CopyNotice) => void;
}) {
  const [pending, startTransition] = useTransition();
  const title = listingDisplayTitle(listing);
  const others = listing.collectionCount - 1;
  return (
    <section aria-labelledby="listing-actions" className="space-y-2 border-t border-slate-200 pt-4">
      <h3 id="listing-actions" className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        Manage
      </h3>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={pending}
          onClick={() => startTransition(() => setListingUnavailableAction(listing.id, !listing.unavailable))}
        >
          {listing.unavailable ? "Mark as available again" : "Mark as no longer available"}
        </button>
        {/* Removing only differs from deleting when the listing is in another collection too. */}
        {others > 0 && (
          <button
            type="button"
            className={buttonClass.secondary}
            disabled={pending}
            onClick={() => {
              if (!confirm(`Remove "${title}" from this collection? It stays in your other ${others === 1 ? "collection" : `${others} collections`}.`))
                return;
              startTransition(async () => {
                await removeListingFromCollectionAction(collectionId, listing.id);
                onRemoved();
              });
            }}
          >
            Remove from this collection
          </button>
        )}
        <button
          type="button"
          className={buttonClass.danger}
          disabled={pending}
          aria-label={`Delete ${title}`}
          onClick={() => {
            const where = others > 0 ? ` from all ${others + 1} collections` : "";
            if (!confirm(`Delete "${title}"${where}? Its field values and notes go too. This can't be undone.`)) return;
            startTransition(async () => {
              await deleteListingAction(listing.id);
              onRemoved();
            });
          }}
        >
          <TrashIcon />
          Delete
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {listing.unavailable
          ? "Shown struck through in every collection."
          : "For a rented or withdrawn listing. It stays in every collection, struck through."}
      </p>
      {onCopied && (
        // Keyed by listing: the panel stays mounted while the selection changes.
        <CopyListing
          key={listing.id}
          collectionId={collectionId}
          listingId={listing.id}
          title={title}
          collections={collections}
          onDone={onCopied}
        />
      )}
    </section>
  );
}

/** The listing's photo, saved as soon as one is pasted or uploaded. */
function ListingPhoto({ listing, title }: { listing: CollectionListing; title: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();
  return (
    <PhotoPicker
      title={title}
      src={listing.photoVersion ? photoUrl(listing.id, listing.photoVersion) : null}
      busy={pending}
      error={error}
      onPhoto={(photo) =>
        new Promise<void>((resolve) =>
          startTransition(async () => {
            const fd = new FormData();
            appendPhoto(fd, photo);
            setError(await setListingPhotoAction(listing.id, fd));
            resolve();
          }),
        )
      }
      onRemove={() => startTransition(() => removeListingPhotoAction(listing.id))}
    />
  );
}
