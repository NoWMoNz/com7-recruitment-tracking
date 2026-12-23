/**
 * ใส่ Hold จากรายงาน Quota ของ HR ลงตำแหน่งที่มีอยู่แล้วใน Sheet (ไม่สร้างตำแหน่งใหม่)
 *
 *   pnpm hold:import "data/Quota Branch 10.12.2569 - import.xlsx"           ดูผลก่อน (ไม่เขียนอะไร)
 *   pnpm hold:import "data/Quota Branch 10.12.2569 - import.xlsx" --write   เขียนลง Sheet
 *
 * อ่านแถวสถานะ Hold จากแท็บ Import_Initial ของไฟล์ผลลัพธ์ของ pnpm quota:import แล้วนับต่อ สาขา × ตำแหน่ง
 * จากนั้นเปลี่ยนตำแหน่งสถานะ Vacancy ของสาขา × ตำแหน่งนั้น (เก่าสุดก่อน) ให้เป็น Hold วันที่เริ่ม = hold_since
 * พร้อมบันทึก StatusLog. ตำแหน่งที่ไม่มี Vacancy เหลือให้เปลี่ยน (เช่น เพิ่งว่างหลังรอบที่นำเข้าแล้ว) จะไม่ถูกแตะ แสดงรายการให้ดู
 * --write สำรองแท็บ Requisitions และ StatusLog ไว้ในโฟลเดอร์ backups ก่อนเขียน และหยุดถ้าแถวใดถูกแก้ไประหว่างนั้น
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import type { Requisition, StatusLogEntry } from "../src/lib/domain/types";
import { createSheetsClient, requireEnv } from "../src/lib/sheets/google-auth";
import { changedCells, objectToRow, rowsToObjects } from "../src/lib/sheets/rows";
import { TABS } from "../src/lib/sheets/schema";

const ACTOR = "import:quota-hold";

const newLogId = () => `LOG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

async function readHolds(file: string): Promise<Map<string, { n: number; since: string }>> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(file);
  const ws = book.getWorksheet("Import_Initial");
  if (!ws) throw new Error('ไฟล์ไม่มีแท็บ "Import_Initial" (ใช้ไฟล์ผลลัพธ์ของ pnpm quota:import)');
  const head = new Map<string, number>();
  ws.getRow(1).eachCell((c, col) => head.set(String(c.value), col));
  const col = (k: string) => head.get(k) ?? (() => { throw new Error(`Import_Initial ไม่มีคอลัมน์ ${k}`); })();
  const holds = new Map<string, { n: number; since: string }>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    if (row.getCell(col("status")).value !== "Hold") continue;
    const since = row.getCell(col("hold_since")).value;
    const day = since instanceof Date ? since.toISOString().slice(0, 10) : String(since ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`แถว ${r}: hold_since อ่านเป็นวันที่ไม่ได้ (${String(since)})`);
    const key = `${row.getCell(col("branch_code")).value}|${row.getCell(col("position_code")).value}`;
    const cur = holds.get(key);
    holds.set(key, { n: (cur?.n ?? 0) + 1, since: day });
  }
  return holds;
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const write = args.includes("--write");
  if (!file) throw new Error('ระบุไฟล์ เช่น pnpm hold:import "data/Quota Branch 10.12.2569 - import.xlsx"');

  const holds = await readHolds(file);
  const total = [...holds.values()].reduce((n, h) => n + h.n, 0);
  console.log(`Hold ในไฟล์: ${total} อัตรา จาก ${holds.size} คู่สาขา-ตำแหน่ง`);

  const api = createSheetsClient();
  const spreadsheetId = requireEnv("SHEET_ID");
  const read = async (tab: string) => (await api.spreadsheets.values.get({ spreadsheetId, range: `${tab}!A:ZZ`, valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" })).data.values ?? [];
  const reqValues = await read("Requisitions");
  const header = reqValues[0].map((h) => String(h).trim());

  // Vacancy requisitions per branch × position, oldest first, with the sheet row they sit in.
  const vacancies = new Map<string, { rowNumber: number; req: Requisition }[]>();
  /** Requisitions already on Hold per branch × position: HR's number is the total on hold, so these count toward it. */
  const alreadyHold = new Map<string, number>();
  for (let i = 1; i < reqValues.length; i++) {
    const [req] = rowsToObjects<Requisition>(TABS.Requisitions, [reqValues[0], reqValues[i]]).rows;
    if (!req) continue;
    const key = `${req.branch_code}|${req.position_code}`;
    if (req.status === "Hold") alreadyHold.set(key, (alreadyHold.get(key) ?? 0) + 1);
    if (req.status !== "Vacancy") continue;
    (vacancies.get(key) ?? vacancies.set(key, []).get(key)!).push({ rowNumber: i + 1, req });
  }
  for (const list of vacancies.values()) list.sort((a, b) => (a.req.request_date ?? "").localeCompare(b.req.request_date ?? "") || a.req.id.localeCompare(b.req.id));

  const now = new Date().toISOString();
  const writes: { rowNumber: number; values: unknown[]; version: number }[] = [];
  const logs: StatusLogEntry[] = [];
  const left: string[] = [];
  let already = 0;
  for (const [key, { n: wanted, since }] of holds) {
    const have = Math.min(alreadyHold.get(key) ?? 0, wanted);
    already += have;
    const n = wanted - have;
    const list = vacancies.get(key) ?? [];
    for (const { rowNumber, req } of list.slice(0, n)) {
      const next = { ...req, status: "Hold", status_date: since, version: req.version + 1, updated_at: now };
      writes.push({ rowNumber, values: changedCells(TABS.Requisitions, header, req as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>), version: req.version });
      logs.push({ id: newLogId(), req_id: req.id, from_status: "Vacancy", to_status: "Hold", effective_date: since, actor: ACTOR, at: now, note: `Hold ตามรายงาน Quota ของ HR (${since})`, ref_id: `HOLD:${since}:${req.id}` });
    }
    if (list.length < n) left.push(`${key.replace("|", " · ")} ต้อง Hold อีก ${n} · มี Vacancy ${list.length}`);
  }
  console.log(`เป็น Hold อยู่แล้ว ${already} · จะเปลี่ยนเป็น Hold ตอนนี้ ${writes.length} ตำแหน่ง · ไม่มี Vacancy ให้เปลี่ยน ${total - already - writes.length} อัตรา (ไม่แตะ):`);
  for (const l of left) console.log(`  - ${l}`);

  if (!write) return void console.log("\nยังไม่ได้เขียนอะไร: ใส่ --write เพื่อบันทึกลง Sheet");

  const logValues = await read("StatusLog");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  mkdirSync("backups", { recursive: true });
  writeFileSync(join("backups", `Requisitions-${stamp}.json`), JSON.stringify(reqValues));
  writeFileSync(join("backups", `StatusLog-${stamp}.json`), JSON.stringify(logValues));
  console.log(`\nสำรองแท็บ Requisitions และ StatusLog ไว้ในโฟลเดอร์ backups (${stamp})`);

  // Nothing may have changed since the read above, or the numbers we computed are stale.
  const again = await read("Requisitions");
  const vIdx = header.indexOf("version");
  for (const w of writes) if (Number(again[w.rowNumber - 1]?.[vIdx]) !== w.version) throw new Error(`แถว ${w.rowNumber} ของ Requisitions ถูกแก้ไประหว่างทำงาน หยุดโดยไม่เขียนอะไร รันใหม่อีกครั้ง`);

  await api.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: "RAW", data: writes.map((w) => ({ range: `Requisitions!A${w.rowNumber}`, values: [w.values as (string | number | boolean | null)[]] })) },
  });
  console.log(`เขียน Requisitions แล้ว ${writes.length} แถว`);
  const logHeader = logValues[0].map((h) => String(h).trim());
  await api.spreadsheets.values.append({
    spreadsheetId,
    range: "StatusLog!A1",
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: logs.map((l) => objectToRow(TABS.StatusLog, logHeader, l as unknown as Record<string, unknown>) as (string | number | boolean)[]) },
  });
  console.log(`เพิ่ม StatusLog ${logs.length} แถว — กดปุ่ม "รีเฟรชข้อมูล" บนเว็บเพื่อให้เห็นทันที`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
