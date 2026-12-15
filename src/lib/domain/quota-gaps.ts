import { isCountedPosition } from "./counted-positions";
import type { Branch, LocalDate, Position, QuotaLine, Requisition, Status } from "./types";

/** Not filled yet but already being dealt with: recruiting, waiting on an approval, or put on Hold by HR. */
const COVERING: readonly Status[] = ["Vacancy", "PendingCancel", "PendingHold", "Hold"];
const CLOSED: readonly Status[] = ["Hired", "Transfer", "Cancel"];
/** Seats Quota may cancel, in this order: paused ones before ones a TA is recruiting for. Never an Offer or a pending approval. */
const CUTTABLE: readonly Status[] = ["Hold", "Vacancy"];

/** StatusLog ref of a seat Quota cancelled: `QUOTACUT:<branch>:<position>:<report date>`. */
export const QUOTA_CUT_PREFIX = "QUOTACUT:";

export interface QuotaGap {
  branchCode: string;
  positionCode: string;
  reportDate: LocalDate | null;
  /** Seats HR reports short that nothing in the system accounts for yet (0 or more). */
  missing: number;
  /** Requisitions to cancel: open seats the report knew of, beyond what it shows short. */
  cut: string[];
}

/**
 * Brings each position of HR's Quota report in line with the system, both ways.
 *
 * Short (quota − actual) seats that nothing accounts for are `missing`. A seat is accounted for by a requisition
 * that is:
 * - on Offer (someone is coming),
 * - open now (Vacancy, waiting on an approval, or Hold); one opening later (a resignation not yet effective) is
 *   for a future gap, not this one,
 * - closed on or after the report date (Hired, Transfer, Cancel): the report does not know about it yet. A seat
 *   Quota itself cancelled (`cutByQuota`) does not count, so raising the Quota again reopens it.
 *
 * Open seats the report knew of (requested on or before its date: Offer, Vacancy, pending, Hold) beyond what it
 * shows short are too many: as many Hold, then Vacancy seats (newest first) are `cut`. Seats opened after the
 * report, Offers and pending approvals are never cut. A line without a report date cuts nothing.
 *
 * Closed or missing branches, unknown positions and positions left out of the counts are skipped.
 */
export function quotaGaps(d: {
  quota: QuotaLine[];
  requisitions: Requisition[];
  branches: Branch[];
  positions: Position[];
  today: LocalDate;
  cutByQuota?: ReadonlySet<string>;
}): QuotaGap[] {
  const cutBefore = d.cutByQuota ?? new Set<string>();
  const branches = new Map(d.branches.map((b) => [b.branch_code, b]));
  const positions = new Map(d.positions.map((p) => [p.position_code, p]));
  const byPlace = new Map<string, Requisition[]>();
  for (const r of d.requisitions) {
    const k = `${r.branch_code}|${r.position_code}`;
    byPlace.set(k, [...(byPlace.get(k) ?? []), r]);
  }

  const gaps: QuotaGap[] = [];
  for (const l of d.quota) {
    const b = branches.get(l.branch_code);
    const p = positions.get(l.position_code);
    if (!b || b.status === "Closed" || (b.close_date && b.close_date <= d.today)) continue;
    if (!p || !isCountedPosition(p.position_name)) continue;
    if (typeof l.quota !== "number" || typeof l.actual !== "number") continue;
    const here = byPlace.get(`${l.branch_code}|${l.position_code}`) ?? [];
    const short = l.quota - l.actual;

    const covered = here.filter(
      (r) =>
        r.status === "Offer" ||
        (COVERING.includes(r.status) && r.request_date <= d.today) ||
        (CLOSED.includes(r.status) && !!r.closed_at && !!l.report_date && r.closed_at >= l.report_date && !cutBefore.has(r.id)),
    ).length;
    const missing = Math.max(short - covered, 0);

    let cut: string[] = [];
    if (l.report_date) {
      const known = here.filter((r) => (r.status === "Offer" || COVERING.includes(r.status)) && r.request_date <= l.report_date!);
      const tooMany = known.length - Math.max(short, 0);
      if (tooMany > 0) {
        cut = known
          .filter((r) => CUTTABLE.includes(r.status))
          .sort((a, b) => CUTTABLE.indexOf(a.status) - CUTTABLE.indexOf(b.status) || b.request_date.localeCompare(a.request_date) || b.id.localeCompare(a.id))
          .slice(0, tooMany)
          .map((r) => r.id);
      }
    }

    if (missing > 0 || cut.length > 0) gaps.push({ branchCode: l.branch_code, positionCode: l.position_code, reportDate: l.report_date ?? null, missing, cut });
  }
  return gaps;
}
