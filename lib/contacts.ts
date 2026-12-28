// A contact's phone numbers are kept as text, one per line: "Cell: (717) 555-0100".

export interface Phone {
  label: string | null;
  number: string;
  /** Tap-to-call link, without any extension. */
  href: string;
}

/** Split into lines, reading each as "Label: number" or just a number. */
export function parsePhones(text: string): Phone[] {
  return text
    .split(/[\n;]/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.lastIndexOf(":");
      const number = line.slice(at + 1).trim();
      const dial = number.split(/\s*(?:ext|x)\.?\s*\d/i)[0].replace(/(?!^\+)\D/g, "");
      return { label: line.slice(0, Math.max(at, 0)).trim() || null, number, href: `tel:${dial}` };
    });
}

/** What's wrong with the numbers as typed, or null. */
export function phoneProblem(text: string): string | null {
  const phones = parsePhones(text);
  if (phones.length === 0) return "Add at least one phone number";
  // Digits and the usual punctuation only: a number with letters or notes in it wouldn't dial.
  const bad = phones.find((p) => !/^\+?[\d\s().-]+(?:(?:ext|x)\.?\s*\d+)?$/i.test(p.number) || !/^tel:\+?(\d{3}|\d{7,15})$/.test(p.href));
  return bad ? `"${bad.number || bad.label}" isn't a phone number. Put one per line, like "Office: (717) 555-0100"` : null;
}
