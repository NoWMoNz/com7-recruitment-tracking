import { describe, expect, test } from "vitest";
import {
  buildExtraOfferRows,
  canManageExtraOffer,
  extraOfferTrackingRows,
  extraOfferBranches,
  filterExtraOfferRows,
  planExtraOffer,
  planExtraPerson,
  planExtraPersonClear,
  planExtraSlots,
  type ExtraPersonInput,
  type ExtraSlotInput,
} from "@/lib/domain/extra-offer";
import { parseSettings } from "@/lib/domain/settings";
import type { ExtraOffer, Position } from "@/lib/domain/types";
import { branch, user } from "./helpers";

const today = "2026-11-17";
const now = new Date("2026-11-17T05:00:00.000Z");
const settings = parseSettings([]);
const mind = user({ email: "Mind@example.com", name: "มายด์" });
const ploy = user({ email: "ploy@example.com", name: "พลอย" });
const admin = user({ email: "admin@example.com", role: "admin" });
const viewer = user({ email: "boss@example.com", role: "viewer" });
const branches = [
  branch({ branch_code: "BKK-012", branch_name: "ลาดพร้าว" }),
  branch({ branch_code: "CNX-001", region: "ภาคเหนือ" }),
  branch({ branch_code: "KKN-007", status: "Closed" }),
];
const positions: Position[] = [{ position_code: "SALES", position_name: "Sales", position_group: "Store", sla_days: null }];
const channels = ["JobThai", "Referral"];

const slot = (p: Partial<ExtraSlotInput> = {}): ExtraSlotInput => ({ branchCode: "BKK-012", positionCode: "SALES", count: "2", requestDate: "", note: " ปีใหม่ ", ...p });
const person = (p: Partial<ExtraPersonInput> = {}): ExtraPersonInput => ({
  title: "นาย",
  firstName: " สมชาย ",
  lastName: "ใจดี",
  phone: "",
  offerDate: "2026-11-16",
  channel: "JobThai",
  startDate: "",
  ...p,
});

const waiting: ExtraOffer = {
  id: "XO-1", branch_code: "BKK-012", position_code: "SALES", title: "", first_name: "", last_name: "", phone: "",
  offer_date: null, sourcing_channel: "", planned_start_date: null, note: "", ta_email: "mind@example.com",
  created_by: "mind@example.com", created_at: "2026-10-01T03:00:00.000Z", updated_at: "2026-10-01T03:00:00.000Z", request_date: "2026-10-01",
};
const offered: ExtraOffer = { ...waiting, id: "XO-2", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", offer_date: "2026-10-05", sourcing_channel: "Facebook" };

describe("planExtraSlots", () => {
  test("one waiting row per headcount, under the TA who added it, requested today by default", () => {
    let n = 0;
    const plan = planExtraSlots({ input: slot(), viewer: mind, today, branches, positions, newId: () => `XO-${++n}`, now });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.map((r) => r.id)).toEqual(["XO-1", "XO-2"]);
    expect(plan.value[0]).toMatchObject({ branch_code: "BKK-012", first_name: "", offer_date: null, note: "ปีใหม่", request_date: today, ta_email: "mind@example.com" });
  });

  test("checks shop, position and count; a viewer cannot add", () => {
    const plan = planExtraSlots({ input: slot({ branchCode: "KKN-007", positionCode: "X", count: "0" }), viewer: mind, today, branches, positions, newId: () => "X", now });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(Object.keys(plan.errors).sort()).toEqual(["branchCode", "count", "positionCode"]);
    expect(planExtraSlots({ input: slot(), viewer, today, branches, positions, newId: () => "X", now }).ok).toBe(false);
  });
});

describe("planExtraPerson", () => {
  const base = { viewer: mind, today, settings, channels, now };

  test("fills in the person on a waiting headcount", () => {
    const plan = planExtraPerson({ ...base, current: waiting, fill: true, input: person({ startDate: "2026-12-01" }) });
    expect(plan).toEqual({
      ok: true,
      value: { title: "นาย", first_name: "สมชาย", last_name: "ใจดี", sourcing_channel: "JobThai", offer_date: "2026-11-16", planned_start_date: "2026-12-01", updated_at: now.toISOString() },
    });
  });

  test("checks every field", () => {
    const plan = planExtraPerson({ ...base, current: waiting, fill: true, input: person({ title: "", firstName: "", lastName: "", phone: "12", channel: "Other", offerDate: "2026-11-18", startDate: "" }) });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(Object.keys(plan.errors).sort()).toEqual(["channel", "firstName", "lastName", "offerDate", "phone", "title"]);
  });

  test("a correction keeps an old offer date and an inactive channel as saved", () => {
    const plan = planExtraPerson({ ...base, current: offered, fill: false, input: person({ offerDate: "2026-10-05", channel: "Facebook", phone: "0812345678" }) });
    expect(plan).toEqual({ ok: true, value: { phone: "0812345678", updated_at: now.toISOString() } });
  });

  test("refuses to fill a headcount someone filled meanwhile", () => {
    expect(planExtraPerson({ ...base, current: offered, fill: true, input: person() }).ok).toBe(false);
  });

  test("another TA cannot; an admin can", () => {
    expect(planExtraPerson({ ...base, viewer: ploy, current: waiting, fill: true, input: person() }).ok).toBe(false);
    expect(planExtraPerson({ ...base, viewer: admin, current: waiting, fill: true, input: person() }).ok).toBe(true);
  });
});

