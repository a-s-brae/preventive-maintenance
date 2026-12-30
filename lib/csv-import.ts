// Bulk import of assets, parts and PM schedules from a spreadsheet (CSV). Pure: parsing,
// matching columns and planning what each row will do. lib/import-run.ts
// applies a plan to the database.
//
// For assets and parts the columns are the same as the Export CSV files, so the
// easiest way to bulk-edit is: export, change in Excel, import. Columns are matched by name
// (any order, case and spacing ignored); unknown columns are ignored.
import { parseChecklist, type ChecklistItem } from "@/lib/checklist";
import { contactSchema, firstError, taskSchema, toDateInput } from "@/lib/forms";
import type { IntervalUnit } from "@/lib/schedule";
import { flattenTree, wouldCycle } from "@/lib/tree";
import { tagFinder, tagKey, tagNumber } from "@/lib/tags";

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const IMPORT_TOO_BIG = "That file is too big. Import up to 2 MB at a time.";

// ─── CSV ─────────────────────────────────────────────────────────────────────

/** Parse CSV text (RFC 4180: quoted fields, "" escapes, newlines in quotes).
 *  Handles a BOM, CRLF, and comma, semicolon or tab separators. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const sep = [",", ";", "\t"].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ",");

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Undo the export's formula guard ('=…) and drop blank lines.
  return rows
    .map((r) => r.map((v) => (/^'[=+\-@]/.test(v) ? v.slice(1) : v).trim()))
    .filter((r) => r.some((v) => v !== ""));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Map each known field to its column index, using the header row. */
export function matchColumns<F extends string>(header: string[], aliases: Record<F, string[]>): Partial<Record<F, number>> {
  const out: Partial<Record<F, number>> = {};
  const used = new Set<number>();
  // Each field's own name first (so "Name" wins over an alias elsewhere), then aliases.
  for (const exact of [true, false]) {
    for (const [field, names] of Object.entries(aliases) as [F, string[]][]) {
      if (out[field] !== undefined) continue;
      const i = header.findIndex((h, j) => !used.has(j) && (exact ? [names[0]] : names).some((a) => norm(a) === norm(h)));
      if (i >= 0) {
        out[field] = i;
        used.add(i);
      }
    }
  }
  return out;
}

// ─── Plans ───────────────────────────────────────────────────────────────────

export type RowAction = "create" | "update" | "skip";

export interface PlannedRow<D> {
  /** Line in the file (the header is line 1). */
  line: number;
  name: string;
  action: RowAction;
  /** Set for create / update. */
  data?: D;
  /** Existing record to update. */
  id?: string;
  /** Why a row is skipped, or things worth knowing about it. */
  messages: string[];
}

export interface Plan<D> {
  rows: PlannedRow<D>[];
  /** Problems with the file as a whole (no header, missing Name column…). */
  errors: string[];
  /** Columns that were recognised, for the preview. */
  columns: string[];
  /** Header cells that weren't recognised (ignored). */
  ignored: string[];
}

function readNumber(raw: string | undefined, label: string, messages: string[]): number | null | undefined {
  if (raw === undefined || raw === "") return undefined;
  const n = Number(raw.replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) {
    messages.push(`${label} "${raw}" isn't a number`);
    return null;
  }
  return n;
}

function readYesNo(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw === "") return undefined;
  return !/^(no|n|false|0|inactive)$/i.test(raw);
}

