import { normalizeProvince } from "@/lib/geo/province";
import { daysBetween } from "./dates";
import { branchLabel, branchTaOf, matchesPeople, peopleOfBranch, taOf, type People, type PeopleFilter } from "./people";
import { inScope, normalizeEmail } from "./permissions";
import { monthlyRows, previousMonth, monthOf, type ReportData } from "./report";
import type { AgingBand } from "./tat";
import type { TrackingRow } from "./tracking";
import { UNKNOWN_BU, buOf, type Branch, type LocalDate, type NewHire, type Offer, type Requisition, type Turndown, type User } from "./types";

/** How far a new store (ร้านเปิดใหม่) is with its people: every position it opened, except cancelled ones. */
export interface NewStoreProgress extends People {
  branchCode: string;
  branchName: string;
  region: string;
  province: string;
  bu: string;
  taName: string;
  openDate: LocalDate | null;
  /** Positions opened at the shop, except cancelled ones. */
  total: number;
  /** Filled: hired, or taken by a transfer in (as the monthly report counts "ปิดได้"). */
  closed: number;
  /** Offered, waiting for the person to start. */
  offers: number;
  /** Still being recruited for (incl. pending Cancel / Hold requests). */
  open: number;
  hold: number;
  /** closed / total as a whole percent; null when the shop has no positions yet. */
  pct: number | null;
}

/** Every open (not Closed) shop ticked new_store that the viewer may see, least filled first. */
export function newStoreProgress(d: { requisitions: Requisition[]; branches: Branch[]; users: User[] }, viewer: User): NewStoreProgress[] {
  const userName = new Map(d.users.map((u) => [normalizeEmail(u.email), u.name]));
  const byBranch = new Map<string, Requisition[]>();
  for (const r of d.requisitions) byBranch.set(r.branch_code, [...(byBranch.get(r.branch_code) ?? []), r]);
  return d.branches
    .filter((b) => b.new_store && b.status !== "Closed" && inScope(viewer, b))
    .map((b) => {
      const reqs = (byBranch.get(b.branch_code) ?? []).filter((r) => r.status !== "Cancel");
      const count = (...s: Requisition["status"][]) => reqs.filter((r) => s.includes(r.status)).length;
      const closed = count("Hired", "Transfer");
      return {
        branchCode: b.branch_code,
        branchName: branchLabel(b.branch_code, b),
        region: b.region || "ไม่ระบุ",
        province: b.province,
        bu: buOf(b),
        ...peopleOfBranch(b),
        ...taOf(b, branchTaOf(b.branch_code, [], reqs), (e) => userName.get(e)),
        openDate: b.open_date,
        total: reqs.length,
        closed,
        offers: count("Offer"),
        open: count("Vacancy", "PendingCancel", "PendingHold"),
        hold: count("Hold"),
        pct: reqs.length ? Math.round((closed / reqs.length) * 100) : null,
      };
    })
    .sort((a, b) => (a.pct ?? -1) - (b.pct ?? -1) || a.branchName.localeCompare(b.branchName, "th"));
}

/** A vacancy that has used this share of its SLA (and is not over it yet) counts as "near SLA". */
export const NEAR_SLA_RATIO = 0.7;
/** An Offer with no hire after this many days is flagged as stale. */
export const OFFER_STALE_DAYS = 14;

/** Figures for one slice of rows (a region, province, TA, position or branch). Upcoming rows are ignored. */
export interface RowStats {
  open: number;
  offers: number;
  notMeet: number;
  avgAging: number | null;
  bands: Record<AgingBand, number>;
  /** Still-vacant row that has waited longest. */
  oldest: TrackingRow | null;
}

export function statsOf(rows: TrackingRow[]): RowStats {
  const live = rows.filter((r) => !r.upcoming);
  // An Offer already fills the seat, so it is no longer something still being recruited for.
  const recruiting = live.filter((r) => r.status !== "Offer");
  const vacant = live.filter((r) => r.agingBand !== null);
  const bands: Record<AgingBand, number> = { green: 0, orange: 0, red: 0, darkred: 0 };
  for (const r of vacant) bands[r.agingBand!]++;
  return {
    open: recruiting.length,
    offers: live.filter((r) => r.status === "Offer").length,
    notMeet: live.filter((r) => r.tatResult === "NotMeet").length,
    avgAging: vacant.length ? Math.round(vacant.reduce((s, r) => s + r.tat, 0) / vacant.length) : null,
    bands,
    oldest: vacant.reduce<TrackingRow | null>((best, r) => (!best || r.tat > best.tat ? r : best), null),
  };
}

/** Positions still being recruited for (and Offers) per company, most open first. */
export function byCompany(rows: TrackingRow[]): { name: string; open: number; offers: number }[] {
  return [...bucket(rows, (r) => r.company)]
    .map(([name, rs]) => ({ name, open: rs.filter((r) => r.status !== "Offer").length, offers: rs.filter((r) => r.status === "Offer").length }))
    .filter((c) => c.open + c.offers > 0)
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name, "th"));
}

