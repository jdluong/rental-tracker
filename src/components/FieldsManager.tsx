"use client";

import { useActionState, useState, useTransition } from "react";
import {
  addFieldAction,
  deleteFieldAction,
  moveFieldAction,
  setFieldVisibleAction,
  updateFieldAction,
  type FormState,
} from "@/app/actions";
import { FIELD_TYPE_LABELS, FIELD_TYPES, hasOptions, type FieldDef, type FieldType } from "@/lib/fields";
import { buttonClass, deleteIconClass, ErrorList, inputClass, labelClass } from "./ui";
import { TrashIcon } from "./icons";

type AddFieldState = { error?: string; ok?: boolean; added?: number } | undefined;

export interface FieldSuggestion {
  name: string;
  type: FieldType;
  options?: string[];
}

export function FieldsManager({
  collectionId,
  fields,
  suggestions = [],
}: {
  collectionId: string;
  fields: FieldDef[];
  suggestions?: FieldSuggestion[];
}) {
  const taken = new Set(fields.map((f) => f.name.toLowerCase()));
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Fields</h2>
        <p className="mt-1 text-sm text-slate-600">
          Fields belong to this collection only. Address, price, beds, baths, sq ft, type and available date are
          built in.
        </p>
      </div>

      {fields.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="field-list">
          {fields.map((f, i) => (
            <FieldRow
              key={f.id}
              collectionId={collectionId}
              field={f}
              isFirst={i === 0}
              isLast={i === fields.length - 1}
            />
          ))}
        </ul>
      )}

      <AddFieldForm
        collectionId={collectionId}
        suggestions={suggestions.filter((s) => !taken.has(s.name.toLowerCase()))}
      />
    </section>
  );
}

function FieldEditor({
  idPrefix,
  initial,
  suggestions = [],
}: {
  idPrefix: string;
  initial?: { name: string; type: FieldType; options?: string[] };
  suggestions?: FieldSuggestion[];
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<FieldType>(initial?.type ?? "text");
  const [options, setOptions] = useState((initial?.options ?? []).join(", "));
  const listId = `${idPrefix}-suggestions`;

  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
      <div>
        <label htmlFor={`${idPrefix}-name`} className={labelClass}>
          Name
        </label>
        <input
          id={`${idPrefix}-name`}
          name="name"
          className={inputClass}
          value={name}
          maxLength={80}
          required
          list={suggestions.length ? listId : undefined}
          placeholder="e.g. Parking"
          onChange={(e) => {
            setName(e.target.value);
            // Picking a name used in another collection copies its type and options.
            const match = suggestions.find((s) => s.name.toLowerCase() === e.target.value.toLowerCase());
            if (match) {
              setType(match.type);
              setOptions((match.options ?? []).join(", "));
            }
          }}
        />
        {suggestions.length > 0 && (
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s.name} value={s.name}>
                {FIELD_TYPE_LABELS[s.type]}
              </option>
            ))}
          </datalist>
        )}
      </div>
      <div>
        <label htmlFor={`${idPrefix}-type`} className={labelClass}>
          Type
        </label>
        <select
          id={`${idPrefix}-type`}
          name="type"
          className={inputClass}
          value={type}
          onChange={(e) => setType(e.target.value as FieldType)}
        >
          {FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      {hasOptions(type) && (
        <div className="sm:col-span-2">
          <label htmlFor={`${idPrefix}-options`} className={labelClass}>
            Options
          </label>
          <input
            id={`${idPrefix}-options`}
            name="options"
            className={inputClass}
            value={options}
            onChange={(e) => setOptions(e.target.value)}
            placeholder="Comma-separated, e.g. none, street, garage"
          />
        </div>
      )}
    </div>
  );
}

function AddFieldForm({ collectionId, suggestions }: { collectionId: string; suggestions: FieldSuggestion[] }) {
  // `added` counts successful adds; the editor remounts (and clears) only then.
  const [state, action, pending] = useActionState<AddFieldState, FormData>(async (prev, fd) => {
    const res = await addFieldAction(collectionId, prev, fd);
    return { ...res, added: (prev?.added ?? 0) + (res?.ok ? 1 : 0) };
  }, undefined);
  return (
    <form action={action} className="space-y-3 rounded-xl border border-slate-200 p-4" aria-label="Add field">
      <h3 className="text-sm font-semibold text-slate-900">Add a field</h3>
      <FieldEditor key={state?.added ?? 0} idPrefix="new-field" suggestions={suggestions} />
      <ErrorList errors={state?.error} />
      <button type="submit" className={buttonClass.primary} disabled={pending}>
        Add field
      </button>
    </form>
  );
}

function FieldRow({
  collectionId,
  field,
  isFirst,
  isLast,
}: {
  collectionId: string;
  field: FieldDef;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, startTransition] = useTransition();
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, fd) => {
    const res = await updateFieldAction(collectionId, field.id, prev, fd);
    if (res?.ok) setEditing(false);
    return res;
  }, undefined);

  if (editing) {
    return (
      <li className="p-4">
        <form action={action} className="space-y-3" aria-label={`Edit ${field.name}`}>
          <FieldEditor idPrefix={`edit-${field.id}`} initial={field} />
          <p className="text-xs text-slate-500">
            Changing the type or options keeps values that still fit and clears the rest.
          </p>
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
        <p className={`font-medium ${field.visible ? "text-slate-900" : "text-slate-400"}`}>
          <span>{field.name}</span>
          {!field.visible && <span className="ml-2 text-xs font-normal">hidden</span>}
        </p>
        <p className="truncate text-xs text-slate-500">
          {FIELD_TYPE_LABELS[field.type]}
          {field.options?.length ? `: ${field.options.join(", ")}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={isFirst || busy}
          aria-label={`Move ${field.name} up`}
          onClick={() => startTransition(() => moveFieldAction(collectionId, field.id, -1))}
        >
          ↑
        </button>
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={isLast || busy}
          aria-label={`Move ${field.name} down`}
          onClick={() => startTransition(() => moveFieldAction(collectionId, field.id, 1))}
        >
          ↓
        </button>
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={busy}
          onClick={() => startTransition(() => setFieldVisibleAction(collectionId, field.id, !field.visible))}
        >
          {field.visible ? "Hide" : "Show"}
        </button>
        <button type="button" className={buttonClass.ghost} onClick={() => setEditing(true)}>
          Edit
        </button>
        <button
          type="button"
          className={deleteIconClass}
          disabled={busy}
          aria-label={`Delete ${field.name}`}
          title="Delete"
          onClick={() => {
            if (confirm(`Delete "${field.name}"? Its values in this collection will be deleted too.`))
              startTransition(() => deleteFieldAction(collectionId, field.id));
          }}
        >
          <TrashIcon />
        </button>
      </div>
    </li>
  );
}
