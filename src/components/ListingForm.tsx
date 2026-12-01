"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { saveListingAction, type ListingFormState } from "@/app/actions";
import { appendPhoto, type CompressedPhoto } from "@/lib/compress-image";
import { photoUrl } from "@/lib/photos";
import { PhotoPicker } from "./PhotoPicker";
import { fieldValueToInput, FIELD_TYPE_LABELS, type FieldDef } from "@/lib/fields";
import { LABEL_DOT_CLASS, type LabelDef } from "@/lib/labels";
import { fieldInputName, LABELS_INPUT, type RawListingForm } from "@/lib/listing-form";
import { listingDisplayTitle, PROPERTY_TYPES, PROPERTY_TYPE_LABELS, type CollectionListing } from "@/lib/listings";
import { AddressSearch } from "./AddressSearch";
import { LocationPicker, type LatLng } from "./map";
import { buttonClass, ErrorList, inputClass, labelClass } from "./ui";

type Initial = Record<string, string | string[]>;

function initialFromListing(listing: CollectionListing | null, fields: FieldDef[]): Initial {
  const out: Initial = {
    title: listing?.title ?? "",
    address: listing?.address ?? "",
    unit: listing?.unit ?? "",
    lat: listing?.lat?.toString() ?? "",
    lng: listing?.lng?.toString() ?? "",
    price: listing?.price?.toString() ?? "",
    beds: listing?.beds?.toString() ?? "",
    baths: listing?.baths?.toString() ?? "",
    sqft: listing?.sqft?.toString() ?? "",
    propertyType: listing?.propertyType ?? "",
    availableDate: listing?.availableDate ?? "",
    url: listing?.url ?? "",
    description: listing?.description ?? "",
    notes: listing?.notes ?? "",
    [LABELS_INPUT]: listing?.labelIds ?? [],
  };
  for (const f of fields) out[fieldInputName(f.id)] = fieldValueToInput(f, listing?.values[f.id]);
  return out;
}

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

