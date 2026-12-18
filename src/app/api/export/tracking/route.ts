import type { NextRequest } from "next/server";
import { todayBangkok } from "@/lib/domain/dates";
import { extraOfferTrackingRows } from "@/lib/domain/extra-offer";
import { parseSettings } from "@/lib/domain/settings";
import type { AgingBand } from "@/lib/domain/tat";
import { buildTrackingRows, filterTrackingRows, sortTrackingRows, type TrackingStatusFilter } from "@/lib/domain/tracking";
import { getRepo } from "@/lib/repo";
import { buildTrackingWorkbook } from "@/lib/report/excel";
import { exportViewer, param, xlsxResponse } from "@/lib/report/export-response";

const STATUSES: TrackingStatusFilter[] = ["Vacancy", "Offer", "Pending"];
const BANDS: AgingBand[] = ["green", "orange", "red", "darkred"];

/**
 * Excel export of the tracking page with its filters in the query string, scoped to the signed-in user.
 * Unlike the page it also lists the positions already Hired (every one that passes the filters), and the people
 * offered over a shop's quota (Offer เพิ่ม), whose Remark says เกิน Quota.
 */
export async function GET(request: NextRequest) {
  const v = await exportViewer();
  if ("denied" in v) return v.denied;
  const repo = getRepo();
  const [requisitions, offers, newHires, log, branches, positions, users, settingRows, extraOffers] = await Promise.all([
    repo.list("Requisitions"),
    repo.list("Offers"),
    repo.list("NewHires"),
    repo.list("StatusLog"),
    repo.list("Branches"),
    repo.list("Positions"),
    repo.list("Users"),
    repo.list("Settings"),
    // A Sheet set up before Offer เพิ่ม existed has no ExtraOffers tab: export the rest.
    repo.list("ExtraOffers").catch(() => []),
  ]);
  const get = param(request.nextUrl.searchParams);
  // Same default as the page: a TA sees their own positions unless they switched to "ทั้งหมด".
  const mineOnly = v.user.role === "ta" && (get("mine") ?? "1") === "1";
  const rows = [
    ...buildTrackingRows({ requisitions, offers, newHires, log, branches, positions, users, settings: parseSettings(settingRows) }, v.user, todayBangkok(), { mineOnly }),
    ...extraOfferTrackingRows({ extraOffers, branches, positions, users }, v.user, { mineOnly }),
  ];
  const shown = filterTrackingRows(sortTrackingRows(rows), {
    bu: get("bu"),
    region: get("region"),
    status: STATUSES.find((s) => s === get("status")),
    q: get("q"),
    band: BANDS.find((b) => b === get("band")),
    newStore: get("newStore") === "1",
    from: get("from"),
    to: get("to"),
    am: get("am"),
    rm: get("rm"),
    ta: get("ta"),
  });
  return xlsxResponse(await buildTrackingWorkbook(shown));
}
