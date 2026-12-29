import { z } from "zod";
import { phoneProblem } from "@/lib/contacts";

/** `field` is the name of the input the error is about; it's shown there. */
export type FormState = { error?: string; field?: string } | undefined;

const isText = (issue: { origin?: unknown }) => issue.origin === "string";

// What people read when a value isn't valid and the schema has no wording of its own.
z.config({
  customError: (issue) => {
    switch (issue.code) {
      case "too_big":
        return isText(issue) ? `Use ${formatNumber(Number(issue.maximum))} characters or fewer` : `Enter ${formatNumber(Number(issue.maximum))} or less`;
      case "too_small":
        if (isText(issue)) return "Fill this in";
        return issue.inclusive ? `Enter ${formatNumber(Number(issue.minimum))} or more` : `Enter more than ${formatNumber(Number(issue.minimum))}`;
      case "invalid_type":
        if (issue.expected === "int") return "Enter a whole number";
        return issue.expected === "number" ? "Enter a number" : "Fill this in";
      case "invalid_value":
        return "Pick one from the list";
    }
  },
});

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;

/** Why this can't be someone's password, or null if it's fine. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Use at most ${PASSWORD_MAX_LENGTH} characters.`;
  return null;
}

// FormData gives "" for empty inputs; treat that as "not provided".
const blankToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const optText = z.preprocess(blankToUndef, z.string().trim().max(2000).optional());
export const reqText = z.string().trim().min(1).max(200);
export const optNumber = z.preprocess(blankToUndef, z.coerce.number().nonnegative().optional());
/** A meter reading. Readings can't go back down, so a typo with extra digits
 *  would stick: cap it well above any real hour or cycle count. */
export const METER_MAX = 10_000_000;
export const optMeter = z.preprocess(blankToUndef, z.coerce.number().nonnegative().max(METER_MAX, "That reading is too large — check the number").optional());
export const optInt = z.preprocess(blankToUndef, z.coerce.number().int().positive().optional());

/** Date-only input ("YYYY-MM-DD"), stored at 12:00 UTC so it shows as the same
 *  calendar day in any US time zone. */
export const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date")
  .transform((s) => new Date(`${s}T12:00:00Z`));

/** A date-only input for something already done: not after today. Allows a
 *  day's slack, as "today" in the browser's time zone can be tomorrow in UTC. */
export const pastDate = dateOnly.refine((d) => d.getTime() <= Date.now() + 36 * 3_600_000, "That date is in the future");

export function toDateInput(d: Date | null | undefined): string {
  return (d ?? new Date()).toISOString().slice(0, 10);
}

export function formatDate(d: Date | null | undefined): string {
  if (!d) return "—";
  return d.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
}

