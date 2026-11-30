import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { freshDatabaseUrl } from "./db";
import { listingFactsSchema } from "@/lib/listings";
import { PhotoError, photoUrl, readPhotoFromForm, type PhotoUpload } from "@/lib/photos";

const bytes = (...b: number[]) => new Uint8Array(b);

function photoForm(over: { image?: Blob | null; thumb?: Blob | null; width?: string; height?: string } = {}) {
  const fd = new FormData();
  const image = over.image === undefined ? new Blob([bytes(1, 2, 3)], { type: "image/webp" }) : over.image;
  const thumb = over.thumb === undefined ? new Blob([bytes(4, 5)], { type: "image/webp" }) : over.thumb;
  if (image) fd.set("photo", image);
  if (thumb) fd.set("photoThumbnail", thumb);
  fd.set("photoWidth", over.width ?? "1600");
  fd.set("photoHeight", over.height ?? "1200");
  return fd;
}

describe("L5: reading an uploaded photo", () => {
  it("reads the photo, its thumbnail and its size", async () => {
    const p = await readPhotoFromForm(photoForm());
    expect(p).toEqual({
      contentType: "image/webp",
      image: bytes(1, 2, 3),
      thumbnail: bytes(4, 5),
      width: 1600,
      height: 1200,
    });
  });

  it("treats a form without a photo as no photo", async () => {
    expect(await readPhotoFromForm(new FormData())).toBeNull();
    expect(await readPhotoFromForm(photoForm({ image: new Blob([], { type: "image/webp" }) }))).toBeNull();
  });

  it("rejects photos that aren't images, are too big, have no thumbnail or an impossible size", async () => {
    const rejects = (fd: FormData, message: RegExp) => expect(readPhotoFromForm(fd)).rejects.toThrow(message);
    await rejects(photoForm({ image: new Blob(["<svg/>"], { type: "image/svg+xml" }) }), /WebP, JPEG or PNG/);
    await rejects(photoForm({ image: new Blob([new Uint8Array(2_500_001)], { type: "image/jpeg" }) }), /too large/);
    await rejects(photoForm({ thumb: null }), /thumbnail/);
    await rejects(photoForm({ width: "0" }), /size is invalid/);
    await rejects(photoForm({ height: "1601" }), /size is invalid/);
    await rejects(photoForm({ width: "12.5" }), /size is invalid/);
    await expect(readPhotoFromForm(photoForm({ width: "0" }))).rejects.toBeInstanceOf(PhotoError);
  });

  it("builds versioned photo URLs", () => {
    expect(photoUrl("abc", "2026-11-30T10:00:00Z")).toBe("/photos/abc?v=2026-11-30T10%3A00%3A00Z");
    expect(photoUrl("abc", "v1", "thumb")).toBe("/photos/abc?v=v1&size=thumb");
  });
});

describe("L5: storing and serving photos", () => {
  // The app's shared connection, pointed at an empty test database, so the photo route uses it too.
  let db: Db;
  let GET: typeof import("@/app/photos/[listingId]/route").GET;
  beforeAll(async () => {
    process.env.PGLITE_DIR = "memory://";
    delete process.env.POSTGRES_URL;
    const url = await freshDatabaseUrl();
    if (url) process.env.DATABASE_URL = url;
    else delete process.env.DATABASE_URL;
    db = await (await import("@/db/client")).getDb();
    ({ GET } = await import("@/app/photos/[listingId]/route"));
  });

  let collection: string;
  let listing: string;
  beforeEach(async () => {
    collection = await repo.createCollection(db, "Photos");
    const facts = listingFactsSchema.parse({
      title: "", address: "1 Main St", unit: "", lat: "", lng: "", price: "", beds: "", baths: "",
      sqft: "", propertyType: "", availableDate: "", url: "", description: "",
    });
    listing = await repo.createListingInCollection(db, collection, facts, {}, null);
  });

  const photo = (b: number): PhotoUpload => ({
    contentType: "image/webp",
    image: bytes(b, b, b, 0, 255),
    thumbnail: bytes(b),
    width: 800,
    height: 600,
  });
  const fetchPhoto = (id: string, query = "") =>
    GET(new Request(`http://localhost/photos/${id}${query}`), { params: Promise.resolve({ listingId: id }) });

  it("stores a photo byte for byte, serves it and its thumbnail, and reports a version", async () => {
    expect((await repo.getCollectionListing(db, collection, listing))?.photoVersion).toBeNull();
    await repo.setListingPhoto(db, listing, photo(7));

    const full = await fetchPhoto(listing);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("image/webp");
    expect(full.headers.get("cache-control")).toContain("private");
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(bytes(7, 7, 7, 0, 255));
    expect(new Uint8Array(await (await fetchPhoto(listing, "?size=thumb")).arrayBuffer())).toEqual(bytes(7));
    expect((await repo.getCollectionListing(db, collection, listing))?.photoVersion).toMatch(/^\d{4}-/);
  });

  it("replacing a photo changes it and its version; removing it leaves none", async () => {
    await repo.setListingPhoto(db, listing, photo(1));
    const v1 = (await repo.getCollectionListing(db, collection, listing))?.photoVersion;
    await new Promise((r) => setTimeout(r, 1100)); // versions have one-second resolution
    await repo.setListingPhoto(db, listing, photo(2));
    const v2 = (await repo.getCollectionListing(db, collection, listing))?.photoVersion;
    expect(v2).not.toBe(v1);
    expect(new Uint8Array(await (await fetchPhoto(listing)).arrayBuffer())).toEqual(bytes(2, 2, 2, 0, 255));

    await repo.deleteListingPhoto(db, listing);
    expect((await fetchPhoto(listing)).status).toBe(404);
    expect((await repo.getCollectionListing(db, collection, listing))?.photoVersion).toBeNull();
  });

  it("deleting a listing deletes its photo; unknown listings have none", async () => {
    await repo.setListingPhoto(db, listing, photo(3));
    await repo.deleteListing(db, listing);
    expect(await db.query("select 1 from listing_photos where listing_id = $1", [listing])).toEqual([]);
    expect((await fetchPhoto("not-a-uuid")).status).toBe(404);
    await expect(repo.setListingPhoto(db, listing, photo(4))).rejects.toThrow(repo.NotFoundError);
  });
});
