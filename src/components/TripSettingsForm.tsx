"use client";

import { useId, useState } from "react";
import { tripSummary, type TravelMode, type TripSettings } from "@/lib/routes";
import { ChevronDownIcon } from "./icons";

const selectClass =
  "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900";

const MODES: [TravelMode, string][] = [
  ["drive", "Drive"],
  ["walk", "Walk"],
  ["transit", "Transit"],
];

/**
 * D7: trip settings for every route, at the top of the destinations panel. Folded to a one-line
 * summary; pressing it opens the controls.
 */
export function TripSettingsForm({
  settings: s,
  onChange,
}: {
  settings: TripSettings;
  onChange: (next: TripSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const set = (patch: Partial<TripSettings>) => onChange({ ...s, ...patch });

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 text-left text-sm hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
        onClick={() => setOpen((o) => !o)}
      >
        {/* Named "Trip settings" everywhere; a phone shows only the summary, to fit one row (UI15). */}
        <span className="sr-only shrink-0 font-medium text-slate-900 md:not-sr-only">Trip settings</span>
        <span className="min-w-0 flex-1 truncate text-slate-600">{tripSummary(s)}</span>
        <ChevronDownIcon className={`h-5 w-5 shrink-0 text-slate-600 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={id} className="mt-2 space-y-2 px-1 text-sm">
          <fieldset className="flex gap-1" aria-label="Travel mode">
            {MODES.map(([mode, text]) => (
              <label
                key={mode}
                className={`relative flex-1 cursor-pointer rounded-md border px-2 py-1 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-slate-900 ${
                  s.mode === mode ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700"
                }`}
              >
                <input
                  type="radio"
                  // Invisible but covering the whole segment, so a tap lands on the radio itself.
                  className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
                  name={`${id}-mode`}
                  checked={s.mode === mode}
                  onChange={() => set({ mode })}
                />
                {text}
              </label>
            ))}
          </fieldset>

          {s.mode === "drive" && (
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={s.avoidTolls} onChange={(e) => set({ avoidTolls: e.target.checked })} />
              Avoid tolls
            </label>
          )}

          {s.mode !== "walk" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Leave or arrive"
                className={selectClass}
                value={s.timing}
                onChange={(e) => set({ timing: e.target.value as TripSettings["timing"] })}
              >
                <option value="depart">Leave at</option>
                <option value="arrive">Arrive by</option>
              </select>
              <input
                type="time"
                aria-label="Time"
                className={selectClass}
                value={s.time}
                required
                onChange={(e) => {
                  if (/^\d\d:\d\d$/.test(e.target.value)) set({ time: e.target.value });
                }}
              />
              <select
                aria-label="Day"
                className={selectClass}
                value={s.day}
                onChange={(e) => set({ day: e.target.value as TripSettings["day"] })}
              >
                <option value="weekday">on a weekday</option>
                <option value="saturday">on Saturday</option>
                <option value="sunday">on Sunday</option>
              </select>
            </div>
          )}

          <div className="flex items-center gap-2 text-slate-700">
            <span aria-hidden="true">Direction</span>
            <select
              aria-label="Direction"
              className={selectClass}
              value={s.direction}
              onChange={(e) => set({ direction: e.target.value as TripSettings["direction"] })}
            >
              <option value="to">Listing → destination</option>
              <option value="from">Destination → listing</option>
            </select>
          </div>
          {s.mode === "drive" && s.timing === "arrive" && (
            <p className="text-xs text-slate-500">Driving times use the traffic at the arrival time.</p>
          )}
        </div>
      )}
    </div>
  );
}
