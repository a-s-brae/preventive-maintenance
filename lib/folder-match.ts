// Attaching a folder of documents: each file goes to the machine its folder is named after.
import { ALLOWED_TYPES, isImage, MAX_BYTES } from "@/lib/files";
import { tagFinder } from "@/lib/tags";

export type FolderAsset = { id: string; name: string; assetTag: string | null; oldTag?: string | null; files: string[] };
export type FolderFile = { path: string; type: string; size: number };
export type FolderMatch = { path: string; fileName: string; folder: string; asset: FolderAsset | null; problem: string | null };

const key = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/** Where each file would go, or why it wouldn't. Hidden and temporary files are left out. */
export function matchFolder(files: FolderFile[], assets: FolderAsset[]): FolderMatch[] {
  const byTag = tagFinder(assets);
  return files
    .map((f) => ({ ...f, parts: f.path.split("/") }))
    .filter((f) => !/^(\.|~\$)/.test(f.parts.at(-1)!))
    .map(({ path, type, size, parts }) => {
      const fileName = parts.at(-1)!;
      const folder = parts.at(-2) ?? "";
      const tagged = byTag(folder);
      const found = tagged ? [tagged] : assets.filter((a) => key(a.name) === key(folder));
      const asset = found.length === 1 ? found[0] : null;
      // Big photos are saved as .jpg.
      const saved = [fileName, fileName.replace(/\.\w+$/, ".jpg")];
      const problem = !(ALLOWED_TYPES as readonly string[]).includes(type)
        ? "Not a photo, PDF or Word document (.docx)"
        : size > MAX_BYTES && !isImage(type)
          ? `Over ${MAX_BYTES / 1024 / 1024} MB`
          : found.length > 1
            ? `More than one machine is called “${folder}”`
            : !asset
              ? `No machine called “${folder}”`
              : asset.files.some((n) => saved.includes(n))
                ? "Already attached"
                : null;
      return { path, fileName, folder, asset, problem };
    });
}
