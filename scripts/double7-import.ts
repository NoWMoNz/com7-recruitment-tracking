/**
 * นำเข้ารายงานโควต้า Double7 (True Shop / True Shop(Dtac)) ของ HR ลง Sheet: BU "Double7", brand "True Shop" / "Dtac"
 *
 *   pnpm double7:import "data/Quota Double7 16 Recheck.xlsx" --date=2026-12-16                                   ดูผลก่อน (ไม่เขียนอะไร)
 *   pnpm double7:import "data/Quota Double7 16 Recheck.xlsx" --date=2026-12-16 --province=70190:เชียงราย --write   เขียนลง Sheet
 *
 * ไฟล์ต้องเป็น .xlsx (เปิดไฟล์ .xls ใน Excel แล้ว Save As เป็น .xlsx) มีชีต:
 *   data             ID · รหัสตำแหน่ง · โควต้า · ปัจจุบัน · Hold (จำนวนที่ Hold)
 *   Quota01_Summary  บรรทัด "T-ID 70002" = ชื่อร้าน
 * สิ่งที่เขียน (สำรองแท็บที่แก้ไว้ในโฟลเดอร์ backups ก่อน):
 *   Branches        ใส่ branch_name ให้ร้าน Double7 ที่ยังไม่มีชื่อ · เพิ่มร้านที่ยังไม่มี (BU Double7, brand ตามชื่อร้าน,
 *                   จังหวัดจาก --province=<ID>:<จังหวัด> คั่นหลายร้านด้วย , ภาคตามร้านอื่นในจังหวัดเดียวกัน; AM/RM/TA ว่าง)
 *   Quota           แทนบรรทัดของร้านในไฟล์ด้วยตัวเลขชุดนี้ (บรรทัดของ BU อื่นไม่แตะ)
 *   Import_Initial  1 แถวต่อ 1 อัตราที่ขาด (Vacancy, ส่วนที่ HR ระบุ Hold เป็น Hold) เฉพาะสาขา × ตำแหน่งที่ระบบยังไม่เคยมี
 *                   รายงานรอบถัดไป: อัตราที่ขาดเพิ่ม/ลดตามแท็บ Quota เองตอนกดประมวลผล
 * จากนั้นกด "ประมวลผล" บนเว็บ เพื่อเปิดตำแหน่งจาก Import_Initial
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import ExcelJS from "exceljs";
import type { Branch, ImportInitial, Position, QuotaLine, Requisition } from "../src/lib/domain/types";
import { DOUBLE7_BU, planDouble7, shopsFromSummary, type Double7Row } from "../src/lib/import/double7";
import { createSheetsClient, requireEnv } from "../src/lib/sheets/google-auth";
import { objectToRow, rowsToObjects } from "../src/lib/sheets/rows";
import { TABS } from "../src/lib/sheets/schema";

type Cell = ExcelJS.CellValue;
type Value = string | number | boolean;

function plain(v: Cell): string | number {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("result" in v) return plain(v.result as Cell);
  if ("text" in v) return String(v.text);
  return "";
}
const str = (v: Cell) => String(plain(v)).trim();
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

function readData(ws: ExcelJS.Worksheet): Double7Row[] {
  const header = new Map<string, number>();
  ws.getRow(1).eachCell((c, col) => header.set(str(c.value), col));
  const col = (k: string) => header.get(k) ?? (() => { throw new Error(`ชีต data ไม่มีคอลัมน์ "${k}"`); })();
  const C = { id: col("ID"), code: col("รหัสตำแหน่ง"), quota: col("โควต้า"), actual: col("ปัจจุบัน"), hold: header.get("Hold") };
  const rows: Double7Row[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const id = plain(row.getCell(C.id).value);
    const code = str(row.getCell(C.code).value);
    if (id === "" || !code) continue;
    rows.push({
      id: typeof id === "number" ? String(Math.trunc(id)) : String(id).trim(),
      code,
      quota: num(row.getCell(C.quota).value),
      actual: num(row.getCell(C.actual).value),
      hold: C.hold ? num(row.getCell(C.hold).value) : 0,
    });
  }
  return rows;
}

/** Shop names from the summary's "T-ID" lines, in the column headed "รหัสตำแหน่ง" / "ชื่อตำแหน่งงาน". */
function readShops(ws: ExcelJS.Worksheet) {
  let codeCol = 0;
  let nameCol = 0;
  ws.eachRow((row) => {
    if (codeCol) return;
    row.eachCell((c, col) => {
      const t = str(c.value);
      if (t === "รหัสตำแหน่ง" && !codeCol) codeCol = col;
      if (t === "ชื่อตำแหน่งงาน" && !nameCol) nameCol = col;
    });
  });
  if (!codeCol || !nameCol) throw new Error('ชีต Quota01_Summary ไม่มีหัว "รหัสตำแหน่ง" / "ชื่อตำแหน่งงาน"');
  const lines: { code: string; name: string }[] = [];
  ws.eachRow((row) => lines.push({ code: str(row.getCell(codeCol).value), name: str(row.getCell(nameCol).value) }));
  return shopsFromSummary(lines);
}

