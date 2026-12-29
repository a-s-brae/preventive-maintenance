import { requirePermission } from "@/auth";
import { FolderUpload } from "@/components/folder-upload";
import { Card, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";

export default async function AttachDocumentsPage() {
  await requirePermission("manage");
  const assets = await db.asset.findMany({ where: { status: { not: "RETIRED" } }, select: { id: true, name: true, assetTag: true, attachments: { select: { fileName: true } } } });
  return (
    <>
      <PageHeader title="Attach documents" />
      <div className="grid gap-6 @4xl:grid-cols-3">
        <div className="@4xl:col-span-2">
          <Card>
            <FolderUpload assets={assets.map(({ attachments, ...a }) => ({ ...a, files: attachments.map((f) => f.fileName) }))} />
          </Card>
        </div>
        <Card title="How it works">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-neutral-700">
            <li>Add the equipment first.</li>
            <li>
              Make one folder with a <strong>subfolder for each machine</strong>, named exactly like the machine or its asset tag, and put its
              documents inside.
            </li>
            <li>PDFs, photos and Word documents (.docx), up to 40 MB each.</li>
            <li>Pick the folder and check where each file goes. Nothing is attached until you click Attach.</li>
            <li>Files a machine already has are skipped, so you can pick the same folder again.</li>
          </ol>
          <p className="mt-3 text-sm text-neutral-700">Everything lands on the machine’s Files tab.</p>
        </Card>
      </div>
    </>
  );
}
