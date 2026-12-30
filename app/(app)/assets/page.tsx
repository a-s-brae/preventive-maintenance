import { requirePermission } from "@/auth";
import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getLocationTree } from "@/lib/queries";
import { compareDue, computeDue } from "@/lib/schedule";
import { tagLike } from "@/lib/tags";
import { descendantIds, flattenTree } from "@/lib/tree";
import { ASSET_STATUS_LABEL } from "@/lib/work-orders";
import { AutoSubmitSelect } from "@/components/auto-submit";
import { MoreMenu } from "@/components/more-menu";
import { EquipmentTabs } from "@/components/section-tabs";
import { TreeOptions } from "@/components/tree-select";
import { ButtonLink, Card, DownBadge, Empty, PageHeader, StatusBadge } from "@/components/ui";
import { Icon } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function AssetsPage({ searchParams }: { searchParams: Promise<{ q?: string; all?: string; location?: string; down?: string }> }) {
  const me = await requirePermission("view");
  const { q: rawQ, all, location, down } = await searchParams;
  const q = rawQ?.trim();
  const locations = await getLocationTree();
  const inLocation = location ? [...descendantIds(locations, location)] : null;

  const where: Prisma.AssetWhereInput = {
    ...(all ? {} : { status: { not: "RETIRED" } }),
    ...(inLocation && { locationId: { in: inLocation } }),
    ...(down && { downtimes: { some: { endedAt: null } } }),
    ...(q && {
      OR: [
        ...(["name", "category", "manufacturer", "model", "serialNumber"] as const).map((f) => ({ [f]: { contains: q, mode: "insensitive" as const } })),
        ...tagLike(q),
        { location: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
  };
  const assets = await db.asset.findMany({
    where,
    include: {
      location: true,
      tasks: { where: { active: true } },
      downtimes: { where: { endedAt: null }, take: 1 },
      _count: { select: { workOrders: { where: { status: { not: "COMPLETE" } } } } },
    },
  });
  // A tree while browsing; a flat list while searching or filtering (parents may be filtered out).
  const flat = !!(q || down);
  const rows = flat
    ? [...assets].sort((a, b) => a.name.localeCompare(b.name)).map((a) => ({ ...a, depth: 0 }))
    : flattenTree(assets);

  // Room for photos once the first one is in.
  const photos = rows.some((a) => a.photoId);

  const qs = (change: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q, all, location, down, ...change }).filter((e): e is [string, string] => !!e[1]));
    return `/assets${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Equipment">
        <MoreMenu
          items={[
            ...(can(me.role, "manage") ? [{ label: "Import from Excel (CSV)", href: "/assets/import" }, { label: "Attach documents from a folder", href: "/assets/documents" }, { label: "Give out tags", href: "/assets/tags" }] : []),
            { label: "Export to Excel (CSV)", href: "/assets/export", download: true },
            { label: "Print QR labels", href: `/print/labels${location ? `?location=${location}` : ""}`, newTab: true },
          ]}
        />
        {can(me.role, "manage") && <ButtonLink href={`/assets/new${location ? `?locationId=${location}` : ""}`}>+ Equipment</ButtonLink>}
      </PageHeader>
      <EquipmentTabs active="assets" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form key={`${q ?? ""}|${location ?? ""}`} role="search" className="flex w-full flex-wrap gap-2 sm:w-auto">
          <input name="q" type="search" defaultValue={q} placeholder="Search equipment…" aria-label="Search equipment" className="input sm:w-64" />
          <AutoSubmitSelect name="location" defaultValue={location ?? ""} aria-label="Location" className="input w-auto max-w-xs">
            <option value="">All locations</option>
            <TreeOptions options={locations} />
          </AutoSubmitSelect>
          {down && <input type="hidden" name="down" value="1" />}
          {all && <input type="hidden" name="all" value="1" />}
        </form>
        <Link
          href={qs({ down: down ? undefined : "1" })}
          aria-pressed={!!down}
          className="chip"
        >
          Down now
        </Link>
        <Link
          href={qs({ all: all ? undefined : "1" })}
          aria-pressed={!!all}
          className="chip"
        >
          Show removed
        </Link>
        {(q || location || down || all) && (
          <Link href="/assets" className="link text-sm">
            Clear filters
          </Link>
        )}
      </div>
      <Card>
        {rows.length === 0 ? (
          <Empty>
            {q || location || down || all ? "No equipment matches." : "No equipment yet. Add your first machine, or import a list from Excel (More → Import)."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Equipment</th>
                  <th className="max-lg:hidden">Location</th>
                  <th className="max-lg:hidden">Tag</th>
                  <th>Maintenance</th>
                  <th className="max-sm:hidden">Open work</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const worst = a.tasks.map((t) => computeDue(t, a.currentMeter)).sort(compareDue)[0];
                  return (
                    <tr key={a.id}>
                      <td>
                        <div className="flex items-start" style={{ paddingLeft: `${a.depth * 1.25}rem` }}>
                          {a.depth > 0 && <Icon name="branch" className="mt-0.5 mr-1.5 size-4 text-neutral-400" />}
                          {photos && (
                            <span className="mr-3 flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-neutral-900/5 text-neutral-400">
                              {a.photoId ? (
                                // eslint-disable-next-line @next/next/no-img-element -- served by our own auth-checked route
                                <img src={`/files/${a.photoId}?small`} alt="" loading="lazy" className="size-full object-cover" />
                              ) : (
                                <Icon name="cube" className="size-5" />
                              )}
                            </span>
                          )}
                          <div className="min-w-0">
                            <Link href={`/assets/${a.id}`} className="link">
                              {a.name}
                            </Link>
                            {a.status !== "RETIRED" && a.downtimes.length > 0 && (
                              <span className="ml-2">
                                <DownBadge />
                              </span>
                            )}
                            {(a.location || a.assetTag) && (
                              <div className="mt-0.5 text-xs text-neutral-500 lg:hidden">{[a.location?.name, a.assetTag].filter(Boolean).join(" · ")}</div>
                            )}
                            {a.status !== "RETIRED" && a._count.workOrders > 0 && <div className="mt-0.5 text-xs text-neutral-500 sm:hidden">{a._count.workOrders} open work {a._count.workOrders === 1 ? "order" : "orders"}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="text-neutral-600 max-lg:hidden">{a.location?.name}</td>
                      <td className="whitespace-nowrap text-neutral-600 max-lg:hidden">{a.assetTag}</td>
                      <td>
                        {a.status !== "ACTIVE" ? (
                          <span className="text-xs text-neutral-500">{ASSET_STATUS_LABEL[a.status]}</span>
                        ) : (
                          <StatusBadge status={worst?.status ?? "NO_SCHEDULE"} />
                        )}
                      </td>
                      <td className="tabular-nums max-sm:hidden">{(a.status !== "RETIRED" && a._count.workOrders) || ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-neutral-500">
          {rows.length} {rows.length === 1 ? "machine" : "machines"}
        </p>
      </Card>
    </>
  );
}
