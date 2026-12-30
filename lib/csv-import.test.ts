import { describe, expect, it } from "vitest";
import { matchColumns, missingLocations, parseCsv, planAssetImport, planPartImport, planTaskImport, readDate, splitPath, summarizePlan } from "./csv-import";
import { toCsv } from "./csv";

it("parses CSV, including our own exports", () => {
  expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n1,\n')).toEqual([
    ["a", "b"],
    ["x, y", 'say "hi"'],
    ["1", ""],
  ]);
  expect(parseCsv('a,b\n"two\nlines",z')).toEqual([
    ["a", "b"],
    ["two\nlines", "z"],
  ]);
  // Excel in some regions saves with semicolons
  expect(parseCsv("Name;Qty\nFilter;3")).toEqual([
    ["Name", "Qty"],
    ["Filter", "3"],
  ]);
  // round trip through toCsv (BOM, formula guard)
  const csv = toCsv(["Name", "Notes"], [["Pump", "=SUM(A1)"], ["Fan, big", null]]);
  expect(parseCsv(csv)).toEqual([
    ["Name", "Notes"],
    ["Pump", "=SUM(A1)"],
    ["Fan, big", ""],
  ]);
});

it("matches columns by name, preferring exact names", () => {
  const cols = matchColumns(["Description", "NAME", "Qty", "Mystery"], { name: ["Name", "Description"], quantity: ["On hand", "Qty"] });
  expect(cols).toEqual({ name: 1, quantity: 2 });
  expect(splitPath("Main plant › Compressor room")).toEqual(["Main plant", "Compressor room"]);
  expect(splitPath("Plant 2 > Line 3 / Cell A")).toEqual(["Plant 2", "Line 3", "Cell A"]);
});

const existingAssets = [
  { id: "a1", name: "Air Compressor #1", assetTag: "AC-001", parentId: null, currentMeter: 12000 },
  { id: "a2", name: "Dryer", assetTag: null, parentId: "a1", currentMeter: null },
  { id: "a3", name: "Fan", assetTag: null, parentId: null, currentMeter: null },
  { id: "a4", name: "Fan", assetTag: null, parentId: null, currentMeter: null },
];

it("plans an asset import", () => {
  const plan = planAssetImport(
    parseCsv(
      [
        "Name,Asset tag,Location,Parent asset,Status,Meter,Meter unit,Open work orders,Colour",
        "Air Compressor #1,AC-001,Main plant › Compressor room,,active,12500,hours,2,red", // update, meter up
        "Press 7,PR-007,Main plant > Molding > Line 3,,,,,,", // create, new locations
        "Press 7 chiller,CH-007,Main plant > Molding > Line 3,PR-007,,,,,", // parent from this file
        "Dryer,,,AC-001,,,,,", // matched by name
        "Fan,,,,,,,,", // ambiguous
        ",X-1,,,,,,,", // no name
        "Old mixer,MX-1,,,scrapped,,,,", // bad status
        "Air Compressor #1,AC-001,,,,100,,,", // duplicate tag + meter going backwards
        "Robot,RB-1,,Nowhere,,,,,", // parent not found
      ].join("\n"),
    ),
    existingAssets,
  );
  expect(plan.errors).toEqual([]);
  expect(plan.ignored).toEqual(["Colour"]);
  const by = (line: number) => plan.rows.find((r) => r.line === line)!;
  expect(by(2)).toMatchObject({ action: "update", id: "a1", data: { meter: 12500, locationPath: ["Main plant", "Compressor room"], parent: "" } });
  expect(by(3)).toMatchObject({ action: "create", data: { tag: "PR-007", locationPath: ["Main plant", "Molding", "Line 3"] } });
  expect(by(4)).toMatchObject({ action: "create", data: { parent: "PR-007" } });
  expect(by(5)).toMatchObject({ action: "update", id: "a2" });
  expect(by(6).action).toBe("skip");
  expect(by(6).messages[0]).toMatch(/2 machines are called "Fan"/);
  expect(by(7)).toMatchObject({ action: "skip", messages: ["Name is empty"] });
  expect(by(8).messages).toEqual(['Status "scrapped" should be active, inactive or removed']);
  expect(by(9).messages).toEqual(["Asset tag AC-001 is also on line 2", "Meter 100 is below the current reading (12000)"]);
  expect(by(10).messages).toEqual(['Parent asset "Nowhere" not found']);
  expect(summarizePlan(plan)).toEqual({ create: 2, update: 2, skip: 5 });

  const locations = [
    { id: "l1", name: "Main plant", parentId: null },
    { id: "l2", name: "Compressor room", parentId: "l1" },
  ];
  expect(missingLocations(plan, locations)).toEqual([
    ["Main plant", "Molding"],
    ["Main plant", "Molding", "Line 3"],
  ]);
});

