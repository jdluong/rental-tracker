"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import {
  createCollectionAction,
  deleteCollectionAction,
  duplicateCollectionAction,
  renameCollectionAction,
  type FormState,
} from "@/app/actions";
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

const titleClass =
  "mr-auto min-w-0 truncate rounded-lg bg-slate-100 px-2.5 py-1 text-base md:px-3 md:text-lg font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200 md:mr-1";

/**
 * C1: the collection's name as its page heading. Double-click it to rename in place: Enter or
 * leaving the field saves, Escape cancels. A blank or unchanged name changes nothing.
 */
export function CollectionTitle({ collectionId, name }: { collectionId: string; name: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // The saved name, shown until the refreshed page brings it back as the prop.
  const [saved, setSaved] = useState<{ from: string; to: string } | null>(null);
  const done = useRef(false);
  const shown = saved?.from === name ? saved.to : name;

  function start() {
    setDraft(shown);
    setError(null);
    done.current = false;
    setEditing(true);
  }

  function finish(save: boolean) {
    if (done.current) return;
    done.current = true;
    const next = draft.trim();
    if (!save || !next || next === shown) {
      setEditing(false);
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.set("name", next);
      const result = await renameCollectionAction(collectionId, undefined, fd);
      if (result?.error) {
        setError(result.error);
        done.current = false;
        return;
      }
      setSaved({ from: name, to: next });
      setEditing(false);
    });
  }

  if (editing) {
    return (
      <div className="mr-auto min-w-0 md:mr-1">
        <input
          aria-label="Collection name"
          className={`${inputClass} py-1 text-base font-semibold md:text-lg`}
          value={draft}
          maxLength={80}
          autoFocus
          disabled={pending}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish(true);
            if (e.key === "Escape") finish(false);
          }}
        />
        {error && (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <h1 className={`${titleClass} cursor-text select-none`} title="Double-click to rename" onDoubleClick={start}>
      {shown}
    </h1>
  );
}

/**
 * C3: makes an independent copy of the collection, with its fields, labels and every listing, under
 * a new name, then opens it.
 */
export function DuplicateCollection({ collectionId, name }: { collectionId: string; name: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    duplicateCollectionAction.bind(null, collectionId),
    undefined,
  );
  return (
    <section aria-labelledby="duplicate-collection" className="space-y-2 border-t border-slate-200 pt-6">
      <h2 id="duplicate-collection" className="text-base font-semibold text-slate-900">
        Duplicate collection
      </h2>
      <p className="text-sm text-slate-600">
        A new collection with copies of these fields, labels and listings. Changes to one never affect the other.
      </p>
      <form action={action} className="space-y-2">
        <label htmlFor="duplicate-name" className={labelClass}>
          Name of the copy
        </label>
        <div className="flex gap-2">
          <input
            id="duplicate-name"
            name="name"
            className={inputClass}
            defaultValue={`${name} copy`.slice(0, 80)}
            required
            maxLength={80}
          />
          <button type="submit" className={buttonClass.secondary} disabled={pending}>
            {pending ? "Duplicating…" : "Duplicate"}
          </button>
        </div>
        <ErrorList errors={state?.error} />
      </form>
    </section>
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
