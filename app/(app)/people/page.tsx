import Link from "@/components/link";
import type { Role } from "@prisma/client";
import { requirePermission } from "@/auth";
import { db } from "@/lib/db";
import { addPerson, invitePerson, sendDigestNow, setPersonPassword, updatePerson } from "@/lib/actions";
import { formatDate } from "@/lib/forms";
import { inviteExpiries } from "@/lib/invites";
import { emailConfigured } from "@/lib/mailer";
import { ROLE_HELP, ROLE_LABEL } from "@/lib/permissions";
import { AddPersonForm, InviteForm, SetPasswordForm } from "@/components/password-forms";
import { Avatar, displayName } from "@/components/avatar";
import { Icon } from "@/components/icons";
import { PersonForm } from "@/components/person-form";
import { Card, PageHeader } from "@/components/ui";
import { ButtonForm, SubmitButton } from "@/components/form";

export const dynamic = "force-dynamic";

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; skipped?: string; error?: string; added?: string; invited?: string; passwordSet?: string }>;
}) {
  const me = await requirePermission("people");
  const sp = await searchParams;
  const [people, passwords, invites] = await Promise.all([
    db.user.findMany({ orderBy: [{ active: "desc" }, { role: "asc" }, { email: "asc" }] }),
    db.password.findMany({ select: { userId: true } }),
    inviteExpiries(),
  ]);
  const hasPassword = new Set(passwords.map((p) => p.userId));
  return (
    <>
      <PageHeader title="People" />
      <p className="-mt-3 mb-6 max-w-3xl text-sm text-neutral-600">
        Everyone who can sign in appears here, each with their own password. New people start as <strong>Requesters</strong> —
        make maintenance staff Technicians, and supervisors Admins. Open a person to change them or set their password.
      </p>
      {(sp.added || sp.invited || sp.passwordSet) && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">
          {sp.invited ? "Invite sent. The link in it works for 7 days." : sp.added ? "Added. Give them their starting password; they can change it on their Account page." : "Password saved. They've been signed out everywhere else."}
        </p>
      )}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
          <div key={r} className="rounded-2xl bg-surface p-4 text-sm">
            <div className="font-medium">
              {ROLE_LABEL[r]} <span className="text-neutral-500">· {people.filter((p) => p.role === r && p.active).length}</span>
            </div>
            <div className="mt-1 text-xs text-neutral-600">{ROLE_HELP[r]}</div>
          </div>
        ))}
      </div>
      <Card>
        <div className="-my-3 divide-y divide-neutral-200/70">
          {people.map((p) => {
            // Signed in lately and still a requester: probably waiting for a role.
            const isNew = p.active && p.role === "REQUESTER" && p.createdAt.getTime() > Date.now() - 14 * 86_400_000;
            const expires = invites.get(p.id);
            const invite = !expires ? null : expires > new Date() ? `Invited, link works until ${formatDate(expires)}` : "Invite expired";
            return (
              <details key={p.id} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg py-2 [&::-webkit-details-marker]:hidden">
                  <Avatar name={displayName(p)} seed={p.id} className="size-8 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-medium ${p.active ? "text-ink" : "text-neutral-500"}`}>
                      {displayName(p)}
                      {p.id === me.id && <span className="font-normal text-neutral-500"> (you)</span>}
                      {isNew && <span className="ml-1.5 rounded-md bg-pastel-blue px-1.5 py-px text-[11px] text-accent-800">New</span>}
                    </span>
                    <span className="block truncate text-xs text-neutral-500">{p.email}</span>
                  </span>
                  <span className="shrink-0 text-right text-sm text-neutral-600">
                    {ROLE_LABEL[p.role]}
                    {!p.active ? (
                      <span className="block text-xs text-neutral-500">Inactive</span>
                    ) : (
                      !hasPassword.has(p.id) && <span className="block text-xs text-amber-800">{invite ? invite.split(",")[0] : "No password yet"}</span>
                    )}
                  </span>
                  <Icon name="chevronRight" className="size-4 text-neutral-500 transition-transform motion-reduce:transition-none group-open:rotate-90" />
                </summary>
                <div className="space-y-5 pt-2 pb-5 sm:pl-11">
                  <PersonForm action={updatePerson.bind(null, p.id)} person={p} />
                  {!hasPassword.has(p.id) && p.active && emailConfigured() && <InviteForm action={invitePerson.bind(null, p.id)} status={invite && `${invite}.`} />}
                  <SetPasswordForm action={setPersonPassword.bind(null, p.id)} hasPassword={hasPassword.has(p.id)} />
                </div>
              </details>
            );
          })}
        </div>
      </Card>

      <div className="mt-6">
        <Card title="Add a person">
          <AddPersonForm action={addPerson} canInvite={emailConfigured()} />
        </Card>
      </div>

      <div className="mt-6">
        <Card title="Daily email">
          <div className="space-y-3 text-sm">
            <p className="text-neutral-600">
              Each weekday morning, technicians and admins with <em>Daily email</em> on get their overdue and due-soon work orders;
              admins also get a summary (overdue, equipment down, requests waiting, low stock). Nobody gets an email when there&apos;s
              nothing to report.
            </p>
            {emailConfigured() ? (
              <p className="text-emerald-800">✓ Email is set up.</p>
            ) : (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">
                Email isn&apos;t set up on this computer, so nothing is sent. It works once the system is hosted with an email
                service (see the README). You can still preview what people would get.
              </p>
            )}
            {sp.sent !== undefined && (
              <p role={sp.error ? "alert" : "status"} className={sp.error ? "text-red-700" : "text-emerald-800"}>
                Sent {sp.sent}, nothing to report for {sp.skipped}.{sp.error ? ` Problem: ${sp.error}` : ""}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Link href="/people/digest" className="btn-secondary">
                Preview emails
              </Link>
              {emailConfigured() && (
                <ButtonForm action={sendDigestNow}>
                  <SubmitButton className="btn-secondary" pendingText="Sending…">
                    Send now
                  </SubmitButton>
                </ButtonForm>
              )}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
