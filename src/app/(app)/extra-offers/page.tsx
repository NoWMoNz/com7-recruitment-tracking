import { Suspense } from "react";
import { getSessionUser } from "@/lib/auth/session-user";
import { todayBangkok } from "@/lib/domain/dates";
import { branchLabel } from "@/lib/domain/people";
import { buildExtraOfferRows, canAddExtraOffer, extraOfferBranches } from "@/lib/domain/extra-offer";
import { earliestDate } from "@/lib/domain/offer";
import { parseSettings } from "@/lib/domain/settings";
import { getRepo } from "@/lib/repo";
import { ExtraOffersView } from "./extra-offers-view";

async function ExtraOffersContent() {
  const user = await getSessionUser();
  const repo = getRepo();
  const [extraOffers, branches, positions, users, settingRows, channelRows] = await Promise.all([
    // A Sheet set up before this page existed has no ExtraOffers tab yet: say so instead of failing the page.
    repo.list("ExtraOffers").catch((e: unknown) => {
      console.warn("[extra-offers] cannot read the ExtraOffers tab", e);
      return null;
    }),
    repo.list("Branches"),
    repo.list("Positions"),
    repo.list("Users"),
    repo.list("Settings"),
    repo.list("SourcingChannels"),
  ]);
  const settings = parseSettings(settingRows);
  const today = todayBangkok();

  return (
    <ExtraOffersView
      rows={buildExtraOfferRows({ extraOffers: extraOffers ?? [], branches, positions, users }, user)}
      missingTab={extraOffers === null}
      ctx={{
        today,
        minDate: earliestDate(today, settings.backdateDays, user.role),
        backdateDays: settings.backdateDays,
        channels: [...new Set(channelRows.filter((c) => c.active).map((c) => c.channel))],
        canAdd: canAddExtraOffer(user),
        branches: extraOfferBranches(branches, user)
          .map((b) => ({ value: b.branch_code, label: branchLabel(b.branch_code, b), hint: [b.branch_code, b.region].filter(Boolean).join(" · ") }))
          .sort((a, b) => a.label.localeCompare(b.label, "th")),
        positions: positions.filter((p) => p.position_code.trim()).map((p) => ({ value: p.position_code, label: p.position_name || p.position_code })),
      }}
    />
  );
}

export default function ExtraOffersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4" aria-busy>
          <div className="h-16 w-72 animate-pulse rounded-2xl bg-muted" />
          <div className="h-16 animate-pulse rounded-3xl bg-muted" />
          <div className="h-64 animate-pulse rounded-3xl bg-muted/70" />
        </div>
      }
    >
      <ExtraOffersContent />
    </Suspense>
  );
}