function bucket(rows: TrackingRow[], key: (r: TrackingRow) => string): Map<string, TrackingRow[]> {
  const m = new Map<string, TrackingRow[]>();
  for (const r of rows) {
    if (r.upcoming) continue;
    const k = key(r);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return m;
}

/** Stats per province, keyed by the map's province name. Rows without a province are skipped. */
export function provinceStats(rows: TrackingRow[]): Map<string, RowStats> {
  return new Map([...bucket(rows.filter((r) => r.province), (r) => normalizeProvince(r.province))].map(([k, v]) => [k, statsOf(v)]));
}

export interface DashboardSummary extends RowStats {
  /** Still being recruited for: on-process rows whose effective date has arrived, except those that already have an Offer. */
  open: number;
  offers: number;
  /** Share of judged rows (Meet / (Meet + NotMeet)), or null when nothing has been judged yet. */
  tatMeetPct: number | null;
  avgAging: number | null;
  bands: Record<AgingBand, number>;
  /** Rows judged against SLA: Meet, NotMeet (offered late or vacant past SLA) and still within SLA. */
  tat: { meet: number; notMeet: number; inProgress: number };
  regions: ({ name: string } & RowStats)[];
  /** Per TA key (see taOf). */
  tas: ({ key: string; name: string } & RowStats)[];
}

export function summarize(rows: TrackingRow[]): DashboardSummary {
  const live = rows.filter((r) => !r.upcoming);
  const all = statsOf(live);
  const met = live.filter((r) => r.tatResult === "Meet").length;

  const regions = [...bucket(live, (r) => r.region)].map(([name, v]) => ({ name, ...statsOf(v) }));
  const tas = [...bucket(live, (r) => r.ta)].map(([key, v]) => ({ key, name: v[0].taName, ...statsOf(v) }));
  const byOpen = (a: { open: number; name: string }, b: { open: number; name: string }) => b.open - a.open || a.name.localeCompare(b.name, "th");

  return {
    open: all.open,
    offers: all.offers,
    tatMeetPct: met + all.notMeet > 0 ? Math.round((met / (met + all.notMeet)) * 100) : null,
    avgAging: all.avgAging,
    bands: all.bands,
    notMeet: all.notMeet,
    oldest: all.oldest,
    tat: { meet: met, notMeet: all.notMeet, inProgress: live.filter((r) => r.tatResult === "InProgress").length },
    regions: regions.sort(byOpen),
    tas: tas.sort(byOpen),
  };
}

const isVacant = (r: TrackingRow) => !r.upcoming && r.agingBand !== null;

/** Still-vacant rows that have waited longest. */
export function longestOpen(rows: TrackingRow[], limit = 8): TrackingRow[] {
  return rows
    .filter(isVacant)
    .sort((a, b) => b.tat - a.tat || a.branchName.localeCompare(b.branchName, "th"))
    .slice(0, limit);
}

/** Vacancies not yet over their SLA but past `ratio` of it (0.7 = 21 of 30 days), closest to the limit first. */
export function nearSla(rows: TrackingRow[], ratio = NEAR_SLA_RATIO, limit = 8): TrackingRow[] {
  return rows
    .filter((r) => isVacant(r) && r.tat <= r.slaDays && r.tat >= r.slaDays * ratio)
    .sort((a, b) => a.slaDays - a.tat - (b.slaDays - b.tat) || b.tat - a.tat)
    .slice(0, limit);
}

/** Offers still waiting for the candidate to start, oldest first. `days` counts from the offer date. */
export function offersWaiting(rows: TrackingRow[], today: LocalDate, limit = 8): { row: TrackingRow; days: number }[] {
  return rows
    .filter((r) => !r.upcoming && r.status === "Offer" && r.offerDate)
    .map((row) => ({ row, days: Math.max(0, daysBetween(row.offerDate!, today)) }))
    .sort((a, b) => b.days - a.days)
    .slice(0, limit);
}

export type GroupStat = { name: string } & RowStats;

/** Open requisitions grouped by position, branch or business unit, biggest group first. */
export function groupOpen(rows: TrackingRow[], by: "positionName" | "branchName" | "bu", limit = 8): GroupStat[] {
  return [...bucket(rows, (r) => r[by])]
    .map(([name, v]) => ({ name, ...statsOf(v) }))
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name, "th"))
    .slice(0, limit);
}

