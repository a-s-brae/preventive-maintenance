import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { ContactForm } from "@/components/contact-form";
import { ConfirmButton } from "@/components/form";
import { Card, PageHeader } from "@/components/ui";
import { deleteContact, saveContact } from "@/lib/actions";
import { db } from "@/lib/db";
import { contactServices } from "@/lib/queries";

export default async function EditContactPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("manage");
  const { id } = await params;
  const [contact, services] = await Promise.all([db.contact.findUnique({ where: { id } }), contactServices()]);
  if (!contact) notFound();
  return (
    <>
      <PageHeader title={`Edit ${contact.name}`}>
        <ConfirmButton action={deleteContact.bind(null, id)} message={`Delete ${contact.name} from the contacts?`} className="btn-danger">
          Delete contact
        </ConfirmButton>
      </PageHeader>
      <Card>
        <ContactForm action={saveContact.bind(null, id)} contact={contact} services={services} />
      </Card>
    </>
  );
}
