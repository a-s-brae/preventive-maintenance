import { expect, it } from "vitest";
import type { PmTask } from "@prisma/client";
import { dueOnlyAt, editedByHand } from "@/lib/meter";
import type { ScheduleInput } from "@/lib/schedule";

const now = new Date("2026-12-29T12:00:00Z");
const every500: ScheduleInput = {
  calendarEvery: null, calendarUnit: null, usageEvery: 500, scheduleBasis: "COMPLETION", startDate: now,
  fixedCycle: 0, startMeter: 12_300, lastDoneAt: null, lastDoneMeter: null, dueSoonDays: 7,
};

it("a PM the wrong reading brought due isn't due at the right one", () => {
  expect(dueOnlyAt(every500, 124_800, 12_480, now)).toBe(true);
});
it("keeps a PM that's due at the right reading too", () => {
  expect(dueOnlyAt(every500, 124_800, 12_900, now)).toBe(false);
});
it("keeps a PM that's due by date whatever the meter says", () => {
  expect(dueOnlyAt({ ...every500, calendarEvery: 1, calendarUnit: "MONTH", startDate: new Date("2026-12-01T12:00:00Z") }, 124_800, 12_480, now)).toBe(false);
});

const task = { ...every500, id: "t", assetId: "a", title: "Change oil", instructions: null, checklist: [], priority: "NONE", defaultAssigneeId: null, active: true } as unknown as PmTask;
const wo = { title: "Change oil", description: null, priority: "NONE" as const, assignedToId: null, dueDate: null };

it("tells a work order someone edited from one the schedule made", () => {
  expect(editedByHand(wo, task)).toBe(false);
  expect(editedByHand({ ...wo, assignedToId: "sam" }, task)).toBe(true);
  expect(editedByHand({ ...wo, dueDate: now }, task)).toBe(true);
});
