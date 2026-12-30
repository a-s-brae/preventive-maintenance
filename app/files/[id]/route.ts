import { currentUser } from "@/auth";
import { db } from "@/lib/db";
import { PIECE_BYTES, pieceLength, SMALL_PART, WORD_TYPE } from "@/lib/files";
import { can } from "@/lib/permissions";

/** Serve an attachment to signed-in staff. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || user.active === false) return new Response("Sign in first", { status: 401 });
  if (!can(user.role, "view")) return new Response("Not allowed", { status: 403 });

  const { id } = await params;
  const a = await db.attachment.findUnique({ where: { id } });
  // No work order or asset: still being uploaded.
  if (!a || (!a.workOrderId && !a.assetId)) return new Response("Not found", { status: 404 });
  const query = new URL(req.url).searchParams;
  // A main photo's small copy, for lists.
  const small = query.has("small") ? await db.attachmentData.findUnique({ where: { attachmentId_part: { attachmentId: id, part: SMALL_PART } } }) : null;
  const download = a.mimeType === WORD_TYPE || query.has("download");
  // Sent a piece at a time: Vercel refuses whole responses over 4.5 MB.
  let part = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!pieceLength(a.size, part)) return controller.close();
      const piece = await db.attachmentData.findUniqueOrThrow({ where: { attachmentId_part: { attachmentId: id, part } } });
      controller.enqueue(new Uint8Array(piece.bytes));
      // A file from before pieces is one piece, however big.
      part = piece.bytes.length > PIECE_BYTES ? Infinity : part + 1;
    },
  });
  return new Response(small ? new Uint8Array(small.bytes) : body, {
    headers: {
      "Content-Type": small ? "image/jpeg" : a.mimeType,
      "Content-Length": String(small ? small.bytes.length : a.size),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.fileName)}`,
      // Kept a few minutes only, so a deleted file or a deactivated person's
      // access stops working soon after.
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      // An uploaded file opened on its own can't run anything as this site, or
      // be framed by another site. PDFs skip the sandbox: browsers won't show
      // them in one, and their viewer already runs apart from the page.
      "Content-Security-Policy":
        a.mimeType === "application/pdf" ? "frame-ancestors 'self'" : "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
    },
  });
}
