import { describe, expect, test } from "vitest";
import { assignTa, personKey, planProcessing, type ProcessorInput, type ProcessorPlan } from "@/lib/domain/processor";
import { parseSettings } from "@/lib/domain/settings";
import type { Approval, Employee, ExtraOffer, ImportNewEmployee, ImportResign, ImportTransfer, QuotaLine } from "@/lib/domain/types";
import { branch, offer, positions, req } from "./helpers";

const today = "2026-11-17";

function input(over: Partial<ProcessorInput> = {}, imports: Partial<ProcessorInput["imports"]> = {}): ProcessorInput {
  let n = 0;
  return {
    today,
    now: new Date("2026-11-17T17:30:00.000Z"),
    actor: "system",
    settings: parseSettings([]),
    requisitions: [],
    offers: [],
    log: [],
    approvals: [],
    branches: [branch({ branch_code: "BKK-012" }), branch({ branch_code: "CNX-001", region: "ภาคเหนือ" })],
    positions,
    assignments: [
      { branch_code: "BKK-012", position_group: "", ta_email: "mind@example.com" },
      { branch_code: "BKK-012", position_group: "Store", ta_email: "store@example.com" },
    ],
    channels: ["JobThai"],
    newHires: [],
    employees: [],
    quota: [],
    reviewQueue: [],
    newId: (p) => `${p}-${++n}`,
    ...over,
    imports: { initial: [], requisition: [], resign: [], transfer: [], newEmployee: [], ...imports },
  };
}

/** Applies a plan the way the repo would, so the processor can be run again on the result. */
function applied(i: ProcessorInput, plan: ProcessorPlan): ProcessorInput {
  const reqs = i.requisitions.map((r) => {
    const u = plan.reqUpdate.find((x) => x.id === r.id);
    return u ? { ...r, ...u.patch, version: r.version + 1 } : r;
  });
  const markImports = <T extends { processed_at: string }>(rows: { rowNumber: number; row: T }[], tab: keyof ProcessorPlan["importMarks"]) =>
    rows.map((r) => {
      const m = plan.importMarks[tab].find((x) => x.rowNumber === r.rowNumber);
      return m ? { ...r, row: { ...r.row, ...m.patch } } : r;
    });
  return {
    ...i,
    requisitions: [...reqs, ...plan.reqAppend],
    offers: [...i.offers.filter((o) => !plan.offerRemove.includes(o.id)), ...plan.offerAppend],
    extraOffers: (i.extraOffers ?? []).filter((x) => !plan.extraOfferRemove.includes(x.id)),
    log: [...i.log, ...plan.logAppend],
    newHires: [...i.newHires, ...plan.newHireAppend],
    reviewQueue: [...i.reviewQueue, ...plan.reviewAppend],
    imports: {
      initial: markImports(i.imports.initial, "Import_Initial"),
      requisition: markImports(i.imports.requisition, "Import_Requisition"),
      resign: markImports(i.imports.resign, "Import_Resign"),
      transfer: markImports(i.imports.transfer, "Import_Transfer"),
      newEmployee: markImports(i.imports.newEmployee, "Import_NewEmployee"),
    },
  };
}

const nothingToDo = (p: ProcessorPlan) =>
  p.reqAppend.length + p.reqUpdate.length + p.offerAppend.length + p.offerRemove.length + p.extraOfferRemove.length + p.newHireAppend.length + p.logAppend.length + p.reviewAppend.length;

const resign = (p: Partial<ImportResign> = {}): ImportResign => ({
  employee_id: "E100", title: "นาย", first_name: "ก", last_name: "ข", branch_code: "BKK-012", position_code: "SALES", effective_date: "2026-11-20", processed_at: "", cancelled_at: "", cancelled_by: "", cancel_note: "", ...p,
});
const transfer = (p: Partial<ImportTransfer> = {}): ImportTransfer => ({
  employee_id: "E200", title: "นาย", first_name: "โอน", last_name: "ย้าย", from_branch: "BKK-012", from_position: "SALES", to_branch: "CNX-001", to_position: "SALES",
  effective_date: "2026-11-15", processed_at: "", ...p,
});
const newEmp = (p: Partial<ImportNewEmployee> = {}): ImportNewEmployee => ({
  employee_id: "E300", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", branch_code: "BKK-012", position_code: "SALES", start_date: "2026-11-20", processed_at: "", matched_req_id: "", ...p,
});

