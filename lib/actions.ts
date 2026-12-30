"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma, Role } from "@prisma/client";
import { ORG_NAME } from "@/app/print/print-parts";
import { endOtherSessions, requirePermission, requireUser, startSession } from "@/auth";
import { db } from "@/lib/db";
import { isAllowedEmail } from "@/lib/email-domains";
import { hashPassword, verifyPassword } from "@/lib/passwords";
import { emailKey } from "@/lib/sign-in-limits";
import { appUrl } from "@/lib/app-url";
import { checklistFromForm, draftAnswers, findProblems, NOTE_MAX, parseAnswer, parseChecklist, resultsFromForm, type ChecklistResult } from "@/lib/checklist";
import { endDowntime, startDowntime } from "@/lib/downtime";
import { sendDigests } from "@/lib/digest";
import { minutesBetween, runningKey } from "@/lib/labor";
import { adjustStock, StockError } from "@/lib/parts";
import { applyMeterReading, correctLastReading, MeterError } from "@/lib/meter";
import { can } from "@/lib/permissions";
import { isImage, SMALL_PART } from "@/lib/files";
import { planCheck, tagPlan, takeTag } from "@/lib/tags";
import { thumbnail } from "@/lib/thumbnail";
import {
  approveSchema,
  assetSchema,
  completeSchema,
  contactSchema,
  countSchema,
  laborSchema,
  partSchema,
  restockSchema,
  usePartSchema,
  downSchema,
  firstError,
  locationSchema,
  optMeter,
  passwordProblem,
  rejectSchema,
  removeSchema,
  requestSchema,
  taskSchema,
  templateSchema,
  workOrderSchema,
  type FormState,
} from "@/lib/forms";
import { IMPORT_TOO_BIG, MAX_IMPORT_BYTES, missingLocations, parseCsv, planAssetImport, planContactImport, planPartImport, planTaskImport, summarizePlan } from "@/lib/csv-import";
import { runAssetImport, runContactImport, runPartImport, runTaskImport } from "@/lib/import-run";
import { findInvite, inviteKey, redeemInvite, sendInvite } from "@/lib/invites";
import { adminIds, notify } from "@/lib/notify";
import { ASSIGNABLE } from "@/lib/queries";
import { loadSampleData } from "@/lib/sample-data";
import { removeAssets, restoreAssets } from "@/lib/removal";
import { nextFixedCycle } from "@/lib/schedule";
import { descendantIds, wouldCycle } from "@/lib/tree";
import { followUpFor, openPmWorkOrder, refreshOpenPmWorkOrder, syncPmWorkOrders, woNumber } from "@/lib/work-orders";
import { requestNumber } from "@/lib/downtime";

const fields = (fd: FormData) => Object.fromEntries(fd.entries());

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
}

class FormError extends Error {
  constructor(
    message: string,
    /** The input it's about, if it's about one. */
    readonly field?: string,
  ) {
    super(message);
  }
}

/** Work can only be given to active admins and technicians. */
async function checkAssignee(tx: Tx | typeof db, userId: string | null | undefined, field: string) {
  if (userId && !(await tx.user.count({ where: { id: userId, ...ASSIGNABLE } }))) {
    throw new FormError("That person can't be given work: pick an active admin or technician", field);
  }
}

/** No new work on equipment that was removed (say, from a page left open). */
async function checkNotRemoved(tx: Tx | typeof db, assetId: string | null | undefined, field?: string) {
  if (assetId && (await tx.asset.count({ where: { id: assetId, status: "RETIRED" } }))) {
    throw new FormError("That equipment was removed. An admin can put it back in service", field);
  }
}

/** Time and parts on a finished work order are its record: only admins may
 *  correct them. Locks the work order so it can't be completed meanwhile. */