export function ListingForm({
  collectionId,
  fields,
  labels = [],
  listing,
}: {
  collectionId: string;
  fields: FieldDef[];
  labels?: LabelDef[];
  listing: CollectionListing | null;
}) {
  const [state, formAction, pending] = useActionState<ListingFormState, FormData>(
    saveListingAction.bind(null, collectionId, listing?.id ?? null),
    undefined,
  );
  const initial = initialFromListing(listing, fields);
  const values: RawListingForm = state?.raw ?? initial;

  // The photo is held here until the form is saved: a new one, or a request to remove the current one.
  const [newPhoto, setNewPhoto] = useState<{ photo: CompressedPhoto; previewUrl: string } | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const choosePhoto = (photo: CompressedPhoto | null) => {
    if (newPhoto) URL.revokeObjectURL(newPhoto.previewUrl);
    setNewPhoto(photo && { photo, previewUrl: URL.createObjectURL(photo.image) });
  };
  const currentPhoto = listing?.photoVersion && !removePhoto ? photoUrl(listing.id, listing.photoVersion) : null;

  // Location is controlled so the address search and the map stay in sync.
  const [address, setAddress] = useState(str(initial.address));
  const [location, setLocation] = useState<LatLng | null>(
    listing?.lat != null && listing.lng != null ? { lat: listing.lat, lng: listing.lng } : null,
  );

  return (
    <form
      action={(fd: FormData) => {
        if (newPhoto) appendPhoto(fd, newPhoto.photo);
        else if (removePhoto) fd.set("removePhoto", "1");
        formAction(fd);
      }}
      className="space-y-8"
      noValidate
    >
      <ErrorList errors={state?.errors} />

      {/* Remount uncontrolled inputs after a failed save so they show what was submitted. */}
      <div key={state?.raw ? JSON.stringify(state.raw) : "initial"} className="space-y-8">
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Where</h2>
          <div>
            <label htmlFor="address" className={labelClass}>
              Address <span className="text-red-600">*</span>
            </label>
            <AddressSearch
              value={address}
              onTextChange={setAddress}
              onPick={(p) => setLocation({ lat: p.lat, lng: p.lng })}
            />
          </div>
          <div className="h-64 overflow-hidden rounded-lg border border-slate-200" data-testid="location-picker">
            <LocationPicker value={location} onChange={setLocation} />
          </div>
          <p className="text-xs text-slate-500">
            {location
              ? "Pin placed. Drag it or tap the map to adjust."
              : "Pick an address from the suggestions, or tap the map to place the pin. Without a pin, the listing only shows in the list."}
          </p>
          <input type="hidden" name="lat" value={location?.lat ?? ""} />
          <input type="hidden" name="lng" value={location?.lng ?? ""} />
          <div className="grid grid-cols-2 gap-4">
            <TextInput name="unit" label="Unit" placeholder="e.g. 4B" defaultValue={str(values.unit)} />
            <TextInput
              name="title"
              label="Title"
              placeholder="Defaults to the address"
              defaultValue={str(values.title)}
            />
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Photo</h2>
          <PhotoPicker
            title={listing ? listingDisplayTitle(listing) : "the new listing"}
            src={newPhoto ? newPhoto.previewUrl : currentPhoto}
            onPhoto={(photo) => {
              choosePhoto(photo);
              setRemovePhoto(false);
            }}
            onRemove={() => {
              choosePhoto(null);
              setRemovePhoto(true);
            }}
          />
        </section>

        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Details</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <TextInput name="price" label="Rent / month ($)" inputMode="numeric" defaultValue={str(values.price)} />
            <TextInput name="beds" label="Bedrooms" inputMode="decimal" placeholder="0 = studio" defaultValue={str(values.beds)} />
            <TextInput name="baths" label="Bathrooms" inputMode="decimal" defaultValue={str(values.baths)} />
            <TextInput name="sqft" label="Sq ft" inputMode="numeric" defaultValue={str(values.sqft)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="propertyType" className={labelClass}>
                Type
              </label>
              <select id="propertyType" name="propertyType" className={inputClass} defaultValue={str(values.propertyType)}>
                <option value="">—</option>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {PROPERTY_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <TextInput name="availableDate" label="Available" type="date" defaultValue={str(values.availableDate)} />
          </div>
          <TextInput
            name="url"
            label="Link"
            inputMode="url"
            placeholder="The listing's page, e.g. on Zillow"
            defaultValue={str(values.url)}
          />
          <div>
            <label htmlFor="description" className={labelClass}>
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={3}
              className={inputClass}
              placeholder="Listing text, pasted from the site"
              defaultValue={str(values.description)}
            />
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-base font-semibold text-slate-900">This collection&apos;s fields</h2>
            <Link href={`/c/${collectionId}/settings`} className="text-sm text-slate-600 underline">
              Manage fields and labels
            </Link>
          </div>
          {fields.length === 0 ? (
            <p className="text-sm text-slate-500">
              No custom fields yet. Add fields like Parking or Laundry in{" "}
              <Link href={`/c/${collectionId}/settings`} className="underline">
                collection settings
              </Link>
              .
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {fields.map((f) => (
                <CustomFieldInput key={f.id} def={f} value={values[fieldInputName(f.id)]} />
              ))}
            </div>
          )}
          {labels.length > 0 && <LabelCheckboxes labels={labels} checked={values[LABELS_INPUT]} />}
          <div>
            <label htmlFor="notes" className={labelClass}>
              Notes
            </label>
            <textarea
              id="notes"
              name="notes"
              rows={3}
              className={inputClass}
              placeholder="Only shown in this collection"
              defaultValue={str(values.notes)}
            />
          </div>
        </section>
      </div>

      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          {pending ? "Saving…" : listing ? "Save changes" : "Add listing"}
        </button>
        <Link
          href={listing ? `/c/${collectionId}?listing=${listing.id}` : `/c/${collectionId}`}
          className={buttonClass.ghost}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

/** The collection's labels (F2), checked for the ones the listing has. */
function LabelCheckboxes({ labels, checked }: { labels: LabelDef[]; checked: string | string[] | undefined }) {
  const on = new Set(Array.isArray(checked) ? checked : checked ? [checked] : []);
  return (
    <fieldset>
      <legend className={labelClass}>Labels</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {labels.map((l) => (
          <label key={l.id} className="inline-flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" name={LABELS_INPUT} value={l.id} defaultChecked={on.has(l.id)} />
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${LABEL_DOT_CLASS[l.color]}`} />
            {l.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TextInput({
  name,
  label,
  ...rest
}: { name: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <input id={name} name={name} className={inputClass} {...rest} />
    </div>
  );
}

function CustomFieldInput({ def, value }: { def: FieldDef; value: string | string[] | undefined }) {
  const name = fieldInputName(def.id);
  const id = `cf-${def.id}`;
  const label = (
    <label htmlFor={id} className={labelClass}>
      {def.name}
      {!def.visible && <span className="ml-1 text-xs font-normal text-slate-400">(hidden)</span>}
    </label>
  );
  const s = str(value);

  switch (def.type) {
    case "boolean":
      return (
        <div>
          {label}
          <select id={id} name={name} className={inputClass} defaultValue={s}>
            <option value="">—</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </div>
      );
    case "choice":
      return (
        <div>
          {label}
          <select id={id} name={name} className={inputClass} defaultValue={s}>
            <option value="">—</option>
            {(def.options ?? []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
            {s && !(def.options ?? []).includes(s) && <option value={s}>{s}</option>}
          </select>
        </div>
      );
    case "multi_choice": {
      const selected = new Set(Array.isArray(value) ? value : value ? [value] : []);
      return (
        <fieldset>
          <legend className={labelClass}>{def.name}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {(def.options ?? []).map((o) => (
              <label key={o} className="flex items-center gap-1.5 text-sm text-slate-700">
                <input type="checkbox" name={name} value={o} defaultChecked={selected.has(o)} />
                {o}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
    case "date":
      return (
        <div>
          {label}
          <input id={id} name={name} type="date" className={inputClass} defaultValue={s} />
        </div>
      );
    default:
      return (
        <div>
          {label}
          <input
            id={id}
            name={name}
            className={inputClass}
            defaultValue={s}
            inputMode={def.type === "number" || def.type === "money" ? "decimal" : def.type === "url" ? "url" : undefined}
            placeholder={def.type === "money" ? "$" : FIELD_TYPE_LABELS[def.type]}
          />
        </div>
      );
  }
}
