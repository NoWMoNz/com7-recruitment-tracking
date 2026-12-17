import { isCountedPosition } from "../domain/counted-positions";
import type { Branch, ImportInitial, LocalDate, Position, QuotaLine, Requisition } from "@/lib/domain/types";
import { branchName, closedDate } from "./quota";

/**
 * HR's Double7 quota report ("Quota Double7 …"): True Shop and True Shop(Dtac) shops, IDs 7xxxx.
 * Its "data" sheet has one line per shop × position code (ID, รหัสตำแหน่ง, โควต้า, ปัจจุบัน, Vacancy, Hold),
 * with no shop name, region or province: names come from the Quota01_Summary sheet ("T-ID 70002" lines),
 * the rest from the system's Branches tab.
 */
export const DOUBLE7_BU = "Double7";

export interface Double7Row {
  id: string;
  code: string;
  quota: number;
  actual: number;
  /** How many of the missing people HR has put on Hold (a number in this report, not a "hold" flag). */
  hold: number;
}

/** "T-ID 70002" lines of Quota01_Summary -> shop ID -> HR's shop name ("ID 70002_True Shop Lotus's Laksi"). */
export function shopsFromSummary(lines: { code: string; name: string }[]): Map<string, string> {
  const shops = new Map<string, string>();
  for (const { code, name } of lines) {
    const m = /^T-ID\s*(\d+)$/.exec(code.trim());
    if (m && name.trim() && !shops.has(m[1])) shops.set(m[1], name.trim());
  }
  return shops;
}

/** The Branches tab's brand for a Double7 shop: "Dtac" for a True Shop(Dtac) shop, else "True Shop". */
export const double7Brand = (shop: string) => (/\(\s*dtac\s*\)/i.test(shop) ? "Dtac" : "True Shop");

export interface Double7Plan {
  /** The report's Quota lines; they replace every line of the file's shops in the Quota tab. */
  quota: QuotaLine[];
  /** Branch codes of the Quota tab's lines that stay (not shops of this file). */
  keepQuota: string[];
  /** Lines of the file's shops already in the Quota tab, replaced. */
  replacedQuota: number;
  /** One row per missing person, for shop × positions the system has never had a seat for. */
  initial: ImportInitial[];
  /** Double7 shops in the Branches tab that have no name yet. */
  names: { branch_code: string; branch_name: string; full_name: string }[];
  /** Shops of the file the Branches tab lacks. */
  newBranches: Branch[];
  warnings: string[];
  summary: {
    shops: number;
    lines: number;
    short: number;
    hold: number;
    over: number;
    /** Seats short at shop × positions the system already has (seats or Import_Initial rows): the Quota tab covers them. */
    alreadyLoaded: number;
    /** Double7 shops of the Branches tab the file leaves out. */
    notInFile: string[];
  };
}