const colLetter = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const write = args.includes("--write");
  if (!file) throw new Error('ระบุไฟล์ เช่น pnpm double7:import "data/Quota Double7 16 Recheck.xlsx" --date=2026-12-16');
  if (extname(file).toLowerCase() === ".xls") throw new Error("ไฟล์ .xls อ่านไม่ได้ — เปิดใน Excel แล้ว Save As เป็น .xlsx ก่อน");
  const date = opt("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("ระบุวันที่ของรายงานด้วย --date=YYYY-MM-DD");
  const provinces = new Map(
    (opt("province") ?? "")
      .split(",")
      .map((p) => p.split(":").map((x) => x.trim()))
      .filter(([id, prov]) => id && prov) as [string, string][],
  );

  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(file);
  const rows = readData(sheet(book, "data"));
  const shops = readShops(sheet(book, "Quota01_Summary"));
  console.log(`ไฟล์: ${rows.length} บรรทัด จาก ${new Set(rows.map((r) => r.id)).size} ร้าน · ชื่อร้านใน Quota01_Summary ${shops.size} ร้าน`);

  const api = createSheetsClient();
  const spreadsheetId = requireEnv("SHEET_ID");
  const read = async (tab: string) =>
    ((await api.spreadsheets.values.get({ spreadsheetId, range: `${tab}!A:ZZ`, valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" })).data.values ?? []) as Value[][];
  const [branchValues, positionValues, quotaValues, reqValues, initialValues] = await Promise.all(["Branches", "Positions", "Quota", "Requisitions", "Import_Initial"].map(read));
  const branches = rowsToObjects<Branch>(TABS.Branches, branchValues).rows;
  const positions = rowsToObjects<Position>(TABS.Positions, positionValues).rows;
  const quota = rowsToObjects<QuotaLine>(TABS.Quota, quotaValues).rows;
  const requisitions = rowsToObjects<Requisition>(TABS.Requisitions, reqValues).rows;
  const pendingInitial = rowsToObjects<ImportInitial>(TABS.Import_Initial, initialValues).rows.filter((r) => !r.processed_at);

  const plan = planDouble7({ rows, shops, branches, positions, quota, requisitions, pendingInitial, reportDate: date, provinces });
  const s = plan.summary;
  const holds = plan.initial.filter((r) => r.status === "Hold").length;
  console.log(`
วันที่รายงาน ${date} · BU ${DOUBLE7_BU}
Branches        ใส่ชื่อร้านที่ยังว่าง ${plan.names.length} ร้าน · เพิ่มร้านใหม่ ${plan.newBranches.length} ร้าน${plan.newBranches.map((b) => `\n                  + ${b.branch_code} ${b.branch_name} · ${b.brand} · ${b.province || "(ไม่มีจังหวัด)"} · ${b.region || "(ไม่มีภาค)"}`).join("")}
Quota           ${s.lines} บรรทัด (${s.shops} ร้าน) · แทนบรรทัดเดิมของร้านเหล่านี้ ${plan.replacedQuota} · บรรทัดของ BU อื่นคงไว้ ${plan.keepQuota.length}
Import_Initial  ${plan.initial.length} อัตรา (Vacancy ${plan.initial.length - holds} · Hold ${holds}) จากที่ขาดทั้งหมด ${s.short} · ระบบมีอยู่แล้ว (ให้แท็บ Quota ดูแล) ${s.alreadyLoaded} · เกินโควต้า ${s.over}`);
  if (s.notInFile.length) console.log(`ร้าน ${DOUBLE7_BU} ในระบบที่ไฟล์นี้ไม่มี (ไม่แตะ): ${s.notInFile.join(", ")}`);
  for (const w of plan.warnings) console.warn(`! ${w}`);

  if (!write) return void console.log("\nยังไม่ได้เขียนอะไร: ใส่ --write เพื่อบันทึกลง Sheet");

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  mkdirSync("backups", { recursive: true });
  for (const [tab, values] of [["Branches", branchValues], ["Quota", quotaValues], ["Import_Initial", initialValues]] as const) {
    writeFileSync(join("backups", `${tab}-${stamp}.json`), JSON.stringify(values));
  }
  console.log(`\nสำรองแท็บ Branches, Quota, Import_Initial ไว้ในโฟลเดอร์ backups (${stamp})`);

  // Rows are addressed by position: stop if any tab changed since the read above.
  const [b2, q2, i2] = await Promise.all(["Branches", "Quota", "Import_Initial"].map(read));
  for (const [tab, before, now] of [["Branches", branchValues, b2], ["Quota", quotaValues, q2], ["Import_Initial", initialValues, i2]] as const) {
    if (JSON.stringify(before) !== JSON.stringify(now)) throw new Error(`แท็บ ${tab} ถูกแก้ไประหว่างทำงาน หยุดโดยไม่เขียนอะไร รันใหม่อีกครั้ง`);
  }

  // 1. Branches: names, then new shops.
  const bHeader = branchValues[0].map((h) => String(h).trim());
  const codeIdx = bHeader.indexOf("branch_code");
  const rowOf = new Map(branchValues.slice(1).map((r, i) => [String(r[codeIdx] ?? "").trim(), i + 2]));
  const nameCells = plan.names.flatMap((n) => {
    const at = rowOf.get(n.branch_code)!;
    const cells = [{ range: `Branches!${colLetter(bHeader.indexOf("branch_name"))}${at}`, values: [[n.branch_name]] }];
    const fullIdx = bHeader.indexOf("full_name");
    if (fullIdx >= 0 && !String(branchValues[at - 1][fullIdx] ?? "").trim()) cells.push({ range: `Branches!${colLetter(fullIdx)}${at}`, values: [[n.full_name]] });
    return cells;
  });
  if (nameCells.length) await api.spreadsheets.values.batchUpdate({ spreadsheetId, requestBody: { valueInputOption: "RAW", data: nameCells } });
  if (plan.newBranches.length) {
    const values = plan.newBranches.map((b) => objectToRow(TABS.Branches, bHeader, b as unknown as Record<string, unknown>) as Value[]);
    await api.spreadsheets.values.append({ spreadsheetId, range: "Branches!A1", valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values } });
  }
  console.log(`Branches: ใส่ชื่อ ${plan.names.length} ร้าน · เพิ่ม ${plan.newBranches.length} ร้าน`);

  // 2. Quota: the file's shops get this report's lines; other lines are written back as they were.
  const qHeader = quotaValues[0].map((h) => String(h).trim());
  const newLines = plan.quota.map((l) => objectToRow(TABS.Quota, qHeader, l as unknown as Record<string, unknown>) as Value[]);
  if (plan.replacedQuota === 0) {
    await api.spreadsheets.values.append({ spreadsheetId, range: "Quota!A1", valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: newLines } });
  } else {
    const ours = new Set(plan.quota.map((l) => l.branch_code));
    const qCode = qHeader.indexOf("branch_code");
    const kept = quotaValues.slice(1).filter((r) => !ours.has(String(r[qCode] ?? "").trim()));
    await api.spreadsheets.values.clear({ spreadsheetId, range: "Quota!A2:ZZ" });
    await api.spreadsheets.values.update({ spreadsheetId, range: "Quota!A2", valueInputOption: "RAW", requestBody: { values: [...kept, ...newLines] } });
  }
  console.log(`Quota: ${plan.quota.length} บรรทัด (แทนของเดิม ${plan.replacedQuota})`);

  // 3. Import_Initial.
  if (plan.initial.length) {
    const iHeader = initialValues[0].map((h) => String(h).trim());
    const values = plan.initial.map((r) => objectToRow(TABS.Import_Initial, iHeader, r as unknown as Record<string, unknown>) as Value[]);
    await api.spreadsheets.values.append({ spreadsheetId, range: "Import_Initial!A1", valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values } });
  }
  console.log(`Import_Initial: เพิ่ม ${plan.initial.length} แถว — กด "ประมวลผล" บนเว็บเพื่อเปิดตำแหน่ง`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
