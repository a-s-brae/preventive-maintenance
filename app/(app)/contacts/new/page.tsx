import { requirePermission } from "@/auth";
import { ContactForm } from "@/components/contact-form";
import { Card, PageHeader } from "@/components/ui";
import { saveContact } from "@/lib/actions";
import { contactServices } from "@/lib/queries";

export default async function NewContactPage() {
  await requirePermission("manage");
  return (
    <>
      <PageHeader title="New contact" />
      <Card>
        <ContactForm action={saveContact.bind(null, null)} services={await contactServices()} />
      </Card>
    </>
  );
}
