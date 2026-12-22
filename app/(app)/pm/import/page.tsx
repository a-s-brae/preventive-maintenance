import { requirePermission } from "@/auth";
import { previewImport, runImport } from "@/lib/actions";
import { ImportForm } from "@/components/import-form";
import { Card, PageHeader } from "@/components/ui";

export default async function ImportSchedulesPage() {
  await requirePermission("manage");
  return (
    <>
      <PageHeader title="Import PM schedules" />
      <div className="grid gap-6 @4xl:grid-cols-3">
        <div className="@4xl:col-span-2">
          <Card>
            <ImportForm kind="schedules" preview={previewImport} run={runImport} listHref="/pm" />
          </Card>
        </div>
        <Card title="How it works">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-neutral-700">
            <li>
              Add the equipment first. Then start from the <a href="/pm/import/template" className="link">template</a>.
            </li>
            <li>
              One row per schedule. <strong>Asset</strong> is the machine’s name or asset tag, and <strong>Schedule</strong> is what the work is called.
            </li>
            <li>
              How often: <strong>Every</strong> and <strong>Unit</strong> (6, months), <strong>Every (meter)</strong> (500, in the machine’s own hours or miles), or
              both for whichever comes first. <strong>First due</strong> is the first calendar date.
            </li>
            <li>
              <strong>Checklist</strong> has one item per line in the cell (Alt+Enter in Excel; Ctrl+Option+Return on a Mac). End a line with “(pass/fail)” for an inspection result.
            </li>
            <li>
              <strong>Active</strong> “no” adds the schedule paused, so it makes no work orders until you turn it on.
            </li>
            <li>A schedule with the same name on the same machine is updated; the rest are added.</li>
            <li>Save as CSV, pick it here and check the preview. Nothing changes until you click Import.</li>
          </ol>
        </Card>
      </div>
    </>
  );
}
