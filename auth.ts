import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { isAllowedEmail } from "@/lib/email-domains";
import { notifyNewPerson } from "@/lib/notify";
import { can, type Permission } from "@/lib/permissions";
import { verifyAgainstDecoy, verifyPassword } from "@/lib/passwords";
import { inviteKey } from "@/lib/invites";
import { clientIp, emailKey, ipKey, isLimited, WINDOW_MINUTES } from "@/lib/sign-in-limits";
import { loginHref } from "@/lib/sign-in";
import { passwordMatches, teamPassword } from "@/lib/team-password";

export { isAllowedEmail };

/** Local mode, for running on your own computer: sign-in skips the email step,
 *  so anyone who can open the app can sign in with any allowed address. It is
 *  never enabled on Vercel. */
export const localLogin = process.env.AUTH_LOCAL_LOGIN === "true" && !process.env.VERCEL;

// In local mode the sign-in "email" is never sent: the link is kept here and
// handed straight back to the login page, which opens it.
const localLinks = new Map<string, string>();

/** The sign-in link just generated for this email (local mode only). */
export function takeLocalLink(email: string): string | undefined {
  const key = email.trim().toLowerCase();
  const link = localLinks.get(key);
  localLinks.delete(key);
  return link;
}

// Sign-in cookies are Secure over https (Vercel); a run on this computer is
// plain http. Said outright, so team password sign-in (below) uses the cookie
// Auth.js looks for.
const secureCookies = !!process.env.VERCEL || (process.env.AUTH_URL ?? "").startsWith("https://");
const SESSION_COOKIE = `${secureCookies ? "__Secure-" : ""}authjs.session-token`;
const SESSION_DAYS = 30;

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  session: { strategy: "database", maxAge: SESSION_DAYS * 86_400 },
  useSecureCookies: secureCookies,
  providers: [
    Resend({
      from: process.env.EMAIL_FROM ?? "PM System <onboarding@resend.dev>",
      ...(localLogin ? { sendVerificationRequest: async ({ identifier, url }) => void localLinks.set(identifier, url) } : {}),
    }),
  ],
  pages: { signIn: "/login", verifyRequest: "/login/check-email", error: "/login" },
  callbacks: {
    // Runs both when the link is requested and when it is used. Deactivated
    // people can't sign in.
    signIn: ({ user }) => isAllowedEmail(user.email) && (user as { active?: boolean }).active !== false,
    session: ({ session, user }) => {
      const u = user as unknown as { id: string; role: Role; active: boolean };
      return { ...session, user: { ...session.user, id: u.id, role: u.role, active: u.active } };
    },
  },
  events: {
    // The very first person to sign in to a new system becomes its admin;
    // after that, admins are told someone new is here.
    createUser: async ({ user }) => {
      if (!user.id) return;
      if ((await db.user.count()) === 1) await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
      else if (user.email) await notifyNewPerson(db, user.email);
    },
  },
});

export type SessionUser = { id: string; email: string; name?: string | null; role: Role };
type CurrentUser = SessionUser & { active?: boolean };

export type PasswordSignIn = { ok: true } | { error: "email" | "password" | "deactivated" | "locked" };

/** Password sign-in, from the sign-in page: check the person's own password
 *  (lib/passwords.ts) and start their session — the same kind an email link
 *  starts, so signing out works the same. Accounts aren't made here: an admin
 *  adds people on the People page.
 *
 *  Switch-over: while TEAM_PASSWORD is still set, an account that has no
 *  password of its own yet also accepts the team password, so people (and the
 *  admin setting everyone up) can get in to set one. Not an account with an
 *  invite out: only the emailed link opens that. Remove TEAM_PASSWORD once
 *  everyone has their own. */
export async function signInWithPassword(rawEmail: string, password: string): Promise<PasswordSignIn> {
  const email = rawEmail.trim().toLowerCase();
  if (!isAllowedEmail(email)) return { error: "email" };
  // Too many wrong passwords lately, for this email or from this address: wait.
  const keys = { email: emailKey(email), ip: ipKey(clientIp(await headers())) };
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000);
  // Record this attempt before checking it, then count: attempts sent all at
  // once each see the ones before them, so no more than the limit get checked.
  // (Counting first and recording after let a burst of guesses all through.)
  const attempt = await db.signInFailure.create({ data: { key: keys.ip } });
  await db.signInFailure.create({ data: { key: keys.email } });
  const [emailTries, ipTries] = await Promise.all([
    db.signInFailure.count({ where: { key: keys.email, createdAt: { gte: since } } }),
    db.signInFailure.count({ where: { key: keys.ip, createdAt: { gte: since } } }),
  ]);
  // The counts include this attempt; the limit is on earlier misses.
  if (isLimited({ email: emailTries - 1, ip: ipTries - 1 })) return { error: "locked" };
  const user = await db.user.findUnique({ where: { email }, select: { id: true, active: true, password: { select: { hash: true } } } });
  const team = teamPassword();
  const ok = user?.password
    ? await verifyPassword(password, user.password.hash)
    : user && team && !(await db.verificationToken.count({ where: { identifier: inviteKey(user.id) } }))
      ? passwordMatches(password, team)
      : await verifyAgainstDecoy(password);
  if (!user || !ok) {
    // The attempt recorded above stays as a miss. Clear out misses old enough not to count any more.
    await db.signInFailure.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
    // A pause makes guessing slow. Same answer whether or not the account exists.
    await new Promise((r) => setTimeout(r, 750));
    return { error: "password" };
  }
  if (!user.active) return { error: "deactivated" };
  // Right password: this wasn't a miss, and earlier misses on this email stop counting.
  await db.signInFailure.deleteMany({ where: { OR: [{ key: keys.email }, { id: attempt.id }] } });
  await startSession(user.id);
  return { ok: true };
}

/** Sign this browser in as someone. Only after checking it's them. */
export async function startSession(userId: string) {
  const sessionToken = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.session.create({ data: { sessionToken, userId, expires } });
  (await cookies()).set(SESSION_COOKIE, sessionToken, { httpOnly: true, sameSite: "lax", path: "/", secure: secureCookies, expires });
}

/** Sign this person out everywhere except the browser making this request.
 *  Used after a password change, so anyone using the old one is cut off. */
export async function endOtherSessions(userId: string) {
  const current = (await cookies()).get(SESSION_COOKIE)?.value;
  await db.session.deleteMany({ where: { userId, ...(current && { NOT: { sessionToken: current } }) } });
}

/** The signed-in person, or null. Route handlers use this; pages and actions use requireUser. */
export async function currentUser(): Promise<CurrentUser | null> {
  const user = (await auth())?.user as CurrentUser | undefined;
  return user?.id ? user : null;
}

/** For server components and actions: the signed-in user, or off to sign in
 *  (and back to this page afterwards; proxy.ts says which page it was). */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(loginHref((await headers()).get("x-pm-path")));
  if (user.active === false) {
    // Deactivated: end their sessions (a page can't clear the cookie itself) and say why.
    await db.session.deleteMany({ where: { userId: user.id } });
    redirect("/login?error=Deactivated");
  }
  return user;
}

/** The signed-in user, who must have this permission. Pages send anyone else
 *  home; actions called without it are refused the same way. */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, permission)) redirect("/?denied=1");
  return user;
}
