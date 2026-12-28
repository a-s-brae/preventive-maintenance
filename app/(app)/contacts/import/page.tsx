import { requirePermission } from "@/auth";
import { ImportForm } from "@/components/import-form";
import { Card, PageHeader } from "@/components/ui";
import { previewImport, runImport } from "@/lib/actions";

export default async function ImportContactsPage() {
  await requirePermission("manage");
  return (
    <>
      <PageHeader title="Import contacts" />
      <div className="grid gap-6 @4xl:grid-cols-3">
        <div className="@4xl:col-span-2">
          <Card>
            <ImportForm kind="contacts" preview={previewImport} run={runImport} listHref="/contacts" />
          </Card>
        </div>
        <Card title="How it works">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-neutral-700">
            <li>
              One row per contact, with these columns: <strong>Service</strong>, <strong>Name</strong> and <strong>Phone numbers</strong>, and if you like Contact
              person, Address and Notes.
            </li>
            <li>
              For several numbers, separate them with a semicolon: <em>Cell: (717) 555-0100; Office: (717) 555-0101</em>.
            </li>
            <li>A row with the same service and name as an existing contact updates it; the rest are added.</li>
            <li>Save as CSV, pick it here and check the preview. Nothing changes until you click Import.</li>
          </ol>
        </Card>
      </div>
    </>
  );
}
