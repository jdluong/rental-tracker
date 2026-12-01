"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  addDestinationAction,
  deleteDestinationAction,
  renameDestinationAction,
  searchPlacesAction,
} from "@/app/actions";
import { categoryText, isSaved, type Destination, type PlaceResult, type SearchBias } from "@/lib/destinations";
import { buttonClass, inputClass } from "./ui";

/** How long typing pauses before a search runs. Each Google search is billed. */
const SEARCH_DELAY_MS = 500;
const MIN_QUERY = 3;

type SearchState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "done"; query: string; places: PlaceResult[] }
  | { status: "error"; message: string };

/**
 * The destinations panel (D10), opened from the map: over the map's right side on desktop, a bottom
 * sheet on a phone. "+ Add destination" opens add mode (D11): a place search, biased to the selected
 * listing or else the map's view, whose results are added as concrete destinations (D4). The list
 * below can be renamed and deleted. Travel times, trip settings and routes come in later slices.
 */
export function DestinationsPanel({
  destinations,
  getBias,
  onClose,
}: {
  destinations: Destination[];
  /** Read when a search runs, so it uses the selection and map view of that moment. */
  getBias: () => SearchBias | null;
  onClose: () => void;
}) {
  const headingId = useId();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);

  // Leaving add mode puts focus back on the button that opened it.
  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  return (
    <section
      aria-labelledby={headingId}
      className="absolute inset-x-0 bottom-0 z-[1050] flex max-h-[75%] flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl md:inset-x-auto md:top-3 md:right-3 md:bottom-3 md:max-h-none md:w-[360px] md:rounded-xl md:border"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-2">
        <h2 id={headingId} className="mr-auto text-base font-semibold text-slate-900">
          Destinations
        </h2>
        <button type="button" className={buttonClass.ghost} aria-label="Close destinations" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="shrink-0 border-b border-slate-100 p-3">
        {adding ? (
          <AddDestination destinations={destinations} getBias={getBias} onDone={() => setAdding(false)} />
        ) : (
          <button
            ref={addButton}
            type="button"
            className={`${buttonClass.primary} w-full`}
            onClick={() => setAdding(true)}
          >
            + Add destination
          </button>
        )}
      </div>

      {/* While adding, the rest of the panel is greyed out and can't be used. */}
      <div inert={adding} aria-hidden={adding || undefined} className={`min-h-0 flex-1 overflow-y-auto ${adding ? "opacity-40" : ""}`}>
        {destinations.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-600">
            No destinations yet. Add the places you go often, like work, a gym or a grocery store.
          </p>
        ) : (
          <ul aria-label="Saved destinations" className="divide-y divide-slate-100">
            {destinations.map((d) => (
              <DestinationRow key={d.id} destination={d} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function AddDestination({
  destinations,
  getBias,
  onDone,
}: {
  destinations: Destination[];
  getBias: () => SearchBias | null;
  onDone: () => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const getBiasRef = useRef(getBias);
  useEffect(() => {
    getBiasRef.current = getBias;
  });

  const q = query.trim();
  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearch({ status: "searching" });
      const result = await searchPlacesAction(q, getBiasRef.current());
      if (cancelled) return;
      setSearch(
        "error" in result ? { status: "error", message: result.error } : { status: "done", query: q, places: result.places },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const shown: SearchState = q.length < MIN_QUERY ? { status: "idle" } : search;

  function add(place: PlaceResult) {
    setError(null);
    startTransition(async () => {
      const err = await addDestinationAction({
        name: place.name,
        address: place.address,
        lat: place.lat,
        lng: place.lng,
        category: place.category,
      });
      if (err) setError(err);
      else onDone();
    });
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          type="search"
          className={inputClass}
          aria-label="Search places"
          placeholder="Search for a place or address"
          autoComplete="off"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onDone();
          }}
        />
        <button type="button" className={buttonClass.ghost} onClick={onDone}>
          Cancel
        </button>
      </div>
      <div aria-live="polite" className="text-sm">
        {shown.status === "searching" && <p className="mt-2 text-slate-500">Searching…</p>}
        {shown.status === "error" && (
          <p role="alert" className="mt-2 text-red-700">
            {shown.message}
          </p>
        )}
        {shown.status === "done" && shown.places.length === 0 && (
          <p className="mt-2 text-slate-600">No places found for “{shown.query}”.</p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {shown.status === "done" && shown.places.length > 0 && (
        <ul aria-label="Search results" className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
          {shown.places.map((p) => {
            const saved = isSaved(p, destinations);
            return (
              <li key={p.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{p.name}</p>
                  <p className="truncate text-xs text-slate-600">
                    {[p.address !== p.name && p.address, categoryText(p.category)].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {saved ? (
                  <span className="shrink-0 text-xs text-slate-500">Saved</span>
                ) : (
                  <button
                    type="button"
                    className={`${buttonClass.primary} shrink-0`}
                    disabled={pending}
                    onClick={() => add(p)}
                  >
                    Add
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DestinationRow({ destination: d }: { destination: Destination }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(d.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const details = [d.address !== d.name && d.address, categoryText(d.category)].filter(Boolean).join(" · ");

  if (renaming) {
    return (
      <li className="px-4 py-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const err = await renameDestinationAction(d.id, name);
              if (err) setError(err);
              else setRenaming(false);
            });
          }}
        >
          <input
            className={inputClass}
            aria-label={`New name for ${d.name}`}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setRenaming(false);
            }}
          />
          <button type="submit" className={buttonClass.primary} disabled={pending}>
            Save
          </button>
          <button type="button" className={buttonClass.ghost} onClick={() => setRenaming(false)}>
            Cancel
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {error}
          </p>
        )}
      </li>
    );
  }

  return (
    <li className="flex items-center gap-1 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-900">{d.name}</p>
        {details && <p className="truncate text-xs text-slate-600">{details}</p>}
      </div>
      <button
        type="button"
        className={`${buttonClass.ghost} px-2 py-1 text-xs`}
        aria-label={`Rename ${d.name}`}
        onClick={() => {
          setName(d.name);
          setError(null);
          setRenaming(true);
        }}
      >
        Rename
      </button>
      <button
        type="button"
        className={`${buttonClass.ghost} px-2 py-1 text-xs text-red-700`}
        aria-label={`Delete ${d.name}`}
        disabled={pending}
        onClick={() => {
          if (!confirm(`Delete the destination "${d.name}"?`)) return;
          startTransition(() => deleteDestinationAction(d.id));
        }}
      >
        Delete
      </button>
    </li>
  );
}
