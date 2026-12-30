import { currentUser } from "@/auth";
import { can } from "@/lib/permissions";
import { parseChecklist } from "@/lib/checklist";
import { csvDate, csvResponse, toCsv } from "@/lib/csv";
import { findPmSchedules, isPaused, parsePmFilters } from "@/lib/pm-filters";
import { userLabel } from "@/lib/queries";
import { describeInterval } from "@/lib/schedule";
import { PRIORITY_LABEL, woNumber } from "@/lib/work-orders";

const STATUS = { OVERDUE: "Overdue", DUE_SOON: "Due soon", OK: "OK", NO_SCHEDULE: "No schedule" } as const;

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user || user.active === false) return new Response("Sign in first", { status: 401 });
  if (!can(user.role, "view")) return new Response("Not allowed", { status: 403 });
  const rows = await findPmSchedules(parsePmFilters(Object.fromEntries(new URL(req.url).searchParams)));
  const csv = toCsv(
    ["Asset", "Asset tag", "PM", "Location", "Interval", "Status", "Next due date", "Next due meter", "Last done", "Open work order", "Priority", "Assigned to", "Checklist items", "Active"],
    rows.map(({ task, due, openWorkOrder }) => [
      task.asset.name,
      task.asset.assetTag,
      task.title,
      task.asset.location?.name,
      describeInterval(task, task.asset.meterUnit),
      due && !isPaused({ task }) ? STATUS[due.status] : "Paused",
      csvDate(due?.nextDueAt),
      due?.nextDueMeter,
      csvDate(task.lastDoneAt),
      openWorkOrder ? woNumber(openWorkOrder.number) : "",
      PRIORITY_LABEL[task.priority],
      task.defaultAssignee ? userLabel(task.defaultAssignee) : "",
      parseChecklist(task.checklist).length,
      task.active ? "Yes" : "No",
    ]),
  );
  return csvResponse(`pm-schedules-${csvDate(new Date())}.csv`, csv);
}