async function lockForEditing(tx: Tx, workOrderId: string, user: { role: Role }) {
  await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${workOrderId} FOR UPDATE`;
  const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
  if (wo.status === "COMPLETE" && !can(user.role, "manage")) throw new FormError("This work order is complete; ask an admin to correct it");
  return wo;
}

// ─── Assets ─────────────────────────────────────────────────────────────────

export async function saveAsset(assetId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("manage");
  const parsed = assetSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const data = {
    ...parsed.data,
    locationId: parsed.data.locationId ?? null,
    parentId: parsed.data.parentId ?? null,
  };
  if (assetId && data.parentId) {
    const all = await db.asset.findMany({ select: { id: true, parentId: true, name: true } });
    if (wouldCycle(all, assetId, data.parentId)) return { error: "Equipment can't sit under itself or anything already under it", field: "parentId" };
  }

  let id: string;
  if (assetId) {
    // Removed equipment stays removed when its details are edited.
    const { status } = await db.asset.findUniqueOrThrow({ where: { id: assetId }, select: { status: true } });
    id = (await db.asset.update({ where: { id: assetId }, data: { ...data, ...(status === "RETIRED" && { status }) } })).id;
  } else {
    id = (await db.$transaction(async (tx) => tx.asset.create({ data: { ...data, assetTag: await takeTag(tx) } }))).id;
  }
  revalidatePath("/", "layout");
  redirect(`/assets/${id}`);
}

/** Gives a tag to each machine on the list that was on screen. Its old tag is kept, and still finds it. */
export async function giveTags(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("manage");
  const done = await db.$transaction(
    async (tx) => {
      // Holds the counter first, so that nobody takes a number in between.
      await tx.tagCounter.update({ where: { id: 1 }, data: { last: { increment: 0 } } });
      const plan = await tagPlan(tx);
      if (!plan.length || planCheck(plan) !== fd.get("check")) return false;
      for (const a of plan) {
        await tx.asset.update({ where: { id: a.id }, data: { assetTag: a.newTag, ...(a.assetTag && { oldTag: a.assetTag }) } });
      }
      await tx.tagCounter.update({ where: { id: 1 }, data: { last: { increment: plan.length } } });
      return true;
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  revalidatePath("/", "layout");
  if (!done) return { error: "The equipment changed since this list was made. Check the new list, then try again." };
  redirect("/assets/tags");
}

export async function loadSampleAssets() {
  await requirePermission("manage");
  await db.$transaction((tx) => loadSampleData(tx));
  await syncPmWorkOrders(db);
  revalidatePath("/", "layout");
}

/** Equipment that was sold, scrapped…: out of service, history kept. */
export async function removeEquipment(assetId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("manage");
  const parsed = removeSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  await db.$transaction(async (tx) => {
    const all = await tx.asset.findMany({ select: { id: true, parentId: true, name: true, status: true } });
    const below = descendantIds(all, assetId);
    const inService = new Set(all.filter((a) => a.status !== "RETIRED" && below.has(a.id)).map((a) => a.id));
    if (!inService.has(assetId)) return; // someone else just removed it
    const ids = [...new Set([assetId, ...fd.getAll("with").map(String)])].filter((id) => inService.has(id));
    await removeAssets(tx, ids, { ...parsed.data, userId: user.id });
  });
  revalidatePath("/", "layout");
  redirect(`/assets/${assetId}`);
}

/** Put removed equipment back in service. */
export async function restoreEquipment(assetId: string) {
  await requirePermission("manage");
  await db.$transaction((tx) => restoreAssets(tx, assetId));
  revalidatePath("/", "layout");
}

/** Wipes it and its history: only for equipment added by mistake. */
export async function deleteAsset(assetId: string) {
  await requirePermission("manage");
  await db.asset.delete({ where: { id: assetId } });
  revalidatePath("/", "layout");
  redirect("/assets");
}

// ─── Meter readings ─────────────────────────────────────────────────────────

type Tx = Prisma.TransactionClient;

export async function recordMeter(assetId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const value = optMeter.safeParse(fd.get("value"));
  if (!value.success) return firstError(value.error, "value");
  if (value.data == null) return { error: "Enter a meter reading", field: "value" };
  try {
    await db.$transaction((tx) => applyMeterReading(tx, assetId, value.data!, user.id, new Date()));
  } catch (e) {
    if (e instanceof MeterError) return { error: e.message, field: "value" };
    throw e;
  }
  revalidatePath("/", "layout");
  return {};
}

/** Put right a last reading that was typed too high. `wrong` is the reading on the admin's screen. */
export async function correctMeter(assetId: string, wrong: number, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("manage");
  const value = optMeter.safeParse(fd.get("value"));
  if (!value.success) return firstError(value.error, "value");
  if (value.data == null) return { error: "Enter the right reading", field: "value" };
  try {
    await db.$transaction((tx) => correctLastReading(tx, assetId, wrong, value.data!, user.id));
  } catch (e) {
    if (e instanceof MeterError) return { error: e.message, field: "value" };
    throw e;
  }
  revalidatePath("/", "layout");
  return {};
}

// ─── PM schedules ───────────────────────────────────────────────────────────

export async function saveTask(
  ids: { assetId: string; taskId: string | null },
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  await requirePermission("manage");
  const parsed = taskSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  // A PM that uses a template takes the template's checklist as it is now.
  const templateId = String(fd.get("checklistTemplateId") ?? "");
  const template = templateId ? await db.checklistTemplate.findUnique({ where: { id: templateId } }) : null;
  if (templateId && !template) return { error: "That checklist template no longer exists — pick another" };
  const checklist = template ? parseChecklist(template.items) : checklistFromForm(fd.get("checklist"));
  if (!checklist) return { error: "The checklist couldn't be read — please try again" };
  const t = parsed.data;
  const data = {
    title: t.title,
    instructions: t.instructions ?? null,
    checklist,
    checklistTemplateId: template?.id ?? null,
    calendarEvery: t.calendarEvery ?? null,
    calendarUnit: t.calendarUnit ?? null,
    usageEvery: t.usageEvery ?? null,
    scheduleBasis: t.scheduleBasis,
    startDate: t.startDate,
    startMeter: t.startMeter ?? null,
    dueSoonDays: t.dueSoonDays,
    estimatedMinutes: t.estimatedMinutes ?? null,
    priority: t.priority,
    defaultAssigneeId: t.defaultAssigneeId ?? null,
    active: t.active,
  };

  try {
    await checkAssignee(db, data.defaultAssigneeId, "defaultAssigneeId");
    if (!ids.taskId) await checkNotRemoved(db, ids.assetId);
  } catch (e) {
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }
  await db.$transaction(async (tx) => {
    const existing = ids.taskId ? await tx.pmTask.findUniqueOrThrow({ where: { id: ids.taskId } }) : null;
    // Fixed schedules: point at the first occurrence after the last time it
    // was done, so changing the start date or interval re-aligns the calendar.
    const fixedCycle = existing?.lastDoneAt ? nextFixedCycle(data, -1, existing.lastDoneAt) : 0;
    const task = existing
      ? await tx.pmTask.update({ where: { id: existing.id }, data: { ...data, fixedCycle } })
      : await tx.pmTask.create({ data: { ...data, fixedCycle, assetId: ids.assetId } });
    await refreshOpenPmWorkOrder(tx, task.id);
  });
  await syncPmWorkOrders(db);
  revalidatePath("/", "layout");
  redirect(`/assets/${ids.assetId}?tab=pm`);
}

export async function deleteTask(taskId: string) {
  await requirePermission("manage");
  const task = await db.$transaction(async (tx) => {
    // Drop its not-yet-started work order; keep any that are underway.
    await tx.workOrder.deleteMany({ where: { openForTaskId: taskId, status: "OPEN" } });
    await tx.workOrder.updateMany({ where: { openForTaskId: taskId }, data: { openForTaskId: null } });
    return tx.pmTask.delete({ where: { id: taskId } });
  });
  revalidatePath("/", "layout");
  redirect(`/assets/${task.assetId}?tab=pm`);
}

/** Create a PM schedule's work order now, before it comes due. */
export async function startPmNow(taskId: string) {
  const user = await requirePermission("work");
  const { asset } = await db.pmTask.findUniqueOrThrow({ where: { id: taskId }, select: { asset: { select: { id: true, status: true } } } });
  if (asset.status === "RETIRED") {
    revalidatePath("/", "layout");
    redirect(`/assets/${asset.id}`); // which says it was removed
  }
  const wo = await openPmWorkOrder(db, taskId, user.id);
  revalidatePath("/", "layout");
  redirect(`/work-orders/${wo.id}`);
}

// ─── Work orders ────────────────────────────────────────────────────────────

export async function saveWorkOrder(workOrderId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = workOrderSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const w = parsed.data;
  const data = {
    title: w.title,
    description: w.description ?? null,
    priority: w.priority,
    dueDate: w.dueDate ?? null,
    assignedToId: w.assignedToId ?? null,
  };

  try {
    await checkAssignee(db, data.assignedToId, "assignedToId");
    // An edit may keep its own equipment if that was removed, but not move to some that was.
    const existing = workOrderId ? await db.workOrder.findUniqueOrThrow({ where: { id: workOrderId }, select: { type: true, assetId: true } }) : null;
    if (existing?.type !== "PM" && existing?.assetId !== w.assetId) await checkNotRemoved(db, w.assetId, "assetId");
  } catch (e) {
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }

  let id: string;
  if (workOrderId) {
    id = await db.$transaction(async (tx) => {
      const existing = await tx.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
      // A PM work order's type and asset come from its schedule.
      const manual = existing.type === "PM" ? {} : { type: w.type, assetId: w.assetId };
      const wo = await tx.workOrder.update({ where: { id: workOrderId }, data: { ...data, ...manual } });
      if (wo.assignedToId !== existing.assignedToId) await notifyAssigned(tx, wo, user.id);
      return wo.id;
    });
  } else {
    id = await db.$transaction(async (tx) => {
      const wo = await tx.workOrder.create({ data: { ...data, type: w.type, assetId: w.assetId, createdById: user.id } });
      if (w.assetDown) await startDowntime(tx, { assetId: w.assetId, userId: user.id, reason: w.title, workOrderId: wo.id });
      await notifyAssigned(tx, wo, user.id);
      return wo.id;
    });
  }
  revalidatePath("/", "layout");
  redirect(`/work-orders/${id}`);
}

/** Tell the assignee (if it isn't the person doing the assigning). */
function notifyAssigned(tx: Tx, wo: { id: string; number: number; title: string; assignedToId: string | null }, actorId: string) {
  return notify(tx, [wo.assignedToId], { title: `${woNumber(wo.number)} assigned to you: ${wo.title}`, href: `/work-orders/${wo.id}` }, actorId);
}

/** Work starting: whoever starts a job nobody has takes it, so it's in their
 *  list and others see who's on it. (Anyone who can do work can be assigned it.) */
const startWork = (wo: { startedAt: Date | null; assignedToId: string | null }, userId: string) => ({
  status: "IN_PROGRESS" as const,
  startedAt: wo.startedAt ?? new Date(),
  assignedToId: wo.assignedToId ?? userId,
});

export async function setWorkOrderStatus(workOrderId: string, status: "OPEN" | "IN_PROGRESS" | "ON_HOLD") {
  const user = await requirePermission("work");
  // The type above isn't checked at runtime and actions can be called with any
  // arguments; completing goes through completeWorkOrder, which frees the PM slot.
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(status)) return;
  await db.$transaction(async (tx) => {
    // Lock the row so a completion happening at the same moment can't be undone.
    await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${workOrderId} FOR UPDATE`;
    const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: workOrderId }, include: { asset: { select: { status: true } } } });
    if (wo.status === "COMPLETE" || wo.asset.status === "RETIRED") return;
    await tx.workOrder.update({
      where: { id: workOrderId },
      data: status === "IN_PROGRESS" ? startWork(wo, user.id) : { status },
    });
  });
  revalidatePath("/", "layout");
}

