"use client";

import { useEffect, useRef, useState } from "react";
import { AddDestination, SavedDestinations } from "./DestinationsPanel";
import type { Destination } from "@/lib/destinations";
import { parseChecked } from "@/lib/routes";
import { useStoredState } from "@/lib/use-stored-state";
import { buttonClass } from "./ui";

/**
 * D13: destinations on the home page, beside the collections: add (by place search, D11), filter,
 * rename, delete and open in Google Maps. No travel times here, since no listing is selected.
 */
export function HomeDestinations({ destinations }: { destinations: Destination[] }) {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  // A destination added on this device starts checked for travel times, as in the panel (D9).
  const [, setChecked] = useStoredState("rental-tracker:destinations:checked", parseChecked);

  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  return (
    <div className="rounded-xl border border-slate-200">
      {/* `relative z-10`: search results open over the saved list below, without pushing it down. */}
      <div className="relative z-10 border-b border-slate-100 p-3">
        {adding ? (
          <AddDestination
            destinations={destinations}
            getBias={() => null}
            onDone={(added) => {
              setAdding(false);
              if (added) setChecked((prev) => [...new Set([...prev, added])]);
            }}
          />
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
      <SavedDestinations destinations={destinations} />
    </div>
  );
}