function startPlan<F extends string>(
  table: string[][],
  aliases: Record<F, string[]>,
  readOnly: string[],
): { cols: Partial<Record<F, number>>; body: string[][]; plan: Plan<never> } {
  const plan: Plan<never> = { rows: [], errors: [], columns: [], ignored: [] };
  if (table.length < 2) {
    plan.errors.push("The file has no rows to import — it needs a header row and at least one row below it.");
    return { cols: {}, body: [], plan };
  }
  if (table.length - 1 > MAX_IMPORT_ROWS) plan.errors.push(`The file has ${table.length - 1} rows; import at most ${MAX_IMPORT_ROWS} at a time.`);
  const [header, ...body] = table;
  const cols = matchColumns(header, aliases);
  if (cols["name" as F] === undefined) plan.errors.push(`No "${(aliases as Record<string, string[]>).name[0]}" column found. The first row must be the column names, e.g. ${Object.values<string[]>(aliases).map((a) => a[0]).slice(0, 4).join(", ")}.`);
  plan.columns = header.filter((_, i) => Object.values(cols).includes(i));
  plan.ignored = header.filter((h, i) => h && !Object.values(cols).includes(i) && !readOnly.some((r) => norm(r) === norm(h)));
  return { cols, body, plan };
}

// ─── Assets ──────────────────────────────────────────────────────────────────

export const ASSET_COLUMNS = {
  name: ["Name", "Asset", "Asset name", "Equipment"],
  assetTag: ["Asset tag", "Tag", "Asset number", "Asset #", "Equipment number"],
  category: ["Category", "Type"],
  location: ["Location", "Area"],
  parent: ["Parent asset", "Parent"],
  manufacturer: ["Manufacturer", "Make", "Brand"],
  model: ["Model"],
  serialNumber: ["Serial number", "Serial", "Serial #", "S/N"],
  status: ["Status"],
  meter: ["Meter", "Meter reading", "Hours"],
  meterUnit: ["Meter unit", "Unit"],
  notes: ["Notes", "Description"],
};
/** Export columns that are reports, not settings — not imported, not flagged. */
const ASSET_READ_ONLY = ["Down", "Meter updated", "Active PM schedules", "Open work orders"];

export interface AssetImport {
  name: string;
  /** The tag as written, to find the machine or its parent. A new machine keeps it as its old tag. */
  tag?: string;
  category?: string | null;
  /** Location path, e.g. ["Main plant", "Compressor room"]; [] = none. */
  locationPath?: string[];
  /** Parent, by tag or name, as written. "" = none. */
  parent?: string;
  /** The parent found: an existing asset id, or "new:<line>" for one created by this import. */
  parentKey?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  status?: "ACTIVE" | "INACTIVE" | "RETIRED";
  meter?: number;
  meterUnit?: string | null;
  notes?: string | null;
}

interface ExistingAsset {
  id: string;
  name: string;
  assetTag: string | null;
  oldTag?: string | null;
  parentId: string | null;
  currentMeter: number | null;
  status?: string;
}

