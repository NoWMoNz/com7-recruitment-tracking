/** Calendar date as "YYYY-MM-DD" (Bangkok local date). Never a JS Date across module boundaries. */
export type LocalDate = string;

export type Status =
  | "Vacancy"
  | "Offer"
  | "PendingCancel"
  | "PendingHold"
  | "Hold"
  | "Cancel"
  | "Hired"
  | "Transfer";

export const ON_PROCESS: readonly Status[] = ["Vacancy", "Offer", "PendingCancel", "PendingHold"];

/**
 * super_admin: everything. admin: day-to-day work on every position (Offer, Turndown, Hold/Cancel requests,
 * TA changes, resignations that wait for processing) but no approving, processing or settings.
 * ta: the same on their own positions. viewer: read only.
 */
export type Role = "super_admin" | "admin" | "ta" | "viewer";

export interface Requisition {
  id: string;
  branch_code: string;
  position_code: string;
  request_date: LocalDate;
  source: string;
  source_ref: string;
  ta_email: string;
  /** TA name for this position alone, over the shop's TA (see taOf); "" = follow the shop. */
  ta_name: string;
  status: Status;
  status_date: LocalDate | null;
  offer_id: string;
  closed_at: LocalDate | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface Offer {
  id: string;
  req_id: string;
  title: string;
  first_name: string;
  last_name: string;
  phone: string;
  offer_date: LocalDate;
  sourcing_channel: string;
  tat_at_offer: number;
  ta_email: string;
  created_by: string;
  created_at: string;
  /** Start date agreed at the Offer (editable later); null = not set yet. HR's actual start date is on NewHire.start_date. */
  planned_start_date: LocalDate | null;
}

/**
 * One headcount a shop takes over its quota (Offer เพิ่ม): first the shop and position (waiting for an Offer), then
 * the person once offered (first_name set). Kept apart from Requisitions and Offers on purpose, so it counts toward
 * no quota, TAT, report or dashboard figure.
 */
export interface ExtraOffer {
  id: string;
  branch_code: string;
  position_code: string;
  /** The person; all "" while the headcount waits for an Offer. */
  title: string;
  first_name: string;
  last_name: string;
  phone: string;
  /** null while waiting for an Offer. */
  offer_date: LocalDate | null;
  sourcing_channel: string;
  /** Planned start date; null = not set yet. */
  planned_start_date: LocalDate | null;
  /** Why the shop takes someone extra, who agreed to it, and so on; free text. */
  note: string;
  /** The TA (or admin) who added the headcount: who may work on it besides an admin. */
  ta_email: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** The day the shop asked for the extra headcount. */
  request_date: LocalDate;
}

export type ApprovalType = "Cancel" | "Hold";
export type ApprovalStatus = "Pending" | "Approved" | "Rejected";

/** A TA's request to Cancel or Hold a requisition, decided by a super_admin. */
export interface Approval {
  id: string;
  req_id: string;
  type: ApprovalType;
  reason: string;
  effective_date: LocalDate;
  /** Evidence store reference (private Blob URL, or "local:<id>" in dev). */
  evidence_url: string;
  requested_by: string;
  requested_at: string;
  status: ApprovalStatus;
  decided_by: string;
  decided_at: string;
  decision_note: string;
}

/** An Offer moved out of `Offers` when the candidate turned it down. */
export interface Turndown extends Offer {
  turndown_date: LocalDate;
  reason: string;
  recorded_by: string;
}

export interface StatusLogEntry {
  id: string;
  req_id: string;
  from_status: string;
  to_status: string;
  effective_date: LocalDate;
  actor: string;
  at: string;
  note: string;
  ref_id: string;
}

/** Shown for a branch whose business unit is not filled in yet. */
export const UNKNOWN_BU = "ไม่ระบุ BU";
/** A branch's business unit, or UNKNOWN_BU. */
export const buOf = (b: { bu?: string } | undefined) => b?.bu?.trim() || UNKNOWN_BU;

/** Shown for a branch whose company is not filled in yet. */
export const UNKNOWN_COMPANY = "ไม่ระบุบริษัท";
/** A branch's company (Com7, Double7), or UNKNOWN_COMPANY. */
export const companyOf = (b: { company?: string } | undefined) => b?.company?.trim() || UNKNOWN_COMPANY;

export interface Branch {
  branch_code: string;
  branch_name: string;
  brand: string;
  /** Business unit ("Group ใหญ่" in HR's file), e.g. Apple, BaNANA, iCare. Empty = not set. */
  bu: string;
  province: string;
  region: string;
  status: "Open" | "Closed" | "Project";
  open_date: LocalDate | null;
  close_date: LocalDate | null;
  /** Area Manager name from HR's Zone sheet; empty = not set. */
  am: string;
  /** Regional Manager name from HR's Zone sheet; empty = not set. */
  rm: string;
  /** The shop as HR names it (Name_ of HR's Zone sheet), e.g. "ID 105_Studio 7_Central_Khonkaen"; empty = not set. */
  full_name: string;
  /** The TA who recruits for the shop, by name as in HR's database (e.g. "Chuthathip"); empty = not set. */
  ta: string;
  /** The company the shop belongs to: Com7, or Double7 (True Shop / Dtac). Empty = not set. */
  company: string;
  /** A shop being opened (ร้านเปิดใหม่), ticked in the Sheet; untick it once the shop no longer needs following as new. */
  new_store: boolean;
}

export interface Position {
  position_code: string;
  position_name: string;
  position_group: string;
  sla_days: number | null;
}

export interface User {
  email: string;
  name: string;
  role: Role;
  scope: string;
  active: boolean;
}

/** Hired person: the Offer plus what HR's new-employee data adds. */
export interface NewHire extends Offer {
  employee_id: string;
  start_date: LocalDate | null;
  hired_at: LocalDate;
  tat: number;
  tat_result: string;
}

/** HR's headcount for one branch and position: the quota and the people actually there (from the latest HR report). */
export interface QuotaLine {
  branch_code: string;
  position_code: string;
  quota: number;
  actual: number;
  report_date: LocalDate;
}

/** One person on HR's "รายชื่อออกไอดี" list (the Employees tab): who holds a position now. Not a vacancy; it closes an open Offer whose person is on it. */
export interface Employee {
  employee_id: string;
  title: string;
  first_name: string;
  last_name: string;
  branch_code: string;
  /** The position as HR names it (some have no position code in the system). */
  position_name: string;
  c_level: string;
  /** "ลาออก" / "เริ่มงาน" as HR marked it, empty = working as normal. */
  status: string;
  status_date: LocalDate | null;
  report_date: LocalDate | null;
}

export type ReviewType = "UnmatchedHire" | "TransferNoReq" | "OfferAtClosedStore" | "ResignWithdrawn";

export const REVIEW_TYPE_LABEL: Record<ReviewType, string> = {
  UnmatchedHire: "รอจับคู่พนักงานใหม่",
  TransferNoReq: "โอนเข้าแต่ไม่มีตำแหน่งว่าง",
  OfferAtClosedStore: "ร้านปิดแต่มีคน Offer",
  ResignWithdrawn: "ยกเลิกลาออกแต่ตำแหน่งยังเปิดอยู่",
};

/** Something the processor could not decide on its own; super_admin resolves it in the web. */
export interface ReviewItem {
  id: string;
  type: ReviewType;
  /** Stable key of the source event, so re-running the processor doesn't add the same item twice. */
  ref: string;
  detail: string;
  resolved_by: string;
  resolved_at: string;
}

/** Rows pasted by super_admin into the Import_* tabs (fixed headers). */
export interface ImportInitial {
  branch_code: string;
  position_code: string;
  request_date: LocalDate | null;
  ta_email: string;
  status: string;
  title: string;
  first_name: string;
  last_name: string;
  offer_date: LocalDate | null;
  sourcing_channel: string;
  hold_since: LocalDate | null;
  processed_at: string;
}

export interface ImportRequisition {
  branch_code: string;
  position_code: string;
  headcount: number | null;
  request_date: LocalDate | null;
  source: string;
  note: string;
  processed_at: string;
}

export interface ImportResign {
  employee_id: string;
  title: string;
  first_name: string;
  last_name: string;
  branch_code: string;
  position_code: string;
  effective_date: LocalDate | null;
  processed_at: string;
  /** Set when the resignation was withdrawn (ยกเลิกลาออก); empty = still a resignation. */
  cancelled_at: string;
  cancelled_by: string;
  cancel_note: string;
}

export interface ImportTransfer {
  employee_id: string;
  title: string;
  first_name: string;
  last_name: string;
  from_branch: string;
  from_position: string;
  to_branch: string;
  to_position: string;
  effective_date: LocalDate | null;
  processed_at: string;
}

export interface ImportNewEmployee {
  employee_id: string;
  title: string;
  first_name: string;
  last_name: string;
  branch_code: string;
  position_code: string;
  start_date: LocalDate | null;
  processed_at: string;
  matched_req_id: string;
}

/** Frozen monthly figures per TA and region, written when a month is closed. */
export interface MonthlySnapshot {
  /** "YYYY-MM" */
  month: string;
  ta_email: string;
  region: string;
  carried_in: number;
  new: number;
  total: number;
  closed: number;
  cancel: number;
  hold: number;
  offer_pending: number;
  remaining: number;
  tat_meet: number;
  tat_total: number;
  computed_at: string;
}

export interface SettingRow {
  key: string;
  value: string;
}
