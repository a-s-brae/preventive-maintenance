import { expect, it, vi } from "vitest";
import { removeAssets, restoreAssets } from "./removal";

const now = new Date("2026-12-29T15:00:00Z");
const started = new Date("2026-12-20T08:00:00Z");

/** Just enough of a transaction: one open downtime and one running timer. */
const fakeTx = () => ({
  asset: { updateMany: vi.fn() },
  downtime: { findUnique: vi.fn(async () => ({ id: "d", startedAt: started })), update: vi.fn() },
  laborEntry: { findMany: vi.fn(async () => [{ id: "l", startedAt: new Date("2026-12-29T14:30:00Z") }]), update: vi.fn() },
});

it("removes equipment and stops what was running on it", async () => {
  const tx = fakeTx();
  await removeAssets(tx as never, ["a"], { at: new Date("2026-12-29T12:00:00Z"), reason: "Sold", userId: "u" }, now);
  expect(tx.asset.updateMany.mock.calls[1][0].data).toMatchObject({ status: "RETIRED", removedReason: "Sold" });
  expect(tx.downtime.update.mock.calls[0][0].data).toMatchObject({ endedAt: now, openForAssetId: null });
  expect(tx.laborEntry.update.mock.calls[0][0].data).toMatchObject({ minutes: 30, runningKey: null });
});

it("ends downtime on the day it went, never before it started", async () => {
  for (const [at, end] of [
    ["2026-12-22T12:00:00Z", "2026-12-22T12:00:00Z"],
    ["2026-12-28T12:00:00Z", "2026-12-28T12:00:00Z"],
    ["2026-12-10T12:00:00Z", started.toISOString()],
  ]) {
    const tx = fakeTx();
    await removeAssets(tx as never, ["a"], { at: new Date(at), reason: null, userId: "u" }, now);
    expect(tx.downtime.update.mock.calls[0][0].data.endedAt).toEqual(new Date(end));
  }
});

it("puts back what was removed together, and nothing else", async () => {
  const a = (id: string, parentId: string | null, status: string, removalId: string | null) => ({ id, parentId, name: id, status, removalId });
  const back = async (id: string) => {
    const updateMany = vi.fn();
    const rows = [
      a("press", null, "RETIRED", "r1"),
      a("kept", "press", "ACTIVE", null),
      a("pump", "kept", "RETIRED", "r1"), // under something that was kept
      a("old", "press", "RETIRED", "r0"),
      a("undated", null, "RETIRED", null),
      a("undated part", "undated", "RETIRED", null),
    ];
    await restoreAssets({ asset: { findMany: async () => rows, updateMany } } as never, id);
    return updateMany.mock.calls.at(-1)?.[0].where.id.in;
  };
  expect(await back("press")).toEqual(["press", "pump"]);
  expect(await back("undated")).toEqual(["undated"]);
  expect(await back("kept")).toBe(undefined);
});
