import { requirePermission } from "@/auth";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { deleteAsset, saveAsset } from "@/lib/actions";
import { getAssetTree, getLocationTree } from "@/lib/queries";
import { deleteWarning } from "@/lib/removal";
import { descendantIds, flattenTree } from "@/lib/tree";
import { AssetForm } from "@/components/asset-form";
import { ConfirmButton } from "@/components/form";
import { ButtonLink, Card, PageHeader } from "@/components/ui";

export default async function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("manage");
  const { id } = await params;
  const [asset, locations, tree] = await Promise.all([db.asset.findUnique({ where: { id } }), getLocationTree(), getAssetTree(true)]);
  if (!asset) notFound();
  // It can't sit under itself or anything below it. Its own parent stays in the list if it was removed.
  const own = descendantIds(tree, asset.id);
  return (
    <>
      <PageHeader title={`Edit ${asset.name}`}>
        {asset.status === "RETIRED" ? (
          <ConfirmButton action={deleteAsset.bind(null, asset.id)} message={deleteWarning(asset.name)}>
            Delete for good
          </ConfirmButton>
        ) : (
          <ButtonLink href={`/assets/${asset.id}/remove`} variant="secondary">
            Remove equipment
          </ButtonLink>
        )}
      </PageHeader>
      <Card>
        <AssetForm action={saveAsset.bind(null, asset.id)} asset={asset} locations={locations} parents={flattenTree(tree.filter((a) => !own.has(a.id) && (a.status !== "RETIRED" || a.id === asset.parentId)))} />
      </Card>
    </>
  );
}