/** Save one checklist answer (and its note) on an open work order as it's
 *  entered, so a half-done PM keeps its answers. The first answer starts the
 *  work order. */
export async function saveChecklistAnswer(
  workOrderId: string,
  index: number,
  raw: string,
  note: string,
): Promise<{ error?: string }> {
  const user = await requirePermission("work");
  try {
    await db.$transaction(async (tx) => {
      // Lock the row: two people answering different items at once must not
      // overwrite each other's answers.
      await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${workOrderId} FOR UPDATE`;
      const wo = await tx.workOrder.findUnique({ where: { id: workOrderId } });
      if (!wo) throw new FormError("This work order no longer exists");
      if (wo.status === "COMPLETE") throw new FormError("This work order is already complete");
      const items = parseChecklist(wo.checklist);
      const item = items[index];
      if (!item) throw new FormError("That checklist item no longer exists — reload the page");
      const answer = parseAnswer(item, raw);
      if ("error" in answer) throw new FormError(answer.error);

      const drafts = draftAnswers(items, wo.checklistResults);
      const results: ChecklistResult[] = items.map((it, i) => ({
        ...it,
        value: drafts[i]?.value ?? (it.type === "CHECK" ? false : null),
        ...(drafts[i]?.note && { note: drafts[i]!.note }),
      }));
      const trimmed = note.trim().slice(0, NOTE_MAX);
      results[index] = { ...item, value: answer.value, ...(trimmed && { note: trimmed }) };

      const start = wo.status === "OPEN";
      await tx.workOrder.update({
        where: { id: wo.id },
        data: { checklistResults: results, ...(start && startWork(wo, user.id)) },
      });
    });
  } catch (e) {
    if (e instanceof FormError) return { error: e.message };
    throw e;
  }
  // Fresh header (it may have just started), and no old answers when someone
  // leaves the page and comes back with the Back button.
  revalidatePath(`/work-orders/${workOrderId}`);
  return {};
}

/** Complete a work order. For PM work orders this also resets the schedule,
 *  and creates the next work order right away if it's already due. */
export async function completeWorkOrder(workOrderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = completeSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const { performedAt, meterReading, notes, assetUp } = parsed.data;

  try {
    await db.$transaction(async (tx) => {
      // Lock the row: two people pressing Complete at once must not both reset the PM.
      await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${workOrderId} FOR UPDATE`;
      const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
      if (wo.status === "COMPLETE") throw new FormError("This work order is already complete");
      // Back up now if done today; a back-dated completion ends the downtime on that day.
      if (assetUp) await endDowntime(tx, wo.assetId, user.id, isToday(performedAt) ? new Date() : performedAt);
      // Stop anyone's timer still running on it.
      const running = await tx.laborEntry.findMany({ where: { workOrderId: wo.id, endedAt: null } });
      const now = new Date();
      for (const e of running) {
        await tx.laborEntry.update({ where: { id: e.id }, data: { endedAt: now, minutes: minutesBetween(e.startedAt, now), runningKey: null } });
      }

      const { results, error } = resultsFromForm(parseChecklist(wo.checklist), fd);
      if (error) throw new FormError(error);

      if (meterReading != null) await applyMeterReading(tx, wo.assetId, meterReading, user.id, performedAt);

      await tx.workOrder.update({
        where: { id: wo.id },
        data: {
          status: "COMPLETE",
          openForTaskId: null,
          startedAt: wo.startedAt ?? performedAt,
          completedAt: performedAt,
          completedById: user.id,
          meterReading: meterReading ?? null,
          completionNotes: notes ?? null,
          checklistResults: results,
        },
      });

      // Problems found on an inspection become a repair work order, if asked for.
      const problems = findProblems(results);
      // Nothing to repair on equipment that's gone; the problems stay in its results.
      const gone = await tx.asset.count({ where: { id: wo.assetId, status: "RETIRED" } });
      if (problems.length && !gone && fd.get("followUp") === "on") {
        const fu = await tx.workOrder.create({ data: { ...followUpFor(wo, problems, performedAt), createdById: user.id } });
        await notify(
          tx,
          await adminIds(tx),
          { title: `Follow-up ${woNumber(fu.number)} raised from ${woNumber(wo.number)}: ${wo.title}`, body: problems.join("; "), href: `/work-orders/${fu.id}` },
          user.id,
        );
      }

      // Let whoever reported the problem know it's been fixed.
      const req = await tx.request.findUnique({ where: { workOrderId: wo.id } });
      if (req) {
        await notify(tx, [req.requestedById], { title: `Done: your request ${requestNumber(req.number)} — ${req.title}`, href: `/requests/${req.id}` }, user.id);
      }

      if (wo.pmTaskId) {
        const task = await tx.pmTask.findUnique({ where: { id: wo.pmTaskId } });
        const asset = await tx.asset.findUniqueOrThrow({ where: { id: wo.assetId } });
        if (task) {
          await tx.pmTask.update({
            where: { id: task.id },
            data: {
              lastDoneAt: performedAt,
              lastDoneMeter: meterReading ?? asset.currentMeter,
              ...(task.scheduleBasis === "FIXED" && { fixedCycle: nextFixedCycle(task, wo.cycle ?? task.fixedCycle, performedAt) }),
            },
          });
        }
      }
    });
  } catch (e) {
    if (e instanceof MeterError) return { error: e.message, field: "meterReading" };
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }

  await syncPmWorkOrders(db);
  revalidatePath("/", "layout");
  redirect(`/work-orders/${workOrderId}`);
}