describe("helpers", () => {
  test("personKey ignores titles, spacing and case", () => {
    expect(personKey("นายสมชาย", "ใจดี ")).toBe(personKey(" สมชาย", "ใจดี"));
    expect(personKey("นางสาว สุดา", "แก้วใส")).toBe("สุดา แก้วใส");
    expect(personKey("Mr. John", "Smith")).toBe("john smith");
  });
  test("assignTa prefers branch + position group, then branch, else nobody", () => {
    const a = input().assignments;
    expect(assignTa("BKK-012", "Store", a)).toBe("store@example.com");
    expect(assignTa("BKK-012", "Service", a)).toBe("mind@example.com");
    expect(assignTa("CNX-001", "Store", a)).toBe("");
  });
});

describe("resignations", () => {
  test("create one requisition dated the effective date, assigned by RecruiterAssignments, and mark the row", () => {
    const i = input({}, { resign: [{ rowNumber: 2, row: resign() }] });
    const plan = planProcessing(i);
    expect(plan.reqAppend).toHaveLength(1);
    expect(plan.reqAppend[0]).toMatchObject({ request_date: "2026-11-20", status: "Vacancy", source: "Resign", source_ref: "RESIGN:E100:2026-11-20", ta_email: "store@example.com" });
    expect(plan.importMarks.Import_Resign).toEqual([{ rowNumber: 2, patch: { processed_at: "2026-11-17T17:30:00.000Z" } }]);
    expect(plan.summary.created).toBe(1);
  });

  test("re-running is a no-op, even if the processed mark was lost", () => {
    const i = input({}, { resign: [{ rowNumber: 2, row: resign() }] });
    const once = applied(i, planProcessing(i));
    expect(nothingToDo(planProcessing(once))).toBe(0);
    const lostMark = { ...once, imports: { ...once.imports, resign: i.imports.resign } };
    expect(planProcessing(lostMark).reqAppend).toHaveLength(0);
  });

  test("bad rows are skipped with a reason and left unmarked", () => {
    const plan = planProcessing(input({}, { resign: [{ rowNumber: 3, row: resign({ branch_code: "XXX" }) }, { rowNumber: 4, row: resign({ effective_date: null }) }] }));
    expect(plan.summary.skipped).toEqual([
      { tab: "Import_Resign", rowNumber: 3, reason: 'ไม่พบรหัสสาขา "XXX"' },
      { tab: "Import_Resign", rowNumber: 4, reason: "ไม่มีวันที่มีผลลาออก" },
    ]);
    expect(plan.importMarks.Import_Resign).toEqual([]);
  });
});

