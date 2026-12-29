import { requirePermission } from "@/auth";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { deleteAsset, removeEquipment } from "@/lib/actions";
import { getAssetTree } from "@/lib/queries";
import { deleteWarning } from "@/lib/removal";
import { descendantIds } from "@/lib/tree";
import { ConfirmButton } from "@/components/form";
import { RemoveForm } from "@/components/remove-form";
import { Card, PageHeader } from "@/components/ui";

export default async function RemoveEquipmentPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("manage");
  const { id } = await params;
  const asset = await db.asset.findUnique({ where: { id } });
  if (!asset) notFound();
  if (asset.status === "RETIRED") redirect(`/assets/${id}`);
  const tree = await getAssetTree(true);
  const ids = descendantIds(tree, id);
  const below = tree.filter((a) => a.id !== id && ids.has(a.id) && a.status !== "RETIRED");
  const about = { assetId: { in: [id, ...below.map((a) => a.id)] } };
  const [open, requests] = await Promise.all([
    db.workOrder.count({ where: { ...about, status: { not: "COMPLETE" } } }),
    db.request.count({ where: { ...about, status: "PENDING" } }),
  ]);
  const its = below.length ? "Unfinished work on it and what goes with it" : "Its unfinished work";
  return (
    <>
      <PageHeader title={`Remove ${asset.name}`} />
      <div className="grid gap-6 @4xl:grid-cols-3">
        <div className="@4xl:col-span-2">
          <Card title="Sold it, or got rid of it">
            <RemoveForm action={removeEquipment.bind(null, id)} below={below} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="What this does">
            <ul className="list-disc space-y-2 pl-5 text-sm text-neutral-700">
              <li>It leaves the equipment list, and its PM schedules stop making work orders.</li>
              {open > 0 && (
                <li>
                  {its} ({open} {open === 1 ? "work order" : "work orders"}) no longer counts as open or overdue.
                </li>
              )}
              <li>If it&apos;s marked down or someone&apos;s timer is running on it, that ends.</li>
              {requests > 0 && (
                <li>
                  {requests} {requests === 1 ? "request" : "requests"} about it still {requests === 1 ? "needs" : "need"} a review, under Requests.
                </li>
              )}
              <li>Its history, files and costs are kept, for audits and reports.</li>
              <li>You can put it back: Equipment → Show removed.</li>
            </ul>
          </Card>
          <Card title="Added by mistake?">
            <p className="mb-3 text-sm text-neutral-700">Deleting wipes it for good, with its PM schedules, work orders, files and history. Don’t use this for equipment you really had.</p>
            <ConfirmButton
              action={deleteAsset.bind(null, id)}
              message={deleteWarning(asset.name)}
            >
              Delete for good
            </ConfirmButton>
          </Card>
        </div>
      </div>
    </>
  );
}