/** A location path as written: "Main plant › Compressor room", "Main plant > Line 3", "Main plant / Line 3". */
export const splitPath = (s: string) =>
  s
    .split(/\s*(?:›|>|\/|\\)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

export function planAssetImport(table: string[][], existing: ExistingAsset[]): Plan<AssetImport> {
  const { cols, body, plan } = startPlan(table, ASSET_COLUMNS, ASSET_READ_ONLY);
  const out = plan as Plan<AssetImport>;
  if (out.errors.length) return out;

  const byTag = tagFinder(existing);
  const byName = new Map<string, ExistingAsset[]>();
  for (const a of existing) byName.set(a.name.toLowerCase(), [...(byName.get(a.name.toLowerCase()) ?? []), a]);
  const seenTags = new Map<string, number>();
  const seenIds = new Map<string, number>();

  body.forEach((cells, i) => {
    const line = i + 2;
    const get = (f: keyof typeof ASSET_COLUMNS) => (cols[f] === undefined ? undefined : (cells[cols[f]!] ?? ""));
    const messages: string[] = [];
    const name = get("name") ?? "";
    const tag = get("assetTag");
    if (!name) return out.rows.push({ line, name: tag || "(no name)", action: "skip", messages: ["Name is empty"] });
    if (name.length > 200) messages.push("Name is longer than 200 characters");
    if (tag) {
      const first = seenTags.get(tagKey(tag));
      if (first) messages.push(`Asset tag ${tag} is also on line ${first}`);
      else seenTags.set(tagKey(tag), line);
    }

    const opt = (f: keyof typeof ASSET_COLUMNS) => {
      const v = get(f);
      return v === undefined ? undefined : v || null;
    };
    const data: AssetImport = { name: name.slice(0, 200) };
    if (tag) data.tag = tag;
    for (const f of ["category", "manufacturer", "model", "serialNumber", "meterUnit", "notes"] as const) {
      const v = opt(f);
      if (v !== undefined) data[f] = v;
    }
    const loc = get("location");
    if (loc !== undefined) data.locationPath = splitPath(loc);
    const parent = get("parent");
    if (parent !== undefined) data.parent = parent;
    const status = get("status");
    if (status) {
      const s = status.toUpperCase() === "REMOVED" ? "RETIRED" : status.toUpperCase(); // files from before say "retired"
      if (s === "ACTIVE" || s === "INACTIVE" || s === "RETIRED") data.status = s;
      else messages.push(`Status "${status}" should be active, inactive or removed`);
    }
    const meter = readNumber(get("meter"), "Meter", messages);

    // Match: by tag (the one it has, or had), else by name (when the name is unique).
    let match: ExistingAsset | undefined;
    if (tag) {
      match = byTag(tag);
      if (!match && tagNumber(tag)) messages.push(`No machine has tag ${tag}. For a new machine, leave the tag empty: the app gives it one`);
      else if (!match) messages.push(`Note: gets a tag from the app. ${tag} is kept as its old tag`);
    } else {
      const named = byName.get(name.toLowerCase()) ?? [];
      // Equipment in service comes before something removed with the same name.
      const live = named.filter((a) => a.status !== "RETIRED");
      const same = live.length && data.status !== "RETIRED" ? live : named;
      if (same.length === 1) match = same[0];
      else if (same.length > 1) messages.push(`${same.length} machines are called "${name}" — add an Asset tag column to say which one`);
    }
    if (match) {
      const first = seenIds.get(match.id);
      if (first && messages.every((m) => m.startsWith("Note:"))) messages.push(`${match.name} is also on line ${first}`);
      else if (!first) seenIds.set(match.id, line);
    }
    if (match?.status === "RETIRED" && data.status !== "RETIRED") {
      messages.push(`${match.name} was removed. Put it back in service first, or if this is a new one, add it by hand`);
    }
    if (meter != null) {
      if (match?.currentMeter != null && meter < match.currentMeter) messages.push(`Meter ${meter} is below the current reading (${match.currentMeter})`);
      else if (match?.currentMeter !== meter) data.meter = meter;
    }

    const errors = messages.filter((m) => !m.startsWith("Note:"));
    if (errors.length) return out.rows.push({ line, name, action: "skip", messages });
    out.rows.push({ line, name, action: match ? "update" : "create", id: match?.id, data, messages });
  });

  // Parents: must name an asset that exists or is in this file, and not loop.
  const finalAssets = new Map(existing.map((a) => [a.id, { id: a.id, name: a.name, parentId: a.parentId }]));
  const keyFor = (r: PlannedRow<AssetImport>) => r.id ?? `new:${r.line}`;
  const findParent = (ref: string): string | null | "ambiguous" => {
    const l = ref.toLowerCase();
    // As above: equipment in service comes before something removed with the same name.
    const found = out.rows.filter((r) => r.data && (tagKey(r.data.tag ?? "") === tagKey(ref) || r.data.name.toLowerCase() === l));
    const kept = found.filter((r) => r.data!.status !== "RETIRED");
    const inFile = kept.length ? kept : found;
    if (inFile.length === 1) return keyFor(inFile[0]);
    const tagged = byTag(ref);
    if (tagged) return tagged.id;
    const all = byName.get(l) ?? [];
    const live = all.filter((a) => a.status !== "RETIRED");
    const named = live.length ? live : all;
    if (named.length === 1) return named[0].id;
    return inFile.length + named.length > 1 ? "ambiguous" : null;
  };
  for (const r of out.rows) if (r.data) finalAssets.set(keyFor(r), { id: keyFor(r), name: r.data.name, parentId: finalAssets.get(keyFor(r))?.parentId ?? null });
  for (const r of out.rows) {
    if (r.data?.parent === "") {
      finalAssets.get(keyFor(r))!.parentId = null;
      r.data.parentKey = null;
    }
    if (!r.data?.parent) continue;
    const p = findParent(r.data.parent);
    if (p === null || p === "ambiguous") {
      r.messages.push(p === null ? `Parent asset "${r.data.parent}" not found` : `More than one machine matches parent "${r.data.parent}" — use its asset tag`);
      r.action = "skip";
      continue;
    }
    const all = [...finalAssets.values()];
    if (wouldCycle(all, keyFor(r), p)) {
      r.messages.push(`Parent "${r.data.parent}" would put the equipment under itself`);
      r.action = "skip";
      continue;
    }
    finalAssets.get(keyFor(r))!.parentId = p;
    r.data.parentKey = p;
  }
  for (const r of out.rows) {
    if (r.action !== "skip") continue;
    delete r.data;
    r.messages = r.messages.filter((m) => !m.startsWith("Note:")); // only what's wrong
  }
  return out;
}

/** Location paths an asset plan needs that don't exist yet, parents first. */
export function missingLocations(plan: Plan<AssetImport>, locations: { id: string; name: string; parentId: string | null }[]): string[][] {
  const known = new Set(flattenTree(locations).map((l) => [...l.path, l.name].map((p) => p.toLowerCase()).join("\u0000")));
  const missing = new Map<string, string[]>();
  for (const r of plan.rows) {
    const path = r.data?.locationPath ?? [];
    for (let d = 1; d <= path.length; d++) {
      const key = path.slice(0, d).map((p) => p.toLowerCase()).join("\u0000");
      if (!known.has(key) && !missing.has(key)) missing.set(key, path.slice(0, d));
    }
  }
  return [...missing.values()].sort((a, b) => a.length - b.length);
}

// ─── Parts ───────────────────────────────────────────────────────────────────

export const PART_COLUMNS = {
  name: ["Name", "Part", "Part name", "Item"],
  partNumber: ["Part number", "Part #", "Part no", "SKU", "Item number"],
  quantity: ["On hand", "Quantity", "Qty", "Stock on hand"],
  unit: ["Unit", "UOM", "Unit of measure"],
  minQuantity: ["Low-stock level", "Min", "Minimum", "Reorder point", "Min quantity"],
  unitCost: ["Unit cost", "Cost", "Price"],
  storageLocation: ["Stored at", "Bin", "Location", "Storage location"],
  vendor: ["Vendor", "Supplier"],
  active: ["Active"],
};
const PART_READ_ONLY = ["Stock", "Stock value"];

export interface PartImport {
  name: string;
  partNumber?: string | null;
  quantity?: number;
  unit?: string;
  minQuantity?: number | null;
  unitCost?: number | null;
  storageLocation?: string | null;
  vendor?: string | null;
  active?: boolean;
}

interface ExistingPart {
  id: string;
  name: string;
  partNumber: string | null;
  quantity: number;
}

export function planPartImport(table: string[][], existing: ExistingPart[]): Plan<PartImport> {
  const { cols, body, plan } = startPlan(table, PART_COLUMNS, PART_READ_ONLY);
  const out = plan as Plan<PartImport>;
  if (out.errors.length) return out;

  const byNumber = new Map(existing.filter((p) => p.partNumber).map((p) => [p.partNumber!.toLowerCase(), p]));
  const byName = new Map<string, ExistingPart[]>();
  for (const p of existing) byName.set(p.name.toLowerCase(), [...(byName.get(p.name.toLowerCase()) ?? []), p]);
  const seen = new Map<string, number>();

  body.forEach((cells, i) => {
    const line = i + 2;
    const get = (f: keyof typeof PART_COLUMNS) => (cols[f] === undefined ? undefined : (cells[cols[f]!] ?? ""));
    const messages: string[] = [];
    const name = get("name") ?? "";
    const number = get("partNumber");
    if (!name) return out.rows.push({ line, name: number || "(no name)", action: "skip", messages: ["Name is empty"] });
    const key = (number || name).toLowerCase();
    const first = seen.get(key);
    if (first) messages.push(`${number ? `Part number ${number}` : `"${name}"`} is also on line ${first}`);
    else seen.set(key, line);

    const data: PartImport = { name: name.slice(0, 200) };
    if (number !== undefined) data.partNumber = number || null;
    const qty = readNumber(get("quantity"), "On hand", messages);
    if (qty != null) data.quantity = qty;
    const unit = get("unit");
    if (unit) data.unit = unit.slice(0, 20);
    const min = readNumber(get("minQuantity"), "Low-stock level", messages);
    if (min !== null) {
      if (min !== undefined) data.minQuantity = min;
      else if (get("minQuantity") === "") data.minQuantity = null;
    }
    const cost = readNumber(get("unitCost"), "Unit cost", messages);
    if (cost !== null) {
      if (cost !== undefined) data.unitCost = cost;
      else if (get("unitCost") === "") data.unitCost = null;
    }
    for (const f of ["storageLocation", "vendor"] as const) {
      const v = get(f);
      if (v !== undefined) data[f] = v || null;
    }
    const active = readYesNo(get("active"));
    if (active !== undefined) data.active = active;

    let match: ExistingPart | undefined;
    if (number) match = byNumber.get(number.toLowerCase());
    else {
      const same = byName.get(name.toLowerCase()) ?? [];
      if (same.length === 1) match = same[0];
      else if (same.length > 1) messages.push(`${same.length} parts are called "${name}" — add a Part number column to say which one`);
    }
    if (messages.length) return out.rows.push({ line, name, action: "skip", messages });
    if (match && data.quantity != null && data.quantity !== match.quantity) {
      messages.push(`Note: stock count ${match.quantity} → ${data.quantity}`);
    }
    out.rows.push({ line, name, action: match ? "update" : "create", id: match?.id, data, messages });
  });
  return out;
}

// ─── Contacts ────────────────────────────────────────────────────────────────

export const CONTACT_COLUMNS = {
  name: ["Name", "Company", "Contact"],
  service: ["Service", "Trade", "Type"],
  person: ["Contact person", "Person", "Ask for"],
  phones: ["Phone numbers", "Phone", "Phones", "Number"],
  address: ["Address"],
  notes: ["Notes"],
};

export interface ContactImport {
  service: string;
  name: string;
  phones: string;
  person?: string | null;
  address?: string | null;
  notes?: string | null;
}

/** A row with the same service and name as an existing contact updates it. */
export function planContactImport(table: string[][], existing: { id: string; service: string; name: string }[]): Plan<ContactImport> {
  const { cols, body, plan } = startPlan(table, CONTACT_COLUMNS, []);
  const out = plan as Plan<ContactImport>;
  if (out.errors.length) return out;

  const key = (c: { service: string; name: string }) => `${c.service}\u0000${c.name}`.toLowerCase();
  const byKey = new Map(existing.map((c) => [key(c), c.id]));
  const seen = new Map<string, number>();
  body.forEach((cells, i) => {
    const line = i + 2;
    const get = (f: keyof typeof CONTACT_COLUMNS) => (cols[f] === undefined ? undefined : (cells[cols[f]!] ?? ""));
    const name = get("name") || "(no name)";
    const skip = (message: string) => out.rows.push({ line, name, action: "skip", messages: [message] });
    if (!get("service")) return skip("Service is empty");
    const parsed = contactSchema.safeParse({ service: get("service"), name: get("name"), phones: get("phones") ?? "", person: get("person"), address: get("address"), notes: get("notes") });
    if (!parsed.success) {
      const { error, field } = firstError(parsed.error);
      return skip(`${CONTACT_COLUMNS[field as keyof typeof CONTACT_COLUMNS][0]}: ${error}`);
    }
    const first = seen.get(key(parsed.data));
    if (first) return skip(`Also on line ${first}`);
    seen.set(key(parsed.data), line);

    const data: ContactImport = { service: parsed.data.service, name: parsed.data.name, phones: parsed.data.phones };
    for (const f of ["person", "address", "notes"] as const) if (cols[f] !== undefined) data[f] = parsed.data[f] ?? null;
    const id = byKey.get(key(parsed.data));
    out.rows.push({ line, name, action: id ? "update" : "create", id, data, messages: [] });
  });
  return out;
}

// ─── PM schedules ────────────────────────────────────────────────────────────

export const TASK_COLUMNS = {
  name: ["Schedule", "PM", "PM schedule", "Title"],
  asset: ["Asset", "Machine", "Equipment", "Asset name"],
  assetTag: ["Asset tag", "Tag"],
  calendarEvery: ["Every"],
  calendarUnit: ["Unit", "Period"],
  usageEvery: ["Every (meter)", "Meter interval"],
  startDate: ["First due", "Start date"],
  checklist: ["Checklist"],
  instructions: ["Instructions"],
  active: ["Active"],
};
const TASK_LABEL: Record<string, string> = {
  title: "Schedule",
  calendarEvery: "Every",
  calendarUnit: "Unit",
  usageEvery: "Every (meter)",
  startDate: "First due",
  instructions: "Instructions",
};

/** Fields not in the file are left out: defaults for a new schedule, unchanged on an existing one. */
export interface TaskImport {
  assetId: string;
  title: string;
  calendarEvery: number | null;
  calendarUnit: IntervalUnit | null;
  usageEvery: number | null;
  startDate: Date;
  checklist?: ChecklistItem[];
  instructions?: string | null;
  active?: boolean;
}

interface TaskAsset {
  id: string;
  name: string;
  assetTag: string | null;
  oldTag?: string | null;
  meterUnit: string | null;
}

interface ExistingTask {
  id: string;
  assetId: string;
  title: string;
  calendarEvery: number | null;
  calendarUnit: IntervalUnit | null;
  usageEvery: number | null;
  startDate: Date;
  checklist: unknown;
  checklistTemplateId: string | null;
}

/** A date as "2027-01-04", or as Excel rewrites it: "1/4/2027", "1/4/27". Null if it isn't a real date. */
export function readDate(raw: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(raw);
  const iso = us ? `${us[3].padStart(4, "20")}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : raw;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && toDateInput(d) === iso ? iso : null;
}

/** One checklist item per line. "(pass/fail)" at the end makes it an inspection
 *  result; other lines are tick boxes, unless the schedule already has an item
 *  with that label (a reading keeps its limits). */
function readChecklist(raw: string, existing: ChecklistItem[], messages: string[]): ChecklistItem[] {
  const items = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[•*-]\s*/, "").trim())
    .filter(Boolean)
    .map((l): ChecklistItem => {
      const label = l.replace(/\s*\(pass\s*\/\s*fail\)$/i, "");
      if (label !== l) return { label, type: "PASS_FAIL" };
      return existing.find((e) => e.label.toLowerCase() === l.toLowerCase()) ?? { label, type: "CHECK" };
    });
  const valid = parseChecklist(items);
  if (valid.length !== items.length) messages.push("A checklist item is empty or longer than 300 characters");
  return valid;
}

export function planTaskImport(table: string[][], assets: TaskAsset[], existing: ExistingTask[], today = new Date()): Plan<TaskImport> {
  const { cols, body, plan } = startPlan(table, TASK_COLUMNS, []);
  const out = plan as Plan<TaskImport>;
  if (!out.errors.length && cols.asset === undefined && cols.assetTag === undefined) out.errors.push('No "Asset" column found. It says which machine each schedule is for (its name or asset tag).');
  if (out.errors.length) return out;

  const byTag = tagFinder(assets);
  const seen = new Map<string, number>();
  body.forEach((cells, i) => {
    const line = i + 2;
    const get = (f: keyof typeof TASK_COLUMNS) => (cols[f] === undefined ? undefined : (cells[cols[f]!] ?? ""));
    const messages: string[] = [];
    const title = get("name") ?? "";
    const tag = get("assetTag");
    const ref = tag || get("asset") || "";
    const name = `${get("asset") || tag || "(no equipment)"} — ${title || "(no name)"}`;
    const skip = () => out.rows.push({ line, name, action: "skip", messages });
    if (!title) messages.push(`${TASK_COLUMNS.name[0]} is empty`);
    if (!ref) messages.push("Asset is empty");
    if (messages.length) return skip();

    // The asset: by tag, else by name.
    const l = ref.toLowerCase();
    const tagged = byTag(ref);
    const found = tagged ? [tagged] : tag ? [] : assets.filter((a) => a.name.toLowerCase() === l);
    if (found.length !== 1) {
      messages.push(found.length ? `${found.length} machines are called "${ref}" — add an Asset tag column to say which one` : `Equipment "${ref}" not found — import it first`);
      return skip();
    }
    const asset = found[0];

    const key = `${asset.id} ${title.toLowerCase()}`;
    const first = seen.get(key);
    if (first) messages.push(`This schedule is also on line ${first}`);
    else seen.set(key, line);
    const same = existing.filter((t) => t.assetId === asset.id && t.title.toLowerCase() === title.toLowerCase());
    if (same.length > 1) messages.push(`${asset.name} already has ${same.length} schedules called "${title}" — rename one first`);
    const match = same[0];

    // Columns not in the file keep what an existing schedule has.
    const value = (f: "calendarEvery" | "calendarUnit" | "usageEvery") => get(f) ?? String(match?.[f] ?? "");
    const rawDate = get("startDate");
    const date = rawDate ? readDate(rawDate) : null;
    const calendarEvery = value("calendarEvery");
    if (rawDate && !date) messages.push(`First due "${rawDate}" isn't a date — use 2027-01-31 or 1/31/2027`);
    else if (!rawDate && calendarEvery && !match) messages.push("First due is empty");
    const parsed = taskSchema.safeParse({
      title,
      instructions: get("instructions"),
      calendarEvery,
      calendarUnit: value("calendarUnit").toUpperCase().replace(/S$/, ""),
      usageEvery: value("usageEvery").replace(/,/g, ""),
      startDate: date ?? toDateInput(match?.startDate ?? today),
      active: "on",
    });
    if (!parsed.success) for (const e of parsed.error.issues) messages.push(`${TASK_LABEL[String(e.path[0])] ?? e.path[0]}: ${e.message}`);
    if (parsed.data?.usageEvery && !asset.meterUnit) messages.push(`${asset.name} has no meter unit — set one (hours, miles…) on the equipment first`);

    const rawChecklist = get("checklist");
    const checklist = rawChecklist === undefined ? undefined : readChecklist(rawChecklist, parseChecklist(match?.checklist), messages);
    if (messages.length || !parsed.data) return skip();

    const t = parsed.data;
    const active = readYesNo(get("active"));
    if (match?.checklistTemplateId && checklist) messages.push("Note: checklist left alone — it comes from a checklist template");
    if (active === false) messages.push("Note: paused — makes no work orders until you turn it on");
    out.rows.push({
      line,
      name,
      action: match ? "update" : "create",
      id: match?.id,
      messages,
      data: {
        assetId: asset.id,
        title: t.title,
        calendarEvery: t.calendarEvery ?? null,
        calendarUnit: t.calendarUnit ?? null,
        usageEvery: t.usageEvery ?? null,
        startDate: t.startDate,
        ...(checklist && !match?.checklistTemplateId && { checklist }),
        ...(cols.instructions !== undefined && { instructions: t.instructions ?? null }),
        ...(active !== undefined && { active }),
      },
    });
  });
  return out;
}

export function summarizePlan(plan: Plan<unknown>) {
  return {
    create: plan.rows.filter((r) => r.action === "create").length,
    update: plan.rows.filter((r) => r.action === "update").length,
    skip: plan.rows.filter((r) => r.action === "skip").length,
  };
}
