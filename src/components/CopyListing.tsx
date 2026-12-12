"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { copyListingAction } from "@/app/actions";
import { buttonClass, ErrorList, inputClass, labelClass } from "./ui";

const NEW = "__new__";

/** What the collection shows after a copy or move (C4): where the listing went, with a link there. */
export interface CopyNotice {
  verb: "Copied" | "Moved";
  title: string;
  collectionId: string;
  collectionName: string;
  listingId: string;
}

/**
 * C4: "Copy to…" and "Move to…" for a listing. Picks another collection, or creates one by name, and
 * asks before copying a listing the target already has (same link, or same address and unit).
 */
export function CopyListing({
  collectionId,
  listingId,
  title,
  collections,
  onDone,
}: {
  collectionId: string;
  listingId: string;
  title: string;
  /** The other collections. */
  collections: { id: string; name: string }[];
  onDone: (notice: CopyNotice) => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<"copy" | "move" | null>(null);
  const [target, setTarget] = useState(collections[0]?.id ?? NEW);
  const [newName, setNewName] = useState("");
  const [duplicate, setDuplicate] = useState<{ title: string; reason: "url" | "address" } | null>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  // The other collections can change while the panel is open (e.g. one created here).
  const targetValue = target === NEW || collections.some((c) => c.id === target) ? target : (collections[0]?.id ?? NEW);
  const verb = mode === "move" ? "Move" : "Copy";
  const targetName =
    targetValue === NEW ? newName.trim() : (collections.find((c) => c.id === targetValue)?.name ?? "");

  const open = (m: "copy" | "move") => {
    setMode(m);
    setDuplicate(null);
    setError(undefined);
  };
  const close = () => {
    setMode(null);
    setDuplicate(null);
    setError(undefined);
  };

  const submit = () =>
    startTransition(async () => {
      setError(undefined);
      const result = await copyListingAction({
        fromCollectionId: collectionId,
        listingId,
        to: targetValue === NEW ? { newCollectionName: newName } : { collectionId: targetValue },
        move: mode === "move",
        allowDuplicate: duplicate !== null,
      });
      if ("duplicate" in result) setDuplicate(result.duplicate);
      else if ("error" in result) setError(result.error);
      else {
        close();
        setNewName("");
        onDone({
          verb: mode === "move" ? "Moved" : "Copied",
          title,
          collectionId: result.collectionId,
          collectionName: result.collectionName,
          listingId: result.listingId,
        });
      }
    });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass.secondary}
          aria-expanded={mode === "copy"}
          onClick={() => (mode === "copy" ? close() : open("copy"))}
        >
          Copy to…
        </button>
        <button
          type="button"
          className={buttonClass.secondary}
          aria-expanded={mode === "move"}
          onClick={() => (mode === "move" ? close() : open("move"))}
        >
          Move to…
        </button>
      </div>
      {mode && (
        <form
          aria-label={`${verb} to another collection`}
          className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="text-sm text-slate-600">
            {mode === "move"
              ? "Moves it, with its photo, labels, field values and notes, out of this collection."
              : "Makes a separate copy, with its photo, labels, field values and notes. Changes to one never affect the other."}
          </p>
          <div>
            <label htmlFor={`${id}-target`} className={labelClass}>
              Collection
            </label>
            <select
              id={`${id}-target`}
              className={inputClass}
              value={targetValue}
              onChange={(e) => {
                setTarget(e.target.value);
                setDuplicate(null);
              }}
            >
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NEW}>New collection…</option>
            </select>
          </div>
          {targetValue === NEW && (
            <div>
              <label htmlFor={`${id}-name`} className={labelClass}>
                New collection name
              </label>
              <input
                id={`${id}-name`}
                className={inputClass}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
                maxLength={80}
              />
            </div>
          )}
          {duplicate && (
            <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {targetName} already has {duplicate.title}
              {duplicate.reason === "url" ? ", with the same link" : ", at the same address and unit"}. {verb} it anyway?
            </p>
          )}
          <ErrorList errors={error} />
          <div className="flex gap-2">
            <button type="submit" className={buttonClass.primary} disabled={pending}>
              {pending ? `${verb === "Move" ? "Moving" : "Copying"}…` : duplicate ? `${verb} anyway` : verb}
            </button>
            <button type="button" className={buttonClass.ghost} onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** C4: where a copied or moved listing went, with a link there. Above everything, so it stays in
 * view after a moved listing's details close. */
export function CopyNoticeBar({ notice, onDismiss }: { notice: CopyNotice; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-24 z-[1300] mx-auto flex max-w-md items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-left text-sm text-white shadow-2xl md:bottom-6"
    >
      <p className="min-w-0 flex-1">
        {notice.verb} {notice.title} to {notice.collectionName}.{" "}
        <Link
          href={`/c/${notice.collectionId}?listing=${notice.listingId}`}
          className="font-medium underline"
          onClick={onDismiss}
        >
          Open in {notice.collectionName}
        </Link>
      </p>
      <button
        type="button"
        className="shrink-0 rounded-md px-1 text-slate-300 hover:text-white"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        ✕
      </button>
    </div>
  );
}
