"use client";

import { useActionState, useState, useTransition } from "react";
import { addLabelAction, deleteLabelAction, moveLabelAction, updateLabelAction, type FormState } from "@/app/actions";
import { LABEL_CHIP_CLASS, LABEL_COLORS, LABEL_COLOR_NAMES, type LabelColor, type LabelDef } from "@/lib/labels";
import { buttonClass, deleteIconClass, ErrorList, inputClass, labelClass } from "./ui";
import { TrashIcon } from "./icons";

type AddLabelState = { error?: string; ok?: boolean; added?: number } | undefined;

export type LabelSuggestion = Pick<LabelDef, "name" | "color">;

/** A collection's labels (F2): add, rename, recolor, reorder and delete. */
export function LabelsManager({
  collectionId,
  labels,
  suggestions = [],
}: {
  collectionId: string;
  labels: LabelDef[];
  suggestions?: LabelSuggestion[];
}) {
  const taken = new Set(labels.map((l) => l.name.toLowerCase()));
  return (
    <section className="space-y-4" aria-labelledby="labels-heading">
      <div>
        <h2 id="labels-heading" className="text-base font-semibold text-slate-900">
          Labels
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Tag listings in this collection, e.g. Toured, Applied or Pass. Labels belong to this collection only.
        </p>
      </div>

      {labels.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Labels">
          {labels.map((l, i) => (
            <LabelRow
              key={l.id}
              collectionId={collectionId}
              label={l}
              isFirst={i === 0}
              isLast={i === labels.length - 1}
            />
          ))}
        </ul>
      )}

      <AddLabelForm
        collectionId={collectionId}
        suggestions={suggestions.filter((s) => !taken.has(s.name.toLowerCase()))}
      />
    </section>
  );
}

function LabelEditor({
  idPrefix,
  initial,
  suggestions = [],
}: {
  idPrefix: string;
  initial?: { name: string; color: LabelColor };
  suggestions?: LabelSuggestion[];
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState<LabelColor>(initial?.color ?? "gray");
  const listId = `${idPrefix}-suggestions`;
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
      <div>
        <label htmlFor={`${idPrefix}-name`} className={labelClass}>
          Name
        </label>
        <input
          id={`${idPrefix}-name`}
          name="name"
          className={inputClass}
          value={name}
          maxLength={40}
          required
          list={suggestions.length ? listId : undefined}
          placeholder="e.g. Toured"
          onChange={(e) => {
            setName(e.target.value);
            // Picking a label used in another collection copies its color.
            const match = suggestions.find((s) => s.name.toLowerCase() === e.target.value.toLowerCase());
            if (match) setColor(match.color);
          }}
        />
        {suggestions.length > 0 && (
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s.name} value={s.name}>
                {LABEL_COLOR_NAMES[s.color]}
              </option>
            ))}
          </datalist>
        )}
      </div>
      <div>
        <label htmlFor={`${idPrefix}-color`} className={labelClass}>
          Color
        </label>
        <select
          id={`${idPrefix}-color`}
          name="color"
          className={inputClass}
          value={color}
          onChange={(e) => setColor(e.target.value as LabelColor)}
        >
          {LABEL_COLORS.map((c) => (
            <option key={c} value={c}>
              {LABEL_COLOR_NAMES[c]}
            </option>
          ))}
        </select>
      </div>
      <span
        aria-hidden="true"
        className={`mb-1.5 self-end justify-self-start rounded-full border px-2.5 py-1 text-xs font-medium ${LABEL_CHIP_CLASS[color]}`}
      >
        {name.trim() || "Preview"}
      </span>
    </div>
  );
}

function AddLabelForm({ collectionId, suggestions }: { collectionId: string; suggestions: LabelSuggestion[] }) {
  // `added` counts successful adds; the editor remounts (and clears) only then.
  const [state, action, pending] = useActionState<AddLabelState, FormData>(async (prev, fd) => {
    const res = await addLabelAction(collectionId, prev, fd);
    return { ...res, added: (prev?.added ?? 0) + (res?.ok ? 1 : 0) };
  }, undefined);
  return (
    <form action={action} className="space-y-3 rounded-xl border border-slate-200 p-4" aria-label="Add label">
      <h3 className="text-sm font-semibold text-slate-900">Add a label</h3>
      <LabelEditor key={state?.added ?? 0} idPrefix="new-label" suggestions={suggestions} />
      <ErrorList errors={state?.error} />
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Add label
      </button>
    </form>
  );
}

function LabelRow({
  collectionId,
  label,
  isFirst,
  isLast,
}: {
  collectionId: string;
  label: LabelDef;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, startTransition] = useTransition();
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, fd) => {
    const res = await updateLabelAction(collectionId, label.id, prev, fd);
    if (res?.ok) setEditing(false);
    return res;
  }, undefined);

  if (editing) {
    return (
      <li className="p-4">
        <form action={action} className="space-y-3" aria-label={`Edit ${label.name}`}>
          <LabelEditor idPrefix={`edit-${label.id}`} initial={label} />
          <ErrorList errors={state?.error} />
          <div className="flex gap-2">
            <button type="submit" className={buttonClass.primary} disabled={pending}>
              Save
            </button>
            <button type="button" className={buttonClass.ghost} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className={`flex flex-wrap items-center gap-2 px-4 py-3 ${busy ? "opacity-60" : ""}`}>
      <div className="min-w-0 flex-1">
        <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${LABEL_CHIP_CLASS[label.color]}`}>
          {label.name}
        </span>
        <span className="ml-2 text-xs text-slate-500">{LABEL_COLOR_NAMES[label.color]}</span>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={isFirst || busy}
          aria-label={`Move ${label.name} up`}
          onClick={() => startTransition(() => moveLabelAction(collectionId, label.id, -1))}
        >
          ↑
        </button>
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={isLast || busy}
          aria-label={`Move ${label.name} down`}
          onClick={() => startTransition(() => moveLabelAction(collectionId, label.id, 1))}
        >
          ↓
        </button>
        <button
          type="button"
          className={buttonClass.ghost}
          aria-label={`Edit ${label.name}`}
          onClick={() => setEditing(true)}
        >
          Edit
        </button>
        <button
          type="button"
          className={deleteIconClass}
          disabled={busy}
          aria-label={`Delete ${label.name}`}
          title="Delete"
          onClick={() => {
            if (confirm(`Delete the label "${label.name}"? It comes off every listing in this collection.`))
              startTransition(() => deleteLabelAction(collectionId, label.id));
          }}
        >
          <TrashIcon />
        </button>
      </div>
    </li>
  );
}
