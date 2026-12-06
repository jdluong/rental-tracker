"use client";

import { useRouter } from "next/navigation";
import { newListingHref } from "@/lib/last-collection";
import { inputClass, labelClass } from "./ui";

/** X4: switches the collection /new adds to, keeping the shared link. */
export function CollectionPicker({
  collections,
  selectedId,
  url,
}: {
  collections: { id: string; name: string }[];
  selectedId: string;
  url: string;
}) {
  const router = useRouter();
  return (
    <div>
      <label htmlFor="new-listing-collection" className={labelClass}>
        Collection
      </label>
      <select
        id="new-listing-collection"
        className={inputClass}
        value={selectedId}
        onChange={(e) => router.replace(newListingHref(url, e.target.value), { scroll: false })}
      >
        {collections.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