/** Only hand-made work orders can be deleted; PM ones come back while the PM is due. */
export async function deleteWorkOrder(workOrderId: string) {
  await requirePermission("manage");
  const wo = await db.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
  if (wo.type === "PM") return;
  await db.workOrder.delete({ where: { id: workOrderId } });
  revalidatePath("/", "layout");
  redirect("/work-orders");
}

const isToday = (d: Date) => d.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);

// ─── Locations ──────────────────────────────────────────────────────────────

export async function saveLocation(locationId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("manage");
  const parsed = locationSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const data = { name: parsed.data.name, parentId: parsed.data.parentId ?? null, notes: parsed.data.notes ?? null };
  const all = await db.location.findMany({ select: { id: true, parentId: true, name: true } });
  if (locationId && wouldCycle(all, locationId, data.parentId)) return { error: "A location can't sit inside itself or one of its own sub-locations", field: "parentId" };
  const sibling = all.find((l) => l.parentId === data.parentId && l.name.toLowerCase() === data.name.toLowerCase() && l.id !== locationId);
  if (sibling) return { error: `There's already a "${sibling.name}" here`, field: "name" };

  const id = locationId
    ? (await db.location.update({ where: { id: locationId }, data })).id
    : (await db.location.create({ data })).id;
  revalidatePath("/", "layout");
  redirect(`/locations/${id}`);
}

/** Delete an empty location. Ones with sub-locations or assets must be emptied first. */
export async function deleteLocation(locationId: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  await requirePermission("manage");
  const loc = await db.location.findUniqueOrThrow({ where: { id: locationId }, include: { _count: { select: { children: true, assets: true } } } });
  if (loc._count.children || loc._count.assets) {
    const removed = await db.asset.count({ where: { locationId, status: "RETIRED" } });
    const where = removed ? ` (${removed} removed: find ${removed === 1 ? "it" : "them"} with Show removed on the Equipment page)` : "";
    return { error: `Move its ${loc._count.children} sub-location(s) and ${loc._count.assets} piece(s) of equipment somewhere else first${where}` };
  }
  await db.location.delete({ where: { id: locationId } });
  revalidatePath("/", "layout");
  redirect(loc.parentId ? `/locations/${loc.parentId}` : "/locations");
}

// ─── Contacts ───────────────────────────────────────────────────────────────

