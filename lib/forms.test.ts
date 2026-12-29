import { expect, it } from "vitest";
import type { z } from "zod";
import { assetSchema, completeSchema, firstError, optMeter, partSchema, removeSchema, taskSchema } from "./forms";

it("won't take a completion date in the future", () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const ok = (d: string) => completeSchema.safeParse({ performedAt: d }).success;
  expect(ok(day(0))).toBe(true);
  expect(ok(day(-30))).toBe(true);
  expect(ok(day(3))).toBe(false);
  expect(ok("2999-01-01")).toBe(false);
});

it("says what's wrong in plain words, and which field it's about", () => {
  const first = (schema: z.ZodType, value: unknown) => firstError(schema.safeParse(value).error!);
  const long = "x".repeat(201);
  expect(first(assetSchema, { name: long })).toEqual({ error: "Use 200 characters or fewer", field: "name" });
  expect(first(assetSchema, { name: " " })).toEqual({ error: "Fill this in", field: "name" });
  expect(first(assetSchema, { name: "a", notes: "x".repeat(2001) })).toEqual({ error: "Use 2,000 characters or fewer", field: "notes" });
  expect(first(assetSchema, { name: "a", status: "GONE" })).toEqual({ error: "Pick one from the list", field: "status" });
  expect(first(partSchema, { name: "a", unitCost: "lots" })).toEqual({ error: "Enter a number", field: "unitCost" });
  expect(first(partSchema, { name: "a", unitCost: "-1" })).toEqual({ error: "Enter 0 or more", field: "unitCost" });
  const task = { title: "Oil", startDate: "2027-01-01", calendarUnit: "DAY" };
  expect(first(taskSchema, { ...task, calendarEvery: "1.5" })).toEqual({ error: "Enter a whole number", field: "calendarEvery" });
  expect(first(taskSchema, { ...task, calendarEvery: "0" })).toEqual({ error: "Enter more than 0", field: "calendarEvery" });
  expect(first(taskSchema, { ...task, calendarEvery: "1", dueSoonDays: "400" })).toEqual({ error: "Enter 365 or less", field: "dueSoonDays" });
  expect(first(taskSchema, { ...task, calendarEvery: "1", startDate: "soon" })).toEqual({ error: "Enter a date", field: "startDate" });
  expect(first(taskSchema, { ...task, calendarEvery: "1", calendarUnit: "QUARTER" })).toEqual({ error: "Use days, weeks, months or years", field: "calendarUnit" });
  expect(firstError(optMeter.safeParse("abc").error!, "value")).toEqual({ error: "Enter a number", field: "value" });
});

it("reads why equipment was removed", () => {
  const read = (v: object) => removeSchema.safeParse({ removedAt: "2026-01-05", note: "", ...v });
  expect(read({ how: "Sold" }).data?.reason).toBe("Sold");
  expect(read({ how: "Sold", note: "to Acme" }).data?.reason).toBe("Sold: to Acme");
  expect(read({ how: "Other", note: "Lent out" }).data?.reason).toBe("Lent out");
  expect(firstError(read({ how: "Other" }).error!).field).toBe("note");
  expect(firstError(read({ how: "" }).error!)).toEqual({ error: "Pick what happened to it", field: "how" });
  expect(read({ how: "Sold", removedAt: "2999-01-01" }).success).toBe(false);
});
