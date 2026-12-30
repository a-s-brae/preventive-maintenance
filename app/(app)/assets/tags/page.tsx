import { requirePermission } from "@/auth";
import { ActionForm, SubmitButton } from "@/components/form";
import { ButtonLink, Card, Empty, PageHeader } from "@/components/ui";
import { giveTags } from "@/lib/actions";
import { db } from "@/lib/db";
import { planCheck, tagPlan } from "@/lib/tags";

export const dynamic = "force-dynamic";

/** Tags for machines that have none, or one from before the app gave them out. */
export default async function GiveTagsPage() {
  await requirePermission("manage");
  const plan = await tagPlan(db);
  const count = `${plan.length} ${plan.length === 1 ? "tag" : "tags"}`;
  return (
    <>
      <PageHeader title="Give out tags">
        <ButtonLink href="/print/labels" variant="secondary">
          Print QR labels
        </ButtonLink>
      </PageHeader>
      <Card>
        {plan.length === 0 ? (
          <Empty>Every machine has its tag. New ones get theirs when you add them.</Empty>
        ) : (
          <>
            <p className="mb-4 text-sm text-neutral-600">Nothing changes until you press the button. Old tags are kept, and searching for one still finds the machine.</p>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Equipment</th>
                    <th>Tag now</th>
                    <th>New tag</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.map((a) => (
                    <tr key={a.id}>
                      <td className="font-medium text-ink">
                        {a.name}
                        {a.location && <div className="mt-0.5 text-xs font-normal text-neutral-500">{a.location.name}</div>}
                      </td>
                      <td className="text-neutral-600">{a.assetTag ?? "None"}</td>
                      <td className="font-medium whitespace-nowrap text-ink">{a.newTag}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ActionForm action={giveTags} className="mt-4 space-y-4">
              <input type="hidden" name="check" value={planCheck(plan)} />
              <SubmitButton>Give out {count}</SubmitButton>
            </ActionForm>
          </>
        )}
      </Card>
    </>
  );
}
