"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { checkSitesAction, type AddMatchResult } from "@/app/review/actions";
import { listingDisplayTitle } from "@/lib/listings";
import type { ReviewMatch, SiteReport } from "@/lib/watch/types";
import { buttonClass, ErrorList } from "../ui";
import { MatchItem } from "./MatchItem";

type Added = Extract<AddMatchResult, { ok: true }> & { title: string; photoMissing: boolean };

/** The Review page's contents: Check sites (W3), how each site went, and the matches (W4, W5). */
export function ReviewMatches({
  matches,
  collections,
}: {
  matches: ReviewMatch[];
  collections: { id: string; name: string }[];
}) {
  const [reports, setReports] = useState<SiteReport[] | null>(null);
  const [error, setError] = useState<string>();
  const [added, setAdded] = useState<Added | null>(null);
  const [checking, startCheck] = useTransition();

  const check = () =>
    startCheck(async () => {
      setError(undefined);
      setAdded(null);
      try {
        const result = await checkSitesAction();
        if ("error" in result) setError(result.error);
        else setReports(result.reports);
      } catch {
        setError("Couldn't check the sites. Try again.");
      }
    });

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <button type="button" className={buttonClass.primary} disabled={checking} onClick={check}>
          {checking ? "Checking sites…" : "Check sites"}
        </button>
        <ErrorList errors={error} />
        {reports && (
          <ul aria-label="Last check" className="space-y-1 text-sm text-slate-600">
            {reports.map((r) => (
              <li key={r.site}>
                <span className="font-medium text-slate-900">{r.company}</span>: {reportText(r)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {added && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Added {added.title} to {added.collectionName}
          {added.photoMissing && ", without its photo"}
          {!added.placed && ", without a map pin (its address wasn't found)"}.{" "}
          <Link href={`/c/${added.collectionId}?listing=${added.listingId}`} className="font-medium underline">
            Open in {added.collectionName}
          </Link>
        </p>
      )}
      {matches.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
          No matches to review. Check sites looks for new ones.
        </p>
      ) : (
        <ul className="space-y-4" aria-label="Matches">
          {matches.map((m) => (
            <MatchItem
              key={m.id}
              match={m}
              collections={collections}
              onAdded={(result, photoMissing) =>
                setAdded({ ...result, photoMissing, title: listingDisplayTitle({ ...m, title: null }) })
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "43 units read, 7 matches (2 new), ok" */
function reportText(r: SiteReport): string {
  const counts = r.unitsRead
    ? `${plural(r.unitsRead, "unit", "units")} read, ${plural(r.matches, "match", "matches")} (${r.newMatches} new), `
    : "";
  return `${counts}${r.status}${r.note ? `. ${r.note}.` : ""}`;
}