it("refuses an asset parent loop", () => {
  const plan = planAssetImport(parseCsv("Name,Asset tag,Parent asset\nAir Compressor #1,AC-001,Dryer"), existingAssets);
  expect(plan.rows[0]).toMatchObject({ action: "skip", messages: ['Parent "Dryer" would put the equipment under itself'] });
});

it("needs a header with a Name column", () => {
  expect(planAssetImport(parseCsv("Tag\nAC-1"), []).errors[0]).toMatch(/No "Name" column/);
  expect(planPartImport(parseCsv("Name"), []).errors[0]).toMatch(/no rows/);
});

it("plans a parts import", () => {
  const plan = planPartImport(
    parseCsv(
      [
        "Name,Part number,On hand,Unit,Stock,Low-stock level,Unit cost,Stored at,Vendor,Active",
        "Oil filter,CF-2110,5,ea,OK,2,$24.50,Crib A,Grainger,Yes", // update + count change
        "V-belt B42,VB-42,4,ea,,,12,,,", // new
        "Grease,,1.5,tube,,,,,,no", // new, inactive
        "Bad,BD-1,lots,,,,,,,", // bad number
        "Oil filter again,CF-2110,1,,,,,,,", // duplicate number
      ].join("\n"),
    ),
    [{ id: "p1", name: "Compressor oil filter", partNumber: "CF-2110", quantity: 3 }],
  );
  const by = (line: number) => plan.rows.find((r) => r.line === line)!;
  expect(by(2)).toMatchObject({
    action: "update",
    id: "p1",
    data: { name: "Oil filter", quantity: 5, minQuantity: 2, unitCost: 24.5, storageLocation: "Crib A", active: true },
    messages: ["Note: stock count 3 → 5"],
  });
  expect(by(3)).toMatchObject({ action: "create", data: { partNumber: "VB-42", minQuantity: null, unitCost: 12, storageLocation: null } });
  expect(by(4)).toMatchObject({ action: "create", data: { partNumber: null, quantity: 1.5, unit: "tube", active: false } });
  expect(by(5).messages).toEqual(['On hand "lots" isn\'t a number']);
  expect(by(6).messages).toEqual(["Part number CF-2110 is also on line 2"]);
  expect(plan.ignored).toEqual([]);
});

it("reads dates as typed or as Excel rewrites them", () => {
  expect(["2027-01-04", "1/4/2027", "1/4/27", "12/31/2027"].map(readDate)).toEqual(["2027-01-04", "2027-01-04", "2027-01-04", "2027-12-31"]);
  expect(["2027-02-31", "13/1/2027", "soon", "1/4"].map(readDate)).toEqual([null, null, null, null]);
});

describe("PM schedule import", () => {
  const assets = [
    { id: "f", name: "Forklift", assetTag: "FL-1", meterUnit: "hours" },
    { id: "s", name: "Scale", assetTag: null, meterUnit: null },
    { id: "j1", name: "Jack", assetTag: "J-1", meterUnit: null },
    { id: "j2", name: "Jack", assetTag: "J-2", meterUnit: null },
  ];
  const header = ["Asset", "Schedule", "Every", "Unit", "Every (meter)", "First due", "Checklist", "Active"];
  const plan = (rows: string[][], existing: Parameters<typeof planTaskImport>[2] = []) => planTaskImport([header, ...rows], assets, existing);
  const oil = {
    id: "t1",
    assetId: "f",
    title: "Oil change",
    calendarEvery: 3,
    calendarUnit: "MONTH" as const,
    usageEvery: 500,
    startDate: new Date("2027-01-11T12:00:00Z"),
    checklist: [{ label: "Oil pressure", type: "NUMBER", unit: "psi", min: 40 }],
    checklistTemplateId: null as string | null,
  };

  it("creates schedules by calendar, meter or both", () => {
    const p = plan([
      ["forklift", "Oil change", "3", "months", "1,000", "1/11/2027", "• Change oil\n• No leaks (pass/fail)", "yes"],
      ["FL-1", "250-hour service", "", "", "250", "", "", "no"],
    ]);
    expect(p.rows.map((r) => r.action)).toEqual(["create", "create"]);
    expect(p.rows[0].data).toEqual({
      assetId: "f",
      title: "Oil change",
      calendarEvery: 3,
      calendarUnit: "MONTH",
      usageEvery: 1000,
      startDate: new Date("2027-01-11T12:00:00Z"),
      checklist: [
        { label: "Change oil", type: "CHECK" },
        { label: "No leaks", type: "PASS_FAIL" },
      ],
      active: true,
    });
    expect(p.rows[1].data).toMatchObject({ calendarEvery: null, usageEvery: 250, active: false });
  });

  it("skips rows it can't place or schedule, saying why", () => {
    const p = plan([
      ["Crane", "Check", "1", "week", "", "2027-01-04", "", ""],
      ["Jack", "Check", "1", "week", "", "2027-01-04", "", ""],
      ["Scale", "By hours", "", "", "100", "", "", ""],
      ["Scale", "Never", "", "", "", "", "", ""],
      ["Scale", "No unit", "2", "", "", "2027-01-04", "", ""],
      ["Scale", "No date", "1", "week", "", "", "", ""],
      ["Scale", "Bad date", "1", "week", "", "2027-02-31", "", ""],
      ["Scale", "Fortnight", "1", "fortnight", "", "2027-01-04", "", ""],
      ["Scale", "Weekly", "1", "week", "", "2027-01-04", "", ""],
      ["Scale", "weekly", "1", "week", "", "2027-01-04", "", ""],
    ]);
    expect(p.rows.map((r) => r.action)).toEqual([...Array(8).fill("skip"), "create", "skip"]);
    expect(p.rows.filter((r) => r.action === "skip").every((r) => r.messages.length && !r.data)).toBe(true);
    expect(p.rows[0].messages[0]).toContain("not found");
    expect(p.rows[1].messages[0]).toContain("Asset tag");
    expect(p.rows[9].messages[0]).toContain("line 10");
  });

  it("updates a schedule with the same name, leaving columns not in the file alone", () => {
    const only = planTaskImport([["Asset", "Schedule", "Active"], ["Forklift", "oil change", "no"]], assets, [oil]);
    expect(only.rows[0]).toMatchObject({ action: "update", id: "t1", data: { calendarEvery: 3, calendarUnit: "MONTH", usageEvery: 500, startDate: oil.startDate, active: false } });
    expect(only.rows[0].data).not.toHaveProperty("checklist");
    expect(only.rows[0].data).not.toHaveProperty("instructions");
    // A reading keeps its type and limits; a template's checklist isn't replaced.
    const row = [["Forklift", "Oil change", "3", "month", "500", "", "Oil pressure\nNew item", ""]];
    expect(plan(row, [oil]).rows[0].data?.checklist).toEqual([oil.checklist[0], { label: "New item", type: "CHECK" }]);
    expect(plan(row, [{ ...oil, checklistTemplateId: "tpl" }]).rows[0].data).not.toHaveProperty("checklist");
  });

  it("needs Schedule and Asset columns", () => {
    expect(planTaskImport([["Asset"], ["Forklift"]], assets, []).errors[0]).toContain('"Schedule"');
    expect(planTaskImport([["Schedule"], ["Oil"]], assets, []).errors[0]).toContain('"Asset"');
  });
});

