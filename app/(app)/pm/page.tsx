import { requirePermission } from "@/auth";
import Link from "@/components/link";
import { startPmNow } from "@/lib/actions";
import { can } from "@/lib/permissions";
import { formatDate } from "@/lib/forms";
import { findPmSchedules, isPaused, parsePmFilters, pmHref, type PmFilters } from "@/lib/pm-filters";
import { getLocationTree, userLabel } from "@/lib/queries";
import { describeInterval } from "@/lib/schedule";
import { woNumber } from "@/lib/work-orders";
import { AutoSubmitSelect } from "@/components/auto-submit";
import { MoreMenu } from "@/components/more-menu";
import { PmTabs } from "@/components/section-tabs";
import { TreeOptions } from "@/components/tree-select";
import { Card, DueText, Empty, PageHeader, StatusBadge } from "@/components/ui";
import { ButtonForm, SubmitButton } from "@/components/form";

export const dynamic = "force-dynamic";

type Row = Awaited<ReturnType<typeof findPmSchedules>>[number];

export default async function PmSchedulesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requirePermission("view");
  const canManage = can(me.role, "manage");
  const f = parsePmFilters(await searchParams);
  const filtered = !!(f.q || f.location || f.show);
  const [rows, locations] = await Promise.all([findPmSchedules(f), getLocationTree()]);

  const chip = (label: string, show: NonNullable<PmFilters["show"]>) => (
    <Link href={pmHref("/pm", { ...f, show: f.show === show ? undefined : show })} aria-pressed={f.show === show} className="chip">
      {label}
    </Link>
  );
  const name = (task: Row["task"]) =>
    canManage ? (
      <Link href={`/tasks/${task.id}/edit`} className="link">
        {task.title}
      </Link>
    ) : (
      task.title
    );
  const status = (r: Row) => (r.due && !isPaused(r) ? <StatusBadge status={r.due.status} /> : <span className="text-xs text-neutral-500">paused</span>);
  const workOrder = (r: Row) =>
    r.openWorkOrder ? (
      <Link href={`/work-orders/${r.openWorkOrder.id}`} className="link">
        {woNumber(r.openWorkOrder.number)} →
      </Link>
    ) : !isPaused(r) ? (
      <ButtonForm action={startPmNow.bind(null, r.task.id)}>
        <SubmitButton className="link text-sm" title="Create the work order now, before it's due" pendingText="Creating…">
          Start early
        </SubmitButton>
      </ButtonForm>
    ) : null;

  return (
    <>
      <PageHeader title="PM schedules">
        <MoreMenu
          items={[
            ...(canManage ? [{ label: "Import from Excel (CSV)", href: "/pm/import" }] : []),
            { label: "Export to Excel (CSV)", href: pmHref("/pm/export", f), download: true },
          ]}
        />
      </PageHeader>
      <PmTabs active="schedules" showChecklists={canManage} />
      <p className="mb-4 text-sm text-neutral-600">
        Each schedule creates a work order when it comes due.
        {canManage && (
          <>
            {" "}
            To add one, open the equipment and go to its <strong>PM schedules</strong> tab.
          </>
        )}
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {/* The key: fresh boxes when the filters change by a link, which keeps this page mounted. */}
        <form key={`${f.q ?? ""}|${f.location ?? ""}`} role="search" className="flex w-full flex-wrap gap-2 sm:w-auto">
          <input name="q" type="search" defaultValue={f.q} placeholder="Search PMs, equipment, people…" aria-label="Search PM schedules" className="input sm:w-72" />
          <AutoSubmitSelect name="location" defaultValue={f.location ?? ""} aria-label="Location" className="input w-auto max-w-xs">
            <option value="">All locations</option>
            <TreeOptions options={locations} />
          </AutoSubmitSelect>
          {f.show && <input type="hidden" name="show" value={f.show} />}
        </form>
        {chip("Overdue", "overdue")}
        {chip("Due soon", "soon")}
        {chip("Paused", "paused")}
        {filtered && (
          <Link href="/pm" className="link text-sm">
            Clear filters
          </Link>
        )}
      </div>
      <Card>
        {rows.length === 0 ? (
          <Empty>
            {filtered ? "No PM schedules match." : "No PM schedules yet. Open a machine on the Equipment page and add one on its PM schedules tab."}
          </Empty>
        ) : (
          <>
            <ul className="divide-y divide-neutral-100 text-sm sm:hidden">
              {rows.map((r) => (
                <li key={r.task.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-base font-medium">{name(r.task)}</div>
                      <Link href={`/assets/${r.task.asset.id}`} className="link inline-flex min-h-11 items-center">
                        {r.task.asset.name}
                      </Link>
                    </div>
                    <div className="shrink-0">{status(r)}</div>
                  </div>
                  <div className="mt-1 text-neutral-600">{r.due && !isPaused(r) && <DueText due={r.due} meterUnit={r.task.asset.meterUnit} />}</div>
                  <div className="mt-1 text-xs text-neutral-500">
                    {describeInterval(r.task, r.task.asset.meterUnit)} · {r.task.lastDoneAt ? `last done ${formatDate(r.task.lastDoneAt)}` : "never done"} ·{" "}
                    {userLabel(r.task.defaultAssignee)}
                  </div>
                  <div className="mt-1 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_button]:min-h-11">{workOrder(r)}</div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="table">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>PM</th>
                    <th>Asset</th>
                    <th>Interval</th>
                    <th>Next due</th>
                    <th>Last done</th>
                    <th>Work order</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.task.id} className={isPaused(r) ? "opacity-50" : ""}>
                      <td>{status(r)}</td>
                      <td>
                        {name(r.task)}
                        <div className="text-xs text-neutral-500">{userLabel(r.task.defaultAssignee)}</div>
                      </td>
                      <td>
                        <Link href={`/assets/${r.task.asset.id}`} className="link">
                          {r.task.asset.name}
                        </Link>
                      </td>
                      <td className="text-neutral-600">{describeInterval(r.task, r.task.asset.meterUnit)}</td>
                      <td className="text-sm">{r.due ? <DueText due={r.due} meterUnit={r.task.asset.meterUnit} /> : "—"}</td>
                      <td className="text-neutral-600">{formatDate(r.task.lastDoneAt)}</td>
                      <td className="whitespace-nowrap">{workOrder(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="mt-3 text-xs text-neutral-500">
          {rows.length} schedule{rows.length === 1 ? "" : "s"}
        </p>
      </Card>
    </>
  );
}
