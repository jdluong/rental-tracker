"use client";

import { useOptimistic, useTransition } from "react";
import { setFavoriteAction } from "@/app/actions";

/**
 * The heart (H1/H2): favorites a listing in one collection. A toggle button named
 * "Favorite <listing>", pressed when it's a favorite. Changes show at once and save behind.
 */
export function FavoriteButton({
  collectionId,
  listingId,
  title,
  isFavorite,
  className = "",
}: {
  collectionId: string;
  listingId: string;
  title: string;
  isFavorite: boolean;
  className?: string;
}) {
  const [on, setOn] = useOptimistic(isFavorite);
  const [, startTransition] = useTransition();
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Favorite ${title}`}
      title={on ? "Remove from favorites" : "Add to favorites"}
      onClick={() =>
        startTransition(async () => {
          setOn(!on);
          await setFavoriteAction(collectionId, listingId, !on);
        })
      }
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl leading-none transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
        on ? "text-rose-600" : "text-slate-400 hover:text-rose-500"
      } ${className}`}
    >
      <span aria-hidden="true">{on ? "♥" : "♡"}</span>
    </button>
  );
}
