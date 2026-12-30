import { Fragment } from "react";
import { requirePermission } from "@/auth";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { completeWorkOrder, saveChecklistAnswer, setWorkOrderStatus } from "@/lib/actions";
import { draftAnswers, parseChecklist, parseResults } from "@/lib/checklist";
import { formatDate, formatNumber } from "@/lib/forms";
import { userLabel } from "@/lib/queries";
import { describeInterval } from "@/lib/schedule";
import { STATUS_LABEL, TYPE_LABEL, woNumber, workOrderDue } from "@/lib/work-orders";
import { formatDateTime, requestNumber } from "@/lib/downtime";
import { formatMinutes, totalMinutes } from "@/lib/labor";
import { formatMoney, partsCost } from "@/lib/parts";
import { can } from "@/lib/permissions";
import { Attachments } from "@/components/attachments";
import { WorkOrderLabor } from "@/components/wo-labor";
import { WorkOrderParts } from "@/components/wo-parts";
import { ChecklistResults } from "@/components/checklist-results";
import { CompleteForm } from "@/components/complete-form";
import { MoreMenu } from "@/components/more-menu";
import { Card, DueLabel, PriorityText, TabTitle, WoDueText, WoStatusBadge } from "@/components/ui";
import { ButtonForm, SubmitButton } from "@/components/form";

export const dynamic = "force-dynamic";

