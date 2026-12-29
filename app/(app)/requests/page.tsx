import Link from "@/components/link";
import type { RequestStatus } from "@prisma/client";
import { requirePermission } from "@/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/downtime";
import { userLabel } from "@/lib/queries";
import { woNumber } from "@/lib/work-orders";
import { ButtonLink, Card, DownBadge, Empty, PageHeader, RequestStatusBadge, Tabs } from "@/components/ui";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "pending", label: "Waiting for review", status: "PENDING" },
  { key: "approved", label: "Approved", status: "APPROVED" },
  { key: "rejected", label: "Rejected", status: "REJECTED" },
  { key: "all", label: "All", status: null },
] as const;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requirePermission("report");
  // Requesters only see the problems they reported.
  const mine = can(user.role, "view") ? {} : { requestedById: user.id };
  const { view: rawView } = await searchParams;
  const view = VIEWS.find((v) => v.key === rawView) ?? (can(user.role, "view") ? VIEWS[0] : VIEWS[3]);
  const [requests, counts] = await Promise.all([
    db.request.findMany({
      where: { ...mine, ...(view.status ? { status: view.status } : {}) },
      orderBy: { createdAt: view.status === "PENDING" ? "asc" : "desc" },
      take: 200,
      include: { asset: true, location: true, requestedBy: true, workOrder: true },
    }),
    db.request.groupBy({ by: ["status"], where: mine, _count: true }),
  ]);
  const countOf = (s: RequestStatus | null) => (s ? (counts.find((c) => c.status === s)?._count ?? 0) : counts.reduce((n, c) => n + c._count, 0));

  return (
    <>
      <PageHeader title={can(user.role, "view") ? "Requests" : "My requests"}>
        <ButtonLink href="/requests/new">Report a problem</ButtonLink>
      </PageHeader>
      <Tabs
        label="Request views"
        active={view.key}
        tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: v.key === "pending" ? "/requests" : `/requests?view=${v.key}`, count: countOf(v.status) }))}
      />
      <Card>
        {requests.length === 0 ? (
          <Empty>
            {view.key !== "pending" ? "No requests here." : "Nothing waiting for review."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th className="max-sm:hidden">Reported</th>
                  {/* Each of the other tabs is one status. */}
                  {!view.status && <th>Status</th>}
                  {view.key !== "pending" && view.key !== "rejected" && <th>Work order</th>}
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/requests/${r.id}`} className="link">
                        {r.title}
                      </Link>
                      {r.assetDown && (
                        <span className="ml-2">
                          <DownBadge />
                        </span>
                      )}
                      {r.priority === "HIGH" && <span className="ml-2 text-xs font-semibold whitespace-nowrap text-red-700">High priority</span>}
                      <div className="mt-0.5 text-xs text-neutral-500">{r.asset?.name ?? r.location?.name ?? "No equipment given"}</div>
                      <div className="mt-0.5 text-xs text-neutral-500 sm:hidden">
                        {formatDateTime(r.createdAt)}
                        {r.requestedBy && r.requestedById !== user.id && ` · ${userLabel(r.requestedBy)}`}
                      </div>
                    </td>
                    <td className="text-neutral-600 max-sm:hidden">
                      <span className="whitespace-nowrap">{formatDateTime(r.createdAt)}</span>
                      {r.requestedBy && r.requestedById !== user.id && <div className="mt-0.5 text-xs text-neutral-500">{userLabel(r.requestedBy)}</div>}
                    </td>
                    {!view.status && (
                      <td>
                        <RequestStatusBadge status={r.status} />
                      </td>
                    )}
                    {view.key !== "pending" && view.key !== "rejected" && (
                      <td>
                        {r.workOrder && (
                          <Link href={`/work-orders/${r.workOrder.id}`} className="link">
                            {woNumber(r.workOrder.number)}
                          </Link>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
