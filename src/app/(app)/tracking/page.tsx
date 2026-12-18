import { Suspense } from "react";
import { getSessionUser } from "@/lib/auth/session-user";
import { todayBangkok } from "@/lib/domain/dates";
import { taNameChoices } from "@/lib/domain/branch-ta";
import { assignableUsers } from "@/lib/domain/master";
import { canAddExtraOffer, extraOfferBranches } from "@/lib/domain/extra-offer";
import { earliestDate } from "@/lib/domain/offer";
import { branchHeads, branchLabel } from "@/lib/domain/people";
import { normalizeEmail } from "@/lib/domain/permissions";
import { parseSettings } from "@/lib/domain/settings";
import { buildTrackingRows } from "@/lib/domain/tracking";
import { getRepo } from "@/lib/repo";
import { TrackingView } from "./tracking-view";

const BAND_VALUES = ["green", "orange", "red", "darkred"] as const;

async function TrackingContent({ searchParams }: { searchParams: Promise<{ mine?: string; band?: string; q?: string; bu?: string; newStore?: string }> }) {
  const [user, params] = await Promise.all([getSessionUser(), searchParams]);
  const repo = getRepo();
  const [requisitions, offers, log, branches, positions, users, settingRows, channelRows, assignments] = await Promise.all([
    repo.list("Requisitions"),
    repo.list("Offers"),
    repo.list("StatusLog"),
    repo.list("Branches"),
    repo.list("Positions"),
    repo.list("Users"),
    repo.list("Settings"),
    repo.list("SourcingChannels"),
    repo.list("RecruiterAssignments"),
  ]);

  const settings = parseSettings(settingRows);
  const canFilterMine = user.role === "ta";
  const mineOnly = canFilterMine && (params.mine ?? "1") === "1";
  const today = todayBangkok();
  const rows = buildTrackingRows(
    { requisitions, offers, log, branches, positions, users, settings },
    user,
    today,
    { mineOnly },
  );

  // Branch header: AM / RM, the branch's TA, and what handing it to another TA would move.
  const heads = branchHeads([...new Set(rows.map((r) => r.branchCode))], branches, assignments, requisitions, users);

  const editContext = {
    today,
    minDate: earliestDate(today, settings.backdateDays, user.role),
    backdateDays: settings.backdateDays,
    // A channel typed twice in the Sheet is offered once.
    channels: [...new Set(channelRows.filter((c) => c.active).map((c) => c.channel))],
    isAdmin: user.role === "super_admin",
    canChangeBranchTa: user.role !== "viewer",
    taNames: taNameChoices(branches, requisitions),
    assignable: assignableUsers(users).map((x) => ({ value: normalizeEmail(x.email), label: x.name })),
  };

  // Offer เกิน Quota, offered where a search finds no open seat: the shops the viewer may add for, and the positions.
  const overQuota = canAddExtraOffer(user)
    ? {
        today,
        minDate: editContext.minDate,
        backdateDays: settings.backdateDays,
        channels: editContext.channels,
        branches: extraOfferBranches(branches, user)
          .map((b) => ({ value: b.branch_code, label: branchLabel(b.branch_code, b), hint: [b.branch_code, b.region].filter(Boolean).join(" · ") }))
          .sort((a, b) => a.label.localeCompare(b.label, "th")),
        positions: positions.filter((p) => p.position_code.trim()).map((p) => ({ value: p.position_code, label: p.position_name || p.position_code })),
      }
    : null;

  const initialBand = BAND_VALUES.find((b) => b === params.band) ?? null;

  const initialQ = (params.q ?? "").slice(0, 80);
  const initialBu = (params.bu ?? "").slice(0, 60);
  const initialNewStore = params.newStore === "1";

  // Keyed by the preset so a link from the dashboard replaces the filters instead of keeping the old ones.
  return (
    <TrackingView
      key={`${initialBand ?? ""}|${initialQ}|${initialBu}|${initialNewStore}|${mineOnly}`}
      rows={rows}
      branches={heads}
      today={today}
      mineOnly={mineOnly}
      canFilterMine={canFilterMine}
      editContext={editContext}
      overQuota={overQuota}
      initialBand={initialBand}
      initialQ={initialQ}
      initialBu={initialBu}
      initialNewStore={initialNewStore}
    />
  );
}

function TrackingSkeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="h-16 w-72 animate-pulse rounded-2xl bg-muted" />
      <div className="h-28 animate-pulse rounded-3xl bg-muted" />
      <div className="h-64 animate-pulse rounded-3xl bg-muted/70" />
    </div>
  );
}

export default function TrackingPage({ searchParams }: { searchParams: Promise<{ mine?: string; band?: string; q?: string; bu?: string; newStore?: string }> }) {
  return (
    <Suspense fallback={<TrackingSkeleton />}>
      <TrackingContent searchParams={searchParams} />
    </Suspense>
  );
}
