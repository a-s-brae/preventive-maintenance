import { requirePermission } from "@/auth";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/actions";
import { getAssetTree, getLocationTree } from "@/lib/queries";
import { RequestForm } from "@/components/request-forms";
import { Card, PageHeader } from "@/components/ui";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ assetId?: string }> }) {
  await requirePermission("report");
  const [{ assetId }, assets, locations] = await Promise.all([searchParams, getAssetTree(), getLocationTree()]);
  // Say, from a QR label still on it.
  const removed = assetId && !assets.some((a) => a.id === assetId) ? await db.asset.findUnique({ where: { id: assetId }, select: { name: true } }) : null;
  return (
    <>
      <PageHeader title="Report a problem" />
      {removed && (
        <p className="notice notice-amber mb-5">
          <strong>{removed.name} is marked as removed.</strong> If it&apos;s still in use, say so in the details, and whether it&apos;s down. Leave the equipment blank.
        </p>
      )}
      <Card>
        <RequestForm action={createRequest} assets={assets} locations={locations} defaultAssetId={assetId} canBeDown={!removed} />
      </Card>
    </>
  );
}
