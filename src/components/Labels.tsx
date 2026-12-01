"use client";

import { useOptimistic, useTransition } from "react";
import { setListingLabelAction } from "@/app/actions";
import { LABEL_CHIP_CLASS, labelsOf, type LabelDef } from "@/lib/labels";

/** A listing's labels (F2) as colored chips, in the collection's order. */
export function LabelChips({ labels, labelIds }: { labels: LabelDef[]; labelIds: string[] }) {
  const on = labelsOf(labels, labelIds);
  if (on.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Labels">
      {on.map((l) => (
        <li key={l.id} className={`rounded-full border px-2 py-0.5 text-xs font-medium ${LABEL_CHIP_CLASS[l.color]}`}>
          {l.name}
        </li>
      ))}
    </ul>
  );
}

/**
 * Every label in the collection as a toggle button, pressed for the ones the listing has.
 * Changes show at once and save behind; each saves only its own label.
 */
export function LabelToggles({
  collectionId,
  listingId,
  labels,
  labelIds,
}: {
  collectionId: string;
  listingId: string;
  labels: LabelDef[];
  labelIds: string[];
}) {
  const [on, toggle] = useOptimistic(new Set(labelIds), (current, id: string) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const [, startTransition] = useTransition();
  return (
    <div role="group" aria-label="Labels" className="flex flex-wrap gap-1.5">
      {labels.map((l) => {
        const pressed = on.has(l.id);
        return (
          <button
            key={l.id}
            type="button"
            aria-pressed={pressed}
            onClick={() =>
              startTransition(async () => {
                toggle(l.id);
                await setListingLabelAction(collectionId, listingId, l.id, !pressed);
              })
            }
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              pressed ? LABEL_CHIP_CLASS[l.color] : "border-dashed border-slate-300 bg-white text-slate-500 hover:border-slate-500"
            }`}
          >
            <span aria-hidden="true">{pressed ? "✓ " : "+ "}</span>
            {l.name}
          </button>
        );
      })}
    </div>
  );
}
