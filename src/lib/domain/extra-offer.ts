import { formatThaiDate, parseUserDate } from "./dates";
import { backdateError, TITLES, type Plan } from "./offer";
import { branchLabel, peopleOfBranch } from "./people";
import { inScope, normalizeEmail } from "./permissions";
import type { AppSettings } from "./settings";
import { buOf, type Branch, type ExtraOffer, type LocalDate, type Position, type User } from "./types";

/*
 * Offer เพิ่ม: a shop takes someone over its quota. Like the tracking page, the shop and position are added first
 * (waiting for an Offer), and the person is filled in once offered. These rows live in their own tab and are read by
 * their own page only, so they never reach a quota, TAT, report or dashboard figure.
 */

export const MAX_NOTE = 300;
export const MAX_HEADCOUNT = 20;

/** Anyone but a viewer may add a headcount. */
export function canAddExtraOffer(viewer: User): boolean {
  return viewer.role !== "viewer";
}

/** An admin may work on any of them; a TA only on the ones added under them. */
export function canManageExtraOffer(viewer: User, eo: Pick<ExtraOffer, "ta_email">): boolean {
  if (viewer.role === "super_admin" || viewer.role === "admin") return true;
  return viewer.role === "ta" && normalizeEmail(eo.ta_email) === normalizeEmail(viewer.email);
}

/** Shops one may add for: open or being opened, within the viewer's scope. */
export function extraOfferBranches(branches: Branch[], viewer: User): Branch[] {
  return branches.filter((b) => b.branch_code.trim() && b.status !== "Closed" && inScope(viewer, b));
}

/** The headcount has its person (an Offer was made). */
export const isOffered = (eo: Pick<ExtraOffer, "first_name">) => eo.first_name.trim() !== "";

const NO_PERSON = { title: "", first_name: "", last_name: "", phone: "", offer_date: null, sourcing_channel: "", planned_start_date: null } as const;

/* ---------- Step 1: shop + position ---------- */

export interface ExtraSlotInput {
  branchCode: string;
  positionCode: string;
  /** How many people the shop takes over its quota. */
  count: string;
  /** yyyy-mm-dd or dd/mm/yyyy; "" = today. */
  requestDate: string;
  note: string;
}

/** Adds `count` headcounts waiting for an Offer, one row each, like a requisition per position. */
export function planExtraSlots(args: {
  input: ExtraSlotInput;
  viewer: User;
  today: LocalDate;
  branches: Branch[];
  positions: Position[];
  newId: () => string;
  now: Date;
}): Plan<ExtraOffer[]> {
  const { input, viewer } = args;
  if (!canAddExtraOffer(viewer)) return { ok: false, errors: { form: "คุณไม่มีสิทธิ์เพิ่มตำแหน่ง" } };
  const errors: Record<string, string> = {};
  const branchCode = input.branchCode.trim();
  const positionCode = input.positionCode.trim();
  const note = input.note.trim();
  const branch = args.branches.find((b) => b.branch_code === branchCode);
  if (!branch) errors.branchCode = "เลือกสาขา";
  else if (!extraOfferBranches([branch], viewer).length) errors.branchCode = "สาขานี้ปิดแล้ว หรืออยู่นอกพื้นที่ที่คุณดูแล";
  if (!args.positions.some((p) => p.position_code === positionCode)) errors.positionCode = "เลือกตำแหน่ง";
  const count = Number(input.count.trim() || "1");
  if (!Number.isInteger(count) || count < 1 || count > MAX_HEADCOUNT) errors.count = `จำนวน 1–${MAX_HEADCOUNT} คน`;
  const requestDate = input.requestDate.trim() ? parseUserDate(input.requestDate.trim()) : args.today;
  if (!requestDate) errors.requestDate = "วันที่ไม่ถูกต้อง";
  if (note.length > MAX_NOTE) errors.note = `ไม่เกิน ${MAX_NOTE} ตัวอักษร`;
  if (Object.keys(errors).length || !requestDate) return { ok: false, errors };

  const at = args.now.toISOString();
  return {
    ok: true,
    value: Array.from({ length: count }, () => ({
      id: args.newId(),
      branch_code: branchCode,
      position_code: positionCode,
      ...NO_PERSON,
      note,
      ta_email: normalizeEmail(viewer.email),
      created_by: viewer.email,
      created_at: at,
      updated_at: at,
      request_date: requestDate,
    })),
  };
}

