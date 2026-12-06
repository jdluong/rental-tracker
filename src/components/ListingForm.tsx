"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { fillFromTextAction, saveListingAction, type ListingFormState } from "@/app/actions";
import { appendPhoto, type CompressedPhoto } from "@/lib/compress-image";
import { photoUrl } from "@/lib/photos";
import { PhotoPicker } from "./PhotoPicker";
import { fieldValueToInput, FIELD_TYPE_LABELS, type FieldDef } from "@/lib/fields";
import { LABEL_DOT_CLASS, type LabelDef } from "@/lib/labels";
import { fieldInputName, LABELS_INPUT, readListingForm, type RawListingForm } from "@/lib/listing-form";
import { MAX_PASTED_TEXT, mergeFilled } from "@/lib/fill-from-text";
import { FillFromText, FromTextMark, type FillOutcome } from "./FillFromText";
import { listingDisplayTitle, PROPERTY_TYPES, PROPERTY_TYPE_LABELS, type CollectionListing } from "@/lib/listings";
import { AddressSearch } from "./AddressSearch";
import { LocationPicker, type LatLng } from "./map";
import { buttonClass, ErrorList, inputClass, labelClass } from "./ui";

type Initial = Record<string, string | string[]>;

function initialFromListing(listing: CollectionListing | null, fields: FieldDef[], initialUrl = ""): Initial {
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
    url: listing?.url ?? initialUrl,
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
  canFillFromText = false,
  initialUrl,
}: {
  collectionId: string;
  fields: FieldDef[];
  labels?: LabelDef[];
  listing: CollectionListing | null;
  /** X1: the server has an Anthropic key, so "Fill from text" works. */
  canFillFromText?: boolean;
  /** X4: a new listing's Link, from the page shared to /new?url=…. */
  initialUrl?: string;
}) {
  const [state, formAction, pending] = useActionState<ListingFormState, FormData>(
    saveListingAction.bind(null, collectionId, listing?.id ?? null),
    undefined,
  );
  const initial = initialFromListing(listing, fields, initialUrl);
  const formRef = useRef<HTMLFormElement>(null);

  // X1: values filled from pasted text replace the form's defaults until the next save attempt.
  const [draft, setDraft] = useState<{ raw: RawListingForm; n: number } | null>(null);
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    setDraft(null);
  }
  const values: RawListingForm = draft?.raw ?? state?.raw ?? initial;
  const formKey = draft ? `fill-${draft.n}` : state?.raw ? JSON.stringify(state.raw) : "initial";
  /** Names of inputs filled from text and not edited since: they show "From text". */
  const [fromText, setFromText] = useState<ReadonlySet<string>>(new Set());
  const unmark = (name: string) =>
    setFromText((prev) => {
      if (!prev.has(name)) return prev;
      const next = new Set(prev);
      next.delete(name);
      return next;
    });
  const mark = (name: string) => (fromText.has(name) ? `${name}-from-text` : undefined);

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
  // A filled address goes into the search box with its suggestions open: the match the user picks
  // places the listing on the map (L1).
  const [suggestAddress, setSuggestAddress] = useState(0);
  useEffect(() => {
    if (suggestAddress > 0) document.getElementById("address")?.focus();
  }, [suggestAddress]);

  async function fill(pasted: string): Promise<FillOutcome> {
    // Text past the cap isn't sent; the result says it was cut (a whole page can run long, X4).
    const trimmed = pasted.trim();
    const cut = trimmed.length > MAX_PASTED_TEXT;
    const text = trimmed.slice(0, MAX_PASTED_TEXT);
    const result = await fillFromTextAction(collectionId, text);
    if (!result.ok) return { error: result.error };
    const form = formRef.current;
    if (!form) return { filled: 0, cut };
    // Read the form as it is now, so edits made while the model was reading are kept.
    const { raw, filled } = mergeFilled(readListingForm(new FormData(form), fields, labels), result.values);
    if (filled.length === 0) return { filled: 0, cut };
    if (filled.includes("address")) {
      setAddress(String(raw.address));
      setSuggestAddress((n) => n + 1);
    }
    setDraft((d) => ({ raw, n: (d?.n ?? 0) + 1 }));
    setFromText((prev) => new Set([...prev, ...filled]));
    return { filled: filled.length, cut };
  }

  return (
    <form
      ref={formRef}
      onChange={(e) => {
        const name = (e.target as Partial<HTMLInputElement>).name;
        if (name) unmark(name);
      }}
      action={(fd: FormData) => {
        if (newPhoto) appendPhoto(fd, newPhoto.photo);
        else if (removePhoto) fd.set("removePhoto", "1");
        formAction(fd);
      }}
      className="space-y-8"
      noValidate
    >
      <ErrorList errors={state?.errors} />

      <FillFromText available={canFillFromText} onFill={fill} />

      <div className="space-y-8">
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Where</h2>
          <div>
            <LabelRow htmlFor="address" fromText={mark("address")}>
              Address <span className="text-red-600">*</span>
            </LabelRow>
            <AddressSearch
              value={address}
              onTextChange={setAddress}
              onPick={(p) => {
                setLocation({ lat: p.lat, lng: p.lng });
                unmark("address");
              }}
              describedBy={mark("address")}
              suggest={suggestAddress}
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
          <div key={formKey} className="grid grid-cols-2 gap-4 *:min-w-0">
            <TextInput fromText={mark("unit")} name="unit" label="Unit" placeholder="e.g. 4B" defaultValue={str(values.unit)} />
            <TextInput
              fromText={mark("title")}
              name="title"
              label="Title"
              placeholder="Defaults to the address"
              defaultValue={str(values.title)}
            />
          </div>
        </section>

      </div>

      {/* Remount uncontrolled inputs after a failed save or a fill so they show the new values. */}
      <div key={formKey} className="space-y-8">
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
          <div className="grid grid-cols-2 gap-4 *:min-w-0 sm:grid-cols-4">
            <TextInput fromText={mark("price")} name="price" label="Rent / month ($)" inputMode="numeric" defaultValue={str(values.price)} />
            <TextInput fromText={mark("beds")} name="beds" label="Bedrooms" inputMode="decimal" placeholder="0 = studio" defaultValue={str(values.beds)} />
            <TextInput fromText={mark("baths")} name="baths" label="Bathrooms" inputMode="decimal" defaultValue={str(values.baths)} />
            <TextInput fromText={mark("sqft")} name="sqft" label="Sq ft" inputMode="numeric" defaultValue={str(values.sqft)} />
          </div>
          <div className="grid grid-cols-2 gap-4 *:min-w-0">
            <div>
              <LabelRow htmlFor="propertyType" fromText={mark("propertyType")}>
                Type
              </LabelRow>
              <select
                id="propertyType"
                name="propertyType"
                className={inputClass}
                defaultValue={str(values.propertyType)}
                aria-describedby={mark("propertyType")}
              >
                <option value="">—</option>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {PROPERTY_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <TextInput fromText={mark("availableDate")} name="availableDate" label="Available" type="date" defaultValue={str(values.availableDate)} />
          </div>
          <TextInput
            fromText={mark("url")}
            name="url"
            label="Link"
            inputMode="url"
            placeholder="The listing's page, e.g. on Zillow"
            defaultValue={str(values.url)}
          />
          <div>
            <LabelRow htmlFor="description" fromText={mark("description")}>
              Description
            </LabelRow>
            <textarea
              id="description"
              name="description"
              aria-describedby={mark("description")}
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
            <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
              {fields.map((f) => (
                <CustomFieldInput
                  key={f.id}
                  def={f}
                  value={values[fieldInputName(f.id)]}
                  fromText={mark(fieldInputName(f.id))}
                />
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

/** A field's label, with the "From text" mark (X1) beside it when `fromText` names the mark's id. */
function LabelRow({ htmlFor, fromText, children }: { htmlFor?: string; fromText?: string; children: React.ReactNode }) {
  const label = htmlFor ? (
    <label htmlFor={htmlFor} className={labelClass}>
      {children}
    </label>
  ) : (
    <span className={labelClass}>{children}</span>
  );
  if (!fromText) return label;
  return (
    <div className="flex items-start justify-between gap-2">
      {label}
      <FromTextMark id={fromText} />
    </div>
  );
}

function TextInput({
  name,
  label,
  fromText,
  ...rest
}: { name: string; label: string; fromText?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <LabelRow htmlFor={name} fromText={fromText}>
        {label}
      </LabelRow>
      <input id={name} name={name} className={inputClass} aria-describedby={fromText} {...rest} />
    </div>
  );
}

function CustomFieldInput({
  def,
  value,
  fromText,
}: {
  def: FieldDef;
  value: string | string[] | undefined;
  fromText?: string;
}) {
  const name = fieldInputName(def.id);
  const id = `cf-${def.id}`;
  const label = (
    <LabelRow htmlFor={id} fromText={fromText}>
      {def.name}
      {!def.visible && <span className="ml-1 text-xs font-normal text-slate-400">(hidden)</span>}
    </LabelRow>
  );
  const s = str(value);

  switch (def.type) {
    case "boolean":
      return (
        <div>
          {label}
          <select id={id} name={name} className={inputClass} defaultValue={s} aria-describedby={fromText}>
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
          <select id={id} name={name} className={inputClass} defaultValue={s} aria-describedby={fromText}>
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
        <fieldset aria-describedby={fromText}>
          <legend className={`${labelClass} float-left`}>{def.name}</legend>
          {fromText && <FromTextMark id={fromText} />}
          <div className="clear-left" />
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
          <input id={id} name={name} type="date" className={inputClass} defaultValue={s} aria-describedby={fromText} />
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
            aria-describedby={fromText}
            inputMode={def.type === "number" || def.type === "money" ? "decimal" : def.type === "url" ? "url" : undefined}
            placeholder={def.type === "money" ? "$" : FIELD_TYPE_LABELS[def.type]}
          />
        </div>
      );
  }
}