export async function saveContact(contactId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("manage");
  const parsed = contactSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const { person, address, notes, ...rest } = parsed.data;
  const data = { ...rest, person: person ?? null, address: address ?? null, notes: notes ?? null };
  if (contactId) await db.contact.update({ where: { id: contactId }, data });
  else await db.contact.create({ data });
  revalidatePath("/", "layout");
  redirect("/contacts");
}

export async function deleteContact(contactId: string) {
  await requirePermission("manage");
  await db.contact.delete({ where: { id: contactId } });
  revalidatePath("/", "layout");
  redirect("/contacts");
}

// ─── Downtime ───────────────────────────────────────────────────────────────

export async function markAssetDown(assetId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = downSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  try {
    await checkNotRemoved(db, assetId);
  } catch (e) {
    if (e instanceof FormError) return { error: e.message };
    throw e;
  }
  await startDowntime(db, { assetId, userId: user.id, reason: parsed.data.reason });
  revalidatePath("/", "layout");
  return {};
}

export async function markAssetUp(assetId: string) {
  const user = await requirePermission("work");
  await endDowntime(db, assetId, user.id);
  revalidatePath("/", "layout");
}

// ─── Requests ───────────────────────────────────────────────────────────────

export async function createRequest(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("report");
  const parsed = requestSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const r = parsed.data;
  if (r.assetDown && !r.assetId) return { error: "Pick the machine that's down, so it can be logged as down", field: "assetId" };
  try {
    await checkNotRemoved(db, r.assetId, "assetId");
  } catch (e) {
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }

  const request = await db.$transaction(async (tx) => {
    const req = await tx.request.create({
      data: {
        title: r.title,
        description: r.description ?? null,
        assetId: r.assetId ?? null,
        locationId: r.locationId ?? null,
        priority: r.priority,
        assetDown: r.assetDown,
        requestedById: user.id,
      },
    });
    // Downtime starts when it's reported, not when someone gets round to approving it.
    if (r.assetDown && r.assetId) await startDowntime(tx, { assetId: r.assetId, userId: user.id, reason: r.title, requestId: req.id });
    await notify(
      tx,
      await adminIds(tx),
      {
        title: `New request ${requestNumber(req.number)}${r.assetDown ? " (machine down)" : ""}: ${req.title}`,
        body: `From ${user.name ?? user.email}`,
        href: `/requests/${req.id}`,
      },
      user.id,
    );
    return req;
  });
  revalidatePath("/", "layout");
  redirect(`/requests/${request.id}?submitted=1`);
}

/** Approve a request: create its work order and link any downtime to it. */
export async function approveRequest(requestId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("review");
  const parsed = approveSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const a = parsed.data;

  let workOrderId: string;
  try {
    workOrderId = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
      const req = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: { requestedBy: true } });
      if (req.status !== "PENDING") throw new FormError("This request has already been reviewed");
      await checkAssignee(tx, a.assignedToId, "assignedToId");
      await checkNotRemoved(tx, a.assetId, "assetId");
      const by = req.requestedBy ? (req.requestedBy.name ?? req.requestedBy.email) : "someone";
      const wo = await tx.workOrder.create({
        data: {
          type: "REPAIR",
          title: req.title,
          description: [req.description, `Requested by ${by}.`, a.note].filter(Boolean).join("\n\n"),
          assetId: a.assetId,
          priority: a.priority,
          dueDate: a.dueDate ?? null,
          assignedToId: a.assignedToId ?? null,
          createdById: user.id,
        },
      });
      await tx.request.update({
        where: { id: req.id },
        data: { status: "APPROVED", reviewedById: user.id, reviewedAt: new Date(), reviewNote: a.note ?? null, workOrderId: wo.id, assetId: a.assetId },
      });
      // Reported down: the downtime started at submission (or starts now, back-dated
      // to the report, if no asset was picked then).
      if (req.assetDown) {
        await startDowntime(tx, { assetId: a.assetId, userId: req.requestedById, reason: req.title, workOrderId: wo.id, requestId: req.id, at: req.createdAt });
      }
      await tx.downtime.updateMany({ where: { requestId: req.id, workOrderId: null }, data: { workOrderId: wo.id } });
      await notify(
        tx,
        [req.requestedById],
        { title: `Your request ${requestNumber(req.number)} was approved: ${req.title}`, body: `Work order ${woNumber(wo.number)} was created for it.`, href: `/requests/${req.id}` },
        user.id,
      );
      await notifyAssigned(tx, wo, user.id);
      return wo.id;
    });
  } catch (e) {
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(`/work-orders/${workOrderId}`);
}

export async function rejectRequest(requestId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("review");
  const parsed = rejectSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const count = await db.$transaction(async (tx) => {
    const { count } = await tx.request.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: { status: "REJECTED", reviewedById: user.id, reviewedAt: new Date(), reviewNote: parsed.data.note },
    });
    if (count) {
      const req = await tx.request.findUniqueOrThrow({ where: { id: requestId } });
      await notify(
        tx,
        [req.requestedById],
        { title: `Your request ${requestNumber(req.number)} was not approved: ${req.title}`, body: parsed.data.note, href: `/requests/${req.id}` },
        user.id,
      );
    }
    return count;
  });
  if (count === 0) return { error: "This request has already been reviewed" };
  revalidatePath("/", "layout");
  redirect(`/requests/${requestId}`);
}

// ─── Parts & stock ──────────────────────────────────────────────────────────

export async function savePart(partId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("manage");
  const parsed = partSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const { quantity, ...p } = parsed.data;
  const data = {
    ...p,
    partNumber: p.partNumber ?? null,
    description: p.description ?? null,
    minQuantity: p.minQuantity ?? null,
    unitCost: p.unitCost ?? null,
    storageLocation: p.storageLocation ?? null,
    vendor: p.vendor ?? null,
    notes: p.notes ?? null,
  };
  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      if (partId) return (await tx.part.update({ where: { id: partId }, data })).id;
      const part = await tx.part.create({ data });
      if (quantity) await adjustStock(tx, { partId: part.id, reason: "ADJUST", setTo: quantity, userId: user.id, note: "Starting stock" });
      return part.id;
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: `Part number "${data.partNumber}" is already used by another part`, field: "partNumber" };
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(`/parts/${id}`);
}

