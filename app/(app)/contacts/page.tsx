import { requirePermission } from "@/auth";
import Link from "@/components/link";
import { MoreMenu } from "@/components/more-menu";
import { ButtonLink, Card, Empty, PageHeader } from "@/components/ui";
import { parsePhones } from "@/lib/contacts";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const me = await requirePermission("view");
  const manage = can(me.role, "manage");
  const contacts = await db.contact.findMany({ orderBy: [{ service: "asc" }, { name: "asc" }] });
  const services = [...new Set(contacts.map((c) => c.service))];

  return (
    <>
      <PageHeader title="Contacts">
        {manage && <MoreMenu items={[{ label: "Import from Excel (CSV)", href: "/contacts/import" }]} />}
        {manage && <ButtonLink href="/contacts/new">+ Contact</ButtonLink>}
      </PageHeader>
      {contacts.length === 0 ? (
        <Card>
          <Empty>No contacts yet. {manage ? "Add who to call for the building: electrician, utilities, alarm company…" : "An admin can add who to call for the building."}</Empty>
        </Card>
      ) : (
        <div className="grid gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
          {services.map((service) => (
            <Card key={service} title={service}>
              <ul className="space-y-5">
                {contacts.filter((c) => c.service === service).map((c) => (
                  <li key={c.id} id={c.id} className="scroll-mt-24">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 break-words">
                        <div className="font-medium text-ink">{c.name}</div>
                        {c.person && <div className="text-sm text-neutral-600">{c.person}</div>}
                      </div>
                      {manage && (
                        <Link href={`/contacts/${c.id}/edit`} aria-label={`Edit ${c.name}`} className="link -m-2 p-2 text-sm">
                          Edit
                        </Link>
                      )}
                    </div>
                    <ul className="mt-1">
                      {parsePhones(c.phones).map((p, i) => (
                        <li key={i}>
                          <a href={p.href} className="group flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-1 text-sm">
                            <span className="text-neutral-600">{p.label ?? "Phone"}</span>
                            <span className="font-medium whitespace-nowrap text-accent-700 tabular-nums group-hover:underline">{p.number}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                    {c.address && <p className="mt-1 text-sm break-words text-neutral-600">{c.address}</p>}
                    {c.notes && <p className="mt-1 text-sm break-words whitespace-pre-line text-neutral-600">{c.notes}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
