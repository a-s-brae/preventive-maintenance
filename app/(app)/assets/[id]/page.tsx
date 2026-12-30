import { requirePermission } from "@/auth";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { correctMeter, markAssetDown, markAssetUp, recordMeter, restoreEquipment, startPmNow } from "@/lib/actions";
import { downtimeHours, formatDateTime, formatDuration, requestNumber } from "@/lib/downtime";
import { formatDate, formatNumber } from "@/lib/forms";
import { getLocationTree, getOpenWorkOrders, getPmSchedules, userLabel, workOrderInclude } from "@/lib/queries";
import { describeInterval } from "@/lib/schedule";
import { pathLabel } from "@/lib/tree";
import { ASSET_STATUS_LABEL, woNumber } from "@/lib/work-orders";
import { can } from "@/lib/permissions";
import { Attachments } from "@/components/attachments";
import { DownForm } from "@/components/down-form";
import { EquipmentPhoto } from "@/components/equipment-photo";
import { MoreMenu } from "@/components/more-menu";
import { CorrectMeterForm, MeterForm } from "@/components/meter-form";
import { CompletedWorkOrderTable, OpenWorkOrderList } from "@/components/work-order-table";
import { ButtonLink, Card, DownBadge, Empty, ScheduleDue, StatusDot, TabTitle, Tabs } from "@/components/ui";
import { ButtonForm, SubmitButton } from "@/components/form";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

