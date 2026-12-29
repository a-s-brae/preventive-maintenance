import { currentUser } from "@/auth";
import { ASSET_STATUS_LABEL } from "@/lib/work-orders";
import { can } from "@/lib/permissions";
import { csvDate, csvResponse, toCsv } from "@/lib/csv";
import { db } from "@/lib/db";
import { getLocationTree } from "@/lib/queries";
import { pathLabel } from "@/lib/tree";

export async function GET() {
  const user = await currentUser();
  if (!user || user.active === false) return new Response("Sign in first", { status: 401 });
  if (!can(user.role, "view")) return new Response("Not allowed", { status: 403 });
  const assets = await db.asset.findMany({
    orderBy: { name: "asc" },
    include: { location: true, parent: true, downtimes: { where: { endedAt: null }, take: 1 }, _count: { select: { tasks: { where: { active: true } }, workOrders: { where: { status: { not: "COMPLETE" } } } } } },
  });
  // Full location paths and parent tags, so the file can be edited and imported back.
  const locations = await getLocationTree();
  const csv = toCsv(
    ["Name", "Asset tag", "Category", "Location", "Parent asset", "Down", "Manufacturer", "Model", "Serial number", "Status", "Meter", "Meter unit", "Meter updated", "Active PM schedules", "Open work orders", "Notes"],
    assets.map((a) => [
      a.name,
      a.assetTag,
      a.category,
      pathLabel(locations.find((l) => l.id === a.locationId)),
      a.parent ? (a.parent.assetTag ?? a.parent.name) : "",
      a.downtimes.length ? "Yes" : "No",
      a.manufacturer,
      a.model,
      a.serialNumber,
      ASSET_STATUS_LABEL[a.status].toLowerCase(),
      a.currentMeter,
      a.meterUnit,
      csvDate(a.meterUpdatedAt),
      a.status === "RETIRED" ? 0 : a._count.tasks,
      a.status === "RETIRED" ? 0 : a._count.workOrders,
      a.notes,
    ]),
  );
  return csvResponse(`assets-${csvDate(new Date())}.csv`, csv);
}
