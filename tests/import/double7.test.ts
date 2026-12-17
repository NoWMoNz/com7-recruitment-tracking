import { describe, expect, it } from "vitest";
import { double7Brand, planDouble7, shopsFromSummary, type Double7Row } from "@/lib/import/double7";
import type { Branch, ImportInitial, Position, QuotaLine, Requisition } from "@/lib/domain/types";

const branch = (p: Partial<Branch>): Branch => ({
  branch_code: "70002",
  branch_name: "",
  brand: "True Shop",
  bu: "Double7",
  province: "กรุงเทพมหานคร",
  region: "กรุงเทพมหานคร",
  status: "Open",
  open_date: null,
  close_date: null,
  am: "",
  rm: "",
  full_name: "ID 70002_True Shop Lotus's Laksi",
  ta: "",
  company: "Double7",
  new_store: false,
  ...p,
});
const positions: Position[] = ["RR-Multi", "SRR-Multi", "RM"].map((c) => ({ position_code: c, position_name: c, position_group: "", sla_days: null }));
const row = (p: Partial<Double7Row>): Double7Row => ({ id: "70002", code: "RR-Multi", quota: 3, actual: 3, hold: 0, ...p });
const req = (p: Partial<Requisition>): Requisition =>
  ({ id: "R1", branch_code: "70002", position_code: "RR-Multi", request_date: "2026-12-01", source: "Initial", source_ref: "", ta_email: "", status: "Vacancy", status_date: "2026-12-01", offer_id: "", closed_at: null, version: 1, created_at: "", updated_at: "", ...p }) as Requisition;
const quotaLine = (p: Partial<QuotaLine>): QuotaLine => ({ branch_code: "103", position_code: "BSM", quota: 1, actual: 1, report_date: "2026-12-10", ...p });

const plan = (over: Partial<Parameters<typeof planDouble7>[0]> = {}) =>
  planDouble7({ rows: [], shops: new Map(), branches: [branch({})], positions, quota: [], requisitions: [], pendingInitial: [], reportDate: "2026-12-16", ...over });

describe("shopsFromSummary", () => {
  it("reads the T-ID branch lines, the closed marker kept", () => {
    const shops = shopsFromSummary([
      { code: "T-ID 70002", name: "ID 70002_True Shop Lotus's Laksi" },
      { code: "    RM", name: "    Retail Manager" },
      { code: "H100", name: "True Operation" },
      { code: "T-ID 80002425", name: "80002425_True Shop Makro Sathorn(ปิด4/3/69)" },
    ]);
    expect([...shops]).toEqual([
      ["70002", "ID 70002_True Shop Lotus's Laksi"],
      ["80002425", "80002425_True Shop Makro Sathorn(ปิด4/3/69)"],
    ]);
  });
});

describe("double7Brand", () => {
  it("is Dtac for a True Shop(Dtac) shop, True Shop otherwise", () => {
    expect(double7Brand("ID 70153_True Shop(Dtac)_Lotus's Bangpoo")).toBe("Dtac");
    expect(double7Brand("ID 70002_True Shop Lotus's Laksi")).toBe("True Shop");
  });
});

