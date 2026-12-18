import type { NextRequest } from "next/server";
import { buildExtraOfferRows, filterExtraOfferRows, type ExtraOfferStatus } from "@/lib/domain/extra-offer";
import { getRepo } from "@/lib/repo";
import { buildExtraOffersWorkbook } from "@/lib/report/excel";
import { exportViewer, param, xlsxResponse } from "@/lib/report/export-response";

const STATUSES: ExtraOfferStatus[] = ["waiting", "offer"];

/** Excel export of the Offer เพิ่ม page with its filters, scoped to the signed-in user. */
export async function GET(request: NextRequest) {
  const v = await exportViewer();
  if ("denied" in v) return v.denied;
  const repo = getRepo();
  const [extraOffers, branches, positions, users] = await Promise.all([
    // A Sheet without the tab yet exports an empty list, as the page shows one.
    repo.list("ExtraOffers").catch(() => []),
    repo.list("Branches"),
    repo.list("Positions"),
    repo.list("Users"),
  ]);
  const get = param(request.nextUrl.searchParams);
  const status = STATUSES.find((s) => s === get("status"));
  const rows = filterExtraOfferRows(buildExtraOfferRows({ extraOffers, branches, positions, users }, v.user), {
    q: get("q"),
    bu: get("bu"),
    region: get("region"),
    status,
  });
  return xlsxResponse(await buildExtraOffersWorkbook(rows));
}
