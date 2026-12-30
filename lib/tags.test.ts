import { expect, test } from "vitest";
import { formatTag, planCheck, planTags, tagKey, tagNumber } from "./tags";

test("one way to write a tag", () => {
  expect([1, 14, 9999, 10000].map(formatTag)).toEqual(["AS-0001", "AS-0014", "AS-9999", "AS-10000"]);
  for (const s of ["AS-0014", "as-14", "AS 014", "as14", " AS-00014 "]) expect(tagNumber(s)).toBe(14);
  for (const s of ["", "AS-", "AS-0000", "AC-014", "14", "AS-14B", "MD-HO-HMA-001-1-0001", "Gas-14"]) expect(tagNumber(s)).toBeNull();
  expect(tagKey("as-1")).toBe(tagKey("AS-0001"));
  expect(tagKey("PR  7 E\u0301")).toBe(tagKey("pr 7 \u00c9")); // spacing, and accents as a Mac writes them
  expect(tagKey("FL-1")).not.toBe(tagKey("FL-01"));
});

test("new tags for machines with none or an old one, after the last number given", () => {
  const plan = planTags(
    [
      { id: "a", name: "Press 10", assetTag: null },
      { id: "b", name: "Press 2", assetTag: "MD-HO-HMA-001-1-0001" },
      { id: "c", name: "Dryer", assetTag: "AS-0003" },
      { id: "d", name: "Fan", assetTag: "as-4" },
    ],
    7,
  );
  expect(plan.map((p) => [p.id, p.newTag])).toEqual([["d", "AS-0008"], ["b", "AS-0009"], ["a", "AS-0010"]]);
  expect(planCheck(plan)).not.toBe(planCheck(planTags(plan, 8)));
});