/** One month's figures for one region × BU × AM × RM × TA. */
export interface TrendRow extends People {
  region: string;
  bu: string;
  new: number;
  /** Offers made in the month whose person was not hired by its end (today for the current month): hires count under closed. */
  offers: number;
  closed: number;
  cancel: number;
  hold: number;
  /** Still open at month end (today for the current month). */
  open: number;
  /** Every offer made in the month (hired ones too), with their total TAT days and the total SLA days they were judged against. */
  tatOffers: number;
  tatDays: number;
  slaDays: number;
}
export interface TrendMonth {
  /** "YYYY-MM" */
  month: string;
  rows: TrendRow[];
}
export type TrendPoint = Omit<TrendRow, "region" | "bu" | keyof People> & { month: string };

/** Last `count` months (oldest first, ending with the month of `today`), one row per region, BU, AM, RM and TA. */
export function buildTrend(
  d: ReportData & { offers: (Offer | Turndown | NewHire)[] },
  reqs: Requisition[],
  today: LocalDate,
  count = 6,
): TrendMonth[] {
  const months: string[] = [monthOf(today)];
  while (months.length < count) months.unshift(previousMonth(months[0]));
  // One monthly cut per month, split by BU × AM × RM on top of its own TA × region, so every row keeps those.
  const branchBy = new Map(d.branches.map((b) => [b.branch_code, b]));
  const groups = new Map<string, { bu: string; am: string; rm: string }>();
  const groupOf = (r: Requisition) => {
    const b = branchBy.get(r.branch_code);
    const g = { bu: b ? buOf(b) : UNKNOWN_BU, ...peopleOfBranch(b) };
    const key = `${g.bu}\u0000${g.am}\u0000${g.rm}`;
    if (!groups.has(key)) groups.set(key, g);
    return key;
  };
  return months.map((month) => {
    const rows = new Map<string, TrendRow>();
    for (const m of monthlyRows(d, reqs, month, today, groupOf)) {
      const { bu, am, rm } = groups.get(m.group ?? "")!;
      const ta = normalizeEmail(m.ta);
      const key = `${m.region}\u0000${m.group}\u0000${ta}`;
      const t = rows.get(key) ?? { region: m.region, bu, am, rm, ta, new: 0, offers: 0, closed: 0, cancel: 0, hold: 0, open: 0, tatOffers: 0, tatDays: 0, slaDays: 0 };
      t.new += m.new;
      t.offers += m.tatTotal - m.tatHired;
      t.tatOffers += m.tatTotal;
      t.closed += m.closed;
      t.cancel += m.cancel;
      t.hold += m.hold;
      t.open += m.remaining;
      t.tatDays += m.tatDays;
      t.slaDays += m.slaDays;
      rows.set(key, t);
    }
    return { month, rows: [...rows.values()] };
  });
}

/** One point per month, summed over the rows that pass the filter (an empty value = any). */
export function sumTrend(months: TrendMonth[], f: { region?: string; bu?: string } & PeopleFilter): TrendPoint[] {
  return months.map(({ month, rows }) => {
    const p: TrendPoint = { month, new: 0, offers: 0, closed: 0, cancel: 0, hold: 0, open: 0, tatOffers: 0, tatDays: 0, slaDays: 0 };
    for (const r of rows) {
      if ((f.region && r.region !== f.region) || (f.bu && r.bu !== f.bu) || !matchesPeople(r, f)) continue;
      p.new += r.new;
      p.offers += r.offers;
      p.closed += r.closed;
      p.cancel += r.cancel;
      p.hold += r.hold;
      p.open += r.open;
      p.tatOffers += r.tatOffers;
      p.tatDays += r.tatDays;
      p.slaDays += r.slaDays;
    }
    return p;
  });
}

export interface Momentum {
  /** Open positions now minus at the end of last month; null when there is no earlier month or it had none open. */
  openDelta: number | null;
  /** Offers made this month so far: how many, average days taken (TAT) and the average limit (SLA) they were judged against. */
  offers: number;
  avgTat: number | null;
  avgSla: number | null;
  /** Average TAT this month minus last month's (negative = faster); null unless both months have offers. */
  tatDelta: number | null;
}

const avgDays = (days: number, n: number) => (n > 0 ? Math.round(days / n) : null);

/** How the latest month of `points` compares with the one before it. */
export function momentum(points: TrendPoint[]): Momentum {
  const cur = points.at(-1);
  const prev = points.at(-2);
  const avgTat = cur ? avgDays(cur.tatDays, cur.tatOffers) : null;
  const prevTat = prev ? avgDays(prev.tatDays, prev.tatOffers) : null;
  return {
    // Nothing open at last month's end means no baseline yet (the data starts this month), so a change would only restate the total.
    openDelta: cur && prev && prev.open > 0 ? cur.open - prev.open : null,
    offers: cur?.tatOffers ?? 0,
    avgTat,
    avgSla: cur ? avgDays(cur.slaDays, cur.tatOffers) : null,
    tatDelta: avgTat !== null && prevTat !== null ? avgTat - prevTat : null,
  };
}
