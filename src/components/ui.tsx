import Link from "next/link";
import { DESTINATION_COLOR_CLASS } from "./map/types";
import { MapPinIcon } from "./icons";
import { listingMapsUrl } from "@/lib/listings";

export const inputClass =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-50";

export const labelClass = "mb-1 block text-sm font-medium text-slate-700";

const base =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1 disabled:opacity-50";

export const buttonClass = {
  primary: `${base} bg-slate-900 text-white hover:bg-slate-700`,
  secondary: `${base} border border-slate-300 bg-white text-slate-900 hover:bg-slate-50`,
  ghost: `${base} text-slate-700 hover:bg-slate-100`,
  danger: `${base} border border-red-200 bg-white text-red-700 hover:bg-red-50`,
  /** In the destinations color, like their pins (UI8). */
  destinations: `${base} border ${DESTINATION_COLOR_CLASS} hover:bg-blue-700`,
};

/** An action shown as an icon: a 36px tap target. Give it an aria-label and a title (tooltip). */
export const iconButtonClass =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-50";

/** A small delete action as a red trash can (UI3). */
export const deleteIconClass = `${iconButtonClass} text-red-600 hover:bg-red-50 hover:text-red-700`;

export function ButtonLink({
  href,
  variant = "secondary",
  children,
  className = "",
}: {
  href: string;
  variant?: keyof typeof buttonClass;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} className={`${buttonClass[variant]} ${className}`}>
      {children}
    </Link>
  );
}

export function ErrorList({ errors }: { errors?: string[] | string }) {
  const list = typeof errors === "string" ? [errors] : (errors ?? []);
  if (list.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {list.length === 1 ? (
        list[0]
      ) : (
        <ul className="list-disc pl-4">
          {list.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Opens a listing's address in Google Maps (V5), like a destination's map-pin (D15): a plain Maps
 * link in a new tab, or the Maps app on a phone. A button-like link with its pin and words.
 */
export function ViewInGoogleMaps({ listing }: { listing: { address: string; lat: number | null; lng: number | null } }) {
  return (
    <a
      href={listingMapsUrl(listing)}
      target="_blank"
      rel="noopener noreferrer"
      className={`${buttonClass.secondary} inline-flex items-center gap-1.5`}
    >
      <MapPinIcon className="h-4 w-4" />
      View in Google Maps
    </a>
  );
}
