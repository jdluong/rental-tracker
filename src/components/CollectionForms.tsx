"use client";

import { useActionState, useTransition } from "react";
import { createCollectionAction, deleteCollectionAction, renameCollectionAction, type FormState } from "@/app/actions";
import { buttonClass, ErrorList, inputClass, labelClass } from "./ui";
import { TrashIcon } from "./icons";

/**
 * C1. On home with ?add=<url> (X4: a listing shared to /new before any collection existed), creating
 * one goes on to add that listing. Read from the address on submit, so the form itself stays static.
 */
export function NewCollectionForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createCollectionAction, undefined);
  return (
    <form
      action={(fd: FormData) => {
        const addUrl = new URLSearchParams(window.location.search).get("add");
        if (addUrl) fd.set("addUrl", addUrl);
        action(fd);
      }}
      className="space-y-2"
    >
      <label htmlFor="new-collection" className={labelClass}>
        New collection
      </label>
      <div className="flex gap-2">
        <input id="new-collection" name="name" className={inputClass} placeholder="e.g. SF search" required maxLength={80} />
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          Create
        </button>
      </div>
      <ErrorList errors={state?.error} />
    </form>
  );
}

export function RenameCollectionForm({ collectionId, name }: { collectionId: string; name: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    renameCollectionAction.bind(null, collectionId),
    undefined,
  );
  return (
    <form action={action} className="space-y-2">
      <label htmlFor="collection-name" className={labelClass}>
        Collection name
      </label>
      <div className="flex gap-2">
        <input id="collection-name" name="name" className={inputClass} defaultValue={name} required maxLength={80} />
        <button type="submit" className={buttonClass.secondary} disabled={pending}>
          Rename
        </button>
      </div>
      <ErrorList errors={state?.error} />
      {state?.ok && <p className="text-sm text-green-700">Saved.</p>}
    </form>
  );
}

/** Deletes the collection after a confirm that says what goes with it (C1). */
export function DeleteCollection({
  collectionId,
  name,
  listingCount,
}: {
  collectionId: string;
  name: string;
  listingCount: number;
}) {
  const [pending, startTransition] = useTransition();
  const what =
    listingCount === 0
      ? "It has no listings."
      : `Its ${listingCount === 1 ? "listing" : `${listingCount} listings`}, with their fields, labels, notes and photos, will be deleted too, unless also in another collection.`;
  return (
    <section aria-labelledby="delete-collection" className="space-y-2 border-t border-slate-200 pt-6">
      <h2 id="delete-collection" className="text-base font-semibold text-slate-900">
        Delete collection
      </h2>
      <p className="text-sm text-slate-600">{what}</p>
      <button
        type="button"
        className={buttonClass.danger}
        disabled={pending}
        aria-label={`Delete ${name}`}
        onClick={() => {
          if (!confirm(`Delete "${name}"? ${what} This can't be undone.`)) return;
          startTransition(() => deleteCollectionAction(collectionId));
        }}
      >
        <TrashIcon />
        {pending ? "Deleting…" : "Delete"}
      </button>
    </section>
  );
}