export async function restockPart(partId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = restockSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const r = parsed.data;
  await db.$transaction((tx) =>
    adjustStock(tx, { partId, reason: "RESTOCK", change: r.quantity, unitCost: r.unitCost ?? null, note: r.note ?? null, userId: user.id }),
  );
  revalidatePath("/", "layout");
  return {};
}

/** Correct the stock after a physical count. */
export async function countPart(partId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = countSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  await db.$transaction((tx) =>
    adjustStock(tx, { partId, reason: "ADJUST", setTo: parsed.data.counted, note: parsed.data.note ?? "Counted", userId: user.id }),
  );
  revalidatePath("/", "layout");
  return {};
}

/** Record parts used on a work order; they come out of stock. */
export async function usePart(workOrderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = usePartSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const { partId, quantity } = parsed.data;
  try {
    await db.$transaction(async (tx) => {
      await lockForEditing(tx, workOrderId, user);
      const part = await adjustStock(tx, { partId, reason: "USED", change: -quantity, workOrderId, userId: user.id });
      await tx.partUsage.create({ data: { workOrderId, partId, quantity, unitCost: part.unitCost, usedById: user.id } });
    });
  } catch (e) {
    if (e instanceof StockError) return { error: e.message, field: "quantity" };
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }
  revalidatePath("/", "layout");
  return {};
}

/** Take a part line off a work order and put the parts back in stock. Like
 *  time entries: your own lines, or anyone's if you're an admin. */
export async function removePartUsage(usageId: string) {
  const user = await requirePermission("work");
  await db.$transaction(async (tx) => {
    const found = await tx.partUsage.findUniqueOrThrow({ where: { id: usageId } });
    if (found.usedById !== user.id && !can(user.role, "manage")) return;
    await lockForEditing(tx, found.workOrderId, user);
    const usage = await tx.partUsage.delete({ where: { id: usageId } });
    await adjustStock(tx, { partId: usage.partId, reason: "RETURNED", change: usage.quantity, workOrderId: usage.workOrderId, userId: user.id });
  });
  revalidatePath("/", "layout");
}

// ─── Labor ──────────────────────────────────────────────────────────────────

/** Start my timer on a work order (and start the work order). */
export async function startTimer(workOrderId: string) {
  const user = await requirePermission("work");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${workOrderId} FOR UPDATE`;
    const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: workOrderId }, include: { asset: { select: { status: true } } } });
    if (wo.status === "COMPLETE" || wo.asset.status === "RETIRED") return;
    await tx.laborEntry.createMany({
      data: [{ workOrderId, userId: user.id, startedAt: new Date(), runningKey: runningKey(user.id, workOrderId) }],
      skipDuplicates: true,
    });
    if (wo.status !== "IN_PROGRESS" || !wo.assignedToId) {
      await tx.workOrder.update({ where: { id: wo.id }, data: startWork(wo, user.id) });
    }
  });
  revalidatePath("/", "layout");
}

export async function stopTimer(workOrderId: string) {
  const user = await requirePermission("work");
  const entry = await db.laborEntry.findUnique({ where: { runningKey: runningKey(user.id, workOrderId) } });
  if (entry) {
    const now = new Date();
    await db.laborEntry.update({ where: { id: entry.id }, data: { endedAt: now, minutes: minutesBetween(entry.startedAt, now), runningKey: null } });
  }
  revalidatePath("/", "layout");
}

/** Log time after the fact. */
export async function addLabor(workOrderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("work");
  const parsed = laborSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const { date, total, note } = parsed.data;
  try {
    await db.$transaction(async (tx) => {
      await lockForEditing(tx, workOrderId, user);
      await tx.laborEntry.create({
        data: { workOrderId, userId: user.id, startedAt: date, endedAt: new Date(date.getTime() + total * 60_000), minutes: total, note: note ?? null },
      });
    });
  } catch (e) {
    if (e instanceof FormError) return { error: e.message, field: e.field };
    throw e;
  }
  revalidatePath("/", "layout");
  return {};
}

/** People can remove their own time entries; admins can remove anyone's. */
export async function deleteLabor(entryId: string) {
  const user = await requirePermission("work");
  const entry = await db.laborEntry.findUniqueOrThrow({ where: { id: entryId } });
  if (entry.userId !== user.id && !can(user.role, "manage")) return;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${entry.workOrderId} FOR UPDATE`;
    const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: entry.workOrderId } });
    if (wo.status === "COMPLETE" && !can(user.role, "manage")) return;
    await tx.laborEntry.delete({ where: { id: entryId } });
  });
  revalidatePath("/", "layout");
}

// ─── Attachments ────────────────────────────────────────────────────────────

/** Uploaders can delete their own files; admins can delete any. */
export async function deleteAttachment(attachmentId: string) {
  const user = await requirePermission("work");
  const a = await db.attachment.findUniqueOrThrow({ where: { id: attachmentId } });
  if (a.uploadedById !== user.id && !can(user.role, "manage")) return;
  await db.attachment.delete({ where: { id: attachmentId } });
  revalidatePath("/", "layout");
}

/** Make one of a machine's photos its main one, shown beside its name. */
export async function setAssetPhoto(assetId: string, attachmentId: string) {
  await requirePermission("work");
  const photo = await db.attachment.findFirst({
    where: { id: attachmentId, assetId },
    select: { mimeType: true, data: { where: { part: { gte: 0 } }, orderBy: { part: "asc" } } },
  });
  if (!photo || !isImage(photo.mimeType)) throw new Error("Not a photo of this equipment");
  const bytes = await thumbnail(Buffer.concat(photo.data.map((d) => d.bytes)));
  const key = { attachmentId, part: SMALL_PART };
  await db.$transaction([
    db.attachmentData.upsert({ where: { attachmentId_part: key }, create: { ...key, bytes }, update: { bytes } }),
    db.asset.update({ where: { id: assetId }, data: { photoId: attachmentId } }),
  ]);
  revalidatePath("/", "layout");
}

