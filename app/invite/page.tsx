import { acceptInvite } from "@/lib/actions";
import Link from "@/components/link";
import { Logo } from "@/components/logo";
import { AcceptInviteForm } from "@/components/password-forms";
import { TabTitle } from "@/components/ui";
import { findInvite } from "@/lib/invites";

/** Where an emailed invite leads: choose a password, then straight in. */
export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const user = typeof token === "string" ? await findInvite(token) : null;
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <TabTitle>{user ? "Welcome" : "Invite expired"}</TabTitle>
      <div className="w-full max-w-sm">
        <div className="mb-10 flex items-center gap-3 text-sm font-semibold text-ink">
          <Logo className="h-6" />
          PM System
        </div>
        {user && typeof token === "string" ? (
          <>
            <h1 className="text-xl font-semibold text-ink">Welcome{user.name ? `, ${user.name}` : ""}</h1>
            <p className="mt-1 mb-6 text-sm text-neutral-600">Choose a password. You’ll sign in with it and your work email.</p>
            <AcceptInviteForm action={acceptInvite.bind(null, token)} email={user.email} />
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-ink">This invite doesn’t work any more</h1>
            <p className="mt-2 text-sm text-neutral-600">
              It has expired, was already used, or was replaced by a newer one. If you’ve set your password, sign in. If not, ask the person who
              invited you for a new invite.
            </p>
            <Link href="/login" className="btn-primary mt-6">
              Go to sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