export default async function AssetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const me = await requirePermission("view");
  const canWork = can(me.role, "work");
  const canManage = can(me.role, "manage");
  const [{ id }, { tab: rawTab }] = await Promise.all([params, searchParams]);
  const asset = await db.asset.findUnique({
    where: { id },
    include: {
      parent: true,
      children: { orderBy: { name: "asc" }, include: { downtimes: { where: { endedAt: null }, take: 1 } } },
      downtimes: {
        orderBy: { startedAt: "desc" },
        take: 200,
        include: { workOrder: true, request: true, startedBy: true, endedBy: true },
      },
      _count: { select: { workOrders: { where: { status: { not: "COMPLETE" } } }, tasks: { where: { active: true } }, attachments: true } },
    },
  });
  if (!asset) notFound();

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "work-orders", label: "Work orders", count: asset._count.workOrders },
    { key: "pm", label: "PM schedules", count: asset._count.tasks },
    { key: "downtime", label: "Downtime" },
    { key: "files", label: "Files", count: asset._count.attachments },
    ...(asset.meterUnit ? [{ key: "meter", label: "Meter" }] : []),
  ];
  const tab = tabs.some((t) => t.key === rawTab) ? rawTab! : "overview";
  const locations = await getLocationTree();
  const location = locations.find((l) => l.id === asset.locationId);
  const openDowntime = asset.downtimes.find((d) => !d.endedAt);
  const now = new Date();
  // Sold, scrapped…: its record stays, with nothing left to do on it.
  const removed = asset.status === "RETIRED";

  return (
    <>
      <TabTitle>{asset.name}</TabTitle>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-x-3 gap-y-4">
        <div className="flex min-w-0 items-start gap-4 max-sm:w-full">
          <EquipmentPhoto assetId={asset.id} photoId={asset.photoId} name={asset.name} canEdit={canWork && !removed} />
          <div className="min-w-0">
            <div className="text-sm text-neutral-500">
              {location ? (
                <Link href={`/locations/${location.id}`} className="hover:underline">
                  {pathLabel(location)}
                </Link>
              ) : (
                "No location"
              )}
              {asset.assetTag && (
                <>
                  {" · "}
                  <span className="whitespace-nowrap">Tag {asset.assetTag}</span>
                </>
              )}
              {asset.parent && (
                <>
                  {" · part of "}
                  <Link href={`/assets/${asset.parent.id}`} className="link">
                    {asset.parent.name}
                  </Link>
                </>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="page-title">{asset.name}</h1>
              {!removed && (openDowntime ? <DownBadge since={`since ${formatDateTime(openDowntime.startedAt)}`} /> : <StatusDot tone="green">Running</StatusDot>)}
              {asset.status !== "ACTIVE" && <span className="text-xs text-neutral-500 uppercase">{ASSET_STATUS_LABEL[asset.status]}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-end">
          {canWork && !openDowntime && !removed && <DownForm action={markAssetDown.bind(null, asset.id)} />}
          <MoreMenu
            items={[
              ...(removed ? [] : [{ label: "Report a problem", href: `/requests/new?assetId=${asset.id}` }]),
              { label: "Print maintenance history", href: `/print/assets/${asset.id}`, newTab: true },
              ...(removed ? [] : [{ label: "Print QR label", href: `/print/labels?asset=${asset.id}`, newTab: true }]),
              ...(canManage && !removed
                ? [{ label: "Add attached equipment", href: `/assets/new?parentId=${asset.id}${asset.locationId ? `&locationId=${asset.locationId}` : ""}` }]
                : []),
              ...(canManage ? [{ label: "Edit details", href: `/assets/${asset.id}/edit` }] : []),
              ...(canManage && !removed ? [{ label: "Remove equipment", href: `/assets/${asset.id}/remove` }] : []),
            ]}
          />
          {canWork && !removed && <ButtonLink href={`/work-orders/new?assetId=${asset.id}`}>+ Work order</ButtonLink>}
        </div>
      </div>

      {removed && (
        <div className="notice mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 break-words whitespace-pre-wrap">
            <strong className="text-ink">Removed{asset.removedAt ? ` ${formatDate(asset.removedAt)}` : ""}</strong>
            {asset.removedReason && ` — ${asset.removedReason}`}
          </div>
          {canManage && (
            <ButtonForm action={restoreEquipment.bind(null, asset.id)}>
              <SubmitButton className="btn-secondary" pendingText="Working…">
                Put back in service
              </SubmitButton>
            </ButtonForm>
          )}
        </div>
      )}

      {/* Down: the one thing on this page that has to stand out */}
      {openDowntime && !removed && (
        <div className="notice notice-red mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong className="text-red-800">Down for {formatDuration(downtimeHours([openDowntime], openDowntime.startedAt, now, now))}</strong>
            {openDowntime.reason && <span className="text-red-800"> — {openDowntime.reason}</span>}
            {openDowntime.workOrder && (
              <>
                {" · "}
                <Link href={`/work-orders/${openDowntime.workOrder.id}`} className="link">
                  {woNumber(openDowntime.workOrder.number)}
                </Link>
              </>
            )}
          </div>
          {canWork && (
            <ButtonForm action={markAssetUp.bind(null, asset.id)}>
              <SubmitButton className="btn-primary">
                Mark back up
              </SubmitButton>
            </ButtonForm>
          )}
        </div>
      )}

      {/* Tabs */}
      <Tabs
        label="Equipment sections"
        active={tab}
        tabs={tabs.map((t) => ({
          key: t.key,
          label: t.label,
          href: t.key === "overview" ? `/assets/${asset.id}` : `/assets/${asset.id}?tab=${t.key}`,
          count: "count" in t ? t.count : undefined,
        }))}
      />

      {tab === "overview" && <Overview asset={asset} canWork={canWork && !removed} />}
      {tab === "work-orders" && <WorkOrdersTab assetId={asset.id} removed={removed} />}
      {tab === "pm" && <PmTab assetId={asset.id} meterUnit={asset.meterUnit} assetActive={asset.status === "ACTIVE"} canManage={canManage && !removed} canWork={canWork} />}
      {tab === "downtime" && <DowntimeTab downtimes={asset.downtimes} now={now} />}
      {tab === "meter" && asset.meterUnit && <MeterTab assetId={asset.id} meterUnit={asset.meterUnit} currentMeter={asset.currentMeter} updatedAt={asset.meterUpdatedAt} canWork={canWork && !removed} canManage={canManage && !removed} />}
      {tab === "files" && <FilesTab assetId={asset.id} photoId={asset.photoId} meId={me.id} canWork={canWork} canManage={canManage} />}
    </>
  );
}

type AssetWithRelations = Prisma.AssetGetPayload<{ include: { parent: true; children: { include: { downtimes: true } } } }>;

async function Overview({ asset, canWork }: { asset: AssetWithRelations; canWork: boolean }) {
  const open = await getOpenWorkOrders({ assetId: asset.id }, true);
  // Where it is, its tag and whether it's running are at the top of the page. Rows with nothing to say are left out.
  const details = (
    [
      ["Category", asset.category],
      ["Manufacturer", asset.manufacturer],
      ["Model", asset.model],
      ["Serial number", asset.serialNumber],
      ["Old tag", asset.oldTag],
    ] as [string, string | null][]
  ).filter(([, v]) => v);
  return (
    <div className="grid gap-6 @4xl:grid-cols-3">
      <div className="space-y-6 @4xl:col-span-2">
        <Card title={asset.status === "RETIRED" ? "Unfinished work orders" : "Open work orders"}>
          <OpenWorkOrderList rows={open} showAsset={false} empty="No open work orders." />
        </Card>
        {asset.children.length > 0 && (
          <Card title="Attached equipment">
            <ul className="divide-y divide-neutral-100 text-sm">
              {asset.children.map((c) => (
                <li key={c.id} className="flex items-center justify-between py-2">
                  <Link href={`/assets/${c.id}`} className="link">
                    {c.name}
                  </Link>
                  {c.status === "RETIRED" ? <span className="text-xs text-neutral-500">Removed</span> : c.downtimes.length ? <DownBadge /> : <span className="text-xs text-emerald-700">Running</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      <div className="space-y-6">
        {(details.length > 0 || asset.notes) && (
        <Card title="Details">
          <dl className="space-y-2 text-sm empty:hidden">
            {details.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-neutral-500">{k}</dt>
                <dd className="min-w-0 text-right break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {asset.notes && <p className="mt-4 first:mt-0 text-sm whitespace-pre-wrap text-neutral-700">{asset.notes}</p>}
        </Card>
        )}
        {asset.meterUnit && (
          <Card title="Meter">
            <div className="mb-3">
              <div className="text-3xl font-semibold tracking-tight tabular-nums">
                {formatNumber(asset.currentMeter)} <span className="text-base font-normal text-neutral-500">{asset.meterUnit}</span>
              </div>
              <div className="text-xs text-neutral-500">Updated {formatDate(asset.meterUpdatedAt)}</div>
            </div>
            {canWork && <MeterForm action={recordMeter.bind(null, asset.id)} meterUnit={asset.meterUnit} />}
          </Card>
        )}
      </div>
    </div>
  );
}

async function WorkOrdersTab({ assetId, removed }: { assetId: string; removed: boolean }) {
  const [open, history] = await Promise.all([
    getOpenWorkOrders({ assetId }, true),
    db.workOrder.findMany({ where: { assetId, status: "COMPLETE" }, include: workOrderInclude, orderBy: [{ completedAt: "desc" }, { number: "desc" }], take: 100 }),
  ]);
  return (
    <div className="space-y-6">
      <Card title={removed ? "Unfinished" : "Open"}>
        <OpenWorkOrderList rows={open} showAsset={false} empty="No open work orders." />
      </Card>
      <Card title="History">
        <CompletedWorkOrderTable rows={history} showAsset={false} />
      </Card>
    </div>
  );
}

async function PmTab({
  assetId,
  meterUnit,
  assetActive,
  canManage,
  canWork,
}: {
  assetId: string;
  meterUnit: string | null;
  assetActive: boolean;
  canManage: boolean;
  canWork: boolean;
}) {
  const schedules = await getPmSchedules({ assetId });
  return (
    <Card title="PM schedules" actions={canManage && <ButtonLink href={`/assets/${assetId}/tasks/new`}>+ PM schedule</ButtonLink>}>
      {schedules.length === 0 ? (
        <Empty>No PM schedules yet. Add one and its work orders make themselves.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Schedule</th>
                <th className="max-sm:hidden">Repeats</th>
                <th>Next due</th>
                <th className="max-sm:hidden">Last done</th>
                <th>Work order</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map(({ task, due, openWorkOrder }) => {
                const repeats = describeInterval(task, meterUnit).replace(/^./, (c) => c.toUpperCase());
                const lastDone = task.lastDoneAt ? formatDate(task.lastDoneAt) : null;
                return (
                  <tr key={task.id} className={task.active ? "" : "opacity-50"}>
                    <td>
                      {canManage ? (
                        <Link href={`/tasks/${task.id}/edit`} className="link">
                          {task.title}
                        </Link>
                      ) : (
                        task.title
                      )}
                      <div className="mt-0.5 text-xs text-neutral-500 sm:hidden">
                        {repeats} · {lastDone ? `last done ${lastDone}` : "never done"}
                      </div>
                    </td>
                    <td className="text-neutral-600 max-sm:hidden">{repeats}</td>
                    <td>{due ? <ScheduleDue due={due} meterUnit={meterUnit} /> : <span className="text-sm text-neutral-500">Paused</span>}</td>
                    <td className="text-neutral-600 max-sm:hidden">{lastDone ?? "Never"}</td>
                    <td className="whitespace-nowrap">
                      {openWorkOrder ? (
                        <Link href={`/work-orders/${openWorkOrder.id}`} className="link">
                          {woNumber(openWorkOrder.number)}
                        </Link>
                      ) : (
                        task.active &&
                        assetActive &&
                        canWork && (
                          <ButtonForm action={startPmNow.bind(null, task.id)}>
                            <SubmitButton className="link text-sm max-md:min-h-11 pointer-coarse:min-h-11" title="Create the work order now, before it's due" pendingText="Creating…">
                              Start early
                            </SubmitButton>
                          </ButtonForm>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

type DowntimeRow = Prisma.DowntimeGetPayload<{ include: { workOrder: true; request: true; startedBy: true; endedBy: true } }>;

function DowntimeTab({ downtimes, now }: { downtimes: DowntimeRow[]; now: Date }) {
  const since = (days: number) => downtimeHours(downtimes, new Date(now.getTime() - days * DAY_MS), now, now);
  const count = (days: number) => downtimes.filter((d) => (d.endedAt ?? now).getTime() > now.getTime() - days * DAY_MS).length;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {[7, 30, 90].map((days) => (
          <div key={days} className="card p-3 sm:p-5">
            <div className="text-xs text-ink sm:text-sm">Last {days} days</div>
            <div className="mt-1 text-lg font-semibold tracking-tight tabular-nums sm:text-3xl">{formatDuration(since(days))}</div>
            <div className="text-xs text-neutral-600">
              {count(days)} time{count(days) === 1 ? "" : "s"} down
            </div>
          </div>
        ))}
      </div>
      <Card title="Downtime log">
        {downtimes.length === 0 ? (
          <Empty>No downtime logged. Use “Mark down” when it stops, or tick “machine is down” on a request or repair.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Down</th>
                  <th>Back up</th>
                  <th>Duration</th>
                  <th>Reason</th>
                  <th>Linked to</th>
                </tr>
              </thead>
              <tbody>
                {downtimes.map((d) => (
                  <tr key={d.id}>
                    <td className="whitespace-nowrap">
                      {formatDateTime(d.startedAt)}
                      <div className="text-xs text-neutral-500">{d.startedBy ? userLabel(d.startedBy) : ""}</div>
                    </td>
                    <td className="whitespace-nowrap">
                      {d.endedAt ? formatDateTime(d.endedAt) : <DownBadge since="still down" />}
                      <div className="text-xs text-neutral-500">{d.endedBy ? userLabel(d.endedBy) : ""}</div>
                    </td>
                    <td className="tabular-nums">{formatDuration(downtimeHours([d], d.startedAt, d.endedAt ?? now, now))}</td>
                    <td className="max-w-xs text-neutral-600">{d.reason ?? "—"}</td>
                    <td className="whitespace-nowrap">
                      {d.workOrder && (
                        <Link href={`/work-orders/${d.workOrder.id}`} className="link">
                          {woNumber(d.workOrder.number)}
                        </Link>
                      )}
                      {d.workOrder && d.request && " · "}
                      {d.request && (
                        <Link href={`/requests/${d.request.id}`} className="link">
                          {requestNumber(d.request.number)}
                        </Link>
                      )}
                      {!d.workOrder && !d.request && "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

async function MeterTab({
  assetId,
  meterUnit,
  currentMeter,
  updatedAt,
  canWork,
  canManage,
}: {
  assetId: string;
  meterUnit: string;
  currentMeter: number | null;
  updatedAt: Date | null;
  canWork: boolean;
  canManage: boolean;
}) {
  const readings = await db.meterReading.findMany({ where: { assetId }, orderBy: [{ recordedAt: "desc" }, { value: "desc" }], take: 100, include: { recordedBy: true } });
  return (
    <div className="grid gap-6 @4xl:grid-cols-3">
      <Card title="Readings">
        <div className="mb-3">
          <div className="text-3xl font-semibold tracking-tight tabular-nums">
            {formatNumber(currentMeter)} <span className="text-base font-normal text-neutral-500">{meterUnit}</span>
          </div>
          <div className="text-xs text-neutral-500">Updated {formatDate(updatedAt)}</div>
        </div>
        {canWork && <MeterForm action={recordMeter.bind(null, assetId)} meterUnit={meterUnit} />}
        {canManage && currentMeter != null && (
          <div className="mt-4 border-t border-neutral-100 pt-3">
            <CorrectMeterForm action={correctMeter.bind(null, assetId, currentMeter)} meterUnit={meterUnit} last={currentMeter} />
          </div>
        )}
      </Card>
      <div className="@4xl:col-span-2">
        <Card title="Reading history">
          {readings.length === 0 ? (
            <Empty>No readings yet.</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reading</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {readings.map((r) => (
                  <tr key={r.id}>
                    <td>{formatDate(r.recordedAt)}</td>
                    <td className="tabular-nums">
                      {formatNumber(r.value)} {meterUnit}
                    </td>
                    <td className="text-neutral-600">{r.recordedBy ? userLabel(r.recordedBy) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

async function FilesTab({ assetId, photoId, meId, canWork, canManage }: { assetId: string; photoId: string | null; meId: string; canWork: boolean; canManage: boolean }) {
  const attachments = await db.attachment.findMany({ where: { assetId }, orderBy: { createdAt: "desc" }, include: { uploadedBy: true } });
  return (
    <Card title="Photos & documents">
      <Attachments
        attachments={attachments}
        target={{ assetId }}
        mainPhoto={canWork ? { assetId, id: photoId } : undefined}
        canUpload={canWork}
        canDelete={(a) => canWork && (a.uploadedById === meId || canManage)}
      />
    </Card>
  );
}
