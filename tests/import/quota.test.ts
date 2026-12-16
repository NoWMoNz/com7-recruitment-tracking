import { describe, expect, it } from "vitest";
import { allColumns, branchName, closedDate, codesFromSummary, convertQuota, holdCount, otherBuRows, peopleFromZone, reportDateFromName, type QuotaRow } from "@/lib/import/quota";

const row = (p: Partial<QuotaRow>): QuotaRow => ({
  id: "103",
  shop: "ID 103_Studio 7_Paradise Park_Srinakarin",
  brand: "Studio7",
  bu: "Apple",
  region: "กรุงเทพมหานคร",
  province: "กรุงเทพมหานคร",
  position: "",
  quota: 0,
  actual: 0,
  vacant: 0,
  ...p,
});

describe("helpers", () => {
  it("cleans the shop name", () => {
    expect(branchName("ID 103_Studio 7_Paradise Park_Srinakarin")).toBe("Studio 7 Paradise Park Srinakarin");
    expect(branchName("ID9_BN_Zeer_Rangsit_2.1")).toBe("BN Zeer Rangsit 2.1");
  });

  it("reads the closing date from a shop name, Buddhist year in 2 or 4 digits", () => {
    expect(closedDate("ID 1831_BBP-MarketVillage-Bangphli-Samutprakan(ปิด25/10/69)")).toBe("2026-10-25");
    expect(closedDate("ID 5_X (ปิด 9/9/2569)")).toBe("2026-09-09");
    expect(closedDate("ID 103_Studio 7_Paradise Park_Srinakarin")).toBeNull();
    expect(closedDate("ID 7_X(ปิด31/2/69)")).toBeNull(); // not a real day
    expect(closedDate("ID 7_X(ปิด)")).toBeNull();
  });

  it("drops the closing marker from the branch name", () => {
    expect(branchName("ID 1831_BBP-MarketVillage-Bangphli(ปิด25/10/69)")).toBe("BBP-MarketVillage-Bangphli");
  });

  it("reads the report date from the file name", () => {
    expect(reportDateFromName("Quota Branch 11 Nov 2026.xls")).toBe("2026-11-11");
    expect(reportDateFromName("Quota Branch 3 September 2026.xlsx")).toBe("2026-09-03");
    expect(reportDateFromName("quota.xlsx")).toBeNull();
  });

  it("reads a day.month.year date from the file name, Buddhist year too", () => {
    expect(reportDateFromName("Quota Branch 27.11.2026.xls")).toBe("2026-11-27");
    expect(reportDateFromName("Quota Branch 3-9-2026.xlsx")).toBe("2026-09-03");
    expect(reportDateFromName("Quota Branch 27.11.2569.xlsx")).toBe("2026-11-27");
    expect(reportDateFromName("Quota Branch 31.02.2026.xlsx")).toBeNull(); // not a real day
  });

  it("finds the All sheet's columns under both header layouts", () => {
    const old = ["ID", "Shop", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "Position", "Quota", "Actual", "Vacant"];
    expect(allColumns(old)).toEqual({ id: 1, shop: 2, brand: 3, bu: 4, region: 5, province: 6, position: 7, quota: 8, actual: 9, vacant: 10, holdFlag: undefined, holdCounts: [] });
    // Since the 27.11.2026 report, shop and position are both headed "ชื่อตำแหน่งงาน" (the second with trailing spaces).
    const now = ["ID", "ชื่อตำแหน่งงาน", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "ชื่อตำแหน่งงาน   ", "Quota", "Actual", "Vacant"];
    expect(allColumns(now)).toMatchObject({ shop: 2, position: 7 });
    expect(() => allColumns(["ID", "ชื่อตำแหน่งงาน", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "Quota", "Actual", "Vacant"])).toThrow('ไม่มีคอลัมน์ "Shop"');
  });

  it("takes position codes from indented lines only", () => {
    const { codes, warnings } = codesFromSummary([
      { code: "รหัสหน่วยงาน", name: "ชื่อหน่วยงาน" },
      { code: "    รหัสตำแหน่ง", name: "    ชื่อตำแหน่งงาน" },
      { code: "A-ID 103", name: "ID 103_Studio 7" },
      { code: "    BSM", name: "    Branch Sales Manager" },
      { code: "    PIA", name: "    PIA" },
      { code: "    BSM", name: "    Branch Sales Manager" },
      { code: "    BSM2", name: "    Branch Sales Manager" },
    ]);
    expect([...codes]).toEqual([
      ["Branch Sales Manager", "BSM"],
      ["PIA", "PIA"],
    ]);
    expect(warnings).toHaveLength(1);
  });
});