describe("planDouble7", () => {
  it("writes a Quota line per row and keeps other BUs' lines", () => {
    const p = plan({
      rows: [row({ quota: 3, actual: 2 }), row({ code: "RM", quota: 0, actual: 1 })],
      quota: [quotaLine({}), quotaLine({ branch_code: "70002", position_code: "RR-Multi", quota: 9, actual: 0 })],
    });
    expect(p.quota).toEqual([
      { branch_code: "70002", position_code: "RR-Multi", quota: 3, actual: 2, report_date: "2026-12-16" },
      { branch_code: "70002", position_code: "RM", quota: 0, actual: 1, report_date: "2026-12-16" },
    ]);
    expect(p.replacedQuota).toBe(1);
    expect(p.keepQuota).toEqual(["103"]);
  });

  it("opens one Import_Initial row per seat short, the last ones on Hold", () => {
    const p = plan({ rows: [row({ quota: 4, actual: 1, hold: 1 }), row({ code: "RM", quota: 1, actual: 2 })] });
    expect(p.initial.map((r) => [r.branch_code, r.position_code, r.status, r.request_date, r.hold_since])).toEqual([
      ["70002", "RR-Multi", "Vacancy", "2026-12-16", null],
      ["70002", "RR-Multi", "Vacancy", "2026-12-16", null],
      ["70002", "RR-Multi", "Hold", "2026-12-16", "2026-12-16"],
    ]);
    expect(p.summary).toMatchObject({ short: 3, hold: 1, over: 1 });
  });

  it("caps Hold at the seats short, with a warning", () => {
    const p = plan({ rows: [row({ quota: 2, actual: 1, hold: 2 })] });
    expect(p.initial.map((r) => r.status)).toEqual(["Hold"]);
    expect(p.warnings.join()).toContain("Hold 2");
  });

  it("opens nothing where the system already has seats or Import_Initial rows: later reports go through the Quota tab", () => {
    const pending = { branch_code: "70002", position_code: "SRR-Multi" } as ImportInitial;
    const p = plan({
      rows: [row({ quota: 4, actual: 1 }), row({ code: "SRR-Multi", quota: 2, actual: 0 }), row({ code: "RM", quota: 1, actual: 0 })],
      requisitions: [req({ status: "Hired" })],
      pendingInitial: [pending],
    });
    expect(p.initial.map((r) => r.position_code)).toEqual(["RM"]);
    expect(p.summary.alreadyLoaded).toBe(5);
  });

  it("opens nothing for a closed shop", () => {
    const p = plan({ branches: [branch({ status: "Closed", close_date: "2026-12-01" })], rows: [row({ quota: 3, actual: 0 })] });
    expect(p.initial).toEqual([]);
    expect(p.quota).toHaveLength(1);
  });

  it("names Double7 shops that have no name, from their full name or HR's summary", () => {
    const p = plan({
      branches: [branch({}), branch({ branch_code: "70003", full_name: "", branch_name: "" }), branch({ branch_code: "70004", branch_name: "Kept" })],
      shops: new Map([["70003", "ID 70003_True Shop Big C Rama 2"]]),
    });
    expect(p.names).toEqual([
      { branch_code: "70002", branch_name: "True Shop Lotus's Laksi", full_name: "ID 70002_True Shop Lotus's Laksi" },
      { branch_code: "70003", branch_name: "True Shop Big C Rama 2", full_name: "ID 70003_True Shop Big C Rama 2" },
    ]);
  });

  it("adds a shop the system lacks, its region from the shops of its province", () => {
    const p = plan({
      branches: [branch({ branch_code: "70036", province: "เชียงราย", region: "ภาคเหนือ" })],
      rows: [row({ id: "70190", code: "RM", quota: 1, actual: 0 })],
      shops: new Map([["70190", "ID 70190_True Shop Lotus's Chiangrai Fl.2"]]),
      provinces: new Map([["70190", "เชียงราย"]]),
    });
    expect(p.newBranches).toEqual([
      expect.objectContaining({ branch_code: "70190", branch_name: "True Shop Lotus's Chiangrai Fl.2", brand: "True Shop", bu: "Double7", province: "เชียงราย", region: "ภาคเหนือ", status: "Open", company: "Double7", full_name: "ID 70190_True Shop Lotus's Chiangrai Fl.2" }),
    ]);
    expect(p.initial).toHaveLength(1);
  });

  it("warns about a new shop without a province", () => {
    const p = plan({ rows: [row({ id: "70191" })], shops: new Map([["70191", "ID 70191_True Shop Lotus's Mae Rim Chiangmai"]]) });
    expect(p.newBranches[0]).toMatchObject({ province: "", region: "" });
    expect(p.warnings.join()).toContain("70191");
  });

  it("skips a shop that belongs to another BU and a position the system does not know", () => {
    const p = plan({
      branches: [branch({}), branch({ branch_code: "103", bu: "Apple" })],
      rows: [row({ id: "103" }), row({ code: "XX", quota: 2, actual: 0 })],
    });
    expect(p.quota).toEqual([]);
    expect(p.initial).toEqual([]);
    expect(p.warnings.join()).toMatch(/103.*Apple/);
    expect(p.warnings.join()).toContain("XX");
  });

  it("lists Double7 shops the file leaves out", () => {
    const p = plan({ branches: [branch({}), branch({ branch_code: "70036" })], rows: [row({})] });
    expect(p.summary.notInFile).toEqual(["70036"]);
  });
});