describe("Offer เพิ่ม (over the quota)", () => {
  const extra = (p: Partial<ExtraOffer> & Pick<ExtraOffer, "id">): ExtraOffer => ({
    branch_code: "BKK-012", position_code: "SALES", title: "นางสาว", first_name: "วรรณา", last_name: "มีสุข", phone: "0812345678", offer_date: "2026-11-05",
    sourcing_channel: "Walk-in", planned_start_date: "2026-12-01", note: "", ta_email: "ploy@example.com", created_by: "ploy@example.com",
    created_at: "2026-11-05T03:00:00.000Z", updated_at: "2026-11-05T03:00:00.000Z", request_date: "2026-11-05", ...p,
  });

  test("a resignation's Vacancy at the shop takes the person offered over the quota, so the shop is not left open; once", () => {
    const i = input({ extraOffers: [extra({ id: "XO-1" })] }, { resign: [{ rowNumber: 2, row: resign() }] });
    const plan = planProcessing(i);
    expect(plan.reqAppend).toHaveLength(1);
    expect(plan.reqAppend[0]).toMatchObject({ source: "Resign", status: "Offer", status_date: "2026-11-20", offer_id: plan.offerAppend[0].id });
    expect(plan.offerAppend[0]).toMatchObject({
      req_id: plan.reqAppend[0].id, title: "นางสาว", first_name: "วรรณา", last_name: "มีสุข", phone: "0812345678", offer_date: "2026-11-05",
      sourcing_channel: "Walk-in", planned_start_date: "2026-12-01", ta_email: "ploy@example.com", tat_at_offer: 0,
    });
    expect(plan.extraOfferRemove).toEqual(["XO-1"]);
    expect(plan.logAppend.map((e) => [e.from_status, e.to_status, e.effective_date, e.ref_id])).toEqual([
      ["", "Vacancy", "2026-11-20", "RESIGN:E100:2026-11-20"],
      ["Vacancy", "Offer", "2026-11-20", "EXTRA:XO-1"],
    ]);
    expect(plan.summary).toMatchObject({ created: 1, fromExtra: 1 });
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
    // Even if the row was not removed, the log keeps it from taking a second seat.
    const notRemoved = { ...applied(i, plan), extraOffers: i.extraOffers, requisitions: [...applied(i, plan).requisitions, req({ id: "V9" })] };
    expect(planProcessing(notRemoved).summary.fromExtra).toBe(0);
  });

  test("an open Vacancy already there takes them too: the oldest seat, the earliest offered person first", () => {
    const reqs = [req({ id: "V2", request_date: "2026-11-10" }), req({ id: "V1", request_date: "2026-10-02" })];
    const plan = planProcessing(input({ requisitions: reqs, extraOffers: [extra({ id: "XO-B", offer_date: "2026-11-08" }), extra({ id: "XO-A", first_name: "แรก", offer_date: "2026-11-01" })] }));
    const byReq = Object.fromEntries(plan.offerAppend.map((o) => [o.req_id, o.first_name]));
    expect(byReq).toEqual({ V1: "แรก", V2: "วรรณา" });
    // A seat opened after the offer date takes the person from the day it opened.
    expect(plan.reqUpdate.find((u) => u.id === "V2")!.patch).toMatchObject({ status: "Offer", status_date: "2026-11-10" });
    expect(plan.reqUpdate.find((u) => u.id === "V1")!.patch).toMatchObject({ status: "Offer", status_date: "2026-11-01" });
  });

  test("TAT at the Offer leaves out the days the seat was on Hold", () => {
    const hold = { actor: "", at: "", note: "", ref_id: "", req_id: "V1" };
    const log = [
      { ...hold, id: "H1", from_status: "Vacancy", to_status: "Hold", effective_date: "2026-10-10" },
      { ...hold, id: "H2", from_status: "Hold", to_status: "Vacancy", effective_date: "2026-10-20" },
    ];
    const plan = planProcessing(input({ requisitions: [req({ id: "V1", request_date: "2026-10-02" })], log, extraOffers: [extra({ id: "XO-1", offer_date: "2026-11-05" })] }));
    expect(plan.offerAppend[0].tat_at_offer).toBe(24); // 34 days since the request, 10 of them on Hold
  });

  test("leaves alone a headcount still waiting, another position or shop, and a seat not on Vacancy", () => {
    const reqs = [req({ id: "H1", status: "Hold" }), req({ id: "V1", position_code: "SM" }), req({ id: "V2", branch_code: "CNX-001" })];
    const extras = [extra({ id: "XO-1" }), extra({ id: "XO-2", position_code: "SM", first_name: "", offer_date: null })];
    const plan = planProcessing(input({ requisitions: reqs, extraOffers: extras }));
    expect(plan.summary.fromExtra).toBe(0);
    expect(plan.extraOfferRemove).toEqual([]);
  });

  test("a person HR has already given an ID is hired on the same run", () => {
    const hr: Employee = { employee_id: "E777", title: "นางสาว", first_name: "วรรณา", last_name: "มีสุข", branch_code: "BKK-012", position_name: "Sales", c_level: "", status: "", status_date: null, report_date: null };
    const plan = planProcessing(input({ requisitions: [req({ id: "V1" })], employees: [hr], extraOffers: [extra({ id: "XO-1" })] }));
    expect(plan.summary).toMatchObject({ fromExtra: 1, hired: 1 });
    expect(plan.newHireAppend[0]).toMatchObject({ employee_id: "E777", req_id: "V1", first_name: "วรรณา" });
  });
});