export default async function WorkOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePermission("view");
  const canWork = can(me.role, "work");
  const canManage = can(me.role, "manage");
  const { id } = await params;
  const wo = await db.workOrder.findUnique({
    where: { id },
    include: {
      asset: { include: { location: true, downtimes: { where: { endedAt: null }, take: 1 } } },
      pmTask: true,
      assignedTo: true,
      createdBy: true,
      completedBy: true,
      request: { include: { requestedBy: true } },
      partUsages: { include: { part: true, usedBy: true }, orderBy: { createdAt: "asc" } },
      labor: { include: { user: true }, orderBy: { startedAt: "asc" } },
      attachments: { include: { uploadedBy: true }, orderBy: { createdAt: "asc" } },
      followUpOf: { select: { id: true, number: true } },
      followUps: { select: { id: true, number: true, status: true }, orderBy: { number: "asc" } },
    },
  });
  if (!wo) notFound();
  const parts = canWork
    ? await db.part.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, partNumber: true, quantity: true, unit: true } })
    : [];
  const due = workOrderDue(wo, wo.asset.currentMeter, wo.pmTask?.usageEvery ?? null);
  const complete = wo.status === "COMPLETE";
  const removed = wo.asset.status === "RETIRED";
  const checklist = parseChecklist(wo.checklist);
  const openDowntime = wo.asset.downtimes[0];

  const statusButton = (status: "OPEN" | "IN_PROGRESS" | "ON_HOLD", label: string, primary = false) => (
    <ButtonForm action={setWorkOrderStatus.bind(null, wo.id, status)} className={primary ? "max-sm:order-first max-sm:w-full" : undefined}>
      <SubmitButton className={primary ? "btn-primary max-sm:min-h-12 max-sm:w-full" : "btn-secondary"}>
        {label}
      </SubmitButton>
    </ButtonForm>
  );

  // Someone with no name yet shows as the first part of their email; the whole address wouldn't fit.
  const person = (u: Parameters<typeof userLabel>[0]) => <span title={u?.email}>{u && !u.name ? u.email.split("@")[0] : userLabel(u)}</span>;
  const minutes = totalMinutes(wo.labor);
  const cost = partsCost(wo.partUsages);
  const interval = wo.pmTask && describeInterval(wo.pmTask, wo.asset.meterUnit).replace(/^./, (c) => c.toUpperCase());
  // The machine, its location and the due status are at the top of the page. Rows with nothing to say are left out.
  const details = (
    [
      [
        !wo.pmTask && ["Type", TYPE_LABEL[wo.type]],
        wo.priority !== "NONE" && ["Priority", <PriorityText key="p" priority={wo.priority} />],
        ["Assigned to", person(wo.assignedTo)],
        (wo.dueDate || wo.dueMeter != null) && [
          "Due",
          <Fragment key="d">
            {wo.dueDate && (
              <span className="block">{complete ? formatDate(wo.dueDate) : <WoDueText dueDate={wo.dueDate} dueMeter={null} daysLeft={due.daysLeft} meterUnit={null} />}</span>
            )}
            {wo.dueMeter != null && (
              <span className="block">
                {wo.dueDate && "or "}
                <WoDueText dueDate={null} dueMeter={wo.dueMeter} daysLeft={null} meterLeft={complete ? null : due.meterLeft} meterUnit={wo.asset.meterUnit} />
              </span>
            )}
          </Fragment>,
        ],
        wo.pmTask && [
          "Schedule",
          canManage ? (
            <Link key="pm" href={`/tasks/${wo.pmTask.id}/edit`} className="link">
              {interval}
            </Link>
          ) : (
            interval
          ),
        ],
        wo.pmTask?.estimatedMinutes && ["Estimate", formatMinutes(wo.pmTask.estimatedMinutes)],
        wo.request && [
          "Request",
          <Fragment key="req">
            <Link href={`/requests/${wo.request.id}`} className="link">
              {requestNumber(wo.request.number)}
            </Link>
            {wo.request.requestedBy && <> by {person(wo.request.requestedBy)}</>}
          </Fragment>,
        ],
        wo.followUpOf && [
          "Follows up",
          <Link key="fuo" href={`/work-orders/${wo.followUpOf.id}`} className="link">
            {woNumber(wo.followUpOf.number)}
          </Link>,
        ],
        wo.followUps.length > 0 && [
          "Follow-ups",
          wo.followUps.map((f) => (
            <Link key={f.id} href={`/work-orders/${f.id}`} className="link block">
              {woNumber(f.number)} · {STATUS_LABEL[f.status]}
            </Link>
          )),
        ],
      ],
      [
        ["Created", <Fragment key="c">{formatDate(wo.createdAt)}{wo.createdBy && <> by {person(wo.createdBy)}</>}</Fragment>],
        wo.startedAt && ["Started", formatDate(wo.startedAt)],
        complete && ["Completed", <Fragment key="done">{formatDate(wo.completedAt)}{wo.completedBy && <> by {person(wo.completedBy)}</>}</Fragment>],
        wo.meterReading != null && ["Meter", `${formatNumber(wo.meterReading)} ${wo.asset.meterUnit ?? ""}`],
        minutes > 0 && ["Time", formatMinutes(minutes)],
        cost > 0 && ["Parts", formatMoney(cost)],
      ],
    ] as (false | null | undefined | 0 | [string, React.ReactNode])[][]
  ).map((group) => group.filter((row) => !!row));

  return (
    <>
      <TabTitle>{`${woNumber(wo.number)} ${wo.title}`}</TabTitle>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm text-neutral-500">
            {woNumber(wo.number)} <WoStatusBadge status={wo.status} />
          </div>
          <h1 className="page-title mt-1">{wo.title}</h1>
          {/* The essentials, so they're visible on a phone without scrolling to Details. */}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-600">
            <Link href={`/assets/${wo.asset.id}`} className="link">
              {wo.asset.name}
            </Link>
            {wo.asset.location && <span>· {wo.asset.location.name}</span>}
            {!complete && due.status !== "NO_SCHEDULE" && (
              <span className="inline-flex items-center gap-1">
                · <DueLabel status={due.status} date={wo.dueDate} daysLeft={due.daysLeft} meter={wo.dueMeter} meterLeft={due.meterLeft} meterUnit={wo.asset.meterUnit} />
              </span>
            )}
            <span>· {userLabel(wo.assignedTo)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-end">
          <MoreMenu
            items={[
              ...(canWork && !complete ? [{ label: "Edit work order", href: `/work-orders/${wo.id}/edit` }] : []),
              { label: "Print record", href: `/print/work-orders/${wo.id}`, newTab: true },
            ]}
          />
          {canWork && !removed && wo.status === "IN_PROGRESS" && statusButton("ON_HOLD", "Put on hold")}
          {canWork && !removed && wo.status === "OPEN" && statusButton("IN_PROGRESS", "Start work", true)}
          {canWork && !removed && wo.status === "ON_HOLD" && statusButton("IN_PROGRESS", "Resume", true)}
        </div>
      </div>

      {removed && !complete && (
        <div className="notice mb-5">
          <strong className="text-ink">{wo.asset.name} was removed</strong>
          {wo.asset.removedAt ? ` ${formatDate(wo.asset.removedAt)}` : ""}, so this work order no longer counts as open. If the work was done before that, you can still complete it.
        </div>
      )}
      {openDowntime && !complete && (
        <div className="notice notice-red mb-5">
          <strong>{wo.asset.name} is down</strong> since {formatDateTime(openDowntime.startedAt)}
          {openDowntime.reason ? ` — ${openDowntime.reason}` : ""}. Completing this work order can mark it back up.
        </div>
      )}

      <div className="grid gap-6 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          {(wo.description || wo.pmTask?.instructions) && (
            <Card title="Instructions">
              <p className="text-sm whitespace-pre-wrap">{wo.description ?? wo.pmTask?.instructions}</p>
            </Card>
          )}
          {complete ? (
            <Card title="Results">
              <div className="space-y-4">
                <ChecklistResults results={parseResults(wo.checklistResults)} />
                {wo.completionNotes ? (
                  <p className="text-sm whitespace-pre-wrap">{wo.completionNotes}</p>
                ) : (
                  <p className="text-sm text-neutral-500">No notes.</p>
                )}
              </div>
            </Card>
          ) : !canWork ? null : (
            <Card title="Complete work order">
              <CompleteForm
                action={completeWorkOrder.bind(null, wo.id)}
                saveAnswer={saveChecklistAnswer.bind(null, wo.id)}
                checklist={checklist}
                drafts={draftAnswers(checklist, wo.checklistResults)}
                meterUnit={wo.asset.meterUnit}
                currentMeter={wo.asset.currentMeter}
                meterRequired={wo.dueMeter != null}
                assetDown={!!openDowntime}
                canFollowUp={!removed}
              />
            </Card>
          )}
          <Card title="Time, parts & photos">
            <div className="divide-y divide-neutral-100">
              <section className="pb-4">
                <h3 className="mb-2 text-sm font-medium text-neutral-500">Time</h3>
                <WorkOrderLabor workOrderId={wo.id} entries={wo.labor} meId={me.id} canWork={canWork} canManage={canManage} open={!complete} canStart={!removed} />
              </section>
              <section className="py-4">
                <h3 className="mb-2 text-sm font-medium text-neutral-500">Parts used</h3>
                <WorkOrderParts workOrderId={wo.id} usages={wo.partUsages} parts={parts} canEdit={canWork} />
              </section>
              <section className="pt-4">
                <h3 className="mb-2 text-sm font-medium text-neutral-500">Photos &amp; files</h3>
                <Attachments
                  attachments={wo.attachments}
                  target={{ workOrderId: wo.id }}
                  canUpload={canWork}
                  canDelete={(a) => canWork && (a.uploadedById === me.id || canManage)}
                  emptyText={canWork ? null : "None."}
                />
              </section>
            </div>
          </Card>
        </div>
        <div className="self-start @3xl:sticky @3xl:top-20">
          <Card title="Details">
            <div className="divide-y divide-neutral-200/70 text-sm">
              {details.map((rows, i) => (
                <dl key={i} className="space-y-2.5 py-4 first:pt-0 last:pb-0">
                  {rows.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[5.25rem_1fr] gap-3">
                      <dt className="text-neutral-500">{k}</dt>
                      <dd className="min-w-0 break-words text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