export function planDouble7(d: {
  rows: Double7Row[];
  shops: ReadonlyMap<string, string>;
  branches: Branch[];
  positions: Position[];
  /** The Quota tab now. */
  quota: QuotaLine[];
  requisitions: Requisition[];
  /** Import_Initial rows not processed yet. */
  pendingInitial: Pick<ImportInitial, "branch_code" | "position_code">[];
  reportDate: LocalDate;
  /** Province of a shop the Branches tab lacks (the report has none). */
  provinces?: ReadonlyMap<string, string>;
}): Double7Plan {
  const warnings: string[] = [];
  const byCode = new Map(d.branches.map((b) => [b.branch_code, b]));
  const positions = new Map(d.positions.map((p) => [p.position_code, p]));
  const loaded = new Set([...d.requisitions, ...d.pendingInitial].map((r) => `${r.branch_code}|${r.position_code}`));
  const fileIds = new Set(d.rows.map((r) => r.id));

  // The region the Branches tab most often gives a province.
  const regionsOf = new Map<string, Map<string, number>>();
  for (const b of d.branches) {
    if (!b.province || !b.region) continue;
    const m = regionsOf.get(b.province) ?? regionsOf.set(b.province, new Map()).get(b.province)!;
    m.set(b.region, (m.get(b.region) ?? 0) + 1);
  }
  const regionOf = (province: string) => [...(regionsOf.get(province) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  const newBranches = new Map<string, Branch>();
  for (const id of fileIds) {
    if (byCode.has(id)) continue;
    const shop = d.shops.get(id) ?? "";
    const province = d.provinces?.get(id)?.trim() ?? "";
    const region = province ? regionOf(province) : "";
    if (!shop) warnings.push(`สาขา ${id} ไม่มีชื่อในชีต Quota01_Summary`);
    if (!province) warnings.push(`สาขาใหม่ ${id} (${shop || "ไม่มีชื่อ"}) ยังไม่มีจังหวัด/ภาค: ใส่ --province=${id}:<จังหวัด> หรือแก้ในหน้าข้อมูลหลักหลังนำเข้า`);
    else if (!region) warnings.push(`สาขาใหม่ ${id}: ไม่พบภาคของจังหวัด "${province}" ในแท็บ Branches ภาคว่างไว้`);
    const closeDate = closedDate(shop);
    newBranches.set(id, {
      branch_code: id,
      branch_name: branchName(shop),
      brand: double7Brand(shop),
      bu: DOUBLE7_BU,
      province,
      region,
      status: closeDate ? "Closed" : "Open",
      open_date: null,
      close_date: closeDate,
      am: "",
      rm: "",
      full_name: shop.replace(/\s*\(\s*ปิด[^)]*\)\s*$/, "").trim(),
      ta: "",
      company: DOUBLE7_BU,
      new_store: false,
    });
  }

  const quota: QuotaLine[] = [];
  const initial: ImportInitial[] = [];
  const foreign = new Set<string>();
  const unknownPositions = new Set<string>();
  const summary: Double7Plan["summary"] = { shops: 0, lines: 0, short: 0, hold: 0, over: 0, alreadyLoaded: 0, notInFile: [] };
  const ours = new Set<string>();

  for (const r of d.rows) {
    const b = byCode.get(r.id) ?? newBranches.get(r.id)!;
    if (b.bu !== DOUBLE7_BU) {
      if (!foreign.has(r.id)) warnings.push(`สาขา ${r.id} ในแท็บ Branches เป็น BU "${b.bu}" ไม่ใช่ ${DOUBLE7_BU}: ข้ามสาขานี้`);
      foreign.add(r.id);
      continue;
    }
    const p = positions.get(r.code);
    if (!p) {
      unknownPositions.add(r.code);
      continue;
    }
    ours.add(r.id);
    quota.push({ branch_code: r.id, position_code: r.code, quota: Math.round(r.quota), actual: Math.round(r.actual), report_date: d.reportDate });

    const short = Math.round(r.quota - r.actual);
    if (!isCountedPosition(p.position_name)) continue;
    if (short < 0) summary.over += -short;
    if (short <= 0) continue;
    summary.short += short;
    if (b.status === "Closed") continue;
    if (loaded.has(`${r.id}|${r.code}`)) {
      summary.alreadyLoaded += short;
      continue;
    }
    const wanted = Math.round(r.hold);
    if (wanted > short) warnings.push(`สาขา ${r.id} ตำแหน่ง ${r.code} ขาด ${short} แต่ HR ระบุ Hold ${wanted} ใช้ ${short}`);
    const onHold = Math.min(Math.max(wanted, 0), short);
    summary.hold += onHold;
    for (let i = 0; i < short; i++) {
      const isHold = i >= short - onHold;
      initial.push({
        branch_code: r.id,
        position_code: r.code,
        request_date: d.reportDate,
        ta_email: "",
        status: isHold ? "Hold" : "Vacancy",
        title: "",
        first_name: "",
        last_name: "",
        offer_date: null,
        sourcing_channel: "",
        hold_since: isHold ? d.reportDate : null,
        processed_at: "",
      });
    }
  }
  for (const c of unknownPositions) warnings.push(`ไม่พบรหัสตำแหน่ง "${c}" ในแท็บ Positions จึงข้ามไป (เพิ่มในหน้าข้อมูลหลักก่อน)`);

  const names: Double7Plan["names"] = [];
  for (const b of d.branches) {
    if (b.bu !== DOUBLE7_BU || b.branch_name.trim()) continue;
    const full = b.full_name.trim() || (d.shops.get(b.branch_code) ?? "").replace(/\s*\(\s*ปิด[^)]*\)\s*$/, "").trim();
    if (full) names.push({ branch_code: b.branch_code, branch_name: branchName(full), full_name: full });
  }

  summary.shops = ours.size;
  summary.lines = quota.length;
  summary.notInFile = d.branches.filter((b) => b.bu === DOUBLE7_BU && !fileIds.has(b.branch_code)).map((b) => b.branch_code);
  const replacedQuota = d.quota.filter((l) => ours.has(l.branch_code)).length;
  const keepQuota = d.quota.filter((l) => !ours.has(l.branch_code)).map((l) => l.branch_code);
  return { quota, keepQuota, replacedQuota, initial, names, newBranches: [...newBranches.values()], warnings, summary };
}
