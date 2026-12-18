import { offerEditableUntil } from "./offer";
import { branchLabel, matchesPeople, peopleOfBranch, taOf, type PeopleFilter } from "./people";
import { canEditRequisition, inScope, normalizeEmail } from "./permissions";
import { slaFor, type AppSettings } from "./settings";
import { agingBand, computeTat, holdDays, tatResult, type AgingBand, type TatResult } from "./tat";
import {
  ON_PROCESS,
  buOf,
  companyOf,
  type Branch,
  type LocalDate,
  type NewHire,
  type Offer,
  type Position,
  type Requisition,
  type Status,
  type StatusLogEntry,
  type User,
} from "./types";

export interface TrackingData {
  requisitions: Requisition[];
  offers: Offer[];
  log: StatusLogEntry[];
  branches: Branch[];
  positions: Position[];
  users: User[];
  settings: AppSettings;
  /** Given: Hired positions are listed too (the Excel export), with the hire's Offer, TAT and result. */
  newHires?: NewHire[];
}

export interface TrackingRow {
  id: string;
  region: string;
  province: string;
  /** Business unit of the branch (Group ใหญ่). */
  bu: string;
  /** Company of the branch (Com7, Double7), or UNKNOWN_COMPANY. */
  company: string;
  /** The branch is ticked as a new store (ร้านเปิดใหม่) in Branches. */
  newStore: boolean;
  /** Area / Regional Manager of the branch; "" when not set. */
  am: string;
  rm: string;
  branchCode: string;
  branchName: string;
  positionName: string;
  requestDate: LocalDate;
  status: Status;
  upcoming: boolean;
  tat: number;
  tatResult: TatResult;
  agingBand: AgingBand | null;
  /** The owner's email: who may edit the row (and the admin's owner picker). */
  taEmail: string;
  /** TA key and name the row is shown and filtered under (see taOf). */
  ta: string;
  taName: string;
  offerName: string | null;
  offerDate: LocalDate | null;
  offerChannel: string | null;
  /** The Offer as saved, for its edit form; the phone only for people who can edit the row. */
  offer: { title: string; firstName: string; lastName: string; phone: string; channel: string; startDate: LocalDate | null; editableUntil: string } | null;
  /** Offered, the planned start date has passed, and HR has not issued an employee ID yet. */
  startOverdue: boolean;
  /** Days on hold up to today (or the offer date); lets the Offer form preview TAT for another date. */
  holdDays: number;
  slaDays: number;
  canEdit: boolean;
  version: number;
  /** A person offered over the shop's quota (Offer เพิ่ม), with no requisition behind it; listed in the export only. */
  overQuota?: boolean;
}

const UNKNOWN_REGION = "ไม่ระบุ";

/** "Pending" = waiting for a Cancel or Hold decision. */
export type TrackingStatusFilter = "" | "Vacancy" | "Offer" | "Pending";

/** The tracking page's filters (all optional); the Excel export applies the same ones. */
export interface TrackingFilter extends PeopleFilter {
  bu?: string;
  region?: string;
  status?: TrackingStatusFilter;
  q?: string;
  band?: AgingBand;
  /** Only the branches ticked as new stores. */
  newStore?: boolean;
  /** Request date (วันที่แจ้งสรรหา) range, both ends inclusive. */
  from?: LocalDate;
  to?: LocalDate;
}

function matchesText(r: TrackingRow, q: string): boolean {
  if (!q) return true;
  const hay = `${r.branchName} ${r.branchCode} ${r.positionName} ${r.taName} ${r.province} ${r.offerName ?? ""}`.toLowerCase();
  return hay.includes(q.toLowerCase());
}

const matchesStatus = (r: TrackingRow, s: TrackingStatusFilter | undefined) =>
  !s || (s === "Pending" ? r.status === "PendingCancel" || r.status === "PendingHold" : r.status === s);

export function filterTrackingRows(rows: TrackingRow[], f: TrackingFilter): TrackingRow[] {
  const q = f.q?.trim() ?? "";
  return rows.filter(
    (r) =>
      (!f.bu || r.bu === f.bu) &&
      (!f.region || r.region === f.region) &&
      matchesStatus(r, f.status) &&
      matchesText(r, q) &&
      matchesPeople(r, f) &&
      (!f.newStore || r.newStore) &&
      (!f.from || r.requestDate >= f.from) &&
      (!f.to || r.requestDate <= f.to) &&
      (!f.band || r.agingBand === f.band),
  );
}

