import { expect, it } from "vitest";
import { completeSchema } from "./forms";

it("won't take a completion date in the future", () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const ok = (d: string) => completeSchema.safeParse({ performedAt: d }).success;
  expect(ok(day(0))).toBe(true);
  expect(ok(day(-30))).toBe(true);
  expect(ok(day(3))).toBe(false);
  expect(ok("2999-01-01")).toBe(false);
});
