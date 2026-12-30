import { requirePermission } from "@/auth";
import { csvResponse, toCsv } from "@/lib/csv";

export async function GET() {
  await requirePermission("manage");
  return csvResponse(
    "asset-import-template.csv",
    toCsv(
      ["Name", "Category", "Location", "Parent asset", "Manufacturer", "Model", "Serial number", "Status", "Meter", "Meter unit", "Notes"],
      [
        ["Injection press 7", "Molding", "Main plant › Molding › Line 3", "", "Engel", "victory 120", "SN-12345", "active", "18250", "hours", ""],
        ["Press 7 mold chiller", "Utilities", "Main plant › Molding › Line 3", "Injection press 7", "Thermal Care", "", "", "active", "", "", ""],
      ],
    ),
  );
}
