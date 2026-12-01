import { z } from "zod";

/** Label colors (F2). Stored by key; the classes below are spelled out so Tailwind keeps them. */
export const LABEL_COLORS = ["gray", "red", "orange", "amber", "green", "teal", "blue", "violet", "pink"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const LABEL_COLOR_NAMES: Record<LabelColor, string> = {
  gray: "Gray",
  red: "Red",
  orange: "Orange",
  amber: "Yellow",
  green: "Green",
  teal: "Teal",
  blue: "Blue",
  violet: "Purple",
  pink: "Pink",
};

/** Filled chip: a label that is on. */
export const LABEL_CHIP_CLASS: Record<LabelColor, string> = {
  gray: "bg-slate-200 text-slate-800 border-slate-300",
  red: "bg-red-100 text-red-800 border-red-300",
  orange: "bg-orange-100 text-orange-800 border-orange-300",
  amber: "bg-amber-100 text-amber-900 border-amber-300",
  green: "bg-green-100 text-green-800 border-green-300",
  teal: "bg-teal-100 text-teal-800 border-teal-300",
  blue: "bg-blue-100 text-blue-800 border-blue-300",
  violet: "bg-violet-100 text-violet-800 border-violet-300",
  pink: "bg-pink-100 text-pink-800 border-pink-300",
};

/** The color swatch shown next to a label's name. */
export const LABEL_DOT_CLASS: Record<LabelColor, string> = {
  gray: "bg-slate-400",
  red: "bg-red-500",
  orange: "bg-orange-500",
  amber: "bg-amber-400",
  green: "bg-green-500",
  teal: "bg-teal-500",
  blue: "bg-blue-500",
  violet: "bg-violet-500",
  pink: "bg-pink-500",
};

export const labelDefSchema = z.object({
  id: z.string().regex(/^lb_[a-z0-9]{4,12}$/),
  name: z.string().trim().min(1).max(40),
  color: z.enum(LABEL_COLORS),
});
export type LabelDef = z.infer<typeof labelDefSchema>;
export const labelDefsSchema = z.array(labelDefSchema);

export const labelInputSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(40, "Name is too long (40 characters max)"),
  color: z.enum(LABEL_COLORS, { message: "Pick a color" }),
});
export type LabelInput = z.infer<typeof labelInputSchema>;

/** Generates a label id that is not already used in `existing`. */
export function newLabelId(existing: Iterable<string> = []): string {
  const taken = new Set(existing);
  for (;;) {
    const id = "lb_" + Math.random().toString(36).slice(2, 8).padEnd(6, "0");
    if (!taken.has(id)) return id;
  }
}

/** The collection's labels that a listing has, in the collection's order. Unknown ids are skipped. */
export function labelsOf(labels: LabelDef[], labelIds: string[]): LabelDef[] {
  const on = new Set(labelIds);
  return labels.filter((l) => on.has(l.id));
}
