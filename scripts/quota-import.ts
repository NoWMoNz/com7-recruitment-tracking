/**
 * แปลงไฟล์ "Quota Branch" จาก HR เป็นข้อมูลพร้อมนำเข้า Google Sheet
 *
 *   pnpm quota:import "Quota Branch 11 Nov 2026.xlsx" [--date=2026-11-11] [--out=ไฟล์ผลลัพธ์.xlsx]
 *
 * ได้ไฟล์ .xlsx 4 แท็บ หัวคอลัมน์ตรงกับ Sheet ของระบบ:
 *   Branches        ทุกสาขาในไฟล์ (ภาค/จังหวัด/BU ตามไฟล์, AM/RM จากชีต Zone, ร้านที่ชื่อลงท้าย "(ปิด…)" เป็น Closed พร้อมวันปิด)
 *   Positions       ทุกตำแหน่ง พร้อมรหัสจากชีต Quota01_Summary
 *   Quota           โควต้าและคนปัจจุบันของทุกสาขา × ตำแหน่ง (วางทับแท็บ Quota ทั้งแท็บทุกครั้งที่ import)
 *                   Branches และ Quota ต่อท้ายด้วยแถวของ BU อื่นที่ไฟล์นี้ไม่มี (เช่น Double7 จาก pnpm double7:import)
 *                   ตามที่อยู่ใน Sheet ตอนนี้ วางทับแล้วจึงไม่หาย
 *   Import_Initial  1 แถวต่อ 1 อัตราที่ขาด (สถานะ Vacancy, วันที่แจ้งสรรหา = วันที่ของรายงาน) ไม่รวมร้านที่ปิดแล้ว
 *                   บรรทัดที่คอลัมน์ Hold = "hold" ใช้จำนวนจากคอลัมน์ Hold_ หรือ Hold_2 (ชีต Data All (Revise)):
 *                   อัตราจำนวนนั้นเป็นสถานะ Hold พร้อมวันที่เริ่มพัก = วันที่ของรายงาน ส่วนที่เหลือเป็น Vacancy
 * กติกาเพิ่ม:
 *   - ร้านใน EXCLUDED_SHOPS (src/lib/import/excluded-shops.ts เช่น 641) ไม่ถูกนำเข้าเลย
 *   - ร้านที่แท็บ Branches ใน Sheet เป็น Closed อยู่แล้ว ยังเป็น Closed (วันปิดเดิม) แม้ไฟล์ HR ไม่ได้เขียนว่าปิด
 *     (อ่าน Sheet ตาม SHEET_ID ใน .env.local; ใส่ --no-sheet เพื่อไม่อ่าน) ถ้าร้านเปิดใหม่จริง ให้แก้สถานะในแท็บ Branches ก่อน import
 * สคริปต์ไม่เขียนลง Sheet เอง: ตรวจไฟล์แล้วคัดลอกไปวางในแท็บเดียวกันของ Sheet
 */
import { basename, dirname, extname, join } from "node:path";
import ExcelJS from "exceljs";
import { UNCOUNTED_POSITIONS } from "../src/lib/domain/counted-positions";
import type { Branch, LocalDate, QuotaLine } from "../src/lib/domain/types";
import { allColumns, codesFromSummary, convertQuota, holdCount, otherBuRows, peopleFromZone, reportDateFromName, type QuotaRow, type ZoneRow } from "../src/lib/import/quota";
import { createSheetsClient } from "../src/lib/sheets/google-auth";
import { rowsToObjects } from "../src/lib/sheets/rows";
import { TABS, type TabName } from "../src/lib/sheets/schema";

type Cell = ExcelJS.CellValue;

