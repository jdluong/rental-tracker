import { formatDate, formatMoney } from "./fields";
import { PROPERTY_TYPE_LABELS, type ListingFacts } from "./listings";

const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "Studio · 1 ba · 450 sq ft" — only the parts that are known. */
export function factsSummary(l: Pick<ListingFacts, "beds" | "baths" | "sqft">): string {
  const parts: string[] = [];
  if (l.beds !== null) parts.push(l.beds === 0 ? "Studio" : `${num.format(l.beds)} bd`);
  if (l.baths !== null) parts.push(`${num.format(l.baths)} ba`);
  if (l.sqft !== null) parts.push(`${num.format(l.sqft)} sq ft`);
  return parts.join(" · ");
}

export function priceText(price: number | null): string | null {
  return price === null ? null : `${formatMoney(price)}/mo`;
}

export function propertyTypeText(t: ListingFacts["propertyType"]): string | null {
  return t ? PROPERTY_TYPE_LABELS[t] : null;
}

export function availableText(date: string | null): string | null {
  return date ? `Available ${formatDate(date)}` : null;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * An address without what's not worth reading in a listing's summary: the country and the ZIP code.
 * "1650 Sawtelle Blvd, Los Angeles, CA 90025, USA" → "1650 Sawtelle Blvd, Los Angeles, CA".
 */
export function shortAddress(address: string): string {
  return address
    .trim()
    .replace(/,?\s*(USA|United States( of America)?)\s*$/i, "")
    .replace(/\s+\d{5}(-\d{4})?\s*$/, "")
    .trim();
}