export function formatNumber(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/** The first problem, for a form to show by the field it's about. `field` is
 *  for a schema that checks a single value, which has no field name of its own. */
export function firstError(err: z.ZodError, field?: string): { error: string; field?: string } {
  const issue = err.issues[0];
  return { error: issue.message, field: issue.path.length ? String(issue.path[0]) : field };
}

export const assetSchema = z.object({
  name: reqText,
  assetTag: optText,
  category: optText,
  locationId: optText,
  parentId: optText,
  manufacturer: optText,
  model: optText,
  serialNumber: optText,
  status: z.enum(["ACTIVE", "INACTIVE", "RETIRED"]).default("ACTIVE"),
  meterUnit: optText,
  notes: optText,
});

/** What can happen to equipment that's removed. */
export const REMOVED_HOW = ["Sold", "Scrapped", "Returned to supplier", "Other"] as const;

export const removeSchema = z
  .object({ how: z.enum(REMOVED_HOW, "Pick what happened to it"), removedAt: pastDate, note: optText })
  .refine((r) => r.how !== "Other" || r.note, { message: "Say what happened to it", path: ["note"] })
  .transform((r) => ({ at: r.removedAt, reason: r.how === "Other" ? r.note! : r.note ? `${r.how}: ${r.note}` : r.how }));

const priority = z.enum(["NONE", "LOW", "MEDIUM", "HIGH"]).default("NONE");
const optDate = z.preprocess(blankToUndef, dateOnly.optional());

/** PM schedule. The checklist comes from the checklist editor, parsed separately. */
export const taskSchema = z
  .object({
    title: reqText,
    instructions: optText,
    calendarEvery: optInt,
    calendarUnit: z.preprocess(blankToUndef, z.enum(["DAY", "WEEK", "MONTH", "YEAR"], "Use days, weeks, months or years").optional()),
    usageEvery: z.preprocess(blankToUndef, z.coerce.number().positive().optional()),
    scheduleBasis: z.enum(["COMPLETION", "FIXED"]).default("COMPLETION"),
    startDate: dateOnly,
    startMeter: optMeter,
    dueSoonDays: z.coerce.number().int().min(0).max(365).default(7),
    estimatedMinutes: optInt,
    priority,
    defaultAssigneeId: optText,
    active: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  })
  .refine((t) => (t.calendarEvery == null) === (t.calendarUnit == null), {
    message: "Set both the calendar interval and its unit, or neither",
    path: ["calendarEvery"],
  })
  .refine((t) => t.calendarEvery != null || t.usageEvery != null, {
    message: "Set a calendar interval, a usage interval, or both",
    path: ["calendarEvery"],
  });

/** Creating or editing a work order by hand. */
export const workOrderSchema = z.object({
  type: z.enum(["REPAIR", "INSPECTION"]).default("REPAIR"),
  title: reqText,
  description: optText,
  assetId: z.string().min(1, "Pick the equipment"),
  priority,
  dueDate: optDate,
  assignedToId: optText,
  assetDown: z.preprocess((v) => v === "on", z.boolean()),
});

export const locationSchema = z.object({
  name: reqText,
  parentId: optText,
  notes: optText,
});

/** Someone to call. `phones` is one number per line (lib/contacts.ts). */
export const contactSchema = z.object({
  service: reqText,
  name: reqText,
  person: optText,
  phones: z
    .string()
    .trim()
    .max(500)
    .superRefine((v, ctx) => {
      const problem = phoneProblem(v);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  address: optText,
  notes: optText,
});

/** Reporting a problem. Asset and location are both optional — the reviewer can fill them in. */
export const requestSchema = z.object({
  title: reqText,
  description: optText,
  assetId: optText,
  locationId: optText,
  priority,
  assetDown: z.preprocess((v) => v === "on", z.boolean()),
});

export const approveSchema = z.object({
  assetId: z.string().min(1, "Pick the equipment this work is on"),
  priority,
  dueDate: optDate,
  assignedToId: optText,
  note: optText,
});

export const rejectSchema = z.object({
  note: z.string().trim().min(1, "Say why it's rejected, so the requester knows").max(2000),
});

export const downSchema = z.object({ reason: optText });

export const completeSchema = z.object({
  performedAt: pastDate,
  meterReading: optMeter,
  notes: optText,
  assetUp: z.preprocess((v) => v === "on", z.boolean()),
});

const positive = z.coerce.number({ message: "Enter a number" }).positive("Must be more than 0");

export const partSchema = z.object({
  name: reqText,
  partNumber: optText,
  description: optText,
  unit: z.preprocess(blankToUndef, z.string().trim().max(20).default("ea")),
  minQuantity: optNumber,
  unitCost: optNumber,
  storageLocation: optText,
  vendor: optText,
  notes: optText,
  /** Only used when creating: stock on hand to start with. */
  quantity: optNumber,
  active: z.preprocess((v) => v === undefined || v === "on" || v === "true", z.boolean()),
});

export const restockSchema = z.object({ quantity: positive, unitCost: optNumber, note: optText });
export const countSchema = z.object({ counted: z.coerce.number({ message: "Enter the count" }).nonnegative(), note: optText });
export const usePartSchema = z.object({ partId: z.string().min(1, "Pick a part"), quantity: positive });

export const laborSchema = z
  .object({
    hours: z.preprocess(blankToUndef, z.coerce.number().int().min(0).max(24).optional()),
    minutes: z.preprocess(blankToUndef, z.coerce.number().int().min(0).max(59).optional()),
    date: pastDate,
    note: optText,
  })
  .refine((l) => (l.hours ?? 0) * 60 + (l.minutes ?? 0) > 0, { message: "Enter the time spent", path: ["minutes"] })
  .transform((l) => ({ ...l, total: (l.hours ?? 0) * 60 + (l.minutes ?? 0) }));

export const templateSchema = z.object({
  name: z.string().trim().min(1, "Give the template a name").max(100),
  description: optText,
});