export function buildTrackingRows(
  data: TrackingData,
  viewer: User,
  today: LocalDate,
  opts: { mineOnly: boolean },
): TrackingRow[] {
  const branches = new Map(data.branches.map((b) => [b.branch_code, b]));
  const positions = new Map(data.positions.map((p) => [p.position_code, p]));
  const offers = new Map(data.offers.map((o) => [o.id, o]));
  const users = new Map(data.users.map((u) => [normalizeEmail(u.email), u]));
  const hires = data.newHires ? new Map(data.newHires.map((h) => [h.id, h])) : null;
  const hireOfReq = new Map((data.newHires ?? []).map((h) => [h.req_id, h]));
  const me = normalizeEmail(viewer.email);

  const rows: TrackingRow[] = [];
  for (const r of data.requisitions) {
    const hired = r.status === "Hired";
    if (!ON_PROCESS.includes(r.status) && !(hired && hires)) continue;
    if (opts.mineOnly && normalizeEmail(r.ta_email) !== me) continue;

    const b = branches.get(r.branch_code);
    const scopeTarget = b ?? { region: UNKNOWN_REGION, branch_code: r.branch_code };
    if (!inScope(viewer, scopeTarget)) continue;

    const position = positions.get(r.position_code);
    // A Hired position shows its hire (the Offer it kept, with HR's start date) and the TAT fixed when it was hired.
    const hire = hired && hires ? hires.get(r.offer_id) ?? hireOfReq.get(r.id) ?? null : null;
    const offer: Offer | null = hire ?? (r.status === "Offer" ? offers.get(r.offer_id) ?? null : null);
    const end = offer ? offer.offer_date : hired ? (r.closed_at ?? today) : today;
    const held = holdDays(data.log, r.id, end);
    const tat = hire ? hire.tat : computeTat({ requestDate: r.request_date, endDate: end, holdDays: held });
    const sla = slaFor(position, data.settings);
    const canEdit = !hired && canEditRequisition(viewer, r);

    rows.push({
      id: r.id,
      region: b?.region || UNKNOWN_REGION,
      province: b?.province ?? "",
      bu: buOf(b),
      company: companyOf(b),
      newStore: b?.new_store === true,
      ...peopleOfBranch(b),
      branchCode: r.branch_code,
      branchName: branchLabel(r.branch_code, b),
      positionName: position?.position_name || r.position_code,
      requestDate: r.request_date,
      status: r.status,
      upcoming: !hired && r.request_date > today,
      tat,
      tatResult: hire ? (hire.tat_result === "Meet" ? "Meet" : "NotMeet") : tatResult(tat, offer !== null || hired, sla),
      agingBand: offer || hired ? null : agingBand(tat, data.settings.agingBands),
      taEmail: r.ta_email,
      ...taOf(b, r.ta_email, (e) => users.get(e)?.name, r.ta_name),
      offerName: offer ? `${offer.title}${offer.first_name} ${offer.last_name}`.trim() : null,
      offerDate: offer?.offer_date ?? null,
      offerChannel: offer?.sourcing_channel ?? null,
      offer: offer
        ? {
            title: offer.title,
            firstName: offer.first_name,
            lastName: offer.last_name,
            phone: canEdit ? offer.phone : "",
            channel: offer.sourcing_channel,
            startDate: (hire?.start_date ?? offer.planned_start_date) ?? null,
            editableUntil: offerEditableUntil(offer),
          }
        : null,
      startOverdue: !hired && Boolean(offer?.planned_start_date && offer.planned_start_date < today),
      holdDays: held,
      slaDays: sla,
      canEdit,
      version: r.version,
    });
  }

  return sortTrackingRows(rows);
}

/** By region, shop, position, then the oldest request: the tracking page's order. */
export function sortTrackingRows(rows: TrackingRow[]): TrackingRow[] {
  return rows.sort(
    (a, b) =>
      a.region.localeCompare(b.region, "th") ||
      a.branchName.localeCompare(b.branchName, "th") ||
      a.positionName.localeCompare(b.positionName, "th") ||
      a.requestDate.localeCompare(b.requestDate),
  );
}
