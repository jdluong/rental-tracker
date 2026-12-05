"use client";

import { useEffect } from "react";
import { lastCollectionCookie } from "@/lib/last-collection";

/**
 * X4: remembers this collection as the device's last-opened one, for /new?url=…. Runs again when a
 * kept-mounted page is shown again, so going back to a collection counts as opening it.
 */
export function RememberCollection({ id }: { id: string }) {
  useEffect(() => {
    document.cookie = lastCollectionCookie(id);
  }, [id]);
  return null;
}