describe("convertQuota", () => {
  const codes = new Map([
    ["PIA", "PIA"],
    ["Branch Sales Manager", "BSM"],
    ["Part Time", "Part Time"],
  ]);

  it("a shop marked closed becomes a Closed branch with its date and opens no vacancies", () => {
    const out = convertQuota(
      [
        row({ id: "1831", shop: "ID 1831_BBP-MarketVillage(ปิด25/10/69)", quota: 4, actual: 0, vacant: 4 }),
        row({ id: "1831", shop: "ID 1831_BBP-MarketVillage(ปิด25/10/69)", position: "PIA", quota: 3, actual: 0, vacant: 3 }),
        row({ id: "103", position: "PIA", quota: 3, actual: 1, vacant: 2 }),
      ],
      codes,
      "2026-11-11",
    );
    expect(out.branches.map((b) => [b.branch_code, b.status, b.close_date, b.branch_name])).toEqual([
      ["1831", "Closed", "2026-10-25", "BBP-MarketVillage"],
      ["103", "Open", null, "Studio 7 Paradise Park Srinakarin"],
    ]);
    expect(out.initial.map((i) => i.branch_code)).toEqual(["103", "103"]);
    expect(out.summary).toMatchObject({ closedBranches: 1, closedOpenings: 3, openings: 2 });
    // The full name is HR's shop name as written (the Zone sheet's Name_), without the closing marker.
    expect(out.branches.map((b) => b.full_name)).toEqual(["ID 1831_BBP-MarketVillage", "ID 103_Studio 7_Paradise Park_Srinakarin"]);
  });

  it("a shop already Closed in the system stays Closed with its date, though HR's file no longer marks it", () => {
    const out = convertQuota(
      [
        row({ id: "2373", shop: "ID 2373_Studio7-BNN Park", position: "PIA", quota: 3, actual: 0, vacant: 3 }),
        row({ id: "103", position: "PIA", quota: 3, actual: 1, vacant: 2 }),
        row({ id: "1831", shop: "ID 1831_BBP-X(ปิด25/10/69)", position: "PIA", quota: 1, actual: 0, vacant: 1 }),
      ],
      codes,
      "2026-11-27",
      new Map(),
      { closedInSystem: new Map([["2373", "2026-10-21"], ["1831", "2026-10-01"], ["999", null]]) },
    );
    expect(out.branches.map((b) => [b.branch_code, b.status, b.close_date])).toEqual([
      ["2373", "Closed", "2026-10-21"],
      ["103", "Open", null],
      // HR's own marker and date win over the system's.
      ["1831", "Closed", "2026-10-25"],
    ]);
    expect(out.initial.map((i) => i.branch_code)).toEqual(["103", "103"]);
    expect(out.quota.map((q) => q.branch_code)).toEqual(["2373", "103", "1831"]);
    expect(out.summary).toMatchObject({ closedBranches: 2, closedOpenings: 4, keptClosed: ["2373"] });
  });

  it("leaves out an excluded shop entirely: no branch, no quota line, no vacancy", () => {
    const out = convertQuota(
      [
        row({ id: "641", shop: "ID 641_Drop Point_iCare", quota: 8, actual: 0, vacant: 8 }),
        row({ id: "641", shop: "ID 641_Drop Point_iCare", position: "PIA", quota: 8, actual: 0, vacant: 8 }),
        row({ id: "103", position: "PIA", quota: 3, actual: 1, vacant: 2 }),
      ],
      codes,
      "2026-11-27",
      new Map(),
      { excludedShops: new Set(["641"]) },
    );
    expect(out.branches.map((b) => b.branch_code)).toEqual(["103"]);
    expect(out.quota.map((q) => q.branch_code)).toEqual(["103"]);
    expect(out.initial).toHaveLength(2);
    expect(out.summary).toMatchObject({ branches: 1, excluded: ["641"] });
  });

  it("leaves out shop 641 by default", () => {
    const out = convertQuota([row({ id: "641", shop: "ID 641_Drop Point_iCare", position: "PIA", quota: 1, vacant: 1 })], codes, "2026-11-27");
    expect(out.branches).toEqual([]);
    expect(out.summary.excluded).toEqual(["641"]);
  });

  it("keeps quota and actual for every position line, including over, empty and closed shops", () => {
    const out = convertQuota(
      [
        row({ quota: 8, actual: 4, vacant: 4 }), // branch total line: no position, not a Quota line
        row({ position: "PIA", quota: 3, actual: 1, vacant: 2 }),
        row({ position: "Branch Sales Manager", quota: 1, actual: 1, vacant: 0 }),
        row({ position: "Part Time", quota: 0, actual: 2, vacant: -2 }),
        row({ position: "ตำแหน่งที่ไม่มีรหัส", quota: 2, actual: 0, vacant: 2 }),
        row({ id: "1831", shop: "ID 1831_BBP-X(ปิด25/10/69)", position: "PIA", quota: 3, actual: 0, vacant: 3 }),
      ],
      codes,
      "2026-11-11",
    );
    expect(out.quota).toEqual([
      { branch_code: "103", position_code: "PIA", quota: 3, actual: 1, report_date: "2026-11-11" },
      { branch_code: "103", position_code: "BSM", quota: 1, actual: 1, report_date: "2026-11-11" },
      { branch_code: "103", position_code: "Part Time", quota: 0, actual: 2, report_date: "2026-11-11" },
      { branch_code: "1831", position_code: "PIA", quota: 3, actual: 0, report_date: "2026-11-11" },
    ]);
  });

  it("keeps both groups: Group เล็ก as brand and Group ใหญ่ as BU", () => {
    const out = convertQuota([row({}), row({ id: "9", shop: "ID9_BN_Zeer_Rangsit", brand: "BaNANA", bu: "BaNANA" })], codes, "2026-11-11");
    expect(out.branches.map((b) => [b.branch_code, b.brand, b.bu])).toEqual([
      ["103", "Studio7", "Apple"],
      ["9", "BaNANA", "BaNANA"],
    ]);
  });

  it("makes branches, positions and one vacancy per person short", () => {
    const out = convertQuota(
      [
        row({ quota: 4, actual: 5, vacant: -1 }),
        row({ position: "Branch Sales Manager", quota: 1, actual: 1, vacant: 0 }),
        row({ position: "PIA", quota: 3, actual: 1, vacant: 2 }),
        row({ position: "Part Time", quota: 0, actual: 2, vacant: -2 }),
        row({ id: "105", shop: "ID 105_Studio 7_Central_Khonkaen", region: "ภาคตะวันออกเฉียงเหนือ", province: "ขอนแก่น", position: "PIA", quota: 8, actual: 7, vacant: 1 }),
      ],
      codes,
      "2026-11-11",
    );
    expect(out.branches.map((b) => [b.branch_code, b.branch_name, b.region, b.province, b.status])).toEqual([
      ["103", "Studio 7 Paradise Park Srinakarin", "กรุงเทพมหานคร", "กรุงเทพมหานคร", "Open"],
      ["105", "Studio 7 Central Khonkaen", "ภาคตะวันออกเฉียงเหนือ", "ขอนแก่น", "Open"],
    ]);
    expect(out.positions.map((p) => p.position_code)).toEqual(["BSM", "PIA", "Part Time"]);
    expect(out.initial.map((r) => `${r.branch_code}:${r.position_code}:${r.request_date}:${r.status}`)).toEqual([
      "103:PIA:2026-11-11:Vacancy",
      "103:PIA:2026-11-11:Vacancy",
      "105:PIA:2026-11-11:Vacancy",
    ]);
    expect(out.summary).toEqual({ branches: 2, positions: 3, openings: 3, shortRows: 2, over: 2, holdOpenings: 0, closedBranches: 0, closedOpenings: 0, uncountedOpenings: 0, keptClosed: [], excluded: [] });
    expect(out.warnings).toEqual([]);
  });

  it("PIA BTB Dedicate and Bilateral Student keep their Quota line but open no vacancies and count in no total", () => {
    const withUncounted = new Map([
      ...codes,
      ["PIA BTB Dedicate", "PIA BTB"],
      ["PIA BTB Dedicate (1 ปี)", "PIA BTB (1 ปี)"],
      ["Bilateral Student (ทวิภาคี)", "PIA-4"],
    ]);
    const out = convertQuota(
      [
        row({ position: "PIA", quota: 3, actual: 2, vacant: 1 }),
        row({ position: "PIA BTB Dedicate", quota: 4, actual: 2, vacant: 2 }),
        row({ position: "PIA BTB Dedicate (1 ปี)", quota: 1, actual: 0, vacant: 1 }),
        row({ position: "Bilateral Student (ทวิภาคี)  ", quota: 0, actual: 3, vacant: -3 }),
      ],
      withUncounted,
      "2026-11-27",
    );
    expect(out.quota.map((l) => [l.position_code, l.quota, l.actual])).toEqual([
      ["PIA", 3, 2],
      ["PIA BTB", 4, 2],
      ["PIA BTB (1 ปี)", 1, 0],
      ["PIA-4", 0, 3],
    ]);
    expect(out.initial.map((i) => i.position_code)).toEqual(["PIA"]);
    expect(out.summary).toMatchObject({ openings: 1, shortRows: 1, over: 0, uncountedOpenings: 3 });
  });

  it("skips positions it has no code for and says so", () => {
    const out = convertQuota([row({ position: "Mystery Role", quota: 2, vacant: 2 })], codes, "2026-11-11");
    expect(out.initial).toHaveLength(0);
    expect(out.warnings).toEqual(['ไม่พบรหัสของตำแหน่ง "Mystery Role" ในชีต Quota01_Summary จึงข้ามไป']);
  });

  it("warns when one branch is listed with two regions", () => {
    const out = convertQuota([row({}), row({ region: "ปริมณฑล" })], codes, "2026-11-11");
    expect(out.branches[0].region).toBe("กรุงเทพมหานคร");
    expect(out.warnings).toHaveLength(1);
  });
});

