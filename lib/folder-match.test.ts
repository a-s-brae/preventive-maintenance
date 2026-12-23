import { expect, it } from "vitest";
import { MAX_BYTES, PIECE_BYTES, pieceLength } from "./files";
import { matchFolder } from "./folder-match";

const asset = (id: string, name: string, assetTag: string | null = null, files: string[] = []) => ({ id, name, assetTag, files });
const pdf = (path: string, size = 10) => ({ path, type: "application/pdf", size });

it("sends files to the machine their folder is named after", () => {
  const assets = [asset("a", "Toyota Forklift", null, ["Old.pdf"]), asset("b", "Press", "PR-1"), asset("c", "Saw"), asset("d", "saw")];
  const r = matchFolder(
    [
      pdf("Docs/toyota  forklift/Manual.pdf"),
      pdf("Docs/PR-1/Manual.pdf"),
      pdf("Docs/Toyota Forklift/Old.pdf"),
      pdf("Docs/Saw/Manual.pdf"),
      pdf("Docs/Lathe/Manual.pdf"),
      pdf("Docs/Press/Huge.pdf", MAX_BYTES + 1),
      { path: "Docs/Press/Guide.doc", type: "application/msword", size: 1 },
      pdf("Docs/Press/.DS_Store"),
      pdf("Docs/Press/~$Guide.docx"),
    ],
    assets,
  );
  expect(r.map((m) => m.problem ?? m.asset!.id)).toEqual([
    "a",
    "b",
    "Already attached",
    "More than one machine is called “Saw”",
    "No machine called “Lathe”",
    "Over 40 MB",
    "Not a photo, PDF or Word document (.docx)",
  ]);
});

it("cuts a file into pieces that add up to it", () => {
  const size = PIECE_BYTES * 2 + 5;
  expect([0, 1, 2, 3].map((p) => pieceLength(size, p))).toEqual([PIECE_BYTES, PIECE_BYTES, 5, 0]);
  expect(pieceLength(PIECE_BYTES, 1)).toBe(0);
});