// ─── People ─────────────────────────────────────────────────────────────────

export async function updatePerson(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const me = await requirePermission("people");
  const role = String(fd.get("role") ?? "");
  if (role !== "ADMIN" && role !== "TECH" && role !== "REQUESTER") return { error: "Pick a role", field: "role" };
  const active = fd.get("active") === "on";
  const emailDigest = fd.get("emailDigest") === "on";
  const name = String(fd.get("name") ?? "").trim().slice(0, 100) || null;

  const losingAdmin = role !== "ADMIN" || !active;
  const ok = await db.$transaction(async (tx) => {
    if (losingAdmin) {
      // Lock the admins' rows so two admins demoting each other at once can't
      // both pass the check and leave nobody in charge.
      const admins = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE role = 'ADMIN' AND active FOR UPDATE`;
      if (admins.length <= 1 && admins.some((a) => a.id === userId)) return false;
    }
    await tx.user.update({ where: { id: userId }, data: { role, active, emailDigest, name } });
    return true;
  });
  if (!ok) return { error: "There has to be at least one active admin" };
  // Deactivating signs them out everywhere.
  if (!active) await db.session.deleteMany({ where: { userId } });
  revalidatePath("/", "layout");
  // Someone who just took away their own admin role can't stay on the people page.
  if (userId === me.id && role !== "ADMIN") redirect("/");
  return {};
}

/** Add someone, with an emailed invite to choose their own password, or with a
 *  starting password that the admin passes on to them. */
export async function addPerson(_prev: FormState, fd: FormData): Promise<FormState> {
  const me = await requirePermission("people");
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!isAllowedEmail(email)) return { error: "Use a company email address.", field: "email" };
  const role = String(fd.get("role") ?? "");
  if (role !== "ADMIN" && role !== "TECH" && role !== "REQUESTER") return { error: "Pick a role", field: "role" };
  const name = String(fd.get("name") ?? "").trim().slice(0, 100) || null;
  if (fd.get("how") === "invite") {
    let user;
    try {
      user = await db.user.create({ data: { email, name, role } });
    } catch (e) {
      if (isUniqueViolation(e)) return { error: "That person is already here. Open their row above to invite them or set their password.", field: "email" };
      throw e;
    }
    const sent = await sendInvite(user, { name: me.name || me.email, email: me.email }, await appUrl(), ORG_NAME);
    if (sent.error) {
      // Not added after all, so fixing the problem and trying again just works.
      await db.user.delete({ where: { id: user.id } });
      return sent;
    }
    revalidatePath("/people");
    redirect("/people?invited=1");
  }
  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  const hash = await hashPassword(password);
  try {
    await db.user.create({ data: { email, name, role, password: { create: { hash } } } });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: "That person is already here. Open their row above to set their password.", field: "email" };
    throw e;
  }
  revalidatePath("/people");
  redirect("/people?added=1");
}

/** Email an invite (again) to someone who has no password yet. */
export async function invitePerson(userId: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const me = await requirePermission("people");
  const person = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { password: { select: { userId: true } } } });
  if (person.password) return { error: "They already have a password. Reset it below if they've forgotten it." };
  if (!person.active) return { error: "Make them active first." };
  const sent = await sendInvite(person, { name: me.name || me.email, email: me.email }, await appUrl(), ORG_NAME);
  if (sent.error) return sent;
  revalidatePath("/people");
  redirect("/people?invited=1");
}

/** From an invite link: choose a password and go straight in. No one is signed
 *  in here; the link's token is what proves who this is. */
export async function acceptInvite(token: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const user = await findInvite(token);
  if (!user) return { error: "This invite has expired or was already used. Ask your admin for a new one." };
  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "The two passwords don't match.", field: "confirm" };
  if (!(await redeemInvite(token, user.id, await hashPassword(password)))) return { error: "This invite was already used. Sign in with your password instead." };
  await startSession(user.id);
  redirect("/");
}

/** An admin sets (or resets) someone's password. They're signed out everywhere,
 *  so the old password, and anyone still using it, stops working. */
export async function setPersonPassword(userId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const me = await requirePermission("people");
  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  const hash = await hashPassword(password);
  await db.password.upsert({ where: { userId }, create: { userId, hash }, update: { hash } });
  await db.verificationToken.deleteMany({ where: { identifier: inviteKey(userId) } });
  if (userId !== me.id) await db.session.deleteMany({ where: { userId } });
  else await endOtherSessions(me.id);
  // A new password also lifts any wait from wrong guesses.
  const person = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  await db.signInFailure.deleteMany({ where: { key: emailKey(person.email) } });
  revalidatePath("/people");
  redirect("/people?passwordSet=1");
}

/** Change your own password. Needs the current one, if you have one. */
export async function changeMyPassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const me = await requireUser();
  const current = await db.password.findUnique({ where: { userId: me.id } });
  if (current && !(await verifyPassword(String(fd.get("current") ?? ""), current.hash))) {
    return { error: "Your current password isn't right.", field: "current" };
  }
  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "The two new passwords don't match.", field: "confirm" };
  const hash = await hashPassword(password);
  await db.password.upsert({ where: { userId: me.id }, create: { userId: me.id, hash }, update: { hash } });
  await db.verificationToken.deleteMany({ where: { identifier: inviteKey(me.id) } });
  await endOtherSessions(me.id);
  redirect("/account?changed=1");
}

// ─── Onboarding ─────────────────────────────────────────────────────────────

/** The welcome and tour are done (or skipped) for the role this person has now. */
export async function finishWelcome() {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { welcomedAs: user.role } });
  revalidatePath("/", "layout");
}

/** Hide the dashboard's getting-started card, or bring it back. */
export async function setGuideHidden(hidden: boolean) {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { guideHiddenAs: hidden ? user.role : null } });
  revalidatePath("/", "layout");
}

/** Send everyone's daily email now (normally it goes out each weekday morning). */
export async function sendDigestNow() {
  await requirePermission("people");
  const r = await sendDigests(await appUrl());
  const qs = new URLSearchParams({ sent: String(r.sent), skipped: String(r.skipped), ...(r.errors.length && { error: r.errors[0] }) });
  redirect(`/people?${qs}`);
}

// ─── Checklist templates ────────────────────────────────────────────────────

/** Save a template. PM schedules that use it get the new checklist, and so do
 *  their work orders that haven't been started. */
export async function saveTemplate(templateId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  await requirePermission("manage");
  const parsed = templateSchema.safeParse(fields(fd));
  if (!parsed.success) return firstError(parsed.error);
  const items = checklistFromForm(fd.get("checklist"));
  if (!items) return { error: "The checklist couldn't be read — please try again" };
  if (items.length === 0) return { error: "Add at least one checklist item" };
  const data = { name: parsed.data.name, description: parsed.data.description ?? null, items };
  const clash = await db.checklistTemplate.findFirst({
    where: { name: { equals: data.name, mode: "insensitive" }, ...(templateId && { id: { not: templateId } }) },
  });
  if (clash) return { error: `There's already a template called "${clash.name}"`, field: "name" };

  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      const t = templateId ? await tx.checklistTemplate.update({ where: { id: templateId }, data }) : await tx.checklistTemplate.create({ data });
      const tasks = await tx.pmTask.findMany({ where: { checklistTemplateId: t.id }, select: { id: true } });
      for (const task of tasks) {
        await tx.pmTask.update({ where: { id: task.id }, data: { checklist: items } });
        await refreshOpenPmWorkOrder(tx, task.id);
      }
      return t.id;
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: `There's already a template called "${data.name}"`, field: "name" };
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(`/checklists/${id}?saved=1`);
}

/** Delete a template. PM schedules using it keep their current checklist. */
export async function deleteTemplate(templateId: string) {
  await requirePermission("manage");
  await db.checklistTemplate.delete({ where: { id: templateId } });
  revalidatePath("/", "layout");
  redirect("/checklists");
}

// ─── Notifications ──────────────────────────────────────────────────────────

export async function markAllNotificationsRead() {
  const user = await requireUser();
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/", "layout");
}

// ─── CSV import ─────────────────────────────────────────────────────────────

export type ImportKind = "assets" | "parts" | "schedules" | "contacts";

async function planImport(kind: ImportKind, text: string) {
  if (text.length > MAX_IMPORT_BYTES) return { plan: null, error: IMPORT_TOO_BIG };
  const table = parseCsv(text);
  if (kind === "assets") {
    const [assets, locations] = await Promise.all([
      db.asset.findMany({ select: { id: true, name: true, assetTag: true, oldTag: true, parentId: true, currentMeter: true, status: true } }),
      db.location.findMany({ select: { id: true, name: true, parentId: true } }),
    ]);
    const plan = planAssetImport(table, assets);
    return { plan, newLocations: missingLocations(plan, locations).map((p) => p.join(" › ")), run: (userId: string) => runAssetImport(plan, userId) };
  }
  if (kind === "schedules") {
    const [assets, tasks] = await Promise.all([db.asset.findMany({ where: { status: { not: "RETIRED" } }, select: { id: true, name: true, assetTag: true, oldTag: true, meterUnit: true } }), db.pmTask.findMany()]);
    const plan = planTaskImport(table, assets, tasks);
    const run = async () => {
      const result = await runTaskImport(plan);
      await syncPmWorkOrders(db);
      return result;
    };
    return { plan, newLocations: [], run };
  }
  if (kind === "contacts") {
    const plan = planContactImport(table, await db.contact.findMany({ select: { id: true, service: true, name: true } }));
    return { plan, newLocations: [], run: () => runContactImport(plan) };
  }
  const parts = await db.part.findMany({ select: { id: true, name: true, partNumber: true, quantity: true } });
  const plan = planPartImport(table, parts);
  return { plan, newLocations: [], run: (userId: string) => runPartImport(plan, userId) };
}

export type ImportPreview = {
  error?: string;
  errors: string[];
  columns: string[];
  ignored: string[];
  newLocations: string[];
  summary: { create: number; update: number; skip: number };
  rows: { line: number; name: string; action: "create" | "update" | "skip"; messages: string[] }[];
};

/** Check a CSV file and say what importing it would do. Changes nothing. */
export async function previewImport(kind: ImportKind, text: string): Promise<ImportPreview> {
  await requirePermission("manage");
  const { plan, newLocations = [], error } = await planImport(kind, text);
  if (!plan) return { error, errors: [], columns: [], ignored: [], newLocations: [], summary: { create: 0, update: 0, skip: 0 }, rows: [] };
  return {
    errors: plan.errors,
    columns: plan.columns,
    ignored: plan.ignored,
    newLocations,
    summary: summarizePlan(plan),
    rows: plan.rows.map(({ line, name, action, messages }) => ({ line, name, action, messages })),
  };
}

/** Import a CSV file: the rows the preview showed as create / update. */
export async function runImport(kind: ImportKind, text: string): Promise<{ error?: string; created?: number; updated?: number; locationsCreated?: number }> {
  const user = await requirePermission("manage");
  const { plan, error, run } = await planImport(kind, text);
  if (!plan) return { error };
  if (plan.errors.length) return { error: plan.errors[0] };
  try {
    const result = await run(user.id);
    revalidatePath("/", "layout");
    return result;
  } catch (e) {
    if (isUniqueViolation(e)) return { error: "Another change to the same equipment or part numbers happened at the same time. Check the file again, then import it." };
    throw e;
  }
}