it("doesn't touch or bring back removed equipment", () => {
  const gone = { id: "g", name: "Forklift 3", assetTag: null, parentId: null, currentMeter: null, status: "RETIRED" };
  const row = (csv: string, existing = [gone]) => planAssetImport(parseCsv(`Name,Asset tag,Status\n${csv}`), existing).rows[0];
  expect(row("Forklift 3,,active")).toMatchObject({ action: "skip" });
  expect(row("Forklift 3,,")).toMatchObject({ action: "skip" });
  expect(row("Forklift 3,FL-009,active").action).toBe("create");
  expect(row("Forklift 3,,removed")).toMatchObject({ action: "update", id: "g" });
  const both = [gone, { ...gone, id: "live", status: "ACTIVE" }];
  expect(row("Forklift 3,,active", both).id).toBe("live");
  expect(row("Forklift 3,,removed", both).action).toBe("skip"); // which one?
  const child = planAssetImport(parseCsv("Name,Parent asset\nMast,Forklift 3"), both).rows[0];
  expect(child).toMatchObject({ action: "create", data: { parentKey: "live" } });
});

it("leaves the tags to the app", () => {
  const mill = { id: "a5", name: "Mill", assetTag: "AS-0007", oldTag: "MD-HO-1", parentId: null, currentMeter: null, meterUnit: null };
  const plan = (csv: string) => planAssetImport(parseCsv(`Name,Asset tag,Status\n${csv}`), [...existingAssets, mill]).rows;
  expect(plan("Milling machine,as-7,")[0]).toMatchObject({ action: "update", id: "a5" }); // however it's typed
  expect(plan("Milling machine,md-ho-1,")[0]).toMatchObject({ action: "update", id: "a5" }); // a file from before the new tags
  expect(plan("Lathe,AS-0099,")[0]).toMatchObject({ action: "skip" }); // a number the app hasn't given
  expect(plan("Lathe,,")[0]).toMatchObject({ action: "create" });
  // Another tag is another machine, even with the same name: nothing of this one is changed or removed.
  expect(plan("Mill,OTHER-2,")[0]).toMatchObject({ action: "create", data: { tag: "OTHER-2" } });
  expect(plan("Mill,OTHER-2,removed")[0]).toMatchObject({ action: "create" });
  expect(plan("Mill,AS-0007,\nMill,MD-HO-1,")[1]).toMatchObject({ action: "skip" }); // the same machine twice
  const pm = planTaskImport(parseCsv("Asset,Asset tag,Schedule,Every,Unit,First due\nAnything,MD-HO-1,Oil,1,month,2027-01-04"), [mill], []);
  expect(pm.rows[0]).toMatchObject({ action: "create", data: { assetId: "a5" } });
});