describe("AM / RM from the Zone sheet", () => {
  it("uses the named row of a repeated ID; '-' and blanks are empty", () => {
    const { byId, warnings } = peopleFromZone([
      { id: "300", am: "", rm: "" },
      { id: "300", am: "สุไลมาน", rm: "ชัยรัตน์" },
      { id: "9", am: "-", rm: " ฐกรกฤตย์ " },
    ]);
    expect(byId.get("300")).toEqual({ am: "สุไลมาน", rm: "ชัยรัตน์" });
    expect(byId.get("9")).toEqual({ am: "", rm: "ฐกรกฤตย์" });
    expect(warnings).toEqual([]);
  });

  it("keeps the first of two different named rows and warns", () => {
    const { byId, warnings } = peopleFromZone([
      { id: "5", am: "ก", rm: "R" },
      { id: "5", am: "ข", rm: "R" },
    ]);
    expect(byId.get("5")).toEqual({ am: "ก", rm: "R" });
    expect(warnings).toHaveLength(1);
  });

  it("puts each branch's AM / RM on it, empty when the Zone sheet has none", () => {
    const people = new Map([["103", { am: "ก", rm: "R" }]]);
    expect(convertQuota([row({})], new Map(), "2026-11-11", people).branches[0]).toMatchObject({ am: "ก", rm: "R" });
    expect(convertQuota([row({})], new Map(), "2026-11-11").branches[0]).toMatchObject({ am: "", rm: "" });
  });
});

