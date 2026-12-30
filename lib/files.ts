// Attachment rules shared by the upload route and the UI.

export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** What can be uploaded. SVG is deliberately not allowed (it can carry scripts),
 *  nor older or macro-carrying Word files. */
export const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", WORD_TYPE] as const;

/** A picked file's type. Browsers don't know Word files on computers without Word. */
export const fileType = (f: { name: string; type: string }) => f.type || (/\.docx$/i.test(f.name) ? WORD_TYPE : "");
export const MAX_BYTES = 40 * 1024 * 1024;
/** Files are sent and stored in pieces this big: Vercel refuses requests over 4.5 MB. */
export const PIECE_BYTES = 4 * 1024 * 1024;

/** How long piece `part` (from 0) of a file must be; 0 when there's no such piece. */
export const pieceLength = (size: number, part: number) => Math.max(0, Math.min(PIECE_BYTES, size - part * PIECE_BYTES));

/** Where a main photo's small copy is kept, among its pieces (which count from 0). */
export const SMALL_PART = -1;

export const isImage = (mimeType: string) => mimeType.startsWith("image/");

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