describe("transfers", () => {
  const vacancies = [
    req({ id: "OLD", branch_code: "CNX-001", request_date: "2026-09-01" }),
    req({ id: "NEW", branch_code: "CNX-001", request_date: "2026-10-01" }),
  ];

  test("on the effective date the destination's oldest Vacancy closes as Transfer; the source opens a vacancy", () => {
    const plan = planProcessing(input({ requisitions: vacancies }, { transfer: [{ rowNumber: 2, row: transfer() }] }));
    expect(plan.reqUpdate).toEqual([{ id: "OLD", patch: { status: "Transfer", status_date: "2026-11-15", closed_at: "2026-11-15" }, expectedVersion: 1 }]);
    expect(plan.reqAppend[0]).toMatchObject({ branch_code: "BKK-012", source: "TransferOut", request_date: "2026-11-15" });
    expect(plan.summary).toMatchObject({ transferred: 1, created: 1 });
    expect(plan.importMarks.Import_Transfer).toHaveLength(1);
  });

  test("before the effective date: source vacancy only, row waits unmarked; no source vacancy when disabled", () => {
    const i = input({ requisitions: vacancies }, { transfer: [{ rowNumber: 2, row: transfer({ effective_date: "2026-12-01" }) }] });
    const plan = planProcessing(i);
    expect(plan.reqUpdate).toEqual([]);
    expect(plan.summary).toMatchObject({ waiting: 1, created: 1 });
    expect(plan.importMarks.Import_Transfer).toEqual([]);
    expect(planProcessing(applied(i, plan)).reqAppend).toHaveLength(0);
    const off = planProcessing({ ...i, settings: parseSettings([{ key: "transfer_out_creates_vacancy", value: "0" }]) });
    expect(off.reqAppend).toHaveLength(0);
  });

  test("no Vacancy at the destination goes to review once", () => {
    const i = input({}, { transfer: [{ rowNumber: 2, row: transfer() }] });
    const plan = planProcessing(i);
    expect(plan.reviewAppend).toMatchObject([{ type: "TransferNoReq", ref: "TRIN:E200:2026-11-15" }]);
    const again = applied(i, plan);
    expect(planProcessing({ ...again, imports: i.imports }).reviewAppend).toHaveLength(0);
  });
});

describe("store closures", () => {
  const closed = [branch({ branch_code: "BKK-012", close_date: "2026-11-15" }), branch({ branch_code: "CNX-001" })];
  const pendingApproval: Approval = {
    id: "A1", req_id: "P1", type: "Hold", reason: "", effective_date: today, evidence_url: "", requested_by: "", requested_at: "", status: "Pending", decided_by: "", decided_at: "", decision_note: "",
  };

  test("open requisitions are cancelled, pending approvals closed, Offers sent to review", () => {
    const i = input({
      branches: closed,
      requisitions: [req({ id: "V1" }), req({ id: "P1", status: "PendingHold" }), req({ id: "H1", status: "Hold" }), req({ id: "O1", status: "Offer", offer_id: "OF1" }), req({ id: "X", branch_code: "CNX-001" })],
      offers: [offer({ id: "OF1", req_id: "O1" })],
      approvals: [pendingApproval],
    });
    const plan = planProcessing(i);
    expect(plan.reqUpdate.map((u) => u.id).sort()).toEqual(["H1", "P1", "V1"]);
    expect(plan.reqUpdate[0].patch).toEqual({ status: "Cancel", status_date: "2026-11-15", closed_at: "2026-11-15" });
    expect(plan.approvalUpdate).toMatchObject([{ id: "A1", patch: { status: "Rejected", decision_note: "ปิดอัตโนมัติ: ร้านปิด" } }]);
    expect(plan.reviewAppend).toMatchObject([{ type: "OfferAtClosedStore", ref: "CLOSE:BKK-012:O1" }]);
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
  });

  test("a close date in the future on a store not marked Closed does nothing yet", () => {
    const plan = planProcessing(input({ branches: [branch({ branch_code: "BKK-012", close_date: "2026-12-01" })], requisitions: [req({ id: "V1" })] }));
    expect(plan.reqUpdate).toEqual([]);
  });

  test("a store marked Closed is cancelled now even when its close date is months ahead", () => {
    const i = input({ branches: [branch({ branch_code: "BKK-012", status: "Closed", close_date: "2027-03-31" })], requisitions: [req({ id: "V1" }), req({ id: "O1", status: "Offer", offer_id: "OF1" })], offers: [offer({ id: "OF1", req_id: "O1" })] });
    const plan = planProcessing(i);
    expect(plan.reqUpdate).toMatchObject([{ id: "V1", patch: { status: "Cancel", status_date: today, closed_at: today } }]);
    expect(plan.logAppend).toMatchObject([{ req_id: "V1", to_status: "Cancel", effective_date: today, note: "ร้านปิด" }]);
    expect(plan.reviewAppend).toMatchObject([{ type: "OfferAtClosedStore", ref: "CLOSE:BKK-012:O1" }]);
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
  });

  test("a store marked Closed with no close date is cancelled today", () => {
    const plan = planProcessing(input({ branches: [branch({ branch_code: "BKK-012", status: "Closed" })], requisitions: [req({ id: "V1" })] }));
    expect(plan.reqUpdate).toMatchObject([{ id: "V1", patch: { status: "Cancel", status_date: today } }]);
  });
});

