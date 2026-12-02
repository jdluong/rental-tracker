"use client";

import { useId, useState } from "react";
import { MAX_PASTED_TEXT } from "@/lib/fill-from-text";
import { buttonClass, inputClass, labelClass } from "./ui";

export type FillOutcome = { error: string } | { filled: number };

/**
 * X1: "Fill from text" opens a box for the listing's text; Fill hands it to `onFill` (one model
 * call), which puts what it found into the form's empty inputs. Nothing is saved here.
 */
export function FillFromText({
  available,
  onFill,
}: {
  /** False when the server has no Anthropic key: the button is disabled and says why. */
  available: boolean;
  onFill: (text: string) => Promise<FillOutcome>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const id = useId();

  async function fill() {
    setPending(true);
    setError(null);
    try {
      const outcome = await onFill(text);
      if ("error" in outcome) {
        setError(outcome.error);
        return;
      }
      setDone(
        outcome.filled === 0
          ? "Found nothing new to fill: the text's details are already in the form, or it has none."
          : `Filled ${outcome.filled} ${outcome.filled === 1 ? "field" : "fields"} from the text. Check them, then save.`,
      );
      setText("");
      setOpen(false);
    } catch {
      setError("Couldn't fill from the text. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (!open)
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            className={buttonClass.secondary}
            disabled={!available}
            aria-describedby={available ? undefined : `${id}-why`}
            onClick={() => {
              setOpen(true);
              setDone(null);
            }}
          >
            Fill from text
          </button>
          {!available && (
            <span id={`${id}-why`} className="text-xs text-slate-500">
              Needs an Anthropic API key (ANTHROPIC_API_KEY) on the server.
            </span>
          )}
        </div>
        {done && (
          <p role="status" className="text-sm text-slate-600">
            {done}
          </p>
        )}
      </div>
    );

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div>
        <label htmlFor={`${id}-text`} className={labelClass}>
          Listing text
        </label>
        <textarea
          id={`${id}-text`}
          rows={6}
          autoFocus
          maxLength={MAX_PASTED_TEXT}
          className={inputClass}
          placeholder="Paste the listing's description"
          aria-describedby={`${id}-hint`}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
          Claude fills the empty fields it finds in the text. Nothing is saved until you press Save.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={buttonClass.primary} disabled={pending || !text.trim()} onClick={() => void fill()}>
          {pending ? "Filling…" : "Fill"}
        </button>
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={pending}
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Marks an input whose value came from pasted text, until it's edited. Point the input's aria-describedby at `id`. */
export function FromTextMark({ id }: { id: string }) {
  return (
    <span id={id} className="ml-2 shrink-0 whitespace-nowrap rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
      From text
    </span>
  );
}