describe("planExtraOffer (เกิน Quota, from the tracking page)", () => {
  const args = (p: Partial<Parameters<typeof planExtraOffer>[0]> = {}) => ({
    input: { branchCode: "BKK-012", positionCode: "SALES", note: "", ...person() },
    viewer: mind,
    today,
    settings,
    channels,
    branches,
    positions,
    requisitions: [] as { branch_code: string; position_code: string; status: "Vacancy" | "Offer" | "Hold" }[],
    newId: () => "XOF-9",
    now,
    ...p,
  });

  test("one headcount with its person, asked for on the offer date, under the TA who added it", () => {
    const plan = planExtraOffer(args());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value).toMatchObject({
      id: "XOF-9", branch_code: "BKK-012", position_code: "SALES", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", offer_date: "2026-11-16",
      sourcing_channel: "JobThai", request_date: "2026-11-16", ta_email: "mind@example.com",
    });
  });

  test("refused while the shop still has that position open as a Vacancy; a seat on Offer or Hold, or another position, is fine", () => {
    const open = planExtraOffer(args({ requisitions: [{ branch_code: "BKK-012", position_code: "SALES", status: "Vacancy" }] }));
    expect(open.ok).toBe(false);
    if (!open.ok) expect(open.errors.positionCode).toMatch(/ยังมีตำแหน่งนี้ว่าง/);
    const fine = planExtraOffer(
      args({ requisitions: [{ branch_code: "BKK-012", position_code: "SALES", status: "Offer" }, { branch_code: "BKK-012", position_code: "SALES", status: "Hold" }, { branch_code: "CNX-001", position_code: "SALES", status: "Vacancy" }] }),
    );
    expect(fine.ok).toBe(true);
  });

  test("shop, position and person are checked together; a viewer cannot", () => {
    const plan = planExtraOffer(args({ input: { branchCode: "KKN-007", positionCode: "", note: "", ...person({ firstName: "", channel: "Nope" }) } }));
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(Object.keys(plan.errors).sort()).toEqual(["branchCode", "channel", "firstName", "positionCode"]);
    expect(planExtraOffer(args({ viewer })).ok).toBe(false);
  });
});

describe("extraOfferTrackingRows (tracking export)", () => {
  test("only the people offered, as Offer flagged over the quota; scope and mine as on the page", () => {
    const north = user({ email: "n@example.com", scope: "ภาคเหนือ" });
    const data = { extraOffers: [waiting, offered, { ...offered, id: "XO-3", branch_code: "CNX-001", ta_email: "ploy@example.com" }], branches, positions, users: [mind, ploy] };
    const rows = extraOfferTrackingRows(data, admin, { mineOnly: false });
    expect(rows.map((r) => r.id)).toEqual(["XO-2", "XO-3"]);
    expect(rows[0]).toMatchObject({ status: "Offer", overQuota: true, offerName: "นายสมชาย ใจดี", offerDate: "2026-10-05", offerChannel: "Facebook", requestDate: "2026-10-01", agingBand: null, canEdit: false });
    expect(extraOfferTrackingRows(data, north, { mineOnly: false }).map((r) => r.id)).toEqual(["XO-3"]);
    expect(extraOfferTrackingRows(data, mind, { mineOnly: true }).map((r) => r.id)).toEqual(["XO-2"]);
  });
});

describe("planExtraPersonClear", () => {
  test("puts the headcount back to waiting", () => {
    const plan = planExtraPersonClear({ current: offered, viewer: mind, now });
    expect(plan).toMatchObject({ ok: true, value: { first_name: "", offer_date: null, sourcing_channel: "" } });
    expect(planExtraPersonClear({ current: waiting, viewer: mind, now }).ok).toBe(false);
  });
});

describe("rows", () => {
  test("scope, status, who may edit; waiting first within a shop", () => {
    const north = user({ email: "n@example.com", role: "viewer", scope: "ภาคเหนือ" });
    const rows = buildExtraOfferRows({ extraOffers: [offered, waiting, { ...waiting, id: "XO-3", branch_code: "CNX-001", ta_email: "ploy@example.com" }], branches, positions, users: [mind, ploy] }, mind);
    expect(rows.map((r) => [r.id, r.status, r.name, r.taName, r.canEdit])).toEqual([
      ["XO-1", "waiting", "", "มายด์", true],
      ["XO-2", "offer", "นายสมชาย ใจดี", "มายด์", true],
      ["XO-3", "waiting", "", "พลอย", false],
    ]);
    expect(buildExtraOfferRows({ extraOffers: [waiting], branches, positions, users: [] }, north)).toEqual([]);
    expect(filterExtraOfferRows(rows, { status: "offer" }).map((r) => r.id)).toEqual(["XO-2"]);
    expect(filterExtraOfferRows(rows, { q: "ลาดพร้าว" }).map((r) => r.id)).toEqual(["XO-1", "XO-2"]);
    expect(extraOfferBranches(branches, mind).map((b) => b.branch_code)).toEqual(["BKK-012", "CNX-001"]);
    expect(canManageExtraOffer(viewer, waiting)).toBe(false);
  });
});
