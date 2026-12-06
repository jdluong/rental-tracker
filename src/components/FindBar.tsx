"use client";

import { useId, useState } from "react";
import {
  activeFilterCount,
  clearedFindState,
  directionLabel,
  isNarrowed,
  type Attr,
  type FindState,
} from "@/lib/finding";
import { LABEL_DOT_CLASS, type LabelDef } from "@/lib/labels";
import { buttonClass, inputClass } from "./ui";

/**
 * Search, sort and filters for a collection (S1/S2). The list and the map both show the result.
 */
export function FindBar({
  state,
  onChange,
  attrs,
  labels,
  shown,
  total,
  className = "",
}: {
  /** E.g. to tuck the bar away on a phone's Map tab (UI16). */
  className?: string;
  state: FindState;
  onChange: (next: FindState) => void;
  attrs: Attr[];
  labels: LabelDef[];
  shown: number;
  total: number;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const filters = activeFilterCount(state);
  const sortAttr = attrs.find((a) => a.key === state.sort.key) ?? attrs.find((a) => a.key === "added")!;

  return (
    <div className={`shrink-0 border-b border-slate-200 bg-white ${className}`}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 md:px-[7.5vw]">
        <input
          type="search"
          aria-label="Search listings"
          placeholder="Search address, notes, fields, labels…"
          className={`${inputClass} min-w-[12rem] flex-1 py-1.5`}
          value={state.query}
          onChange={(e) => onChange({ ...state, query: e.target.value })}
        />
        <button
          type="button"
          className={`${buttonClass.secondary} py-1.5`}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          Filters{filters > 0 && <span className="rounded-full bg-slate-900 px-1.5 text-xs text-white">{filters}</span>}
        </button>
        <div className="flex items-center gap-1">
          <label className="sr-only" htmlFor={`${panelId}-sort`}>
            Sort by
          </label>
          <select
            id={`${panelId}-sort`}
            className={`${inputClass} w-auto py-1.5`}
            value={sortAttr.key}
            onChange={(e) => {
              const next = attrs.find((a) => a.key === e.target.value)!;
              // Dates start newest first, everything else low to high / A to Z.
              onChange({ ...state, sort: { key: next.key, dir: next.kind === "date" ? "desc" : "asc" } });
            }}
          >
            {attrs.map((a) => (
              <option key={a.key} value={a.key}>
                {a.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`${buttonClass.ghost} whitespace-nowrap py-1.5`}
            aria-label={`Sort direction: ${directionLabel(sortAttr.kind, state.sort.dir)}`}
            onClick={() =>
              onChange({ ...state, sort: { ...state.sort, key: sortAttr.key, dir: state.sort.dir === "asc" ? "desc" : "asc" } })
            }
          >
            <span aria-hidden="true">{state.sort.dir === "asc" ? "↑" : "↓"}</span>
            {directionLabel(sortAttr.kind, state.sort.dir)}
          </button>
        </div>
      </div>

      {isNarrowed(state) && (
        <div className="flex items-center gap-2 px-4 pb-2 text-sm text-slate-600 md:px-[7.5vw]">
          <span role="status">
            Showing {shown} of {total} {total === 1 ? "listing" : "listings"}
          </span>
          <button type="button" className="underline" onClick={() => onChange(clearedFindState(state))}>
            Clear search and filters
          </button>
        </div>
      )}

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Filters"
          className="max-h-[50vh] overflow-y-auto border-t border-slate-100 px-4 py-3 md:px-[7.5vw]"
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <fieldset className="space-y-1">
              <legend className="mb-1 text-sm font-medium text-slate-700">Show</legend>
              <Check
                label="Favorites only"
                checked={state.favoritesOnly}
                onChange={(v) => onChange({ ...state, favoritesOnly: v })}
              />
              <Check
                label="Include listings no longer available"
                checked={state.showUnavailable}
                onChange={(v) => onChange({ ...state, showUnavailable: v })}
              />
            </fieldset>

            {labels.length > 0 && (
              <fieldset className="space-y-1">
                <legend className="mb-1 text-sm font-medium text-slate-700">Labels (any)</legend>
                {labels.map((l) => (
                  <Check
                    key={l.id}
                    label={l.name}
                    dot={LABEL_DOT_CLASS[l.color]}
                    checked={state.labelIds.includes(l.id)}
                    onChange={(v) =>
                      onChange({
                        ...state,
                        labelIds: v ? [...state.labelIds, l.id] : state.labelIds.filter((id) => id !== l.id),
                      })
                    }
                  />
                ))}
              </fieldset>
            )}

            {attrs
              .filter((a) => a.filterable)
              .map((a) => (
                <AttrFilter key={a.key} attr={a} state={state} onChange={onChange} />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
  dot,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  dot?: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-800">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {dot && <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${dot}`} />}
      {label}
    </label>
  );
}

/** One attribute's filter: a range for numbers and dates, options, or yes/no. */
function AttrFilter({ attr, state, onChange }: { attr: Attr; state: FindState; onChange: (s: FindState) => void }) {
  const small = `${inputClass} py-1`;
  if (attr.kind === "number" || attr.kind === "date") {
    const r = state.ranges[attr.key] ?? {};
    const set = (side: "min" | "max", v: string) => {
      const next = { ...r, [side]: v };
      const ranges = { ...state.ranges };
      if (next.min?.trim() || next.max?.trim()) ranges[attr.key] = next;
      else delete ranges[attr.key];
      onChange({ ...state, ranges });
    };
    const type = attr.kind === "date" ? "date" : "text";
    const words = attr.kind === "date" ? (["From", "To"] as const) : (["Min", "Max"] as const);
    return (
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-slate-700">
          {attr.name}
          {attr.money ? " ($)" : ""}
        </legend>
        <div className="flex items-center gap-2">
          <input
            type={type}
            inputMode={attr.kind === "number" ? "decimal" : undefined}
            aria-label={words[0]}
            placeholder={words[0]}
            className={small}
            value={r.min ?? ""}
            onChange={(e) => set("min", e.target.value)}
          />
          <span aria-hidden="true" className="text-slate-400">
            –
          </span>
          <input
            type={type}
            inputMode={attr.kind === "number" ? "decimal" : undefined}
            aria-label={words[1]}
            placeholder={words[1]}
            className={small}
            value={r.max ?? ""}
            onChange={(e) => set("max", e.target.value)}
          />
        </div>
      </fieldset>
    );
  }
  if (attr.kind === "options") {
    const chosen = state.options[attr.key] ?? [];
    if (!attr.options?.length) return null;
    return (
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-medium text-slate-700">{attr.name} (any)</legend>
        {attr.options.map((o) => (
          <Check
            key={o.value}
            label={o.label}
            checked={chosen.includes(o.value)}
            onChange={(v) => {
              const next = v ? [...chosen, o.value] : chosen.filter((x) => x !== o.value);
              const options = { ...state.options };
              if (next.length) options[attr.key] = next;
              else delete options[attr.key];
              onChange({ ...state, options });
            }}
          />
        ))}
      </fieldset>
    );
  }
  if (attr.kind === "boolean") {
    const v = state.booleans[attr.key];
    return (
      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor={`bool-${attr.key}`}>
          {attr.name}
        </label>
        <select
          id={`bool-${attr.key}`}
          className={small}
          value={v === undefined ? "" : v ? "yes" : "no"}
          onChange={(e) => {
            const booleans = { ...state.booleans };
            if (e.target.value === "") delete booleans[attr.key];
            else booleans[attr.key] = e.target.value === "yes";
            onChange({ ...state, booleans });
          }}
        >
          <option value="">Any</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </div>
    );
  }
  return null;
}
