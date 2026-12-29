import { z } from "zod";
import { capture, parseCount } from "../html";
import type { WatchUnit } from "../types";
import { readDogs, readLaundry } from "../wording";

const ORIGIN = "https://rstrents.com";

const text = z.string().nullish();
const amount = z.union([z.number(), z.string()]).nullish();
const photos = z.array(z.object({ url: z.string() })).nullish();
const pageSchema = z.object({
  props: z.object({
    pageProps: z.object({
      properties: z.object({
        data: z.array(
          z.object({
            _id: z.string(),
            BAddress: z.string(),
            BCity: text,
            BState: text,
            BZip: amount,
            BLatitude: z.number().nullish(),
            BLongitude: z.number().nullish(),
            BAmenities: text,
            BDescription: text,
            BPhotos: photos,
            units: z.array(
              z.object({
                _id: z.string(),
                UUnit: text,
                URent: amount,
                UBeds: amount,
                UBaths: amount,
                USqft: amount,
                UPhotos: photos,
                UAmenities: text,
                UDescription: text,
              }),
            ),
          }),
        ),
      }),
    }),
  }),
});

const toNumber = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

/** RST: the page's own JSON lists buildings with their units. It holds everything the site says about them. */
export function readRst(html: string): WatchUnit[] {
  const json = capture(html, /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!json) return [];
  const buildings = pageSchema.parse(JSON.parse(json)).props.pageProps.properties.data;
  return buildings.flatMap((b) => {
    // Links name the building: /detail/<address>/<building id>.
    const path = capture(html, new RegExp(`href="(/detail/[^"/]+/${b._id.replace(/\W/g, "")})"`));
    const street = b.BAddress.trim().replace(/,$/, "");
    const region = [b.BState ?? "CA", b.BZip].filter(Boolean).join(" ");
    const located = typeof b.BLatitude === "number" && typeof b.BLongitude === "number";
    return b.units.map((u): WatchUnit => {
      // A few buildings carry the unit in their address too: "1242 Barrington Avenue #307".
      const unit = u.UUnit?.trim().replace(/^#\s*/, "") || null;
      const said = [u.UAmenities, b.BAmenities, u.UDescription, b.BDescription];
      return {
        key: u._id,
        url: path ? ORIGIN + path : `${ORIGIN}/search`,
        address: [unit ? street.replace(` #${unit}`, "") : street, b.BCity?.trim(), region].filter(Boolean).join(", "),
        unit,
        rent: parseCount(String(u.URent ?? "")),
        beds: toNumber(u.UBeds),
        baths: toNumber(u.UBaths),
        sqft: parseCount(String(u.USqft ?? "")),
        photoUrl: u.UPhotos?.[0]?.url ?? b.BPhotos?.[0]?.url ?? null,
        laundry: readLaundry(...said),
        dogs: readDogs(...said),
        lat: located ? b.BLatitude! : null,
        lng: located ? b.BLongitude! : null,
      };
    });
  });
}