describe("Hold from HR's quota sheet", () => {
  const codes = new Map([["PIA", "PIA"]]);

  it("reads the count from Hold_ or Hold_2, only when the Hold column says hold", () => {
    expect(holdCount("hold", [2, 0])).toBe(2);
    expect(holdCount(" Hold ", [0, 3])).toBe(3);
    expect(holdCount("hold", [0, 0])).toBe(0);
    expect(holdCount("", [2, 0])).toBe(0);
  });

  it("finds the hold columns by header, and none in an older report", () => {
    const h = ["ID", "Shop", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "ชื่อตำแหน่งงาน", "Quota", "Actual", "Vacant", "ร้านปิด", "Hold", "Hold_", "TA", "Hold_2"];
    expect(allColumns(["ID", "Shop", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "Position", "Quota", "Actual", "Vacant"])).toMatchObject({ holdFlag: undefined, holdCounts: [] });
    // header is "ชื่อตำแหน่งงาน" twice in newer reports; here once, so give the old names for shop/position
    const c = allColumns(["ID", "Shop", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "Position", "Quota", "Actual", "Vacant", "ร้านปิด", "Hold", "Hold_", "TA", "Hold_2"]);
    expect(c).toMatchObject({ holdFlag: 12, holdCounts: [13, 15] });
    expect(h.length).toBe(15);
  });

  it("imports the held openings as Hold since the report date and the rest as Vacancy", () => {
    const r = convertQuota([row({ position: "PIA", quota: 4, actual: 1, vacant: 3, hold: 2 })], codes, "2026-12-10");
    expect(r.initial.map((i) => [i.status, i.hold_since])).toEqual([
      ["Vacancy", null],
      ["Hold", "2026-12-10"],
      ["Hold", "2026-12-10"],
    ]);
    expect(r.summary).toMatchObject({ openings: 3, holdOpenings: 2 });
  });

  it("caps Hold at the missing people and warns", () => {
    const r = convertQuota([row({ position: "PIA", quota: 2, actual: 1, vacant: 1, hold: 3 })], codes, "2026-12-10");
    expect(r.initial.map((i) => i.status)).toEqual(["Hold"]);
    expect(r.warnings).toHaveLength(1);
  });

  it("opens no Hold for a closed shop", () => {
    const r = convertQuota([row({ shop: "ID 103_X(ปิด1/12/69)", position: "PIA", quota: 2, actual: 1, vacant: 1, hold: 1 })], codes, "2026-12-10");
    expect(r.initial).toEqual([]);
    expect(r.summary.holdOpenings).toBe(0);
  });
});

