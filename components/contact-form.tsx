"use client";

import type { Contact } from "@prisma/client";
import type { FormState } from "@/lib/forms";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

export function ContactForm({ action, contact, services }: { action: Action; contact?: Contact; /** Services already in use, offered as you type. */ services: string[] }) {
  return (
    <ActionForm action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Service *">
          <input name="service" required maxLength={200} list="services" defaultValue={contact?.service} className="input" placeholder="e.g. Electrician, Water company" />
        </Field>
        <Field label="Name *" hint="The company, or the person if there’s no company">
          <input name="name" required maxLength={200} defaultValue={contact?.name} className="input" />
        </Field>
        <Field label="Contact person" hint="Who to ask for">
          <input name="person" defaultValue={contact?.person ?? ""} className="input" />
        </Field>
        <Field label="Address">
          <input name="address" defaultValue={contact?.address ?? ""} className="input" />
        </Field>
      </div>
      <datalist id="services">
        {services.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <Field label="Phone numbers *" hint="One per line. Add a label in front if there’s more than one.">
        <textarea name="phones" required rows={3} maxLength={500} defaultValue={contact?.phones} className="input" placeholder={"Office: (717) 555-0100\nAfter hours: (717) 555-0101"} />
      </Field>
      <Field label="Notes">
        <textarea name="notes" rows={2} defaultValue={contact?.notes ?? ""} className="input" placeholder="Account number, hours…" />
      </Field>
      <SubmitButton>{contact ? "Save changes" : "Add contact"}</SubmitButton>
    </ActionForm>
  );
}
