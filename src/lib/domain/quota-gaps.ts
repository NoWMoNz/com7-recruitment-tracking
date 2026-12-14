import { isCountedPosition } from "./counted-positions";
import type { Branch, LocalDate, Position, QuotaLine, Requisition, Status } from "./types";

/** Not filled yet but already being dealt with: recruiting, waiting on an approval, or put on Hold by HR. */
const COVERING: readonly Status[] = ["Vacancy", "PendingCancel", "PendingHold", "Hold"];
const CLOSED: readonly Status[] = ["Hired", "Transfer", "Cancel"];

export interface QuotaGap {
  branchCode: string;
  positionCode: string;
  reportDate: LocalDate | null;
  /** Seats HR reports short that nothing in the system accounts for yet (always above zero). */
  missing: number;
}

/**
 * Seats HR's Quota report shows short (quota − actual) that the system does not account for yet. A seat is
 * accounted for by a requisition that is:
 * - on Offer (someone is coming),
 * - open now (Vacancy, waiting on an approval, or Hold); one opening later (a resignation not yet effective) is
 *   for a future gap, not this one,
 * - closed on or after the report date (Hired, Transfer, Cancel): the report does not know about it yet.
 * Closed or missing branches, unknown positions and positions left out of the counts are skipped.
 */
export function quotaGaps(d: { quota: QuotaLine[]; requisitions: Requisition[]; branches: Branch[]; positions: Position[]; today: LocalDate }): QuotaGap[] {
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
    const covered = (byPlace.get(`${l.branch_code}|${l.position_code}`) ?? []).filter(
      (r) =>
        r.status === "Offer" ||
        (COVERING.includes(r.status) && r.request_date <= d.today) ||
        (CLOSED.includes(r.status) && !!r.closed_at && !!l.report_date && r.closed_at >= l.report_date),
    ).length;
    const missing = l.quota - l.actual - covered;
    if (missing > 0) gaps.push({ branchCode: l.branch_code, positionCode: l.position_code, reportDate: l.report_date ?? null, missing });
  }
  return gaps;
}