describe("10.12.2026 header layout", () => {
  it("takes the single ชื่อตำแหน่งงาน column as the position when the shop column is headed Shop", () => {
    const h = ["ID", "Shop", "Group เล็ก", "Group ใหญ่", "ภาค", "จังหวัด", "ชื่อตำแหน่งงาน", "Quota", "Actual", "Vacant", "ร้านปิด", "Hold", "Hold_", "TA", "Hold_2"];
    expect(allColumns(h)).toEqual({ id: 1, shop: 2, brand: 3, bu: 4, region: 5, province: 6, position: 7, quota: 8, actual: 9, vacant: 10, holdFlag: 12, holdCounts: [13, 15] });
  });
});

describe("otherBuRows", () => {
  const b = (code: string, bu: string) => ({ branch_code: code, bu }) as import("@/lib/domain/types").Branch;
  const q = (code: string) => ({ branch_code: code, position_code: "RM", quota: 1, actual: 0, report_date: "2026-12-16" });
  it("keeps branches of BUs the file does not report, with their Quota lines", () => {
    const kept = otherBuRows([b("103", "Apple"), b("9", "BaNANA")], [b("103", "Apple"), b("104", "Apple"), b("70002", "Double7"), b("x", "")], [q("103"), q("104"), q("70002")]);
    expect(kept.branches.map((x) => x.branch_code)).toEqual(["70002"]);
    expect(kept.quota).toEqual([q("70002")]);
  });
});
