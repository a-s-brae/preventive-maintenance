import { requirePermission } from "@/auth";
import { csvResponse, toCsv } from "@/lib/csv";

export async function GET() {
  await requirePermission("manage");
  return csvResponse(
    "pm-schedule-import-template.csv",
    toCsv(
      ["Asset", "Asset tag", "Schedule", "Every", "Unit", "Every (meter)", "First due", "Checklist", "Instructions", "Active"],
      [
        ["Injection press 7", "PR-007", "Weekly check", "1", "week", "", "2027-01-04", "Clean filters\nNo oil leaks (pass/fail)", "", "yes"],
        ["Injection press 7", "PR-007", "Oil change", "6", "months", "1000", "2027-02-01", "Change oil\nReplace oil filter", "Lock out and tag out first.", "yes"],
      ],
    ),
  );
}