function plain(v: Cell): string | number {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("result" in v) return plain(v.result as Cell);
  if ("text" in v) return String(v.text);
  return String(v);
}
const str = (v: Cell) => String(plain(v));
const num = (v: Cell) => {
  const p = plain(v);
  const n = typeof p === "number" ? p : Number(String(p).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function sheet(book: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const ws = book.getWorksheet(name);
  if (!ws) throw new Error(`ไม่พบชีต "${name}" ในไฟล์ (มี: ${book.worksheets.map((w) => w.name).join(", ")})`);
  return ws;
}

/** HR's quota sheet: the revised one when the report has it, else "Data All" (Dec 2026 reports) or "All" (older ones). */
function quotaSheet(book: ExcelJS.Workbook): ExcelJS.Worksheet {
  const ws = ["Data All (Revise)", "Data All", "All"].map((n) => book.getWorksheet(n)).find(Boolean);
  if (!ws) throw new Error(`ไม่พบชีตโควต้า "Data All (Revise)" / "Data All" / "All" ในไฟล์ (มี: ${book.worksheets.map((w) => w.name).join(", ")})`);
  return ws;
}

/** Rows of the "All" sheet, columns found by their header text. */
function readAll(ws: ExcelJS.Worksheet): QuotaRow[] {
  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, col) => (headers[col - 1] = str(c.value)));
  const C = allColumns(Array.from(headers, (h) => h ?? ""));
  const rows: QuotaRow[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const id = plain(row.getCell(C.id).value);
    if (id === "") continue;
    rows.push({
      id: typeof id === "number" ? String(Math.trunc(id)) : String(id).trim(),
      shop: str(row.getCell(C.shop).value),
      brand: str(row.getCell(C.brand).value),
      bu: str(row.getCell(C.bu).value),
      region: str(row.getCell(C.region).value),
      province: str(row.getCell(C.province).value),
      position: str(row.getCell(C.position).value),
      quota: num(row.getCell(C.quota).value),
      actual: num(row.getCell(C.actual).value),
      vacant: num(row.getCell(C.vacant).value),
      hold: C.holdFlag ? holdCount(str(row.getCell(C.holdFlag).value), C.holdCounts.map((c) => num(row.getCell(c).value))) : 0,
    });
  }
  return rows;
}

/** ID / AM / RM columns of the "Zone" sheet, found by their header text. */
function readZone(ws: ExcelJS.Worksheet): ZoneRow[] {
  const header = new Map<string, number>();
  ws.getRow(1).eachCell((c, col) => header.set(str(c.value).trim(), col));
  const C = { id: header.get("ID"), am: header.get("AM"), rm: header.get("RM") };
  if (!C.id || !C.am || !C.rm) throw new Error('ชีต Zone ไม่มีคอลัมน์ "ID" / "AM" / "RM"');
  const rows: ZoneRow[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const id = plain(row.getCell(C.id).value);
    if (id === "") continue;
    rows.push({ id: typeof id === "number" ? String(Math.trunc(id)) : String(id).trim(), am: str(row.getCell(C.am).value), rm: str(row.getCell(C.rm).value) });
  }
  return rows;
}

/** Code and name columns of the summary report, located by their header cells. */
function readSummary(ws: ExcelJS.Worksheet) {
  let codeCol = 0;
  let nameCol = 0;
  ws.eachRow((row) => {
    if (codeCol) return;
    row.eachCell((c, col) => {
      const t = str(c.value).trim();
      if (t === "รหัสตำแหน่ง") codeCol = col;
      if (t === "ชื่อตำแหน่งงาน") nameCol = col;
    });
  });
  if (!codeCol || !nameCol) throw new Error('ชีต Quota01_Summary ไม่มีหัว "รหัสตำแหน่ง" / "ชื่อตำแหน่งงาน"');
  const lines: { code: string; name: string }[] = [];
  ws.eachRow((row) => lines.push({ code: str(row.getCell(codeCol).value), name: str(row.getCell(nameCol).value) }));
  return codesFromSummary(lines);
}

