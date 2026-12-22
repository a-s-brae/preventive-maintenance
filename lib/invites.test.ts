import { beforeEach, expect, it, vi } from "vitest";

// A stand-in for the two tables invites use.
type Row = { identifier: string; token: string; expires: Date };
type Where = { identifier?: string | { startsWith: string }; token?: string; expires?: { gt: Date }; NOT?: { token: string } };
let rows: Row[] = [];
const passwords = new Map<string, string>();
const user = { id: "u1", email: "sam@as-plastech.com", name: "Sam", active: true };
const hit = (w: Where) => (r: Row) =>
  (typeof w.identifier === "object" ? r.identifier.startsWith(w.identifier.startsWith) : w.identifier === undefined || r.identifier === w.identifier) &&
  (w.token === undefined || r.token === w.token) &&
  (!w.expires || r.expires > w.expires.gt) &&
  (!w.NOT || r.token !== w.NOT.token);
const db = {
  verificationToken: {
    create: async ({ data }: { data: Row }) => void rows.push(data),
    findFirst: async ({ where }: { where: Where }) => rows.find(hit(where)) ?? null,
    deleteMany: async ({ where }: { where: Where }) => {
      const before = rows.length;
      rows = rows.filter((r) => !hit(where)(r));
      return { count: before - rows.length };
    },
  },
  user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === user.id ? user : null) },
  password: { upsert: async ({ create }: { create: { userId: string; hash: string } }) => void passwords.set(create.userId, create.hash) },
  $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
};
vi.mock("@/lib/db", () => ({ db }));
const sendEmail = vi.fn(async (_m: { to: string; text: string }): Promise<{ sent: boolean; error?: string }> => ({ sent: true }));
vi.mock("@/lib/mailer", async (original) => ({ ...(await original<object>()), sendEmail }));
const { buildInvite, findInvite, redeemInvite, sendInvite } = await import("./invites");

const invite = async () => {
  const result = await sendInvite(user, { name: "Alex", email: "alex@as-plastech.com" }, "https://pm.test", "A.S. Plastech");
  return { ...result, token: /token=([\w-]+)/.exec(sendEmail.mock.lastCall![0].text)![1] };
};
beforeEach(() => {
  rows = [];
  passwords.clear();
  user.active = true;
  sendEmail.mockResolvedValue({ sent: true });
});

it("works once, and looking at it doesn't use it up", async () => {
  const { token } = await invite();
  expect(rows[0].token).not.toContain(token); // only a hash is stored
  expect((await findInvite(token))?.id).toBe("u1");
  expect((await findInvite(token))?.id).toBe("u1");
  expect(await redeemInvite(token, "u1", "h1")).toBe(true);
  expect(await redeemInvite(token, "u1", "h2")).toBe(false);
  expect(passwords.get("u1")).toBe("h1");
  expect(await findInvite(token)).toBeNull();
});

it("can't be used for someone else, when expired, or by someone deactivated", async () => {
  const { token } = await invite();
  expect(await redeemInvite(token, "u2", "h")).toBe(false);
  user.active = false;
  expect(await findInvite(token)).toBeNull();
  user.active = true;
  rows[0].expires = new Date(Date.now() - 1000);
  expect(await findInvite(token)).toBeNull();
  expect(await redeemInvite(token, "u1", "h")).toBe(false);
  expect(await findInvite("nonsense")).toBeNull();
});

it("doesn't take an ordinary sign-in token as an invite", async () => {
  const { token } = await invite();
  rows[0].identifier = user.email;
  expect(await findInvite(token)).toBeNull();
});

it("a new invite replaces the old one, but only if it was sent", async () => {
  const first = await invite();
  sendEmail.mockResolvedValue({ sent: false, error: "Resend 403: You can only send testing emails to your own email address" });
  const failed = await invite();
  expect(failed.error).toContain("Verify the domain");
  expect(await findInvite(failed.token)).toBeNull();
  expect(await findInvite(first.token)).not.toBeNull();
  sendEmail.mockResolvedValue({ sent: true });
  const second = await invite();
  expect(await findInvite(first.token)).toBeNull();
  expect(await findInvite(second.token)).not.toBeNull();
});

it("writes the email, with names escaped", () => {
  const m = buildInvite({ name: "<b>Sam</b>", email: user.email, from: "Alex & co", url: "https://pm.test/invite?token=abc", orgName: "A.S. Plastech" });
  expect(m.subject).toBe("You're invited to A.S. Plastech's PM System");
  expect(m.html).toContain("&lt;b&gt;Sam&lt;/b&gt;");
  expect(m.html).toContain("Alex &amp; co");
  expect(m.html).toContain('href="https://pm.test/invite?token=abc"');
  expect(m.text).toContain("https://pm.test/invite?token=abc");
});
