"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatFieldValue, type FieldDef } from "@/lib/fields";
import { factsSummary, priceText } from "@/lib/format";
import { listingDisplayTitle, type CollectionListing } from "@/lib/listings";
import { ListingDetail } from "./ListingDetail";
import { ButtonLink } from "./ui";

/** Choice values read fine alone ("garage"); other types need the field name ("Commute (min): 25"). */
function chipText(f: FieldDef, v: string): string {
  return f.type === "choice" || f.type === "multi_choice" ? v : `${f.name}: ${v}`;
}

/** Keeps ?listing=<id> in the URL in sync with the open listing, without a navigation. */
function syncUrl(listingId: string | null) {
  const url = new URL(window.location.href);
  if (listingId) url.searchParams.set("listing", listingId);
  else url.searchParams.delete("listing");
  window.history.replaceState(null, "", url);
}

/**
 * The collection's listings as a list, with the selected listing's details beside it
 * (desktop) or over it (phone). The map view joins this once a Google Maps key exists.
 */
export function CollectionView({
  collectionId,
  fields,
  listings,
  initialListingId,
}: {
  collectionId: string;
  fields: FieldDef[];
  listings: CollectionListing[];
  initialListingId: string | null;
}) {
  const valid = (id: string | null) => (id && listings.some((l) => l.id === id) ? id : null);
  const [openId, setOpenId] = useState<string | null>(valid(initialListingId));
  const rowRefs = useRef(new Map<string, HTMLLIElement>());

  // Next.js keeps visited pages mounted, so a new ?listing= (e.g. after saving) arrives as a prop
  // change rather than a fresh mount. Open that listing when it changes.
  const [lastInitial, setLastInitial] = useState(initialListingId);
  if (initialListingId !== lastInitial) {
    setLastInitial(initialListingId);
    if (valid(initialListingId)) setOpenId(initialListingId);
  }

  const open = listings.find((l) => l.id === openId) ?? null;
  const visibleFields = useMemo(() => fields.filter((f) => f.visible), [fields]);

  const select = useCallback((id: string | null) => {
    setOpenId(id);
    syncUrl(id);
  }, []);

  useEffect(() => {
    if (openId) rowRefs.current.get(openId)?.scrollIntoView({ block: "nearest" });
  }, [openId]);

  if (listings.length === 0) {
    return (
      <div className="mx-auto mt-16 max-w-sm px-4 text-center">
        <p className="text-lg font-medium text-slate-900">No listings yet</p>
        <p className="mt-1 text-sm text-slate-600">Add a rental you&apos;re interested in.</p>
        <ButtonLink href={`/c/${collectionId}/new`} variant="primary" className="mt-4">
          Add your first listing
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className={`relative flex min-h-0 flex-1 md:grid ${open ? "md:grid-cols-[1fr_minmax(320px,420px)]" : ""}`}>
      <ul
        className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto"
        aria-label="Listings"
        data-testid="listing-list"
      >
        {listings.map((l) => {
          const isOpen = l.id === openId;
          const chips = visibleFields
            .map((f) => ({ f, v: formatFieldValue(f, l.values[f.id]) }))
            .filter((x) => x.v)
            .slice(0, 4);
          return (
            <li
              key={l.id}
              ref={(el) => {
                if (el) rowRefs.current.set(l.id, el);
                else rowRefs.current.delete(l.id);
              }}
              className={isOpen ? "bg-slate-100" : "hover:bg-slate-50"}
              data-listing-id={l.id}
              aria-current={isOpen ? "true" : undefined}
            >
              <button type="button" className="block w-full px-4 py-3 text-left" onClick={() => select(l.id)}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium text-slate-900">{listingDisplayTitle(l)}</span>
                  {l.price !== null && (
                    <span className="shrink-0 text-sm font-semibold text-slate-900">{priceText(l.price)}</span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-sm text-slate-600">{factsSummary(l) || l.address}</div>
                {chips.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {chips.map(({ f, v }) => (
                      <span key={f.id} className="rounded bg-slate-200/70 px-1.5 py-0.5 text-xs text-slate-700">
                        {chipText(f, v)}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {open && (
        // Phone: full screen over the list. Desktop: a column beside it.
        <div className="fixed inset-0 z-20 md:static md:z-auto md:min-h-0 md:border-l md:border-slate-200">
          <ListingDetail listing={open} fields={fields} collectionId={collectionId} onClose={() => select(null)} />
        </div>
      )}
    </div>
  );
}
