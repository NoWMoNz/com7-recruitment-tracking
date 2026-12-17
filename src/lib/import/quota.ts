import { isCountedPosition } from "../domain/counted-positions";
import type { Branch, ImportInitial, LocalDate, Position, QuotaLine } from "@/lib/domain/types";
import { EXCLUDED_SHOPS } from "./excluded-shops";

/** One line of the "All" sheet in HR's "Quota Branch" report. A line with no position is the branch total. */
export interface QuotaRow {
  id: string;
  shop: string;
  /** "Group เล็ก", e.g. Studio7, BaNANA. */
  brand: string;
  /** "Group ใหญ่", the business unit: Apple, BaNANA, iCare… */
  bu: string;
  region: string;
  province: string;
  position: string;
  quota: number;
  actual: number;
  /** quota − actual: above zero = short, below zero = over. */
  vacant: number;
  /** How many of the missing people HR has put on Hold (0 or absent = none): see holdCount. */
  hold?: number;
}

export interface QuotaImport {
  branches: Branch[];
  positions: Position[];
  /** One row per missing person, ready for the Import_Initial tab. */
  initial: ImportInitial[];
  warnings: string[];
  /** Quota / Actual of every position line that has a code, closed shops included (the page decides what to show). */
  quota: QuotaLine[];
  summary: {
    branches: number;
    positions: number;
    openings: number;
    shortRows: number;
    over: number;
    /** Of the openings, how many were imported as Hold (HR marked the line "hold"). */
    holdOpenings: number;
    closedBranches: number;
    /** Missing people of closed shops, left out. */
    closedOpenings: number;
    /** Missing people of positions left out of the counts (see UNCOUNTED_POSITIONS), left out. */
    uncountedOpenings: number;
    /** Shops HR's file does not mark closed but the system already has as Closed: they stay closed. */
    keptClosed: string[];
    /** Excluded shops (see EXCLUDED_SHOPS) that the file listed and that were left out. */
    excluded: string[];
  };
}

export interface ConvertOptions {
  /** Shops Closed in the system's Branches tab, with their close date: a shop stays closed once closed. */
  closedInSystem?: ReadonlyMap<string, LocalDate | null>;
  /** Shop IDs left out entirely. Defaults to EXCLUDED_SHOPS. */
  excludedShops?: ReadonlySet<string>;
  /** Company of the report's shops. Defaults to COM7: HR's "Quota Branch" report covers Com7's shops. */
  company?: string;
}

export const COM7 = "Com7";

const CLOSED_MARK = /\s*\(\s*ปิด\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{2,4})\s*\)\s*$/;

