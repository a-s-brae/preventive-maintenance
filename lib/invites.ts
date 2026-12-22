// Email invites: a link that lets someone new choose their own password. The
// link works once and for INVITE_DAYS. Only a hash of it is stored (in
// VerificationToken, as "invite:<user id>"), so the database can't give it away.
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { isAllowedEmail } from "@/lib/email-domains";
import { esc, sendEmail } from "@/lib/mailer";

export const INVITE_DAYS = 7;
const PREFIX = "invite:";
export const inviteKey = (userId: string) => `${PREFIX}${userId}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** When each invited person's link runs out, by user id. */
export async function inviteExpiries(): Promise<Map<string, Date>> {
  const rows = await db.verificationToken.findMany({ where: { identifier: { startsWith: PREFIX } } });
  return new Map(rows.map((r) => [r.identifier.slice(PREFIX.length), r.expires]));
}

/** Email someone a new invite. Any link sent before stops working, once this one is sent. */
export async function sendInvite(user: { id: string; email: string; name: string | null }, from: { name: string; email: string }, baseUrl: string, orgName: string): Promise<{ error?: string }> {
  const token = randomBytes(32).toString("base64url");
  const identifier = inviteKey(user.id);
  const row = { identifier, token: hashToken(token), expires: new Date(Date.now() + INVITE_DAYS * 86_400_000) };
  await db.verificationToken.create({ data: row });
  const email = buildInvite({ name: user.name, email: user.email, from: from.name, url: `${baseUrl}/invite?token=${token}`, orgName });
  const result = await sendEmail({ to: user.email, reply_to: from.email, ...email }).catch((e: unknown) => ({ sent: false, error: String(e) }));
  if (!result.sent) {
    await db.verificationToken.deleteMany({ where: { identifier, token: row.token } });
    console.error("Invite email failed:", result.error);
    const domain = /verify a domain|not verified|testing emails/i.test(result.error ?? "");
    return {
      error: domain
        ? "The invite wasn't sent: the email service isn't allowed to send from your domain yet. Verify the domain in Resend and set EMAIL_FROM to an address on it. Until then, use a starting password."
        : `The invite wasn't sent. Try again, or use a starting password. (${result.error})`,
    };
  }
  await db.verificationToken.deleteMany({ where: { identifier, NOT: { token: row.token } } });
  return {};
}

/** Whose invite this is, if the link still works. Looking doesn't use it up:
 *  mail scanners open links before people do. */
export async function findInvite(token: string) {
  const row = await db.verificationToken.findFirst({ where: { token: hashToken(token), identifier: { startsWith: PREFIX }, expires: { gt: new Date() } } });
  if (!row) return null;
  const user = await db.user.findUnique({ where: { id: row.identifier.slice(PREFIX.length) }, select: { id: true, email: true, name: true, active: true } });
  return user?.active && isAllowedEmail(user.email) ? user : null;
}

/** Use up an invite and set the password it was for. False if the link stopped
 *  working meanwhile, or two tries came at once and this one was second. */
export async function redeemInvite(token: string, userId: string, hash: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const used = await tx.verificationToken.deleteMany({ where: { identifier: inviteKey(userId), token: hashToken(token), expires: { gt: new Date() } } });
    if (used.count !== 1) return false;
    await tx.verificationToken.deleteMany({ where: { identifier: inviteKey(userId) } });
    await tx.password.upsert({ where: { userId }, create: { userId, hash }, update: { hash } });
    return true;
  });
}

export function buildInvite(i: { name: string | null; email: string; from: string; url: string; orgName: string }): { subject: string; html: string; text: string } {
  const hi = i.name ? `Hi ${i.name},` : "Hi,";
  const intro = `${i.from} added you to PM System, where ${i.orgName} keeps track of equipment maintenance: what's due, what's broken and what's been done.`;
  const signIn = `Your sign-in email is ${i.email}.`;
  const expiry = `This link works once and expires in ${INVITE_DAYS} days. If it has expired, ask ${i.from} for a new one.`;
  const ignore = "Not expecting this? You can ignore this email.";
  const p = (s: string, style = "") => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;${style}">${esc(s)}</p>`;
  return {
    subject: `You're invited to ${i.orgName}'s PM System`,
    text: [hi, intro, `Choose your password: ${i.url}`, signIn, expiry, ignore].join("\n\n"),
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f1f5f7;font-family:'IBM Plex Sans',Arial,sans-serif;color:#1c2b33">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#1d5a6d;color:#ffffff;padding:20px 28px;font-size:16px;font-weight:bold">${esc(i.orgName)} &middot; PM System</td></tr>
<tr><td style="padding:28px">
${p(hi)}
${p(intro)}
<p style="margin:24px 0"><a href="${esc(i.url)}" style="display:inline-block;background:#1d5a6d;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:13px 22px;border-radius:8px">Choose your password</a></p>
${p(signIn)}
${p(expiry, "font-size:14px;color:#52616b")}
<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#52616b">Button not working? Copy this into your browser:<br><a href="${esc(i.url)}" style="color:#1d5a6d;word-break:break-all">${esc(i.url)}</a></p>
${p(ignore, "margin:0;font-size:14px;color:#52616b")}
</td></tr></table></td></tr></table></body></html>`,
  };
}
