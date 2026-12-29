/** Small helpers for reading a site's HTML as text (W1). The sites are simple enough not to need a parser. */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? whole;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** The visible text of some HTML, on one line. */
export function textOf(html: string): string {
  const visible = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ");
  return decodeEntities(visible).replace(/\s+/g, " ").trim();
}

/** The first capture group of `pattern`, or null. */
export const capture = (s: string, pattern: RegExp): string | null => pattern.exec(s)?.[1] ?? null;

/** "$1,897.50" → 1898; null when there's no amount. */
export function parseRent(s: string | null): number | null {
  const amount = s && capture(s, /\$\s*([\d,]+(?:\.\d+)?)/);
  return amount ? parseCount(amount) : null;
}

/** "1,005" → 1005, rounded; null when it isn't a positive number. */
export function parseCount(s: string | null): number | null {
  const n = Math.round(Number((s ?? "").replace(/,/g, "")));
  return n > 0 ? n : null;
}
