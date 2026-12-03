"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useMapsLibrary } from "@vis.gl/react-google-maps";
import { searchAddressAction } from "@/app/actions";
import { MAP_PROVIDER } from "@/lib/config";
import { inputClass } from "./ui";

export interface PickedAddress {
  address: string;
  lat: number;
  lng: number;
}

interface Suggestion {
  id: string;
  label: string;
  resolve: () => Promise<PickedAddress | null>;
}

const REGION_CODES = (process.env.NEXT_PUBLIC_REGION_CODES ?? "us").split(",").filter(Boolean);

/** Google Places Autocomplete (New). One session token per address entry, so it's billed as one session. */
function useGoogleSuggestions(query: string, enabled: boolean): Suggestion[] {
  const places = useMapsLibrary("places");
  const token = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [items, setItems] = useState<Suggestion[]>([]);

  useEffect(() => {
    if (!places || !enabled || query.trim().length < 3) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      token.current ??= new places.AutocompleteSessionToken();
      try {
        const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query,
          sessionToken: token.current,
          includedRegionCodes: REGION_CODES,
        });
        if (cancelled) return;
        setItems(
          suggestions.flatMap((s) => {
            const p = s.placePrediction;
            if (!p) return [];
            return [
              {
                id: p.placeId,
                label: p.text.toString(),
                resolve: async () => {
                  const place = p.toPlace();
                  await place.fetchFields({ fields: ["formattedAddress", "location"] });
                  token.current = null; // the session ends with this details call
                  if (!place.location) return null;
                  return {
                    address: place.formattedAddress ?? p.text.toString(),
                    lat: place.location.lat(),
                    lng: place.location.lng(),
                  };
                },
              },
            ];
          }),
        );
      } catch {
        if (!cancelled) setItems([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [places, query, enabled]);

  return enabled && query.trim().length >= 3 ? items : [];
}

/** OpenStreetMap search via a server action; used when no Google key is configured. */
function useOsmSuggestions(query: string, enabled: boolean): Suggestion[] {
  const [items, setItems] = useState<Suggestion[]>([]);
  useEffect(() => {
    if (!enabled || query.trim().length < 3) return;
    let cancelled = false;
    // Nominatim allows at most one request per second.
    const t = setTimeout(async () => {
      const results = await searchAddressAction(query);
      if (cancelled) return;
      setItems(
        results.map((r, i) => ({
          id: `${i}:${r.lat},${r.lng}`,
          label: r.label,
          resolve: async () => ({ address: r.label, lat: r.lat, lng: r.lng }),
        })),
      );
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, enabled]);
  return enabled && query.trim().length >= 3 ? items : [];
}

const useSuggestions = MAP_PROVIDER === "google" ? useGoogleSuggestions : useOsmSuggestions;

export function AddressSearch({
  value,
  onTextChange,
  onPick,
  invalid,
  describedBy,
  suggest = 0,
}: {
  value: string;
  onTextChange: (text: string) => void;
  onPick: (picked: PickedAddress) => void;
  invalid?: boolean;
  describedBy?: string;
  /** Changing this opens the suggestions for the current text (X1 fills the box from pasted text). */
  suggest?: number;
}) {
  const [open, setOpen] = useState(false);
  const [seenSuggest, setSeenSuggest] = useState(suggest);
  if (suggest !== seenSuggest) {
    setSeenSuggest(suggest);
    setOpen(true);
  }
  const [active, setActive] = useState(-1);
  const [resolving, setResolving] = useState(false);
  const suggestions = useSuggestions(value, open);
  const listId = useId();
  const visible = open && suggestions.length > 0;

  async function choose(s: Suggestion) {
    setResolving(true);
    try {
      const picked = await s.resolve();
      if (picked) {
        onTextChange(picked.address);
        onPick(picked);
      }
    } finally {
      setResolving(false);
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="relative">
      <input
        id="address"
        name="address"
        className={`${inputClass} ${invalid ? "border-red-400" : ""}`}
        value={value}
        placeholder="Start typing an address"
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-describedby={describedBy}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          onTextChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!visible) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, suggestions.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            void choose(suggestions[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {resolving && <p className="mt-1 text-xs text-slate-500">Finding location…</p>}
      {visible && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-[1100] mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-slate-100" : "hover:bg-slate-50"}`}
              onMouseDown={(e) => {
                e.preventDefault();
                void choose(s);
              }}
            >
              {s.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
