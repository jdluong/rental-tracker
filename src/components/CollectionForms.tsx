"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  createCollectionAction,
  deleteCollectionAction,
  duplicateCollectionAction,
  renameCollectionAction,
  type FormState,
} from "@/app/actions";
import { buttonClass, ErrorList, iconButtonClass, inputClass, labelClass } from "./ui";
import { CopyIcon, MoreIcon, PencilIcon, TrashIcon } from "./icons";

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

const titleClass =
  "mr-auto min-w-0 truncate rounded-lg bg-slate-100 px-2.5 py-1 text-base md:px-3 md:text-lg font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200 md:mr-1";

/**
 * C1: the collection's name as its page heading. Double-click it to rename in place: Enter or
 * leaving the field saves, Escape cancels. A blank or unchanged name changes nothing.
 */
export function CollectionTitle({
  collectionId,
  name,
  listingCount = 0,
}: {
  collectionId: string;
  name: string;
  /** For the delete confirm (C1). */
  listingCount?: number;
}) {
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
      <div className="mr-auto min-w-0 flex-1 md:mr-1 md:max-w-md">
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
    <div className="mr-auto flex min-w-0 items-center gap-1 md:mr-1">
      <h1 className={`${titleClass} cursor-text select-none`} title="Double-click to rename" onDoubleClick={start}>
        {shown}
      </h1>
      <CollectionMenu collectionId={collectionId} name={shown} listingCount={listingCount} onRename={start} />
    </div>
  );
}

/**
 * C1/C3: everything done to the collection itself, behind one ⋯ button beside its name: Rename (the
 * same as double-clicking the name, which a phone can't discover), Duplicate… and Delete….
 */
function CollectionMenu({
  collectionId,
  name,
  listingCount,
  onRename,
}: {
  collectionId: string;
  name: string;
  listingCount: number;
  onRename: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [deleting, startDelete] = useTransition();
  const root = useRef<HTMLDivElement>(null);

  // Closes on a press outside the menu or Escape, like any menu.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = (color = "text-slate-800 hover:bg-slate-100 focus:bg-slate-100") =>
    `flex w-full items-center gap-2 px-3 py-2 text-left text-sm focus:outline-none ${color}`;
  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        className={`${iconButtonClass} text-slate-600 hover:bg-slate-100 hover:text-slate-900`}
        aria-label={`${name}: more actions`}
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={deleting}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreIcon />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`${name} actions`}
          className="absolute left-0 top-full z-[1100] mt-1 w-48 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            className={item()}
            onClick={() => {
              setOpen(false);
              onRename();
            }}
          >
            <PencilIcon />
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            className={item()}
            onClick={() => {
              setOpen(false);
              setDuplicating(true);
            }}
          >
            <CopyIcon />
            Duplicate…
          </button>
          <button
            type="button"
            role="menuitem"
            className={item("text-red-700 hover:bg-red-50 focus:bg-red-50")}
            onClick={() => {
              setOpen(false);
              if (!confirm(`Delete "${name}"? ${deleteConsequence(listingCount)} This can't be undone.`)) return;
              startDelete(() => deleteCollectionAction(collectionId));
            }}
          >
            <TrashIcon />
            Delete…
          </button>
        </div>
      )}
      {duplicating && <DuplicateDialog collectionId={collectionId} name={name} onClose={() => setDuplicating(false)} />}
    </div>
  );
}

/** What else goes when a collection is deleted (C1). */
function deleteConsequence(listingCount: number): string {
  return listingCount === 0
    ? "It has no listings."
    : `Its ${listingCount === 1 ? "listing" : `${listingCount} listings`}, with their fields, labels, notes and photos, will be deleted too, unless also in another collection.`;
}

/** C3: asks for the copy's name, then duplicates the collection and opens the copy. */
function DuplicateDialog({ collectionId, name, onClose }: { collectionId: string; name: string; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[1300] flex items-start justify-center bg-slate-900/40 p-4 pt-24"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="duplicate-collection"
        className="w-full max-w-sm rounded-xl bg-white p-4 shadow-2xl"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <DuplicateCollection collectionId={collectionId} name={name} onCancel={onClose} />
      </div>
    </div>
  );
}

/**
 * C3: makes an independent copy of the collection, with its fields, labels and every listing, under
 * a new name, then opens it.
 */
export function DuplicateCollection({
  collectionId,
  name,
  onCancel,
}: {
  collectionId: string;
  name: string;
  onCancel: () => void;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    duplicateCollectionAction.bind(null, collectionId),
    undefined,
  );
  return (
    <form action={action} className="space-y-3">
      <h2 id="duplicate-collection" className="text-base font-semibold text-slate-900">
        Duplicate collection
      </h2>
      <p className="text-sm text-slate-600">
        A new collection with copies of these fields, labels and listings. Changes to one never affect the other.
      </p>
      <div>
        <label htmlFor="duplicate-name" className={labelClass}>
          Name of the copy
        </label>
        <input
          id="duplicate-name"
          name="name"
          className={inputClass}
          defaultValue={`${name} copy`.slice(0, 80)}
          required
          maxLength={80}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
        />
      </div>
      <ErrorList errors={state?.error} />
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass.ghost} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          {pending ? "Duplicating…" : "Duplicate"}
        </button>
      </div>
    </form>
  );
}