/* ---------- Step 2: the person ---------- */

export interface ExtraPersonInput {
  title: string;
  firstName: string;
  lastName: string;
  phone: string;
  /** yyyy-mm-dd or dd/mm/yyyy */
  offerDate: string;
  channel: string;
  /** Planned start date; "" = not set. */
  startDate: string;
}

/**
 * Fills in the person on a waiting headcount, or corrects the person on an offered one. On a correction an unchanged
 * offer date and channel go through as saved (they may be past the backdate window, or no longer active).
 */
export function planExtraPerson(args: {
  current: ExtraOffer | null;
  /** The form was opened on a waiting headcount: refused if someone filled it in meanwhile. */
  fill: boolean;
  input: ExtraPersonInput;
  viewer: User;
  today: LocalDate;
  settings: AppSettings;
  /** Active sourcing channels. */
  channels: string[];
  now: Date;
}): Plan<Partial<ExtraOffer>> {
  const { current, input, viewer } = args;
  if (!current) return { ok: false, errors: { form: "ไม่พบรายการนี้แล้ว กรุณาโหลดใหม่" } };
  if (!canManageExtraOffer(viewer, current)) return { ok: false, errors: { form: "คุณไม่ได้เป็นผู้รับผิดชอบตำแหน่งนี้" } };
  const saved = isOffered(current) ? current : null;
  if (args.fill && saved) return { ok: false, errors: { form: "มีคนกรอก Offer ตำแหน่งนี้ไปแล้ว กรุณาปิดหน้าต่างแล้วโหลดใหม่" } };

  const errors: Record<string, string> = {};
  const next = {
    title: input.title.trim(),
    first_name: input.firstName.trim(),
    last_name: input.lastName.trim(),
    phone: input.phone.trim(),
    sourcing_channel: input.channel.trim(),
  };
  if (!(TITLES as readonly string[]).includes(next.title)) errors.title = "เลือกคำนำหน้า";
  if (!next.first_name) errors.firstName = "กรอกชื่อ";
  if (!next.last_name) errors.lastName = "กรอกนามสกุล";
  if (next.phone && !/^[0-9+\-\s]{9,15}$/.test(next.phone)) errors.phone = "เบอร์โทรไม่ถูกต้อง";
  if (next.sourcing_channel !== saved?.sourcing_channel && !args.channels.includes(next.sourcing_channel)) errors.channel = "เลือก Sourcing Channel จากรายการ";

  const offerDate = parseUserDate(input.offerDate.trim());
  if (!offerDate) errors.offerDate = "กรุณาเลือกวันที่";
  else if (offerDate !== saved?.offer_date) {
    const err = backdateError(offerDate, args.today, args.settings.backdateDays, viewer.role);
    if (err) errors.offerDate = err;
  }
  let start: LocalDate | null = null;
  if (input.startDate.trim()) {
    start = parseUserDate(input.startDate.trim());
    if (!start) errors.startDate = "วันที่ไม่ถูกต้อง";
    else if (offerDate && start < offerDate) errors.startDate = `ต้องไม่ก่อนวันที่ Offer (${formatThaiDate(offerDate)})`;
  }
  if (Object.keys(errors).length || !offerDate) return { ok: false, errors };

  const full: Partial<ExtraOffer> = { ...next, offer_date: offerDate, planned_start_date: start };
  const patch: Partial<ExtraOffer> = {};
  for (const k of Object.keys(full) as (keyof ExtraOffer)[]) {
    if (full[k] !== current[k]) (patch as Record<string, unknown>)[k] = full[k];
  }
  if (Object.keys(patch).length === 0) return { ok: false, errors: { form: "ไม่มีอะไรเปลี่ยน" } };
  return { ok: true, value: { ...patch, updated_at: args.now.toISOString() } };
}

