"use server";

import { getSessionUser } from "@/lib/auth/session-user";
import { todayBangkok } from "@/lib/domain/dates";
import {
  canManageExtraOffer,
  planExtraOffer,
  planExtraPerson,
  planExtraPersonClear,
  planExtraSlots,
  type ExtraOfferInput,
  type ExtraPersonInput,
  type ExtraSlotInput,
} from "@/lib/domain/extra-offer";
import { parseSettings } from "@/lib/domain/settings";
import { TABS } from "@/lib/sheets/schema";
import { getRepo } from "@/lib/repo";
import { fail, GONE, newId, writeError, type ActionResult } from "../action-utils";

const COLUMNS = TABS.ExtraOffers.columns.map((c) => c.key);

/** Step 1: the shop and position, `count` headcounts waiting for an Offer. Touches no requisition, quota or log. */
export async function addExtraSlots(input: ExtraSlotInput): Promise<ActionResult> {
  const viewer = await getSessionUser();
  const repo = getRepo();
  try {
    // A Sheet without the tab (or a column) yet answers with how to add it, before anything is written.
    await repo.requireColumns("ExtraOffers", COLUMNS);
    const [branches, positions] = await Promise.all([repo.list("Branches"), repo.list("Positions")]);
    const plan = planExtraSlots({ input, viewer, today: todayBangkok(), branches, positions, newId: () => newId("XOF"), now: new Date() });
    if (!plan.ok) return plan;
    await repo.append("ExtraOffers", plan.value);
  } catch (e) {
    return writeError(e);
  }
  return { ok: true };
}

/**
 * From the tracking page: an Offer at a shop with no seat open for it (เกิน Quota), the shop, position and person in
 * one go. Touches no requisition, quota or log.
 */
export async function addExtraOffer(input: ExtraOfferInput): Promise<ActionResult> {
  const viewer = await getSessionUser();
  const repo = getRepo();
  try {
    await repo.requireColumns("ExtraOffers", COLUMNS);
    const [branches, positions, requisitions, settingRows, channelRows] = await Promise.all([
      repo.list("Branches"),
      repo.list("Positions"),
      repo.list("Requisitions"),
      repo.list("Settings"),
      repo.list("SourcingChannels"),
    ]);
    const plan = planExtraOffer({
      input,
      viewer,
      today: todayBangkok(),
      settings: parseSettings(settingRows),
      channels: channelRows.filter((c) => c.active).map((c) => c.channel),
      branches,
      positions,
      requisitions,
      newId: () => newId("XOF"),
      now: new Date(),
    });
    if (!plan.ok) return plan;
    await repo.append("ExtraOffers", [plan.value]);
  } catch (e) {
    return writeError(e);
  }
  return { ok: true };
}

/** Step 2: fill in (or correct) the person offered on a headcount. */
export async function saveExtraPerson(id: string, fill: boolean, input: ExtraPersonInput): Promise<ActionResult> {
  const viewer = await getSessionUser();
  const repo = getRepo();
  try {
    const [current, settingRows, channelRows] = await Promise.all([repo.getFresh("ExtraOffers", id), repo.list("Settings"), repo.list("SourcingChannels")]);
    const plan = planExtraPerson({
      current,
      fill: Boolean(fill),
      input,
      viewer,
      today: todayBangkok(),
      settings: parseSettings(settingRows),
      channels: channelRows.filter((c) => c.active).map((c) => c.channel),
      now: new Date(),
    });
    if (!plan.ok) return plan;
    await repo.update("ExtraOffers", id, plan.value);
  } catch (e) {
    return writeError(e);
  }
  return { ok: true };
}

/** The person turned it down: the headcount waits for an Offer again. */
export async function clearExtraPerson(id: string): Promise<ActionResult> {
  const viewer = await getSessionUser();
  const repo = getRepo();
  try {
    const plan = planExtraPersonClear({ current: await repo.getFresh("ExtraOffers", id), viewer, now: new Date() });
    if (!plan.ok) return plan;
    await repo.update("ExtraOffers", id, plan.value);
  } catch (e) {
    return writeError(e);
  }
  return { ok: true };
}

/** Removes a headcount altogether, e.g. the shop no longer takes someone extra. */
export async function removeExtraOffer(id: string): Promise<ActionResult> {
  const viewer = await getSessionUser();
  const repo = getRepo();
  try {
    const current = await repo.getFresh("ExtraOffers", id);
    if (!current) return fail(GONE);
    if (!canManageExtraOffer(viewer, current)) return fail("ลบได้เฉพาะตำแหน่งที่คุณเพิ่ม");
    await repo.remove("ExtraOffers", id);
  } catch (e) {
    return writeError(e);
  }
  return { ok: true };
}
