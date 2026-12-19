import { FIELD_TYPE_LABELS, hasOptions, newFieldId, type FieldDef, type FieldValue, type FieldValues } from "./fields";
import { newLabelId, type LabelDef } from "./labels";

/**
 * C3/C4: copies are independent of their originals, so fields and labels get new ids wherever they
 * go. These helpers decide the target collection's fields and labels and remap a listing's values
 * and label ids onto them. Pure: the caller saves the result.
 */

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const isEmpty = (v: FieldValue | undefined) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** A name not used by any of `fields`, from `name`, then "Name (Type)", then "Name (Type) 2"… */
function freeFieldName(name: string, type: FieldDef["type"], fields: FieldDef[]): string {
  const taken = (n: string) => fields.some((f) => sameName(f.name, n));
  if (!taken(name)) return name;
  const base = `${name} (${FIELD_TYPE_LABELS[type]})`.slice(0, 57);
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base} ${i}`)) return `${base} ${i}`;
}

/** The target's spelling of a choice, adding it as an option when it's missing. */
function choiceIn(field: FieldDef, choice: string): string {
  const options = (field.options ??= []);
  const existing = options.find((o) => sameName(o, choice));
  if (existing) return existing;
  options.push(choice);
  return choice;
}

/**
 * C4: carries a listing's field values into a target collection. A value goes to the target field
 * with the same name and type; when there is none, a copy of the source field is added first (named
 * "Name (Type)" if the name is taken by a field of another type). A choice the target field lacks is
 * added to its options. Returns the target's fields (unchanged ones included) and the values keyed
 * by the target's field ids. Values of fields the source no longer has are dropped.
 */
export function mergeFieldsForCopy(
  source: FieldDef[],
  target: FieldDef[],
  values: FieldValues,
): { fields: FieldDef[]; values: FieldValues; added: string[] } {
  const fields = target.map((f) => ({ ...f, ...(f.options ? { options: [...f.options] } : {}) }));
  const out: FieldValues = {};
  const added: string[] = [];
  for (const def of source) {
    const value = values[def.id];
    if (isEmpty(value)) continue;
    let into = fields.find((f) => f.type === def.type && sameName(f.name, def.name));
    if (!into) {
      into = {
        id: newFieldId(fields.map((f) => f.id)),
        name: freeFieldName(def.name, def.type, fields),
        type: def.type,
        visible: def.visible,
        ...(hasOptions(def.type) ? { options: [...(def.options ?? [])] } : {}),
      };
      fields.push(into);
      added.push(into.name);
    }
    if (def.type === "choice") out[into.id] = choiceIn(into, String(value));
    else if (def.type === "multi_choice")
      out[into.id] = [...new Set((Array.isArray(value) ? value : [String(value)]).map((v) => choiceIn(into, v)))];
    else out[into.id] = value;
  }
  return { fields, values: out, added };
}

/**
 * C4: carries a listing's labels into a target collection, matching by name. A label the target
 * lacks is added with the same name and color. Returns the target's labels and the listing's label
 * ids in the target. Ids the source no longer has are dropped.
 */
export function mergeLabelsForCopy(
  source: LabelDef[],
  target: LabelDef[],
  labelIds: string[],
): { labels: LabelDef[]; labelIds: string[] } {
  const labels = [...target];
  const ids: string[] = [];
  for (const def of source) {
    if (!labelIds.includes(def.id)) continue;
    let into = labels.find((l) => sameName(l.name, def.name));
    if (!into) {
      into = { id: newLabelId(labels.map((l) => l.id)), name: def.name, color: def.color };
      labels.push(into);
    }
    if (!ids.includes(into.id)) ids.push(into.id);
  }
  return { labels, labelIds: ids };
}

/**
 * C3: a collection's fields and labels with new ids, and functions that remap a listing's values
 * and label ids onto them.
 */
export function renewDefinitions(fields: FieldDef[], labels: LabelDef[]) {
  const fieldIds = new Map<string, string>();
  const newFields = fields.map((f) => {
    const id = newFieldId([...fieldIds.values(), ...fields.map((x) => x.id)]);
    fieldIds.set(f.id, id);
    return { ...f, id, ...(f.options ? { options: [...f.options] } : {}) };
  });
  const labelIds = new Map<string, string>();
  const newLabels = labels.map((l) => {
    const id = newLabelId([...labelIds.values(), ...labels.map((x) => x.id)]);
    labelIds.set(l.id, id);
    return { ...l, id };
  });
  return {
    fields: newFields,
    labels: newLabels,
    values: (values: FieldValues): FieldValues =>
      Object.fromEntries(
        Object.entries(values).flatMap(([k, v]) => (fieldIds.has(k) ? [[fieldIds.get(k)!, v]] : [])),
      ),
    labelIds: (ids: string[]): string[] => ids.flatMap((id) => (labelIds.has(id) ? [labelIds.get(id)!] : [])),
  };
}
