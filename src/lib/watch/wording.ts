import type { Stated } from "./types";

/**
 * What listing text says about in-unit laundry and dogs (W2), from the wording the watched sites
 * really use (test/fixtures/watch).
 */

/** Sites mix hyphen characters ("In‐building"); make them all "-". */
const plain = (texts: (string | null | undefined)[]) =>
  texts
    .filter(Boolean)
    .join(" | ")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\s+/g, " ");

const HOOKUPS = /(washer|dryer|laundry|w\/d)[^.,;|]{0,25}hook-?\s?ups?( in[ -](the )?unit)?/gi;
const NO_IN_UNIT = /\b(no|not|without)\b[^.,;|]{0,10}\b(in[ -]?unit (laundry|washer|w\/d)|(washer|laundry|w\/d)[^.,;|]{0,20} in (the )?unit)/i;
// The start of a word is enough after "in-unit": AppFolio cuts long amenity lists off mid-word.
const IN_UNIT =
  /\bin[ -]?unit (l|w)|\b(washers?|dryers?|laundry|w\/d)\b[^.,;|]{0,20}\b(in|inside)[ -](the |your )?(unit|apartment)\b|\b(own|private) (laundry|washer)/i;
const SHARED =
  /\b(shared|common|communal|community|coin[ -]?op\w*|on[ -]?site)\b[^.,;|]{0,20}\blaundry|\blaundry[ -](room|facilit|on[ -]?site|on (the )?premises?|in (the )?building|is shared)/i;

/**
 * Laundry in the unit. Shared, on-site or on-premises laundry is a "no": listings rarely say outright
 * that there's none in the unit. When a listing names both, the unit has its own.
 */
export function readLaundry(...texts: (string | null | undefined)[]): Stated {
  const text = plain(texts).replace(HOOKUPS, " ");
  if (NO_IN_UNIT.test(text)) return "no";
  if (IN_UNIT.test(text)) return "yes";
  return SHARED.test(text) ? "no" : null;
}

const ALLOWED = "(ok|okay|allowed|accepted|welcome|considered|permitted|friendly)";
const NO_DOGS = [
  /\bno (dogs?|pets?)\b(?! (fee|rent|deposit|over|without))/i,
  new RegExp(`\\b(dogs?|pets?)\\b( are| is)? not ${ALLOWED}`, "i"),
  /\bcats? only\b/i,
];
const DOGS = [
  new RegExp(`\\b(dogs?|pets?)\\b( (and|or|&) cats?)?( are| is| will be|-)? ?${ALLOWED}\\b`, "i"),
  /\ballows? ((small|large|cats?|and|&) ){0,3}dogs?\b/i,
];
const CATS = [new RegExp(`\\bcats?\\b( are| is| will be|-)? ?${ALLOWED}\\b`, "i"), /\b(accept|allows?) (a )?cats?\b/i];

/**
 * Dogs allowed. "Pet friendly" with no dog restriction is a "yes", and so are size limits ("small dogs
 * allowed"). Allowing cats without a word about dogs or pets ("Cat Ok") is a "no".
 */
export function readDogs(...texts: (string | null | undefined)[]): Stated {
  const text = plain(texts);
  const says = (patterns: RegExp[]) => patterns.some((p) => p.test(text));
  if (says(NO_DOGS)) return "no";
  if (says(DOGS)) return "yes";
  return says(CATS) && !/\bdogs?\b/i.test(text) ? "no" : null;
}
