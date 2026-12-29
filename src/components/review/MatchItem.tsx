"use client";

import { useId, useState, useTransition } from "react";
import { addMatchAction, deleteMatchAction, type AddMatchResult } from "@/app/review/actions";
import { appendPhoto, compressPhoto } from "@/lib/compress-image";
import { factsSummary, priceText } from "@/lib/format";
import { listingDisplayTitle } from "@/lib/listings";
import { notStated } from "@/lib/watch/criteria";
import type { ReviewMatch } from "@/lib/watch/types";
import { buttonClass, ErrorList, inputClass, labelClass } from "../ui";

/** One match on the Review page (W4), with Add to collection and Delete (W5). */
export function MatchItem({
  match,
  collections,
  onAdded,
}: {
  match: ReviewMatch;
  collections: { id: string; name: string }[];
  onAdded: (result: Extract<AddMatchResult, { ok: true }>, photoMissing: boolean) => void;
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  const [target, setTarget] = useState("");
  const [photoFailed, setPhotoFailed] = useState(false);
  const [error, setError] = useState<string>();
  const [adding, startAdd] = useTransition();
  const [deleting, startDelete] = useTransition();
  const busy = adding || deleting;
  const title = listingDisplayTitle({ ...match, title: null });
  const photoSrc = match.photoUrl && !photoFailed ? `/review/photos/${match.id}` : null;
  // The collections can change while the picker is open.
  const collectionId = collections.some((c) => c.id === target) ? target : (collections[0]?.id ?? "");

  const add = () =>
    startAdd(async () => {
      setError(undefined);
      try {
        const fd = new FormData();
        let photoMissing = false;
        if (match.photoUrl) {
          // The photo is copied in as an L5 photo. Without it the unit is still worth adding.
          try {
            const res = await fetch(`/review/photos/${match.id}`);
            if (!res.ok) throw new Error(`Photo: ${res.status}`);
            appendPhoto(fd, await compressPhoto(await res.blob()));
          } catch {
            photoMissing = true;
          }
        }
        const result = await addMatchAction(match.id, collectionId, fd);
        if (result.ok) onAdded(result, photoMissing);
        else setError(result.error);
      } catch {
        setError("Couldn't add this unit. Try again.");
      }
    });

  const remove = () =>
    startDelete(async () => {
      setError(undefined);
      try {
        setError((await deleteMatchAction(match.id)).error);
      } catch {
        setError("Couldn't delete this unit. Try again.");
      }
    });

  return (
    <li aria-label={title} className="overflow-hidden rounded-xl border border-slate-200 sm:flex">
      {photoSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- passed through from the manager's site
        <img
          src={photoSrc}
          alt={`Photo of ${title}`}
          loading="lazy"
          className="h-44 w-full bg-slate-100 object-cover sm:h-auto sm:w-48 sm:shrink-0"
          onError={() => setPhotoFailed(true)}
        />
      ) : (
        <div className="flex h-20 w-full items-center justify-center bg-slate-100 text-sm text-slate-500 sm:h-auto sm:w-48 sm:shrink-0">
          No photo
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-3 p-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-lg font-semibold text-slate-900">{priceText(match.rent)}</span>
            <span className="text-sm text-slate-600">{factsSummary(match)}</span>
          </div>
          <h2 className="font-medium text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {match.company} ·{" "}
            <a href={match.url} target="_blank" rel="noopener noreferrer" className="underline">
              View on site
            </a>
          </p>
        </div>
        {notStated(match).length > 0 && (
          <ul aria-label="Not stated" className="flex flex-wrap gap-2 text-xs font-medium text-amber-900">
            {notStated(match).map((marker) => (
              <li key={marker} className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5">
                {marker}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={buttonClass.secondary}
            aria-expanded={picking}
            disabled={busy}
            onClick={() => setPicking(!picking)}
          >
            Add to collection
          </button>
          <button type="button" className={buttonClass.danger} disabled={busy} onClick={remove}>
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </div>
        {picking &&
          (collections.length === 0 ? (
            <p className="text-sm text-slate-600">No collections yet. Create one on the home page first.</p>
          ) : (
            <form
              aria-label={`Add ${title} to a collection`}
              className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <label htmlFor={`${id}-collection`} className={labelClass}>
                Collection
              </label>
              <select
                id={`${id}-collection`}
                className={inputClass}
                value={collectionId}
                onChange={(e) => setTarget(e.target.value)}
              >
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <button type="submit" className={buttonClass.primary} disabled={busy}>
                  {adding ? "Adding…" : "Add"}
                </button>
                <button type="button" className={buttonClass.ghost} disabled={busy} onClick={() => setPicking(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ))}
        <ErrorList errors={error} />
      </div>
    </li>
  );
}
