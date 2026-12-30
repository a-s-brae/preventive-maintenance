import Link from "@/components/link";
import { parseResults, summarize } from "@/lib/checklist";
import { formatDate } from "@/lib/forms";
import { userLabel, type WorkOrderRow } from "@/lib/queries";
import { woNumber } from "@/lib/work-orders";
import { DueLabel, Empty, WoStatusBadge } from "./ui";

/** Open work orders: what's due, with urgency. Cards on phones, a table otherwise. */
export function OpenWorkOrderList({ rows, showAsset = true, empty }: { rows: WorkOrderRow[]; showAsset?: boolean; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <>
      <ul className="divide-y divide-neutral-200/70 sm:hidden">
        {rows.map((wo) => (
          <li key={wo.id}>
            <Link href={`/work-orders/${wo.id}`} className="-mx-2 block rounded-lg px-2 py-3 transition-colors active:bg-accent-50">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0 font-medium">{wo.title}</span>
                <span className="max-w-[45%] shrink-0 text-right">
                  <Due row={wo} />
                </span>
              </div>
              <div className="mt-0.5 text-sm text-neutral-600">{showAsset ? wo.asset.name : woNumber(wo.number)}</div>
              {(wo.priority === "HIGH" || wo.status !== "OPEN" || wo.assignedTo) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-neutral-600">
                  {wo.priority === "HIGH" && <HighPriority />}
                  {wo.status !== "OPEN" && <WoStatusBadge status={wo.status} />}
                  {wo.assignedTo && <span>{userLabel(wo.assignedTo)}</span>}
                </div>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
        <table className="table">
          <thead>
            <tr>
              <th>Work order</th>
              <th>Due</th>
              <th>Status</th>
              <th>Assigned to</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((wo) => (
              <tr key={wo.id}>
                <td>
                  <Link href={`/work-orders/${wo.id}`} className="link">
                    {wo.title}
                  </Link>
                  {wo.priority === "HIGH" && (
                    <span className="ml-2">
                      <HighPriority />
                    </span>
                  )}
                  <Sub row={wo} showAsset={showAsset} />
                </td>
                <td>
                  <Due row={wo} />
                </td>
                <td>
                  <WoStatusBadge status={wo.status} />
                </td>
                <td className={wo.assignedTo ? "text-neutral-700" : "text-neutral-500"}>{userLabel(wo.assignedTo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Due({ row }: { row: WorkOrderRow }) {
  return <DueLabel status={row.due.status} date={row.dueDate} daysLeft={row.due.daysLeft} meter={row.dueMeter} meterLeft={row.due.meterLeft} meterUnit={row.asset.meterUnit} />;
}

/** The only priority worth a word in a list; the rest is on the work order. */
function HighPriority() {
  return <span className="text-xs font-semibold whitespace-nowrap text-red-700 max-sm:text-sm">High priority</span>;
}

/** The small line under a title: the equipment and the work order's number. */
function Sub({ row, showAsset }: { row: CompletedRow; showAsset: boolean }) {
  return (
    <div className="mt-0.5 text-xs text-neutral-500">
      {showAsset && (
        <>
          <Link href={`/assets/${row.asset.id}`} className="hover:text-ink hover:underline">
            {row.asset.name}
          </Link>
          {" · "}
        </>
      )}
      {woNumber(row.number)}
    </div>
  );
}

type CompletedRow = Omit<WorkOrderRow, "due">;

/** Completed work orders: the maintenance history. */
export function CompletedWorkOrderTable({ rows, showAsset = true }: { rows: CompletedRow[]; showAsset?: boolean }) {
  if (rows.length === 0) return <Empty>No completed work yet.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Work order</th>
            <th>Done</th>
            <th>By</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((wo) => {
            const s = summarize(parseResults(wo.checklistResults));
            const skipped = s.total - s.answered;
            return (
              <tr key={wo.id}>
                <td>
                  <Link href={`/work-orders/${wo.id}`} className="link">
                    {wo.title}
                  </Link>
                  <Sub row={wo} showAsset={showAsset} />
                </td>
                <td className="whitespace-nowrap">{formatDate(wo.completedAt)}</td>
                <td className="text-neutral-600">{userLabel(wo.completedBy)}</td>
                <td className="max-w-xs text-neutral-600">
                  {/* A checklist that went fine needs no words. */}
                  {s.failed > 0 && <div className="font-medium text-red-700">{s.failed === 1 ? "1 problem" : `${s.failed} problems`} found</div>}
                  {skipped > 0 && <div className="text-amber-700">{skipped === 1 ? "1 check" : `${skipped} checks`} skipped</div>}
                  {wo.completionNotes && <div className="line-clamp-2">{wo.completionNotes}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