/** The person turned it down (or was entered by mistake): the headcount goes back to waiting for an Offer. */
export function planExtraPersonClear(args: { current: ExtraOffer | null; viewer: User; now: Date }): Plan<Partial<ExtraOffer>> {
  const { current, viewer } = args;
  if (!current) return { ok: false, errors: { form: "ไม่พบรายการนี้แล้ว กรุณาโหลดใหม่" } };
  if (!canManageExtraOffer(viewer, current)) return { ok: false, errors: { form: "คุณไม่ได้เป็นผู้รับผิดชอบตำแหน่งนี้" } };
  if (!isOffered(current)) return { ok: false, errors: { form: "ตำแหน่งนี้ยังไม่มีคน Offer" } };
  return { ok: true, value: { ...NO_PERSON, updated_at: args.now.toISOString() } };
}

/* ---------- Rows ---------- */

export type ExtraOfferStatus = "waiting" | "offer";

export interface ExtraOfferRow {
  id: string;
  branchCode: string;
  branchName: string;
  region: string;
  province: string;
  bu: string;
  am: string;
  rm: string;
  newStore: boolean;
  positionCode: string;
  positionName: string;
  requestDate: LocalDate;
  status: ExtraOfferStatus;
  /** The person, all "" while waiting. */
  title: string;
  firstName: string;
  lastName: string;
  /** Title and full name as shown; "" while waiting. */
  name: string;
  phone: string;
  offerDate: LocalDate | null;
  channel: string;
  startDate: LocalDate | null;
  note: string;
  /** Who added the headcount, by name (the email when not on Users). */
  taName: string;
  canEdit: boolean;
}

/** The rows the viewer may see (their scope), by shop, then waiting ones first, then the oldest request. */
export function buildExtraOfferRows(
  data: { extraOffers: ExtraOffer[]; branches: Branch[]; positions: Position[]; users: User[] },
  viewer: User,
): ExtraOfferRow[] {
  const branchBy = new Map(data.branches.map((b) => [b.branch_code, b]));
  const positionBy = new Map(data.positions.map((p) => [p.position_code, p]));
  const nameBy = new Map(data.users.map((u) => [normalizeEmail(u.email), u.name]));
  return data.extraOffers
    .filter((eo) => eo.id && eo.branch_code)
    .filter((eo) => {
      const b = branchBy.get(eo.branch_code);
      return b ? inScope(viewer, b) : viewer.scope.trim() === "";
    })
    .map((eo): ExtraOfferRow => {
      const b = branchBy.get(eo.branch_code);
      const offered = isOffered(eo);
      return {
        id: eo.id,
        branchCode: eo.branch_code,
        branchName: branchLabel(eo.branch_code, b),
        region: b?.region || "-",
        province: b?.province ?? "",
        bu: buOf(b),
        ...peopleOfBranch(b),
        newStore: b?.new_store ?? false,
        positionCode: eo.position_code,
        positionName: positionBy.get(eo.position_code)?.position_name || eo.position_code,
        requestDate: eo.request_date ?? eo.created_at.slice(0, 10),
        status: offered ? "offer" : "waiting",
        title: offered ? eo.title : "",
        firstName: offered ? eo.first_name : "",
        lastName: offered ? eo.last_name : "",
        name: offered ? `${eo.title}${eo.first_name} ${eo.last_name}`.trim() : "",
        phone: offered ? eo.phone : "",
        offerDate: offered ? eo.offer_date : null,
        channel: offered ? eo.sourcing_channel : "",
        startDate: offered ? eo.planned_start_date : null,
        note: eo.note,
        taName: nameBy.get(normalizeEmail(eo.ta_email)) ?? eo.ta_email,
        canEdit: canManageExtraOffer(viewer, eo),
      };
    })
    .sort(
      (a, b) =>
        a.region.localeCompare(b.region, "th") ||
        a.branchName.localeCompare(b.branchName, "th") ||
        (a.status === b.status ? 0 : a.status === "waiting" ? -1 : 1) ||
        a.requestDate.localeCompare(b.requestDate),
    );
}

/** Search across shop, position, person, TA and note; plus region, BU and status. */
export function filterExtraOfferRows(rows: ExtraOfferRow[], f: { q?: string; region?: string; bu?: string; status?: ExtraOfferStatus }): ExtraOfferRow[] {
  const q = f.q?.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!f.region || r.region === f.region) &&
      (!f.bu || r.bu === f.bu) &&
      (!f.status || r.status === f.status) &&
      (!q || [r.branchCode, r.branchName, r.positionName, r.name, r.phone, r.taName, r.note].some((s) => s.toLowerCase().includes(q))),
  );
}
