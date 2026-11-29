"use client";

import { useActionState } from "react";
import { createCollectionAction, renameCollectionAction, type FormState } from "@/app/actions";
import { buttonClass, ErrorList, inputClass, labelClass } from "./ui";

export function NewCollectionForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createCollectionAction, undefined);
  return (
    <form action={action} className="space-y-2">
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
