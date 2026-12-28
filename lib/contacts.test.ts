import { expect, it } from "vitest";
import { parsePhones, phoneProblem } from "./contacts";
import { parseCsv, planContactImport } from "./csv-import";

it("reads labelled and plain numbers", () => {
  expect(parsePhones("Cell: (717) 555-0100\n\n1 (800) 555-0101; Office: +1 717-555-0102 ext. 12")).toEqual([
    { label: "Cell", number: "(717) 555-0100", href: "tel:7175550100" },
    { label: null, number: "1 (800) 555-0101", href: "tel:18005550101" },
    { label: "Office", number: "+1 717-555-0102 ext. 12", href: "tel:+17175550102" },
  ]);
});

it("refuses what can't be dialled", () => {
  expect(phoneProblem("Emergency: 911\n(717) 555-0100 x4")).toBeNull();
  expect(phoneProblem(" \n")).toMatch(/at least one/);
  for (const bad of ["Cell:", "ask Pat", "717-55", "1-800-CALL-NOW", "Cell: javascript:alert(1)"]) expect(phoneProblem(bad), bad).toMatch(/isn't a phone number/);
});

it("plans a contacts import", () => {
  const rows = planContactImport(
    parseCsv(
      [
        "Service,Name,Contact person,Phone numbers,Address",
        'Electrician,Sparks Co,Pat,"Cell: (717) 555-0100\nOffice: (717) 555-0101",', // new
        "WATER,town water,,(717) 555-0102,1 Main St", // existing
        "Water,Town Water,,(717) 555-0103,", // again
        "Gas,Gas Co,,call them,",
        ",No Service,,(717) 555-0104,",
      ].join("\n"),
    ),
    [{ id: "c1", service: "Water", name: "Town Water" }],
  ).rows;
  expect(rows.map((r) => r.action)).toEqual(["create", "update", "skip", "skip", "skip"]);
  expect(rows[0].data).toEqual({ service: "Electrician", name: "Sparks Co", person: "Pat", phones: "Cell: (717) 555-0100\nOffice: (717) 555-0101", address: null });
  expect(rows[1].id).toBe("c1");
});
