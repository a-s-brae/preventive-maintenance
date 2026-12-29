// Equipment that's sold, scrapped or otherwise gone (status RETIRED, "Removed"
// on screen). Nothing is deleted: it leaves the lists, its PM schedules stop
// making work orders, and its history stays. Unfinished work orders are kept
// as they were but no longer count as open, so putting it back restores them.
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { endDowntime } from "@/lib/downtime";
import { minutesBetween } from "@/lib/labor";
import { descendantIds } from "@/lib/tree";

type Tx = Prisma.TransactionClient;

/** `at` is when it went; `now` is passed for work and downtime still running. */
export async function removeAssets(tx: Tx, ids: string[], opts: { at: Date; reason: string | null; userId: string }, now: Date = new Date()): Promise<void> {
  // Remembered, so putting it back doesn't start PMs that were paused.
  await tx.asset.updateMany({ where: { id: { in: ids }, status: "INACTIVE" }, data: { removedFrom: "INACTIVE" } });
  await tx.asset.updateMany({ where: { id: { in: ids } }, data: { status: "RETIRED", removedAt: opts.at, removedReason: opts.reason, removalId: randomUUID() } });
  // `at` is noon UTC on the day; within 20 hours of it, it's still that day in the US.
  const today = now.getTime() - opts.at.getTime() < 20 * 3_600_000;
  for (const id of ids) await endDowntime(tx, id, opts.userId, today ? now : opts.at);
  const running = await tx.laborEntry.findMany({ where: { endedAt: null, workOrder: { assetId: { in: ids } } } });
  for (const e of running) {
    await tx.laborEntry.update({ where: { id: e.id }, data: { endedAt: now, minutes: minutesBetween(e.startedAt, now), runningKey: null } });
  }
}

/** Put removed equipment back in service, with whatever under it was removed along with it. */
export async function restoreAssets(tx: Tx, assetId: string): Promise<void> {
  const all = await tx.asset.findMany({ select: { id: true, parentId: true, name: true, status: true, removalId: true } });
  const it = all.find((a) => a.id === assetId);
  if (it?.status !== "RETIRED") return;
  const below = descendantIds(all, assetId);
  // Equipment retired before removals had an id can't be matched up: only itself comes back.
  const together = all.filter((a) => a.id === assetId || (it.removalId && a.removalId === it.removalId && below.has(a.id) && a.status === "RETIRED"));
  const where = { id: { in: together.map((a) => a.id) } };
  const data = { removedAt: null, removedReason: null, removedFrom: null, removalId: null };
  await tx.asset.updateMany({ where: { ...where, removedFrom: "INACTIVE" }, data: { ...data, status: "INACTIVE" } });
  await tx.asset.updateMany({ where: { ...where, status: "RETIRED" }, data: { ...data, status: "ACTIVE" } });
}

export const deleteWarning = (name: string) =>
  `Delete ${name} for good, with ALL of its PM schedules, work orders, files and history? This can't be undone. Equipment under it is kept.`;
