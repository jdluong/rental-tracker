/** Rules for listing photos (L5), shared by the browser and the server. */

export const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

/** Longest edge after compression in the browser. */
export const PHOTO_MAX_EDGE = 1600;
export const THUMB_MAX_EDGE = 240;

/** Server-side limits, well above what the browser's compression produces. */
export const PHOTO_MAX_BYTES = 2_500_000;
export const THUMB_MAX_BYTES = 250_000;

export interface PhotoUpload {
  contentType: PhotoType;
  image: Uint8Array;
  thumbnail: Uint8Array;
  width: number;
  height: number;
}

export class PhotoError extends Error {}

const isPhotoType = (t: string): t is PhotoType => (PHOTO_TYPES as readonly string[]).includes(t);

/**
 * Reads a compressed photo from form data (`photo`, `photoThumbnail`, `photoWidth`, `photoHeight`).
 * Returns null when the form has no photo; throws PhotoError when it has an unusable one.
 */
export async function readPhotoFromForm(fd: FormData): Promise<PhotoUpload | null> {
  const image = fd.get("photo");
  const thumbnail = fd.get("photoThumbnail");
  if (!(image instanceof Blob) || image.size === 0) return null;
  if (!(thumbnail instanceof Blob) || thumbnail.size === 0) throw new PhotoError("Photo is missing its thumbnail");
  if (!isPhotoType(image.type) || !isPhotoType(thumbnail.type))
    throw new PhotoError("Photo must be a WebP, JPEG or PNG image");
  if (image.size > PHOTO_MAX_BYTES) throw new PhotoError("Photo is too large");
  if (thumbnail.size > THUMB_MAX_BYTES) throw new PhotoError("Photo thumbnail is too large");
  const width = Number(fd.get("photoWidth"));
  const height = Number(fd.get("photoHeight"));
  const validEdge = (n: number) => Number.isInteger(n) && n > 0 && n <= PHOTO_MAX_EDGE;
  if (!validEdge(width) || !validEdge(height)) throw new PhotoError("Photo size is invalid");
  return {
    contentType: image.type,
    image: new Uint8Array(await image.arrayBuffer()),
    thumbnail: new Uint8Array(await thumbnail.arrayBuffer()),
    width,
    height,
  };
}

/** URL of a listing's photo; `version` changes whenever the photo does, so browsers can cache forever. */
export function photoUrl(listingId: string, version: string, size: "full" | "thumb" = "full"): string {
  const q = new URLSearchParams({ v: version });
  if (size === "thumb") q.set("size", "thumb");
  return `/photos/${listingId}?${q}`;
}
