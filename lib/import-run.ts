// Applies a planned CSV import (lib/csv-import.ts) in one transaction: all of
// the planned rows go in, or — if anything fails — none do.
import { db } from "@/lib/db";
import { missingLocations, type AssetImport, type ContactImport, type PartImport, type Plan, type TaskImport } from "@/lib/csv-import";
import { adjustStock } from "@/lib/parts";
import { nextFixedCycle } from "@/lib/schedule";
import { flattenTree } from "@/lib/tree";
import { removeAssets } from "@/lib/removal";
import { takeTag } from "@/lib/tags";
import { refreshOpenPmWorkOrder, setMeterBaseline } from "@/lib/work-orders";

/** Bulk imports run longer than an everyday save. */
const IMPORT_TX = { maxWait: 10_000, timeout: 120_000 };

const pathKey = (path: string[]) => path.map((p) => p.toLowerCase()).join("\u0000");

export async function runAssetImport(plan: Plan<AssetImport>, userId: string) {
  return db.$transaction(async (tx) => {
    // 1. Locations named in the file that don't exist yet.
    const existingLocations = await tx.location.findMany({ select: { id: true, name: true, parentId: true } });
    const locationIds = new Map(flattenTree(existingLocations).map((l) => [pathKey([...l.path, l.name]), l.id]));
    const toCreate = missingLocations(plan, existingLocations);
    for (const path of toCreate) {
      const parentId = path.length > 1 ? locationIds.get(pathKey(path.slice(0, -1)))! : null;
      const loc = await tx.location.create({ data: { name: path.at(-1)!, parentId } });
      locationIds.set(pathKey(path), loc.id);
    }

    // 2. Assets, without parents (a parent may be created further down the file).
    const ids = new Map<string, string>();
    let created = 0;
    let updated = 0;
    const now = new Date();
    for (const row of plan.rows) {
      if (!row.data || row.action === "skip") continue;
      const { name, tag, category, locationPath, manufacturer, model, serialNumber, status, meter, meterUnit, notes } = row.data;
      const fields = {
        name,
        ...(category !== undefined && { category }),
        ...(locationPath !== undefined && { locationId: locationPath.length ? locationIds.get(pathKey(locationPath))! : null }),
        ...(manufacturer !== undefined && { manufacturer }),
        ...(model !== undefined && { model }),
        ...(serialNumber !== undefined && { serialNumber }),
        ...(status !== undefined && (status !== "RETIRED" || !row.id) && { status }),
        ...(meterUnit !== undefined && { meterUnit }),
        ...(notes !== undefined && { notes }),
        ...(meter !== undefined && { currentMeter: meter, meterUpdatedAt: now }),
      };
      // Equipment the file removes is removed properly, below. (It can't put any back: see planAssetImport.)
      const was = row.id && status === "RETIRED" ? (await tx.asset.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } })).status : null;
      const asset = row.id ? await tx.asset.update({ where: { id: row.id }, data: fields }) : await tx.asset.create({ data: { ...fields, assetTag: await takeTag(tx), oldTag: tag } });
      if (row.id) updated++;
      else created++;
      ids.set(row.id ?? `new:${row.line}`, asset.id);
      if (was && was !== "RETIRED") await removeAssets(tx, [asset.id], { at: now, reason: null, userId }, now);
      if (meter !== undefined) {
        await tx.meterReading.create({ data: { assetId: asset.id, value: meter, recordedById: userId, recordedAt: now } });
        await setMeterBaseline(tx, asset.id, meter);
      }
    }

    // 3. Parents.
    for (const row of plan.rows) {
      if (row.action === "skip" || row.data?.parentKey === undefined) continue;
      const id = ids.get(row.id ?? `new:${row.line}`)!;
      const parentId = row.data.parentKey === null ? null : (ids.get(row.data.parentKey) ?? row.data.parentKey);
      await tx.asset.update({ where: { id }, data: { parentId } });
    }
    return { created, updated, locationsCreated: toCreate.length };
  }, IMPORT_TX);
}

export async function runPartImport(plan: Plan<PartImport>, userId: string) {
  return db.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    for (const row of plan.rows) {
      if (!row.data || row.action === "skip") continue;
      const { quantity, ...fields } = row.data;
      const part = row.id ? await tx.part.update({ where: { id: row.id }, data: fields }) : await tx.part.create({ data: fields });
      if (row.id) updated++;
      else created++;
      if (quantity != null && quantity !== part.quantity) {
        await adjustStock(tx, {
          partId: part.id,
          reason: "ADJUST",
          setTo: quantity,
          userId,
          note: row.id ? "Count from CSV import" : "Starting stock (CSV import)",
          alert: false,
        });
      }
    }
    return { created, updated, locationsCreated: 0 };
  }, IMPORT_TX);
}

export async function runContactImport(plan: Plan<ContactImport>) {
  return db.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    for (const row of plan.rows) {
      if (!row.data || row.action === "skip") continue;
      if (row.id) await tx.contact.update({ where: { id: row.id }, data: row.data });
      else await tx.contact.create({ data: row.data });
      if (row.id) updated++;
      else created++;
    }
    return { created, updated, locationsCreated: 0 };
  }, IMPORT_TX);
}

export async function runTaskImport(plan: Plan<TaskImport>) {
  return db.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    for (const row of plan.rows) {
      if (!row.data || row.action === "skip") continue;
      if (row.id) {
        const { assetId: _asset, ...data } = row.data;
        const task = await tx.pmTask.findUniqueOrThrow({ where: { id: row.id } });
        // As when a schedule is edited by hand: re-align a fixed calendar only if it changed.
        const moved = +task.startDate !== +data.startDate || task.calendarEvery !== data.calendarEvery || task.calendarUnit !== data.calendarUnit;
        const fixedCycle = !moved ? task.fixedCycle : task.lastDoneAt ? nextFixedCycle(data, -1, task.lastDoneAt) : 0;
        await tx.pmTask.update({ where: { id: row.id }, data: { ...data, fixedCycle } });
        await refreshOpenPmWorkOrder(tx, row.id);
        updated++;
      } else {
        const asset = await tx.asset.findUniqueOrThrow({ where: { id: row.data.assetId }, select: { currentMeter: true } });
        await tx.pmTask.create({ data: { ...row.data, startMeter: asset.currentMeter } });
        created++;
      }
    }
    return { created, updated, locationsCreated: 0 };
  }, IMPORT_TX);
}
