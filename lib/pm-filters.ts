// The PM schedules page's search and filters, shared with its export so the
// file has the rows that are on screen.
import type { Prisma } from "@prisma/client";
import { getLocationTree, getPmSchedules } from "@/lib/queries";
import { tagLike } from "@/lib/tags";
import { descendantIds } from "@/lib/tree";

const SHOW = ["overdue", "soon", "paused"] as const;
export interface PmFilters {
  q?: string;
  location?: string;
  show?: (typeof SHOW)[number];
}

type Params = Record<string, string | string[] | undefined>;

export function parsePmFilters(params: Params): PmFilters {
  const text = (k: string) => (typeof params[k] === "string" ? params[k].trim() || undefined : undefined);
  return { q: text("q"), location: text("location"), show: SHOW.find((s) => s === params.show) };
}

export function pmHref(base: string, f: PmFilters): string {
  const p = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => !!e[1]));
  return p.size ? `${base}?${p}` : base;
}

/** Paused, or on equipment that isn't in use: it doesn't come due. */
export const isPaused = (r: { task: { active: boolean; asset: { status: string } } }) => !r.task.active || r.task.asset.status !== "ACTIVE";

export async function findPmSchedules(f: PmFilters) {
  const inLocation = f.location ? [...descendantIds(await getLocationTree(), f.location)] : null;
  const has = { contains: f.q, mode: "insensitive" as const };
  const where: Prisma.PmTaskWhereInput = {
    asset: { status: { not: "RETIRED" }, ...(inLocation && { locationId: { in: inLocation } }) },
    ...(f.q && {
      OR: [
        { title: has },
        { asset: { OR: [{ name: has }, ...tagLike(f.q), { category: has }, { location: { name: has } }] } },
        { defaultAssignee: { OR: [{ name: has }, { email: has }] } },
      ],
    }),
  };
  const rows = await getPmSchedules(where);
  switch (f.show) {
    case "overdue":
      return rows.filter((r) => !isPaused(r) && r.due?.status === "OVERDUE");
    case "soon":
      return rows.filter((r) => !isPaused(r) && r.due?.status === "DUE_SOON");
    case "paused":
      return rows.filter(isPaused);
    default:
      return rows;
  }
}
