import { currentUser } from "@/auth";
import { db } from "@/lib/db";
import { ALLOWED_TYPES, MAX_BYTES, pieceLength } from "@/lib/files";
import { can } from "@/lib/permissions";

/** Upload a photo or PDF to a work order or equipment, one piece per request
 *  (lib/files.ts). It's attached when its last piece arrives. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user || user.active === false) return Response.json({ error: "Sign in first" }, { status: 401 });
  if (!can(user.role, "work")) return Response.json({ error: "Not allowed" }, { status: 403 });

  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Send the file as a form upload" }, { status: 400 });
  const file = form.get("file");
  const workOrderId = String(form.get("workOrderId") ?? "") || null;
  const assetId = String(form.get("assetId") ?? "") || null;
  if (!(file instanceof File)) return Response.json({ error: "No file" }, { status: 400 });
  if (!workOrderId === !assetId) return Response.json({ error: "Attach it to a work order or equipment" }, { status: 400 });
  const type = String(form.get("type") ?? "");
  const size = Number(form.get("size"));
  const part = Number(form.get("part"));
  if (!(ALLOWED_TYPES as readonly string[]).includes(type)) {
    return Response.json({ error: "Only photos (JPEG, PNG, WebP, GIF), PDFs and Word documents (.docx) can be attached" }, { status: 415 });
  }
  if (size > MAX_BYTES) return Response.json({ error: `Files can be up to ${MAX_BYTES / 1024 / 1024} MB` }, { status: 413 });
  // Every piece is exactly as long as its place in the file says, so together they can't exceed the size.
  if (!Number.isInteger(size) || !Number.isInteger(part) || size < 1 || part < 0 || file.size !== pieceLength(size, part)) {
    return Response.json({ error: "The file is empty or didn't arrive whole. Try again." }, { status: 400 });
  }

  const exists = workOrderId ? await db.workOrder.count({ where: { id: workOrderId } }) : await db.asset.count({ where: { id: assetId! } });
  if (!exists) return Response.json({ error: "Not found" }, { status: 404 });

  const bytes = Buffer.from(await file.arrayBuffer());
  const target = { workOrderId, assetId };
  const last = !pieceLength(size, part + 1);
  if (part === 0) {
    // Clear out uploads that were given up on part-way.
    await db.attachment.deleteMany({ where: { workOrderId: null, assetId: null, createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
    const attachment = await db.attachment.create({
      data: { ...(last && target), fileName: (file.name || "file").slice(0, 200), mimeType: type, size, uploadedById: user.id, data: { create: { bytes } } },
      select: { id: true },
    });
    return Response.json({ id: attachment.id });
  }

  // A later piece: only of this person's own unfinished upload, and in order.
  const id = String(form.get("id") ?? "");
  const started = await db.attachment.findFirst({
    where: { id, size, uploadedById: user.id, workOrderId: null, assetId: null },
    select: { _count: { select: { data: true } } },
  });
  if (started?._count.data !== part) return Response.json({ error: "The upload was interrupted. Try again." }, { status: 409 });
  await db.attachment.update({ where: { id }, data: { ...(last && target), data: { create: { part, bytes } } }, select: { id: true } });
  return Response.json({ id });
}
