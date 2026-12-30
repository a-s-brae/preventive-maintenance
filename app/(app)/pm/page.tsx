import { requirePermission } from "@/auth";
import Link from "@/components/link";
import { startPmNow } from "@/lib/actions";
import { can } from "@/lib/permissions";
import { findPmSchedules, isPaused, parsePmFilters, pmHref, type PmFilters } from "@/lib/pm-filters";
import { getLocationTree, userLabel } from "@/lib/queries";
import { describeInterval } from "@/lib/schedule";
import { woNumber } from "@/lib/work-orders";
import { AutoSubmitSelect } from "@/components/auto-submit";
import { MoreMenu } from "@/components/more-menu";
import { PmTabs } from "@/components/section-tabs";
import { TreeOptions } from "@/components/tree-select";
import { Card, Empty, PageHeader, ScheduleDue } from "@/components/ui";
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
  const schedule = (task: Row["task"]) =>
    canManage ? (
      <Link href={`/tasks/${task.id}/edit`} className="text-ink hover:text-accent-700 hover:underline">
        {task.title}
      </Link>
    ) : (
      task.title
    );
  const due = (r: Row) =>
    r.due && !isPaused(r) ? <ScheduleDue due={r.due} meterUnit={r.task.asset.meterUnit} /> : <span className="text-sm text-neutral-500">Paused</span>;
  const repeats = (r: Row) => describeInterval(r.task, r.task.asset.meterUnit).replace(/^./, (c) => c.toUpperCase());
  const workOrder = (r: Row) =>
    r.openWorkOrder ? (
      <Link href={`/work-orders/${r.openWorkOrder.id}`} className="link">
        {woNumber(r.openWorkOrder.number)}
      </Link>
    ) : !isPaused(r) ? (
      <ButtonForm action={startPmNow.bind(null, r.task.id)}>
        <SubmitButton className="link text-sm max-md:min-h-11 pointer-coarse:min-h-11" title="Create the work order now, before it's due" pendingText="Creating…">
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
      {canManage && <p className="mb-4 text-sm text-neutral-600">To add one, open the equipment and go to its PM schedules tab.</p>}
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
            <ul className="divide-y divide-neutral-200/70 text-sm sm:hidden">
              {rows.map((r) => (
                <li key={r.task.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/assets/${r.task.asset.id}`} className="link -mt-3 min-w-0 pt-3 pb-2 text-base">
                      {r.task.asset.name}
                    </Link>
                    <div className="max-w-[45%] shrink-0 text-right">{due(r)}</div>
                  </div>
                  <div className="text-neutral-600 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
                    {schedule(r.task)}
                    {r.task.defaultAssignee && ` · ${userLabel(r.task.defaultAssignee)}`}
                  </div>
                  <div className="flex items-center justify-between gap-3 text-neutral-500 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_button]:min-h-11">
                    {repeats(r)}
                    {workOrder(r)}
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="table">
                <thead>
                  <tr>
                    <th>Equipment</th>
                    <th>Schedule</th>
                    <th>Repeats</th>
                    <th>Next due</th>
                    <th>Work order</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.task.id} className={isPaused(r) ? "opacity-50" : ""}>
                      <td>
                        <Link href={`/assets/${r.task.asset.id}`} className="link">
                          {r.task.asset.name}
                        </Link>
                      </td>
                      <td>
                        {schedule(r.task)}
                        {r.task.defaultAssignee && <div className="mt-0.5 text-xs text-neutral-500">{userLabel(r.task.defaultAssignee)}</div>}
                      </td>
                      <td className="text-neutral-600">{repeats(r)}</td>
                      <td>{due(r)}</td>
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