/** HR marks a closed shop by ending its name with "(ปิด25/10/69)": the date in the Buddhist era, year in 2 or 4 digits. */
export function closedDate(shop: string): LocalDate | null {
  const m = CLOSED_MARK.exec(shop.trim());
  if (!m) return null;
  const [d, mo] = [Number(m[1]), Number(m[2])];
  const be = m[3].length === 2 ? 2500 + Number(m[3]) : Number(m[3]);
  const y = be - 543;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** HR's shop name as written, without a closing marker: "ID 1831_BBP-MarketVillage(ปิด25/10/69)" -> "ID 1831_BBP-MarketVillage". */
export function withoutClosedMark(shop: string): string {
  return shop.replace(CLOSED_MARK, "").trim();
}

/** "ID 103_Studio 7_Paradise Park_Srinakarin" -> "Studio 7 Paradise Park Srinakarin" (without a closing marker). */
export function branchName(shop: string): string {
  return shop
    .replace(CLOSED_MARK, "")
    .replace(/^ID\s*\d+\s*_?/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/**
 * Report date written in the file name: "Quota Branch 11 Nov 2026.xls" or "Quota Branch 27.11.2026.xls"
 * (day.month.year, also with - or _; a Buddhist-era year such as 2569 is converted).
 */
export function reportDateFromName(name: string): LocalDate | null {
  const iso = (y: number, month: number, day: number): LocalDate | null => {
    if (y > 2400) y -= 543;
    const dt = new Date(Date.UTC(y, month - 1, day));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  const named = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(name);
  if (named) {
    const month = MONTHS[named[2].toLowerCase()];
    return month ? iso(Number(named[3]), month, Number(named[1])) : null;
  }
  const numeric = /(?<!\d)(\d{1,2})[._-](\d{1,2})[._-](\d{4})(?!\d)/.exec(name);
  return numeric ? iso(Number(numeric[3]), Number(numeric[2]), Number(numeric[1])) : null;
}

/** Column numbers (1-based) of the fields read from the "All" sheet. */
export interface AllColumns {
  id: number;
  shop: number;
  brand: number;
  bu: number;
  region: number;
  province: number;
  position: number;
  quota: number;
  actual: number;
  vacant: number;
  /** Optional: the "Hold" flag column, and the columns that can carry its head count ("Hold_", "Hold_2"). */
  holdFlag?: number;
  holdCounts: number[];
}

/**
 * HR flags a line "hold" in the Hold column and writes how many are on hold in the next column ("Hold_") or,
 * in the revised sheet, in "Hold_2". Either one carries the number; the first non-zero wins. No flag = 0.
 */
export function holdCount(flag: string, counts: number[]): number {
  if (flag.trim().toLowerCase() !== "hold") return 0;
  const n = counts.find((c) => c > 0);
  return n ? Math.round(n) : 0;
}

/**
 * Finds the "All" sheet's columns from its header row (index 0 = column 1). HR's newer reports head both the shop
 * and the position column "ชื่อตำแหน่งงาน" instead of "Shop" / "Position": the first is the shop, the second the position.
 */
export function allColumns(headers: string[]): AllColumns {
  const at = new Map<string, number[]>();
  headers.forEach((h, i) => {
    const k = h.trim();
    if (k) at.set(k, [...(at.get(k) ?? []), i + 1]);
  });
  const twice = at.get("ชื่อตำแหน่งงาน");
  const pair = twice && twice.length >= 2 ? twice : undefined;
  const need = (label: string, c: number | undefined) => {
    if (!c) throw new Error(`ชีต All ไม่มีคอลัมน์ "${label}"`);
    return c;
  };
  const one = (name: string) => need(name, at.get(name)?.[0]);
  return {
    id: one("ID"),
    shop: need("Shop", at.get("Shop")?.[0] ?? pair?.[0]),
    brand: one("Group เล็ก"),
    bu: one("Group ใหญ่"),
    region: one("ภาค"),
    province: one("จังหวัด"),
    // The 10.12.2026 report keeps "Shop" and names only the position column "ชื่อตำแหน่งงาน".
    position: need("Position", at.get("Position")?.[0] ?? pair?.[1] ?? (at.has("Shop") ? twice?.[0] : undefined)),
    quota: one("Quota"),
    actual: one("Actual"),
    vacant: one("Vacant"),
    holdFlag: at.get("Hold")?.[0],
    holdCounts: ["Hold_", "Hold_2"].flatMap((h) => at.get(h)?.[0] ?? []),
  };
}

/**
 * Turns the quota report into master data and opening vacancies:
 * every branch and position it mentions, and one Import_Initial row (status Vacancy) per person short.
 * Over-staffed positions and positions without a quota create nothing. A shop is closed when HR's name says so
 * (HR's date) or when the system already has it Closed (the system's date); excluded shops are skipped.
 */
export function convertQuota(
  rows: QuotaRow[],
  codeByName: ReadonlyMap<string, string>,
  requestDate: LocalDate,
  people: ReadonlyMap<string, { am: string; rm: string }> = new Map(),
  options: ConvertOptions = {},
): QuotaImport {
  const closedInSystem = options.closedInSystem ?? new Map<string, LocalDate | null>();
  const excludedShops = options.excludedShops ?? new Set(EXCLUDED_SHOPS);
  const excluded = new Set<string>();
  const keptClosed: string[] = [];
  const warnings: string[] = [];
  const branches = new Map<string, Branch>();
  const positions = new Map<string, Position>();
  const initial: ImportInitial[] = [];
  const quotaLines: QuotaLine[] = [];
  const missing = new Set<string>();
  let shortRows = 0;
  let over = 0;
  let holdOpenings = 0;
  let closedOpenings = 0;
  let uncountedOpenings = 0;
  const closedIds = new Set<string>();

  for (const r of rows) {
    const id = r.id.trim();
    if (!id) continue;
    if (excludedShops.has(id)) {
      excluded.add(id);
      continue;
    }
    const known = branches.get(id);
    if (!known) {
      const hrClosed = closedDate(r.shop);
      const systemClosed = !hrClosed && closedInSystem.has(id);
      if (systemClosed) keptClosed.push(id);
      const closeDate = hrClosed ?? (systemClosed ? closedInSystem.get(id)! : null);
      const closed = Boolean(hrClosed) || systemClosed;
      branches.set(id, {
        branch_code: id,
        branch_name: branchName(r.shop) || r.shop.trim(),
        brand: r.brand.trim(),
        bu: r.bu.trim(),
        province: r.province.trim(),
        region: r.region.trim(),
        // A closed shop keeps its branch row (history, reports) but gets its date, and no vacancies below.
        status: closed ? "Closed" : "Open",
        open_date: null,
        close_date: closeDate,
        am: people.get(id)?.am ?? "",
        rm: people.get(id)?.rm ?? "",
        // The shop as HR names it (the same text as the Zone sheet's Name_ column), e.g. "ID 105_Studio 7_Central_Khonkaen".
        full_name: withoutClosedMark(r.shop),
        ta: "",
        company: options.company ?? COM7,
        new_store: false,
      });
      if (closed) closedIds.add(id);
    } else if (known.region !== r.region.trim() || known.province !== r.province.trim()) {
      warnings.push(`สาขา ${id} มีภาค/จังหวัดไม่ตรงกันในไฟล์ ใช้ค่าแรก (${known.region} · ${known.province})`);
    }

    const name = r.position.trim();
    if (!name) continue;
    const code = codeByName.get(name);
    if (!code) {
      missing.add(name);
      continue;
    }
    quotaLines.push({ branch_code: id, position_code: code, quota: Math.round(r.quota), actual: Math.round(r.actual), report_date: requestDate });
    if (!positions.has(code)) positions.set(code, { position_code: code, position_name: name, position_group: "", sla_days: null });

    const short = Math.round(r.vacant);
    // Positions left out of the counts keep their Quota line (shown on the manpower page) but open nothing.
    if (!isCountedPosition(name)) {
      if (short > 0) uncountedOpenings += short;
      continue;
    }
    if (short < 0) over += -short;
    if (short <= 0) continue;
    if (closedIds.has(id)) {
      closedOpenings += short;
      continue;
    }
    shortRows++;
    const wanted = Math.round(r.hold ?? 0);
    if (wanted > short) warnings.push(`สาขา ${id} ตำแหน่ง "${name}" ขาด ${short} แต่ HR ระบุ Hold ${wanted} ใช้ ${short}`);
    const onHold = Math.min(Math.max(wanted, 0), short);
    holdOpenings += onHold;
    for (let i = 0; i < short; i++) {
      // The last `onHold` openings start as Hold (since the report date), the rest as Vacancy.
      const isHold = i >= short - onHold;
      initial.push({
        branch_code: id,
        position_code: code,
        request_date: requestDate,
        ta_email: "",
        status: isHold ? "Hold" : "Vacancy",
        title: "",
        first_name: "",
        last_name: "",
        offer_date: null,
        sourcing_channel: "",
        hold_since: isHold ? requestDate : null,
        processed_at: "",
      });
    }
  }

  for (const name of missing) warnings.push(`ไม่พบรหัสของตำแหน่ง "${name}" ในชีต Quota01_Summary จึงข้ามไป`);
  return {
    branches: [...branches.values()],
    positions: [...positions.values()],
    initial,
    quota: quotaLines,
    warnings,
    summary: { branches: branches.size, positions: positions.size, openings: initial.length, shortRows, over, holdOpenings, closedBranches: closedIds.size, closedOpenings, uncountedOpenings, keptClosed, excluded: [...excluded] },
  };
}

/**
 * Rows the system holds for other companies' reports (e.g. Double7): branches the file does not list whose BU is
 * none of the file's BUs, with their Quota lines. The import's Branches and Quota tabs are pasted over the whole
 * Sheet tab, so they carry these along unchanged.
 */
export function otherBuRows(fileBranches: Branch[], sheetBranches: Branch[], sheetQuota: QuotaLine[]): { branches: Branch[]; quota: QuotaLine[] } {
  const inFile = new Set(fileBranches.map((b) => b.branch_code));
  const fileBus = new Set(fileBranches.map((b) => b.bu.trim()));
  const branches = sheetBranches.filter((b) => b.bu.trim() && !inFile.has(b.branch_code) && !fileBus.has(b.bu.trim()));
  const codes = new Set(branches.map((b) => b.branch_code));
  return { branches, quota: sheetQuota.filter((l) => codes.has(l.branch_code)) };
}

/**
 * Position codes from the "Quota01_Summary" sheet, where a position line is the code indented under its branch,
 * with the position name in another column: ["    BSM", "    Branch Sales Manager"] -> BSM.
 */
export function codesFromSummary(lines: { code: string; name: string }[]): { codes: Map<string, string>; warnings: string[] } {
  const codes = new Map<string, string>();
  const warnings: string[] = [];
  for (const { code, name } of lines) {
    if (!/^\s+\S/.test(code)) continue; // branch lines and headers are not indented
    const c = code.trim();
    const n = name.trim();
    if (!n || c === "รหัสตำแหน่ง") continue;
    const seen = codes.get(n);
    if (seen && seen !== c) warnings.push(`ตำแหน่ง "${n}" มีหลายรหัส (${seen}, ${c}) ใช้ ${seen}`);
    else codes.set(n, c);
  }
  return { codes, warnings };
}

/** One line of the "Zone" sheet: a shop's Area Manager and Regional Manager. */
export interface ZoneRow {
  id: string;
  am: string;
  rm: string;
}

const personName = (v: string) => (v.trim() === "-" ? "" : v.trim());

/**
 * AM / RM per shop ID. HR's Zone sheet repeats some IDs with one named row and one blank row, so the named
 * row wins; two different named rows keep the first, with a warning.
 */
export function peopleFromZone(rows: ZoneRow[]): { byId: Map<string, { am: string; rm: string }>; warnings: string[] } {
  const byId = new Map<string, { am: string; rm: string }>();
  const warnings: string[] = [];
  for (const r of rows) {
    const id = r.id.trim();
    if (!id) continue;
    const next = { am: personName(r.am), rm: personName(r.rm) };
    const seen = byId.get(id);
    const named = (p: { am: string; rm: string } | undefined) => Boolean(p && (p.am || p.rm));
    if (!named(seen)) byId.set(id, next);
    else if (named(next) && (seen!.am !== next.am || seen!.rm !== next.rm)) {
      warnings.push(`สาขา ${id} มี AM/RM หลายชุดในชีต Zone ใช้ชุดแรก (AM ${seen!.am || "-"} · RM ${seen!.rm || "-"})`);
    }
  }
  return { byId, warnings };
}
