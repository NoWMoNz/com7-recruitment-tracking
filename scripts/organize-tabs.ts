/**
 * จัดแท็บใน Google Sheet ให้ดูง่าย: เรียงตามกลุ่ม ใส่สีแท็บ และซ่อนแท็บที่ระบบเขียนเอง
 *
 *   pnpm sheet:organize           ดูว่าจะจัดอย่างไร (ไม่เปลี่ยนอะไร)
 *   pnpm sheet:organize --write   จัดจริง
 *
 * ไม่แตะข้อมูลในแท็บ เปลี่ยนแค่ลำดับ สี และการซ่อน เว็บอ่าน/เขียนแท็บที่ซ่อนได้ตามปกติ
 * แท็บที่ไม่อยู่ในรายการด้านล่างจะถูกต่อท้ายโดยไม่เปลี่ยนสีหรือการซ่อน
 */
import { createSheetsClient, requireEnv } from "../src/lib/sheets/google-auth";

type Group = { name: string; color: { red: number; green: number; blue: number }; hidden: boolean; tabs: string[] };

const GROUPS: Group[] = [
  {
    name: "ข้อมูลเข้าจาก HR (วางข้อมูลที่นี่)",
    color: { red: 0.16, green: 0.53, blue: 0.22 },
    hidden: false,
    tabs: ["Employees", "Quota", "Import_Resign", "Import_Transfer", "Import_Requisition", "Import_NewEmployee"],
  },
  {
    name: "ตั้งค่า (แก้นานๆ ครั้ง)",
    color: { red: 0.2, green: 0.42, blue: 0.75 },
    hidden: false,
    tabs: ["Branches", "Positions", "RecruiterAssignments", "SourcingChannels", "Users", "Logins", "Settings"],
  },
  {
    name: "ใช้ครั้งเดียวตอนเริ่มระบบ",
    color: { red: 0.6, green: 0.6, blue: 0.6 },
    hidden: true,
    tabs: ["Import_Initial"],
  },
  {
    name: "ระบบเขียนเอง (ห้ามแก้ด้วยมือ)",
    color: { red: 0.45, green: 0.45, blue: 0.45 },
    hidden: true,
    tabs: [
      "Requisitions", "Offers", "ExtraOffers", "NewHires", "Turndowns", "Approvals", "StatusLog", "ReviewQueue", "MonthlySnapshots",
      "Requisitions_Archive", "StatusLog_Archive",
    ],
  },
];

async function main() {
  const write = process.argv.includes("--write");
  const api = createSheetsClient();
  const spreadsheetId = requireEnv("SHEET_ID");
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties(sheetId,title,index,hidden)" });
  const sheets = new Map((meta.data.sheets ?? []).map((s) => [s.properties!.title!, s.properties!]));

  const requests: object[] = [];
  let index = 0;
  for (const g of GROUPS) {
    console.log(`\n${g.hidden ? "[ซ่อน] " : ""}${g.name}`);
    for (const title of g.tabs) {
      const s = sheets.get(title);
      if (!s) {
        console.log(`  - ${title} (ไม่มีใน Sheet ข้าม)`);
        continue;
      }
      console.log(`  ${index + 1}. ${title}`);
      requests.push({
        updateSheetProperties: {
          properties: { sheetId: s.sheetId, index: index++, hidden: g.hidden, tabColorStyle: { rgbColor: g.color } },
          fields: "index,hidden,tabColorStyle",
        },
      });
      sheets.delete(title);
    }
  }
  if (sheets.size) console.log(`\nแท็บอื่น (ไม่เปลี่ยน ต่อท้าย): ${[...sheets.keys()].join(", ")}`);
  for (const s of sheets.values()) requests.push({ updateSheetProperties: { properties: { sheetId: s.sheetId, index: index++ }, fields: "index" } });

  if (!write) {
    console.log("\nยังไม่ได้เปลี่ยนอะไร ใส่ --write เพื่อจัดจริง");
    return;
  }
  await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  console.log("\nจัดแท็บเรียบร้อย");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
