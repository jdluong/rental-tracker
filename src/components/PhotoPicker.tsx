"use client";

import { useEffect, useId, useRef, useState } from "react";
import { compressPhoto, ImageError, type CompressedPhoto } from "@/lib/compress-image";
import { buttonClass, ErrorList } from "./ui";

/** The first image file on the clipboard, if any. */
function imageFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const file of Array.from(data.files ?? [])) if (file.type.startsWith("image/")) return file;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

/**
 * A listing's photo (L5): shows it, and takes a new one by pasting a copied image anywhere on the
 * page, or by uploading (on phones the picker offers the photo library or camera).
 */
export function PhotoPicker({
  title,
  src,
  onPhoto,
  onRemove,
  busy = false,
  error,
}: {
  /** The listing's title, for the image's description. */
  title: string;
  /** The photo to show, or null for none. */
  src: string | null;
  onPhoto: (photo: CompressedPhoto) => void | Promise<void>;
  onRemove?: () => void;
  busy?: boolean;
  error?: string;
}) {
  const inputId = useId();
  const [processing, setProcessing] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const take = async (file: Blob) => {
    setProblem(undefined);
    setProcessing(true);
    try {
      await onPhoto(await compressPhoto(file));
    } catch (e) {
      setProblem(e instanceof ImageError ? e.message : "Couldn't add this photo");
    } finally {
      setProcessing(false);
    }
  };

  // The paste listener lives for the component's lifetime; it calls the latest `take`.
  const latestTake = useRef(take);
  useEffect(() => {
    latestTake.current = take;
  });

  // Paste a copied image anywhere on the page. Text pastes are left alone.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFromClipboard(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      void latestTake.current(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const working = busy || processing;
  return (
    <div className="space-y-2">
      {src ? (
        // A plain <img>: the photo is already compressed and sized, and served from our own route.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={`Photo of ${title}`} className="max-h-72 w-full rounded-lg bg-slate-100 object-cover" />
      ) : (
        <div className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
          No photo yet. Copy an image and paste it here, or upload one.
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className={`${buttonClass.secondary} cursor-pointer ${working ? "opacity-50" : ""}`}>
          {src ? "Replace photo" : "Upload photo"}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={working}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // allow choosing the same file again
            if (file) void take(file);
          }}
        />
        {src && onRemove && (
          <button type="button" className={buttonClass.ghost} disabled={working} onClick={onRemove}>
            Remove photo
          </button>
        )}
        {working && (
          <span role="status" className="text-sm text-slate-500">
            Processing photo…
          </span>
        )}
      </div>
      <ErrorList errors={problem ?? error} />
    </div>
  );
}