describe("new employees", () => {
  const offered = [req({ id: "O1", status: "Offer", offer_id: "OF1", request_date: "2026-10-02" })];
  const theOffer = [offer({ id: "OF1", req_id: "O1", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", offer_date: "2026-10-20" })];

  test("exactly one match: Hired, moved to NewHires with employee id and start date, removed from Offers", () => {
    const i = input({ requisitions: offered, offers: theOffer }, { newEmployee: [{ rowNumber: 2, row: newEmp({ first_name: "นายสมชาย" }) }] });
    const plan = planProcessing(i);
    expect(plan.reqUpdate).toEqual([{ id: "O1", patch: { status: "Hired", status_date: today, closed_at: today }, expectedVersion: 1 }]);
    expect(plan.newHireAppend[0]).toMatchObject({ id: "OF1", employee_id: "E300", start_date: "2026-11-20", hired_at: today, tat: 18, tat_result: "Meet" });
    expect(plan.offerRemove).toEqual(["OF1"]);
    expect(plan.importMarks.Import_NewEmployee[0].patch).toMatchObject({ matched_req_id: "O1" });
    expect(plan.logAppend).toMatchObject([{ from_status: "Offer", to_status: "Hired", req_id: "O1" }]);
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
  });

  test("HR's start date wins; without one the hire keeps the date planned at the Offer", () => {
    const planned = [{ ...theOffer[0], planned_start_date: "2026-11-25" }];
    const withHr = planProcessing(input({ requisitions: offered, offers: planned }, { newEmployee: [{ rowNumber: 2, row: newEmp() }] }));
    expect(withHr.newHireAppend[0]).toMatchObject({ start_date: "2026-11-20", planned_start_date: "2026-11-25" });
    const noHr = planProcessing(input({ requisitions: offered, offers: planned }, { newEmployee: [{ rowNumber: 2, row: newEmp({ start_date: null }) }] }));
    expect(noHr.newHireAppend[0]).toMatchObject({ start_date: "2026-11-25" });
  });

  test("no match or several matches go to review, row stays unmarked so it is retried", () => {
    const two = [...offered, req({ id: "O2", status: "Offer", offer_id: "OF2" })];
    const twoOffers = [...theOffer, offer({ id: "OF2", req_id: "O2", first_name: "สมชาย", last_name: "ใจดี" })];
    const plan = planProcessing(input({ requisitions: two, offers: twoOffers }, { newEmployee: [{ rowNumber: 2, row: newEmp() }, { rowNumber: 3, row: newEmp({ employee_id: "E9", first_name: "ไม่มี" }) }] }));
    expect(plan.reviewAppend.map((r) => [r.type, r.ref])).toEqual([
      ["UnmatchedHire", "NEW:r2:E300"],
      ["UnmatchedHire", "NEW:r3:E9"],
    ]);
    expect(plan.reviewAppend[0].detail).toMatch(/2 รายการ/);
    expect(plan.importMarks.Import_NewEmployee).toEqual([]);
  });
});

describe("HR's employee list", () => {
  const offered = [req({ id: "O1", status: "Offer", offer_id: "OF1", request_date: "2026-10-02" })];
  const theOffer = [offer({ id: "OF1", req_id: "O1", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", offer_date: "2026-10-20", planned_start_date: "2026-11-10" })];
  const emp = (p: Partial<Employee> = {}): Employee => ({
    employee_id: "37147", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", branch_code: "BKK-012", position_name: "Sales", c_level: "C9",
    status: "เริ่มงาน", status_date: "2026-11-12", report_date: "2026-11-16", ...p,
  });

  test("an Offer whose person has an employee ID at that branch is Hired with it, once", () => {
    const i = input({ requisitions: offered, offers: theOffer, employees: [emp()] });
    const plan = planProcessing(i);
    expect(plan.reqUpdate).toEqual([{ id: "O1", patch: { status: "Hired", status_date: today, closed_at: today }, expectedVersion: 1 }]);
    expect(plan.newHireAppend[0]).toMatchObject({ id: "OF1", employee_id: "37147", start_date: "2026-11-12" });
    expect(plan.offerRemove).toEqual(["OF1"]);
    expect(plan.summary.hired).toBe(1);
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
  });

  test("without HR's start mark the hire keeps the planned start date", () => {
    const plan = planProcessing(input({ requisitions: offered, offers: theOffer, employees: [emp({ status: "", status_date: null })] }));
    expect(plan.newHireAppend[0]).toMatchObject({ employee_id: "37147", start_date: "2026-11-10" });
  });

  test("another branch, a resigned person, an ID already hired or two same-name people leave the Offer alone", () => {
    const run = (employees: Employee[], newHires: ProcessorInput["newHires"] = []) =>
      planProcessing(input({ requisitions: offered, offers: theOffer, employees, newHires })).newHireAppend;
    expect(run([emp({ branch_code: "CNX-001" })])).toHaveLength(0);
    expect(run([emp({ status: "ลาออก" })])).toHaveLength(0);
    expect(run([emp()], [{ ...theOffer[0], id: "X", employee_id: "37147", start_date: null, hired_at: "2026-11-01", tat: 1, tat_result: "Meet" }])).toHaveLength(0);
    expect(run([emp(), emp({ employee_id: "2" })])).toHaveLength(0);
    // The position name breaks a tie between two people of the same name.
    expect(run([emp(), emp({ employee_id: "2", position_name: "Store Manager" })])).toMatchObject([{ employee_id: "37147" }]);
  });
});

describe("HR's Quota", () => {
  // Report of 2026-11-10; today is 2026-11-17.
  const line = (p: Partial<QuotaLine> = {}): QuotaLine => ({ branch_code: "BKK-012", position_code: "SALES", quota: 3, actual: 1, report_date: "2026-11-10", ...p });
  const fromQuota = (p: ProcessorPlan) => p.reqAppend.filter((r) => r.source === "Quota");

  test("opens a Vacancy for each seat short, dated the report, with the branch's TA, once", () => {
    const i = input({ quota: [line()] });
    const plan = planProcessing(i);
    expect(fromQuota(plan).map((r) => [r.branch_code, r.position_code, r.request_date, r.status, r.ta_email])).toEqual([
      ["BKK-012", "SALES", "2026-11-10", "Vacancy", "store@example.com"],
      ["BKK-012", "SALES", "2026-11-10", "Vacancy", "store@example.com"],
    ]);
    expect(plan.summary).toMatchObject({ created: 2, fromQuota: 2 });
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
  });

  test("seats already accounted for: open now, on Offer, on Hold, or closed since the report", () => {
    const plan = planProcessing(
      input({
        quota: [line({ quota: 6, actual: 1 })],
        requisitions: [
          req({ id: "V", status: "Vacancy" }),
          req({ id: "O", status: "Offer", offer_id: "X" }),
          req({ id: "H", status: "Hold" }),
          req({ id: "P", status: "PendingCancel" }),
          req({ id: "HIRED", status: "Hired", closed_at: "2026-11-10" }),
          // Not covering: closed before the report (the report already counts it), or opening only later.
          req({ id: "OLD", status: "Hired", closed_at: "2026-11-09" }),
          req({ id: "LATER", status: "Vacancy", request_date: "2026-11-30" }),
        ],
      }),
    );
    expect(fromQuota(plan)).toHaveLength(0);
    const one = planProcessing(input({ quota: [line({ quota: 7, actual: 1 })], requisitions: [req({ id: "V", status: "Vacancy" }), req({ id: "LATER", status: "Vacancy", request_date: "2026-11-30" })] }));
    expect(fromQuota(one)).toHaveLength(5);
  });

  test("nothing for a seat that is full or over, a closed or unknown branch, an unknown or uncounted position", () => {
    const plan = planProcessing(
      input({
        branches: [branch({ branch_code: "BKK-012" }), branch({ branch_code: "SHUT", status: "Closed" }), branch({ branch_code: "GONE", close_date: "2026-11-01" })],
        positions: [...positions, { position_code: "BTB", position_name: "PIA BTB Dedicate", position_group: "Store", sla_days: null }],
        quota: [
          line({ quota: 1, actual: 1 }),
          line({ position_code: "SM", quota: 1, actual: 2 }),
          line({ branch_code: "SHUT" }),
          line({ branch_code: "GONE" }),
          line({ branch_code: "NOPE" }),
          line({ position_code: "NOPE" }),
          line({ position_code: "BTB" }),
        ],
      }),
    );
    expect(fromQuota(plan)).toHaveLength(0);
  });

  test("this run's hires count: a seat filled from the employee list is not reopened", () => {
    const plan = planProcessing(
      input({
        quota: [line({ quota: 1, actual: 0, report_date: "2026-11-16" })],
        requisitions: [req({ id: "O1", status: "Offer", offer_id: "OF1" })],
        offers: [offer({ id: "OF1", req_id: "O1" })],
        employees: [{ employee_id: "9", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", branch_code: "BKK-012", position_name: "Sales", c_level: "", status: "", status_date: null, report_date: null }],
      }),
    );
    expect(plan.summary).toMatchObject({ hired: 1, fromQuota: 0 });
  });

  test("a report dated ahead of today opens from today", () => {
    expect(fromQuota(planProcessing(input({ quota: [line({ quota: 2, report_date: "2026-12-01" })] })))[0].request_date).toBe(today);
  });

  const cut = (p: ProcessorPlan) => p.reqUpdate.filter((u) => u.patch.status === "Cancel").map((u) => u.id);

  test("cancels the open seats Quota no longer shows short: Hold first, then the newest Vacancy; once", () => {
    const i = input({
      // 3 short, but the report already knows 5 open seats: 2 too many.
      quota: [line({ quota: 4, actual: 1 })],
      requisitions: [
        req({ id: "V_OLD", status: "Vacancy", request_date: "2026-11-01" }),
        req({ id: "V_NEW", status: "Vacancy", request_date: "2026-11-05" }),
        req({ id: "H", status: "Hold", request_date: "2026-11-03" }),
        req({ id: "O", status: "Offer", offer_id: "X", request_date: "2026-11-02" }),
        req({ id: "P", status: "PendingCancel", request_date: "2026-11-04" }),
      ],
    });
    const plan = planProcessing(i);
    expect(cut(plan)).toEqual(["H", "V_NEW"]);
    expect(plan.reqUpdate.find((u) => u.id === "H")!.patch).toMatchObject({ status: "Cancel", status_date: today, closed_at: today });
    expect(plan.logAppend.map((e) => [e.req_id, e.from_status, e.to_status, e.ref_id])).toEqual([
      ["H", "Hold", "Cancel", "QUOTACUT:BKK-012:SALES:2026-11-10"],
      ["V_NEW", "Vacancy", "Cancel", "QUOTACUT:BKK-012:SALES:2026-11-10"],
    ]);
    expect(plan.summary).toMatchObject({ cutByQuota: 2, cancelled: 0, fromQuota: 0 });
    expect(nothingToDo(planProcessing(applied(i, plan)))).toBe(0);
  });

  test("a seat cancelled by Quota opens again when Quota shows it short again", () => {
    const i = input({ quota: [line({ quota: 1, actual: 1 })], requisitions: [req({ id: "V", status: "Vacancy", request_date: "2026-11-01" })] });
    const plan = planProcessing(i);
    expect(cut(plan)).toEqual(["V"]);
    const again = planProcessing({ ...applied(i, plan), quota: [line({ quota: 1, actual: 0 })] });
    expect(fromQuota(again)).toHaveLength(1);
    expect(cut(again)).toEqual([]);
  });

  test("never cancels an Offer, a pending approval, or a seat opened after the report", () => {
    const plan = planProcessing(
      input({
        quota: [line({ quota: 1, actual: 1 })],
        requisitions: [
          req({ id: "O", status: "Offer", offer_id: "X" }),
          req({ id: "P", status: "PendingHold" }),
          // A resignation after the report: HR's numbers still count that person.
          req({ id: "LATER", status: "Vacancy", request_date: "2026-11-12" }),
        ],
      }),
    );
    expect(cut(plan)).toEqual([]);
    expect(plan.summary.cutByQuota).toBe(0);
  });

  test("a seat cancelled by hand after the report is not reopened", () => {
    const plan = planProcessing(input({ quota: [line({ quota: 1, actual: 0 })], requisitions: [req({ id: "C", status: "Cancel", closed_at: "2026-11-12" })] }));
    expect(fromQuota(plan)).toHaveLength(0);
  });
});

describe("Import_Requisition and Import_Initial", () => {
  test("headcount N creates N requisitions; source must be known", () => {
    const plan = planProcessing(
      input({}, {
        requisition: [
          { rowNumber: 2, row: { branch_code: "CNX-001", position_code: "SM", headcount: 3, request_date: null, source: "NewStore", note: "", processed_at: "" } },
          { rowNumber: 3, row: { branch_code: "CNX-001", position_code: "SM", headcount: 1, request_date: null, source: "Other", note: "", processed_at: "" } },
        ],
      }),
    );
    expect(plan.reqAppend).toHaveLength(3);
    expect(plan.reqAppend.every((r) => r.request_date === today && r.source === "NewStore" && r.ta_email === "")).toBe(true);
    expect(plan.summary.skipped[0].reason).toMatch(/Other/);
  });

  test("go-live rows recreate Offer and Hold state with their real dates", () => {
    const base = { ta_email: "mind@example.com", title: "", first_name: "", last_name: "", offer_date: null, sourcing_channel: "", hold_since: null, processed_at: "" };
    const plan = planProcessing(
      input({}, {
        initial: [
          { rowNumber: 2, row: { ...base, branch_code: "BKK-012", position_code: "SALES", request_date: "2026-09-01", status: "Offer", title: "นาย", first_name: "ก", last_name: "ข", offer_date: "2026-10-01", sourcing_channel: "JobThai" } },
          { rowNumber: 3, row: { ...base, branch_code: "BKK-012", position_code: "SM", request_date: "2026-08-01", status: "Hold", hold_since: "2026-09-15" } },
          { rowNumber: 4, row: { ...base, branch_code: "BKK-012", position_code: "SM", request_date: "2026-08-01", status: "Offer" } },
        ],
      }),
    );
    expect(plan.reqAppend.map((r) => [r.status, r.ta_email])).toEqual([
      ["Offer", "mind@example.com"],
      ["Hold", "mind@example.com"],
    ]);
    expect(plan.offerAppend[0]).toMatchObject({ req_id: plan.reqAppend[0].id, offer_date: "2026-10-01", tat_at_offer: 30 });
    expect(plan.logAppend.filter((e) => e.to_status === "Hold")).toMatchObject([{ effective_date: "2026-09-15" }]);
    expect(plan.summary.skipped).toMatchObject([{ rowNumber: 4 }]);
  });
});
