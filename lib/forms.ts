import { z } from "zod";
import { phoneProblem } from "@/lib/contacts";

export type FormState = { error?: string } | undefined;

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
export const reqText = z.string().trim().min(1, "Required").max(200);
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
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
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

export function firstError(err: z.ZodError): string {
  const issue = err.issues[0];
  const field = issue?.path.join(".");
  return field ? `${field}: ${issue.message}` : (issue?.message ?? "Invalid input");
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

const priority = z.enum(["NONE", "LOW", "MEDIUM", "HIGH"]).default("NONE");
const optDate = z.preprocess(blankToUndef, dateOnly.optional());

/** PM schedule. The checklist comes from the checklist editor, parsed separately. */
export const taskSchema = z
  .object({
    title: reqText,
    instructions: optText,
    calendarEvery: optInt,
    calendarUnit: z.preprocess(blankToUndef, z.enum(["DAY", "WEEK", "MONTH", "YEAR"]).optional()),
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
  assetId: z.string().min(1, "Pick an asset"),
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
  assetId: z.string().min(1, "Pick the asset this work is on"),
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