function addTab(book: ExcelJS.Workbook, tab: TabName, rows: object[]) {
  const ws = book.addWorksheet(tab);
  const columns = TABS[tab].columns;
  ws.addRow(columns.map((c) => c.key)).font = { bold: true };
  for (const obj of rows) {
    const rec = obj as Record<string, unknown>;
    ws.addRow(
      columns.map((c) => {
        const v = rec[c.key];
        if (v === null || v === undefined) return "";
        // Real dates, so they stay dates when pasted into Google Sheets.
        if (c.type === "date" && typeof v === "string" && v) return new Date(`${v}T00:00:00Z`);
        return v as string | number | boolean;
      }),
    );
  }
  columns.forEach((c, i) => {
    const column = ws.getColumn(i + 1);
    column.width = Math.max(12, c.key.length + 2);
    if (c.type === "date") column.numFmt = "dd/mm/yyyy";
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

/** The Sheet's Branches and Quota tabs. */
async function readSheet(spreadsheetId: string): Promise<{ branches: Branch[]; quota: QuotaLine[] }> {
  const res = await createSheetsClient().spreadsheets.values.batchGet({ spreadsheetId, ranges: ["Branches!A:ZZ", "Quota!A:ZZ"], valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" });
  const [b, q] = res.data.valueRanges ?? [];
  return { branches: rowsToObjects<Branch>(TABS.Branches, b?.values ?? []).rows, quota: rowsToObjects<QuotaLine>(TABS.Quota, q?.values ?? []).rows };
}

const started = Date.now();
/** Progress line with elapsed seconds, so a slow step is visible instead of looking stuck. */
const log = (msg: string) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)} วิ] ${msg}`);

async function main() {
  const args = process.argv.slice(2);
  const input = args.find((a) => !a.startsWith("--"));
  const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  if (!input) throw new Error('ระบุไฟล์: pnpm quota:import "Quota Branch 11 Nov 2026.xlsx"');
  if (extname(input).toLowerCase() === ".xls") {
    throw new Error("ไฟล์ .xls (Excel รุ่นเก่า) อ่านไม่ได้ — เปิดใน Excel แล้ว File > Save As เป็น .xlsx ก่อน แล้วรันใหม่กับไฟล์ .xlsx (ใช้ชื่อเดิม เช่น Quota Branch 27.11.2026.xlsx เพื่อให้อ่านวันที่ได้)");
  }

  const date = opt("date") ?? reportDateFromName(basename(input));
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("ระบุวันที่ของรายงานด้วย --date=YYYY-MM-DD (อ่านจากชื่อไฟล์ไม่ได้)");

  log(`กำลังอ่านไฟล์ ${basename(input)} (ไฟล์ใหญ่อาจใช้เวลาครึ่งนาทีถึงหนึ่งนาที)`);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(input);
  log(`อ่านไฟล์แล้ว: ชีต ${book.worksheets.map((w) => `${w.name} (${w.rowCount} แถว)`).join(", ")}`);
  const summary = readSummary(sheet(book, "Quota01_Summary"));
  const quota = quotaSheet(book);
  const rows = readAll(quota);
  log(`อ่านชีต "${quota.name}" ได้ ${rows.length} บรรทัด (Hold ${rows.reduce((n, r) => n + (r.hold ?? 0), 0)} อัตรา), รหัสตำแหน่ง ${summary.codes.size} ตำแหน่ง`);
  const zoneSheet = book.getWorksheet("Zone");
  if (!zoneSheet) console.warn("! ไม่พบชีต Zone — AM/RM จะว่าง");
  const zone = peopleFromZone(zoneSheet ? readZone(zoneSheet) : []);
  const sheetId = process.env.SHEET_ID;
  let inSheet: { branches: Branch[]; quota: QuotaLine[] } = { branches: [], quota: [] };
  if (args.includes("--no-sheet")) console.warn("! --no-sheet: ไม่ได้อ่าน Sheet (ร้านที่ปิด และร้านของ BU อื่นเช่น Double7 จะไม่อยู่ในไฟล์ผลลัพธ์)");
  else if (!sheetId) console.warn("! ไม่มี SHEET_ID (.env.local): ไม่ได้อ่าน Sheet ร้านที่ไฟล์ HR ไม่ได้เขียนว่าปิดจะเป็น Open และร้านของ BU อื่นจะไม่อยู่ในไฟล์ผลลัพธ์");
  else inSheet = await readSheet(sheetId);
  const closedInSystem = new Map<string, LocalDate | null>(inSheet.branches.filter((b) => b.status === "Closed" && b.branch_code).map((b) => [b.branch_code, b.close_date]));
  if (sheetId && !args.includes("--no-sheet")) log(`อ่านร้านที่ปิดในแท็บ Branches ได้ ${closedInSystem.size} ร้าน`);
  const result = convertQuota(rows, summary.codes, date, zone.byId, { closedInSystem });
  // HR's file knows nothing of new stores: shops ticked new_store in the Sheet stay ticked in the tab pasted over it.
  const newInSheet = new Set(inSheet.branches.filter((b) => b.new_store).map((b) => b.branch_code));
  for (const b of result.branches) b.new_store = newInSheet.has(b.branch_code);
  const named = result.branches.filter((b) => b.am || b.rm).length;
  // Branches and Quota are pasted over the whole tab: carry along the rows of other companies' reports (e.g. Double7).
  const other = otherBuRows(result.branches, inSheet.branches, inSheet.quota);

  const out = new ExcelJS.Workbook();
  addTab(out, "Branches", [...result.branches, ...other.branches]);
  addTab(out, "Positions", result.positions);
  addTab(out, "Import_Initial", result.initial);
  addTab(out, "Quota", [...result.quota, ...other.quota]);
  const target = opt("out") ?? join(dirname(input), `${basename(input, extname(input))} - import.xlsx`);
  log("กำลังเขียนไฟล์ผลลัพธ์");
  await out.xlsx.writeFile(target);

  const s = result.summary;
  console.log(`วันที่รายงาน ${date}`);
  console.log(`Branches        ${s.branches} สาขา (ร้านที่ปิดแล้ว ${s.closedBranches})`);
  if (s.keptClosed.length) console.log(`                ปิดตามระบบ (ไฟล์ HR ไม่ได้เขียนว่าปิด) ${s.keptClosed.length} ร้าน: ${s.keptClosed.join(", ")}`);
  if (s.excluded.length) console.log(`                ไม่นำเข้า (EXCLUDED_SHOPS): ${s.excluded.join(", ")}`);
  console.log(`AM/RM           ${named} สาขามีชื่อ จาก ${s.branches}`);
  console.log(`Positions       ${s.positions} ตำแหน่ง`);
  console.log(`Quota           ${result.quota.length} บรรทัด (สาขา × ตำแหน่ง)
Import_Initial  ${s.openings} อัตราที่ขาด (จาก ${s.shortRows} คู่สาขา-ตำแหน่ง) · ตำแหน่งที่เกินโควต้า ${s.over} อัตรา ไม่ถูกนำเข้า · เป็น Hold ${s.holdOpenings} อัตรา · ร้านที่ปิดแล้ว ${s.closedOpenings} อัตรา ไม่ถูกนำเข้า
                ตำแหน่งที่ไม่นับรวม (${UNCOUNTED_POSITIONS.join(", ")}) ขาด ${s.uncountedOpenings} อัตรา ไม่ถูกนำเข้า`);
  if (other.branches.length) console.log(`BU อื่นที่คงไว้ ${[...new Set(other.branches.map((b) => b.bu))].join(", ")}: ${other.branches.length} สาขา · Quota ${other.quota.length} บรรทัด (ต่อท้ายแท็บ Branches และ Quota)`);
  for (const w of [...summary.warnings, ...zone.warnings, ...result.warnings]) console.warn(`! ${w}`);
  console.log(`บันทึกแล้ว: ${target}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
