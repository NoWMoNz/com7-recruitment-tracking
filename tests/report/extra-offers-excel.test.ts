import ExcelJS from "exceljs";
import { describe, expect, test, vi } from "vitest";
import type { ExtraOfferRow } from "@/lib/domain/extra-offer";

vi.mock("server-only", () => ({}));
const { buildExtraOffersWorkbook } = await import("@/lib/report/excel");

describe("Offer เพิ่ม export", () => {
  test("one line per headcount: shop, AM / RM / TA, position, request date, status and the person once offered", async () => {
    const waiting: ExtraOfferRow = {
      id: "XO-1", branchCode: "BKK-045", branchName: "สยามพารากอน", region: "ภาคกลาง", province: "กรุงเทพฯ", bu: "BaNANA", am: "ก", rm: "R", newStore: true,
      positionCode: "SALES", positionName: "Sales", requestDate: "2026-11-10", status: "waiting", title: "", firstName: "", lastName: "", name: "", phone: "",
      offerDate: null, channel: "", startDate: null, note: "ปีใหม่", taName: "มายด์", canEdit: true,
    };
    const offered: ExtraOfferRow = {
      ...waiting, id: "XO-2", newStore: false, status: "offer", title: "นางสาว", firstName: "วรรณา", lastName: "มีสุข", name: "นางสาววรรณา มีสุข",
      phone: "0812345678", offerDate: "2026-11-12", channel: "Walk-in", startDate: "2026-12-01", note: "",
    };
    const { buffer, filename } = await buildExtraOffersWorkbook([waiting, offered]);
    expect(filename).toBe("extra-offers.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    const row = (n: number) => (ws.getRow(n).values as unknown[]).slice(1);
    expect(ws.name).toBe("Offer เพิ่ม");
    expect(row(1)).toEqual(["Offer เพิ่ม (นอกโควต้า) 2 ตำแหน่ง (Offer แล้ว 1 · รอ Offer 1)"]);
    expect(row(2)).toEqual(["รหัสสาขา", "สาขา", "BU", "ภาค", "จังหวัด", "AM", "RM", "TA", "ตำแหน่ง", "วันที่ร้านขอ", "สถานะ", "ชื่อพนักงาน", "เบอร์โทร", "วันที่ Offer", "วันเริ่มงาน", "Sourcing Channel", "หมายเหตุ", "Remark"]);
    expect(row(3)).toEqual(["BKK-045", "สยามพารากอน", "BaNANA", "ภาคกลาง", "กรุงเทพฯ", "ก", "R", "มายด์", "Sales", "10/11/2026", "รอ Offer", "-", "-", "-", "-", "-", "ปีใหม่", "New Store"]);
    expect(row(4).slice(10)).toEqual(["Offer", "นางสาววรรณา มีสุข", "0812345678", "12/11/2026", "01/12/2026", "Walk-in", "-", ""]);
  });
});
