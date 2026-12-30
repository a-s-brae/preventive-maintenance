import Link from "@/components/link";
import { requirePermission } from "@/auth";
import { filtersHref, loadCompletedWorkOrders, loadOpenWorkOrders, parseFilters, PRIORITY_FILTERS, type WorkOrderFilters } from "@/lib/work-order-filters";
import { PRIORITY_LABEL, STATUS_LABEL, TYPE_LABEL } from "@/lib/work-orders";
import { MoreMenu } from "@/components/more-menu";
import { WorkOrderTabs } from "@/components/section-tabs";
import { CompletedWorkOrderTable, OpenWorkOrderList } from "@/components/work-order-table";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";

export const dynamic = "force-dynamic";

const BASE = "/work-orders";

export default async function WorkOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission("view");
  const f = parseFilters(await searchParams);
  const open = f.view !== "complete";
  const rows = open ? await loadOpenWorkOrders(f, user.id) : await loadCompletedWorkOrders(f, 200);
  const filtered = !!(f.q || f.type || f.status || f.priority || f.due);

  // The less-used filters stay folded away unless one of them is on.
  const moreActive = !!f.type || (!!f.priority && f.priority !== "HIGH") || !!f.status;
  const chip = (label: string, change: Partial<WorkOrderFilters>, active: boolean) => (
    <Chip key={label} href={filtersHref(BASE, f, change)} active={active}>
      {label}
    </Chip>
  );

  return (
    <>
      <PageHeader title="Work orders">
        <MoreMenu items={[{ label: "Export to Excel (CSV)", href: filtersHref(`${BASE}/export`, f), download: true }]} />
        <ButtonLink href="/work-orders/new">+ Work order</ButtonLink>
      </PageHeader>
      <WorkOrderTabs active={f.view} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form role="search" className="w-full sm:w-72">
          {Object.entries(f).map(([k, v]) => (k !== "q" && v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
          <input name="q" type="search" defaultValue={f.q} placeholder="Search work orders…" aria-label="Search work orders" className="input" />
        </form>
        {open && (
          <>
            {chip("Overdue", { due: f.due === "overdue" ? undefined : "overdue" }, f.due === "overdue")}
            {chip("Due this week", { due: f.due === "soon" ? undefined : "soon" }, f.due === "soon")}
          </>
        )}
        {chip("High priority", { priority: f.priority === "HIGH" ? undefined : "HIGH" }, f.priority === "HIGH")}
        <details className="group text-sm" open={moreActive}>
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg px-2 py-1.5 text-neutral-600 transition-colors select-none hover:bg-neutral-900/6 hover:text-ink max-md:min-h-11 pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            <Icon name="chevronRight" className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            More filters
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2 card p-4">
            <span className="text-xs text-neutral-500">Type</span>
            {(["PM", "REPAIR", "INSPECTION"] as const).map((t) => chip(TYPE_LABEL[t], { type: f.type === t ? undefined : t }, f.type === t))}
            <span className="ml-2 text-xs text-neutral-500">Priority</span>
            {PRIORITY_FILTERS.filter((p) => p !== "HIGH").map((p) => chip(PRIORITY_LABEL[p], { priority: f.priority === p ? undefined : p }, f.priority === p))}
            {open && (
              <>
                <span className="ml-2 text-xs text-neutral-500">Status</span>
                {(["OPEN", "IN_PROGRESS", "ON_HOLD"] as const).map((s) => chip(STATUS_LABEL[s], { status: f.status === s ? undefined : s }, f.status === s))}
              </>
            )}
          </div>
        </details>
        {filtered && (
          <Link href={filtersHref(BASE, { view: f.view })} className="link text-sm">
            Clear filters
          </Link>
        )}
      </div>

      <Card>
        {open ? (
          <OpenWorkOrderList
            rows={rows as Awaited<ReturnType<typeof loadOpenWorkOrders>>}
            empty={
              filtered
                ? "No work orders match these filters."
                : f.view === "mine"
                  ? "Nothing assigned to you right now."
                  : "No open work orders. They show up here when maintenance comes due or a request is approved."
            }
          />
        ) : (
          <CompletedWorkOrderTable rows={rows} />
        )}
        {!open && rows.length === 200 && (
          <p className="mt-3 text-xs text-neutral-500">
            The latest 200.{" "}
            <Link href="/history" className="link">
              See all completed work
            </Link>
          </p>
        )}
      </Card>
    </>
  );
}

/** A filter you switch on and off. */
function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-pressed={active} className="chip">
      {children}
    </Link>
  );
}
