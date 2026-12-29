// Meter readings: recording one, and putting right one that was typed too high.
import type { PmTask, Prisma, WorkOrder } from "@prisma/client";
import { formatNumber } from "@/lib/forms";
import { computeDue, type ScheduleInput } from "@/lib/schedule";
import { pmWorkOrderData, setMeterBaseline } from "@/lib/work-orders";

type Tx = Prisma.TransactionClient;

export class MeterError extends Error {}

/** Lock the asset, so two readings (or a reading and a correction) at once can't cross. */
async function lockAsset(tx: Tx, assetId: string) {
  await tx.$queryRaw`SELECT id FROM "Asset" WHERE id = ${assetId} FOR UPDATE`;
  return tx.asset.findUniqueOrThrow({ where: { id: assetId } });
}

/** Record a reading and bump the asset's current meter. Readings must not go
 *  backwards — a replaced hour meter should be handled by editing the tasks'
 *  baselines, not by entering a lower number. */
export async function applyMeterReading(tx: Tx, assetId: string, value: number, userId: string, at: Date) {
  const asset = await lockAsset(tx, assetId);
  if (asset.currentMeter != null && value < asset.currentMeter) {
    throw new MeterError(
      `${formatNumber(value)} is lower than the last reading (${formatNumber(asset.currentMeter)}${asset.meterUnit ? ` ${asset.meterUnit}` : ""}). Check the number. If the last reading was wrong, an admin can correct it on the machine's Meter tab.`,
    );
  }
  await tx.meterReading.create({ data: { assetId, value, recordedById: userId, recordedAt: at } });
  await tx.asset.update({ where: { id: assetId }, data: { currentMeter: value, meterUpdatedAt: at } });
  await setMeterBaseline(tx, assetId, value);
}

/** Whether a schedule was due only because of a reading that was too high. */
export function dueOnlyAt(task: ScheduleInput, wrong: number, right: number, now: Date = new Date()): boolean {
  const due = (meter: number) => ["OVERDUE", "DUE_SOON"].includes(computeDue(task, meter, now).status);
  return due(wrong) && !due(right);
}

/** Whether a PM work order says anything its schedule doesn't: someone has edited it. */
export function editedByHand(wo: Pick<WorkOrder, "title" | "description" | "priority" | "assignedToId" | "dueDate">, task: PmTask): boolean {
  const made = pmWorkOrderData(task, null);
  return (
    wo.title !== made.title ||
    wo.description !== made.description ||
    wo.priority !== made.priority ||
    wo.assignedToId !== made.assignedToId ||
    (wo.dueDate?.getTime() ?? null) !== ((made.dueDate as Date | null)?.getTime() ?? null)
  );
}

/** Replace the last reading, which was too high, with the right number, and put
 *  right what followed from it: the PMs counted from it, the work orders it was
 *  recorded on, and the PM work orders it opened that nobody has touched.
 *  Everything matches on the wrong number itself, as readings only ever go up.
 *  `wrong` is the reading the admin was looking at. */
export async function correctLastReading(tx: Tx, assetId: string, wrong: number, right: number, userId: string) {
  // Work orders before the asset, the order completing one takes them in. It also
  // keeps anyone from starting one while this decides whether it's untouched.
  await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE "assetId" = ${assetId} AND status <> 'COMPLETE' ORDER BY id FOR UPDATE`;
  const asset = await lockAsset(tx, assetId);
  if (asset.currentMeter !== wrong) throw new MeterError("Someone recorded another reading meanwhile. Reload the page and check it.");
  if (right >= wrong) throw new MeterError("That isn't lower than the last reading. To record a higher number, use New reading.");
  const before = await tx.meterReading.findFirst({ where: { assetId, value: { lt: wrong } }, orderBy: { value: "desc" } });
  if (before && right < before.value) {
    throw new MeterError(`${formatNumber(right)} is lower than the reading before it (${formatNumber(before.value)}). Check the number.`);
  }

  // Schedules it brought due, judged before anything is changed.
  const tasks = await tx.pmTask.findMany({ where: { assetId } });
  const notDue = new Map(tasks.filter((t) => t.active && dueOnlyAt(t, wrong, right)).map((t) => [t.id, t]));

  const { count } = await tx.meterReading.updateMany({ where: { assetId, value: wrong }, data: { value: right } });
  // Equipment set up with a meter number but no reading yet: keep a record of this one.
  if (count === 0) await tx.meterReading.create({ data: { assetId, value: right, recordedById: userId } });
  await tx.asset.update({ where: { id: assetId }, data: { currentMeter: right, ...(count === 0 && { meterUpdatedAt: new Date() }) } });
  await tx.workOrder.updateMany({ where: { assetId, meterReading: wrong }, data: { meterReading: right } });

  // PMs counted from the wrong number, and when their open work order is due.
  for (const t of tasks) {
    const start = t.startMeter === wrong;
    const last = t.lastDoneMeter === wrong;
    if (!start && !last) continue;
    const fixed = await tx.pmTask.update({
      where: { id: t.id },
      data: { ...(start && { startMeter: right }), ...(last && { lastDoneMeter: right }) },
    });
    await tx.workOrder.updateMany({ where: { openForTaskId: t.id }, data: { dueMeter: computeDue(fixed, right).nextDueMeter } });
  }

  if (notDue.size === 0) return;
  const unstarted = await tx.workOrder.findMany({
    where: {
      openForTaskId: { in: [...notDue.keys()] },
      status: "OPEN",
      startedAt: null,
      createdById: null, // opened by the schedule, not with Start early
      labor: { none: {} },
      partUsages: { none: {} },
      attachments: { none: {} },
      downtimes: { none: {} },
      followUps: { none: {} },
    },
  });
  const ids = unstarted.filter((w) => !editedByHand(w, notDue.get(w.openForTaskId!)!)).map((w) => w.id);
  await tx.workOrder.deleteMany({ where: { id: { in: ids } } });
  await tx.notification.deleteMany({ where: { href: { in: ids.map((id) => `/work-orders/${id}`) } } });
}
