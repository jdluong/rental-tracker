// Browser-only: shrinks a photo before upload, so storage stays small and uploads stay fast.
import { PHOTO_MAX_EDGE, THUMB_MAX_EDGE } from "./photos";

export interface CompressedPhoto {
  image: Blob;
  thumbnail: Blob;
  width: number;
  height: number;
}

export class ImageError extends Error {}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Draws `bitmap` scaled to fit `maxEdge`, encoded as WebP (JPEG where the browser can't write WebP). */
async function render(bitmap: ImageBitmap, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("This browser can't process images");
  ctx.drawImage(bitmap, 0, 0, width, height);
  // Some browsers (older Safari) silently return PNG when asked for WebP.
  let blob = await toBlob(canvas, "image/webp", 0.82);
  if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.85);
  if (!blob) throw new ImageError("Couldn't process this image");
  return { blob, width, height };
}

export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  if (!file.type.startsWith("image/")) throw new ImageError("That file isn't an image");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageError("This image format isn't supported; try a JPEG or PNG");
  }
  try {
    const full = await render(bitmap, PHOTO_MAX_EDGE);
    const thumb = await render(bitmap, THUMB_MAX_EDGE);
    return { image: full.blob, thumbnail: thumb.blob, width: full.width, height: full.height };
  } finally {
    bitmap.close();
  }
}

/** Adds a compressed photo to form data, in the shape `readPhotoFromForm` expects. */
export function appendPhoto(fd: FormData, photo: CompressedPhoto) {
  const ext = photo.image.type === "image/webp" ? "webp" : "jpg";
  fd.set("photo", photo.image, `photo.${ext}`);
  fd.set("photoThumbnail", photo.thumbnail, `thumbnail.${ext}`);
  fd.set("photoWidth", String(photo.width));
  fd.set("photoHeight", String(photo.height));
}
