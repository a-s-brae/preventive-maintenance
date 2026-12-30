// Equipment tags: AS-0001, AS-0002… The app hands them out, so they are always
// written the same way, and a number is never used twice, even after the
// machine is removed or deleted (the counter only goes up).
import type { Prisma } from "@prisma/client";

export const formatTag = (n: number) => `AS-${String(n).padStart(4, "0")}`;

/** The number in a tag however it's typed: "AS-0014", "as 14", "AS14". Null if it isn't one of ours. */
export function tagNumber(s: string): number | null {
  const m = /^\s*as[-\s]*0*(\d{1,9})\s*$/i.exec(s);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** For comparing tags: the same for every way of typing one. */
export function tagKey(s: string): string {
  const n = tagNumber(s);
  return (n ? formatTag(n) : s.normalize("NFC").trim().replace(/\s+/g, " ")).toLowerCase();
}

/** Search conditions for a tag: part of one, an old one, or one typed another way ("AS-14"). */
export function tagLike(q: string) {
  const has = { contains: q, mode: "insensitive" as const };
  const n = tagNumber(q);
  return [{ assetTag: has }, { oldTag: has }, ...(n ? [{ assetTag: formatTag(n) }] : [])];
}

/** Finds the machine a tag is for: the one that has it now, else the one that had it before. */
export function tagFinder<T extends { assetTag: string | null; oldTag?: string | null }>(assets: T[]): (tag: string) => T | undefined {
  const byTag = new Map<string, T>();
  for (const a of assets) if (a.oldTag) byTag.set(tagKey(a.oldTag), a);
  for (const a of assets) if (a.assetTag) byTag.set(tagKey(a.assetTag), a);
  return (tag) => byTag.get(tagKey(tag));
}

/** The next tag. Two people saving at once wait for each other here. */
export async function takeTag(tx: Prisma.TransactionClient): Promise<string> {
  const { last } = await tx.tagCounter.update({ where: { id: 1 }, data: { last: { increment: 1 } } });
  return formatTag(last);
}

interface Tagged {
  id: string;
  name: string;
  assetTag: string | null;
}

/** New tags for the machines that have none, or an old one, in name order. */
export function planTags<T extends Tagged>(assets: T[], last: number): (T & { newTag: string })[] {
  return assets
    .filter((a) => {
      const n = tagNumber(a.assetTag ?? "");
      return !n || a.assetTag !== formatTag(n);
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }) || (a.id < b.id ? -1 : 1))
    .map((a, i) => ({ ...a, newTag: formatTag(last + 1 + i) }));
}

/** What a list of new tags says, to check that it's still the one on screen. */
export const planCheck = (plan: ReturnType<typeof planTags>) => plan.map((p) => `${p.id}:${p.assetTag ?? ""}:${p.newTag}`).join("|");

/** The list for the page that hands them out. Removed equipment keeps the tag it had. */
export async function tagPlan(tx: Prisma.TransactionClient) {
  const { last } = await tx.tagCounter.findUniqueOrThrow({ where: { id: 1 } });
  const assets = await tx.asset.findMany({ where: { status: { not: "RETIRED" } }, select: { id: true, name: true, assetTag: true, location: { select: { name: true } } } });
  return planTags(assets, last);
}
