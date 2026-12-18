"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ExportLink } from "@/components/export-link";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Dropdown, type DropdownOption } from "@/components/ui/dropdown";
import { formatThaiDate } from "@/lib/domain/dates";
import { filterExtraOfferRows, MAX_HEADCOUNT, MAX_NOTE, type ExtraOfferRow, type ExtraOfferStatus } from "@/lib/domain/extra-offer";
import { TITLES } from "@/lib/domain/offer";
import type { LocalDate } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { Field, FIELD, FormError, useSubmit } from "../form-bits";
import { NewStoreMark } from "../tracking/tracking-view";
import { addExtraSlots, clearExtraPerson, removeExtraOffer, saveExtraPerson } from "./actions";

export interface ExtraOfferContext {
  today: LocalDate;
  /** Earliest pickable offer date; undefined for super_admin. */
  minDate?: LocalDate;
  backdateDays: number;
  channels: string[];
  canAdd: boolean;
  branches: DropdownOption[];
  positions: DropdownOption[];
}

const STATUS_LABEL: Record<ExtraOfferStatus, string> = { waiting: "รอ Offer", offer: "Offer แล้ว" };
const SELECT = "h-10 min-w-0 rounded-full border border-input bg-white px-3.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const SUBMIT = "h-10 rounded-full bg-ink-chip px-6 text-sm font-medium text-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60";
const uniq = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, "th"));

type Target = { mode: "slots" } | { mode: "person"; row: ExtraOfferRow } | null;

interface BranchGroup {
  key: string;
  branchCode: string;
  branchName: string;
  region: string;
  province: string;
  newStore: boolean;
  am: string;
  rm: string;
  rows: ExtraOfferRow[];
}

function groupByBranch(rows: ExtraOfferRow[]): BranchGroup[] {
  const groups = new Map<string, BranchGroup>();
  for (const r of rows) {
    if (!groups.has(r.branchCode)) {
      groups.set(r.branchCode, { key: r.branchCode, branchCode: r.branchCode, branchName: r.branchName, region: r.region, province: r.province, newStore: r.newStore, am: r.am, rm: r.rm, rows: [] });
    }
    groups.get(r.branchCode)!.rows.push(r);
  }
  return [...groups.values()];
}

/* ---------- Step 1: shop + position ---------- */

function SlotForm({ ctx, onDone }: { ctx: ExtraOfferContext; onDone: () => void }) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const [branchCode, setBranchCode] = useState("");
  const [positionCode, setPositionCode] = useState("");
  const [count, setCount] = useState("1");
  const [requestDate, setRequestDate] = useState(ctx.today);
  const [note, setNote] = useState("");
  const { pending, errors, run, clear } = useSubmit(onDone);

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addExtraSlots({ branchCode, positionCode, count, requestDate, note }), `เพิ่มตำแหน่ง ${count} อัตราแล้ว รอกรอก Offer`);
      }}
    >
      <FormError message={errors.form} />
      <Field id={id("branch")} label="สาขา" error={errors.branchCode}>
        <Dropdown id={id("branch")} value={branchCode} onChange={(v) => (setBranchCode(v), clear("branchCode"))} options={ctx.branches} placeholder="เลือกสาขา" searchable searchPlaceholder="พิมพ์ชื่อหรือรหัสสาขา…" invalid={Boolean(errors.branchCode)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <Field id={id("position")} label="ตำแหน่ง" error={errors.positionCode}>
          <Dropdown id={id("position")} value={positionCode} onChange={(v) => (setPositionCode(v), clear("positionCode"))} options={ctx.positions} placeholder="เลือกตำแหน่ง" invalid={Boolean(errors.positionCode)} />
        </Field>
        <Field id={id("count")} label="จำนวน (คน)" error={errors.count}>
          <input id={id("count")} type="number" inputMode="numeric" min={1} max={MAX_HEADCOUNT} value={count} onChange={(e) => (setCount(e.target.value), clear("count"))} className={FIELD} aria-invalid={Boolean(errors.count) || undefined} />
        </Field>
      </div>
      <Field id={id("date")} label="วันที่ร้านขอรับเพิ่ม" error={errors.requestDate}>
        <DatePicker id={id("date")} value={requestDate} onChange={(v) => (setRequestDate(v), clear("requestDate"))} invalid={Boolean(errors.requestDate)} />
      </Field>
      <Field id={id("note")} label="หมายเหตุ (ไม่บังคับ)" error={errors.note} hint="เช่น เหตุผลที่ร้านขอรับเพิ่ม หรือผู้อนุมัติ">
        <textarea id={id("note")} value={note} maxLength={MAX_NOTE} rows={2} onChange={(e) => (setNote(e.target.value), clear("note"))} className={cn(FIELD, "h-auto min-h-16 py-2")} aria-invalid={Boolean(errors.note) || undefined} />
      </Field>
      <DialogFooter>
        <button type="submit" disabled={pending} className={SUBMIT}>
          {pending ? "กำลังบันทึก…" : "เพิ่มตำแหน่ง"}
        </button>
      </DialogFooter>
    </form>
  );
}

/* ---------- Step 2: the person ---------- */

function RowSummary({ row }: { row: ExtraOfferRow }) {
  const items: [string, string][] = [
    ["สาขา", row.branchName],
    ["ตำแหน่ง", row.positionName],
    ["วันที่ร้านขอ", formatThaiDate(row.requestDate)],
    ["ภาค", row.region],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl bg-muted px-4 py-3 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="truncate font-medium" title={v}>
            {v}
          </dd>
        </div>
      ))}
      {row.note && (
        <div className="col-span-2 min-w-0">
          <dt className="text-xs text-muted-foreground">หมายเหตุ</dt>
          <dd className="break-words whitespace-pre-line">{row.note}</dd>
        </div>
      )}
    </dl>
  );
}

function PersonForm({ row, ctx, onDone, onTurndown }: { row: ExtraOfferRow; ctx: ExtraOfferContext; onDone: () => void; onTurndown: () => void }) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const fill = row.status === "waiting";
  const [title, setTitle] = useState(row.title);
  const [firstName, setFirstName] = useState(row.firstName);
  const [lastName, setLastName] = useState(row.lastName);
  const [phone, setPhone] = useState(row.phone);
  const [offerDate, setOfferDate] = useState(row.offerDate ?? ctx.today);
  const [channel, setChannel] = useState(row.channel);
  const [startDate, setStartDate] = useState(row.startDate ?? "");
  const { pending, errors, run, clear } = useSubmit(onDone);
  // A saved channel stays pickable even if no longer active; so does a saved offer date older than the backdate window.
  const channels = !row.channel || ctx.channels.includes(row.channel) ? ctx.channels : [row.channel, ...ctx.channels];
  const minDate = row.offerDate && ctx.minDate && row.offerDate < ctx.minDate ? row.offerDate : ctx.minDate;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveExtraPerson(row.id, fill, { title, firstName, lastName, phone, offerDate, channel, startDate }), fill ? `บันทึก Offer ${row.positionName} แล้ว` : "บันทึกการแก้ไขแล้ว");
      }}
    >
      <RowSummary row={row} />
      <FormError message={errors.form} />

      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Field id={id("title")} label="คำนำหน้า" error={errors.title}>
          <Dropdown id={id("title")} value={title} onChange={(v) => (setTitle(v), clear("title"))} options={TITLES.map((t) => ({ value: t, label: t }))} placeholder="เลือก" invalid={Boolean(errors.title)} />
        </Field>
        <Field id={id("first")} label="ชื่อ" error={errors.firstName}>
          <input id={id("first")} value={firstName} onChange={(e) => (setFirstName(e.target.value), clear("firstName"))} className={FIELD} required autoComplete="off" aria-invalid={Boolean(errors.firstName) || undefined} />
        </Field>
      </div>
      <Field id={id("last")} label="นามสกุล" error={errors.lastName}>
        <input id={id("last")} value={lastName} onChange={(e) => (setLastName(e.target.value), clear("lastName"))} className={FIELD} required autoComplete="off" aria-invalid={Boolean(errors.lastName) || undefined} />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={id("date")} label="วันที่ Offer" error={errors.offerDate} hint={ctx.minDate ? `ย้อนหลังได้ไม่เกิน ${ctx.backdateDays} วัน` : "ผู้ดูแลระบบย้อนหลังได้ไม่จำกัด"}>
          <DatePicker id={id("date")} value={offerDate} min={minDate} max={ctx.today} onChange={(v) => (setOfferDate(v), clear("offerDate"))} invalid={Boolean(errors.offerDate)} />
        </Field>
        <Field id={id("channel")} label="Sourcing Channel" error={errors.channel}>
          <Dropdown id={id("channel")} value={channel} onChange={(v) => (setChannel(v), clear("channel"))} options={channels.map((c) => ({ value: c, label: c }))} placeholder="เลือก Sourcing Channel" searchable searchPlaceholder="พิมพ์เพื่อค้นหา…" invalid={Boolean(errors.channel)} />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={id("start")} label="วันเริ่มงาน (ไม่บังคับ)" error={errors.startDate}>
          <DatePicker id={id("start")} value={startDate} min={offerDate || undefined} clearable onChange={(v) => (setStartDate(v), clear("startDate"))} invalid={Boolean(errors.startDate)} />
        </Field>
        <Field id={id("phone")} label="เบอร์โทร (ไม่บังคับ)" error={errors.phone}>
          <input id={id("phone")} type="tel" inputMode="tel" value={phone} onChange={(e) => (setPhone(e.target.value), clear("phone"))} className={FIELD} autoComplete="off" aria-invalid={Boolean(errors.phone) || undefined} />
        </Field>
      </div>

      <DialogFooter className="gap-2">
        {!fill && (
          <button
            type="button"
            onClick={onTurndown}
            disabled={pending}
            className="h-10 rounded-full bg-white px-5 text-sm ring-1 ring-border outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
          >
            Turndown (กลับเป็นรอ Offer)
          </button>
        )}
        <button type="submit" disabled={pending} className={SUBMIT}>
          {pending ? "กำลังบันทึก…" : fill ? "บันทึก Offer" : "บันทึกการแก้ไข"}
        </button>
      </DialogFooter>
    </form>
  );
}

/* ---------- The page ---------- */

function StatusCell({ row, onOpen }: { row: ExtraOfferRow; onOpen: () => void }) {
  const label = row.status === "waiting" ? "กรอก Offer" : "ดู / แก้ไข";
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge variant={row.status === "offer" ? "default" : "outline"}>{STATUS_LABEL[row.status]}</Badge>
      {row.canEdit && (
        <button
          type="button"
          onClick={onOpen}
          aria-label={`${label} ${row.positionName} ${row.branchName}`}
          className={cn(
            "inline-flex h-7 items-center gap-0.5 rounded-full px-3 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            row.status === "waiting" ? "bg-ink-chip text-white hover:bg-ink-chip/85" : "bg-white text-foreground ring-1 ring-border hover:bg-muted",
          )}
        >
          {label}
          <ChevronRight className="size-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

function PersonLine({ row }: { row: ExtraOfferRow }) {
  if (row.status !== "offer") return null;
  return (
    <div className="text-xs text-muted-foreground">
      <span className="text-foreground/80">{row.name}</span>
      {row.phone && <> · {row.phone}</>}
      <span className="block">
        Offer {formatThaiDate(row.offerDate)}
        {row.startDate && <> · เริ่มงาน {formatThaiDate(row.startDate)}</>}
        {row.channel && <> · {row.channel}</>}
      </span>
    </div>
  );
}

function RemoveButton({ row, onRemove }: { row: ExtraOfferRow; onRemove: () => void }) {
  if (!row.canEdit) return null;
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`ลบตำแหน่ง ${row.positionName} ${row.branchName}`}
      title="ลบตำแหน่งนี้"
      className="grid size-8 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Trash2 className="size-4" aria-hidden />
    </button>
  );
}

/** Headcount a shop takes over its quota (Offer เพิ่ม): listed here only, counted toward nothing else. */
export function ExtraOffersView({ rows, ctx, missingTab }: { rows: ExtraOfferRow[]; ctx: ExtraOfferContext; missingTab: boolean }) {
  const router = useRouter();
  const [target, setTarget] = useState<Target>(null);
  const [confirm, setConfirm] = useState<{ kind: "remove" | "turndown"; row: ExtraOfferRow } | null>(null);
  const [confirmPending, startConfirm] = useTransition();
  const [q, setQ] = useState("");
  const [bu, setBu] = useState("");
  const [region, setRegion] = useState("");
  const [status, setStatus] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const bus = useMemo(() => uniq(rows.map((r) => r.bu)), [rows]);
  const regions = useMemo(() => uniq(rows.map((r) => r.region)), [rows]);
  const shown = useMemo(
    () => filterExtraOfferRows(rows, { q, bu: bu || undefined, region: region || undefined, status: (status || undefined) as ExtraOfferStatus | undefined }),
    [rows, q, bu, region, status],
  );
  const groups = useMemo(() => groupByBranch(shown), [shown]);
  const offered = shown.filter((r) => r.status === "offer").length;
  const hasFilter = q !== "" || bu !== "" || region !== "" || status !== "";
  const exportHref = `/api/export/extra-offers?${new URLSearchParams(Object.entries({ q: q.trim(), bu, region, status }).filter(([, v]) => v))}`;
  const toggle = (key: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });

  const runConfirm = () => {
    if (!confirm) return;
    const { kind, row } = confirm;
    startConfirm(async () => {
      const res = kind === "remove" ? await removeExtraOffer(row.id) : await clearExtraPerson(row.id);
      if (!res.ok) {
        toast.error(res.errors.form ?? "ทำรายการไม่สำเร็จ");
        return;
      }
      toast.success(kind === "remove" ? `ลบตำแหน่ง ${row.positionName} แล้ว` : `บันทึก Turndown แล้ว ${row.positionName} กลับเป็นรอ Offer`);
      setConfirm(null);
      setTarget(null);
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="font-heading text-3xl font-light">Offer เพิ่ม (นอกโควต้า)</h1>
          <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
            <b className="font-medium text-foreground">{shown.length}</b> ตำแหน่ง
            {groups.length > 0 && <> ใน {groups.length} สาขา</>}
            <span aria-hidden> · </span>Offer แล้ว <b className="font-medium text-foreground">{offered}</b>
            <span aria-hidden> · </span>รอ Offer <b className="font-medium text-foreground">{shown.length - offered}</b>
          </p>
          <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
            ร้านที่ต้องการรับคนเพิ่มเกินโควต้า เพิ่มร้านและตำแหน่งก่อน แล้วค่อยกรอก Offer · ไม่นับรวมในโควต้า กำลังพล TAT Report หรือ Dashboard
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rows.length > 0 && <ExportLink href={exportHref} />}
          {ctx.canAdd && !missingTab && (
            <button
              type="button"
              onClick={() => setTarget({ mode: "slots" })}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink-chip px-5 text-sm font-medium text-white outline-none hover:bg-ink-chip/85 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Plus className="size-4" aria-hidden />
              เพิ่มตำแหน่ง
            </button>
          )}
        </div>
      </header>

      {missingTab && (
        <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Google Sheet ยังไม่มีแท็บ ExtraOffers ผู้ดูแลระบบรัน <code className="rounded bg-amber-100 px-1">pnpm sheet:setup</code> หนึ่งครั้งเพื่อสร้างแท็บ แล้วจึงเพิ่มตำแหน่งได้
        </p>
      )}

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-3xl bg-white/90 p-3 shadow-[0_1px_2px_rgba(0,0,0,0.05),0_8px_30px_rgba(0,0,0,0.08)] ring-1 ring-black/5">
          <div className="relative min-w-0 flex-1 basis-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาสาขา ตำแหน่ง ชื่อ หรือ TA" aria-label="ค้นหา" className={cn(SELECT, "w-full pl-10 placeholder:text-muted-foreground")} />
          </div>
          <label className="sr-only" htmlFor="xo-bu">
            BU
          </label>
          <Dropdown id="xo-bu" variant="pill" value={bu} onChange={setBu} emptyLabel="ทุก BU" options={bus.map((b) => ({ value: b, label: b }))} className="w-36" />
          <label className="sr-only" htmlFor="xo-region">
            ภาค
          </label>
          <Dropdown id="xo-region" variant="pill" value={region} onChange={setRegion} emptyLabel="ทุกภาค" options={regions.map((r) => ({ value: r, label: r }))} className="w-36" />
          <label className="sr-only" htmlFor="xo-status">
            สถานะ
          </label>
          <Dropdown
            id="xo-status"
            variant="pill"
            value={status}
            onChange={setStatus}
            emptyLabel="ทุกสถานะ"
            options={(Object.keys(STATUS_LABEL) as ExtraOfferStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
            className="w-36"
          />
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setBu("");
                setRegion("");
                setStatus("");
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground hover:bg-muted"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              ล้างตัวกรอง
            </button>
          )}
        </div>
      )}

      {rows.length === 0
        ? !missingTab && (
            <div className="rounded-3xl bg-muted/60 px-6 py-14 text-center">
              <p className="font-heading text-lg">ยังไม่มีตำแหน่งนอกโควต้า</p>
              <p className="mt-1 text-sm text-muted-foreground">เมื่อร้านต้องการรับคนเกินโควต้า กด “เพิ่มตำแหน่ง” เลือกร้านและตำแหน่ง แล้วค่อยกรอก Offer เมื่อได้คน</p>
            </div>
          )
        : groups.length === 0 && <p className="rounded-3xl bg-muted/60 py-12 text-center text-muted-foreground">ไม่มีตำแหน่งที่ตรงกับเงื่อนไข ลองกด “ล้างตัวกรอง”</p>}

      {groups.map((g) => {
        const open = !collapsed.has(g.key);
        const panel = `xo-branch-${g.key.replace(/\W/g, "_")}`;
        return (
          <section key={g.key} className="overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_30px_rgba(0,0,0,0.05)] ring-1 ring-black/5">
            <h2>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panel}
                onClick={() => toggle(g.key)}
                className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-3.5 text-left outline-none hover:bg-black/[0.02] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="flex min-w-0 items-center gap-2.5 font-heading text-sm font-medium">
                  <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
                  <span className="min-w-0 break-words">
                    {g.branchName}
                    {g.newStore && <NewStoreMark className="ml-2" />}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="px-1">
                    AM {g.am || "-"} <span aria-hidden>·</span> RM {g.rm || "-"}
                  </span>
                  <span className="rounded-full bg-black/5 px-2.5 py-0.5">{g.region}</span>
                  {g.province && g.province !== g.region && <span className="rounded-full bg-black/5 px-2.5 py-0.5">{g.province}</span>}
                  <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-violet-800">นอกโควต้า {g.rows.length} ตำแหน่ง</span>
                </span>
              </button>
            </h2>

            {open && (
              <div id={panel}>
                {/* Desktop table */}
                <table className="hidden w-full table-fixed text-left md:table">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-y border-black/[0.06] bg-black/[0.025]">
                      <th className="w-[30%] py-2 pr-5 pl-6 font-medium">ตำแหน่ง</th>
                      <th className="w-[14%] px-5 py-2 font-medium">วันที่ร้านขอ</th>
                      <th className="w-[22%] px-5 py-2 font-medium">สถานะ</th>
                      <th className="w-[18%] px-5 py-2 font-medium">หมายเหตุ</th>
                      <th className="w-[11%] px-5 py-2 font-medium">TA</th>
                      <th className="w-[5%] py-2 pr-3 font-medium">
                        <span className="sr-only">ลบ</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.id} className="border-b border-black/[0.05] align-top transition-colors last:border-0 hover:bg-black/[0.02]">
                        <td className="relative py-3 pr-5 pl-6">
                          <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", r.status === "offer" ? "bg-primary/45" : "bg-violet-300")} />
                          <div className="text-sm font-medium">{r.positionName}</div>
                          <PersonLine row={r} />
                        </td>
                        <td className="px-5 py-3 text-xs tabular-nums">{formatThaiDate(r.requestDate)}</td>
                        <td className="px-5 py-3">
                          <StatusCell row={r} onOpen={() => setTarget({ mode: "person", row: r })} />
                        </td>
                        <td className="px-5 py-3 text-xs break-words whitespace-pre-line text-muted-foreground">{r.note || "-"}</td>
                        <td className="px-5 py-3 text-xs">{r.taName || "-"}</td>
                        <td className="py-2 pr-3 text-right">
                          <RemoveButton row={r} onRemove={() => setConfirm({ kind: "remove", row: r })} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Mobile cards */}
                <ul className="divide-y divide-black/[0.06] border-t border-black/[0.06] md:hidden">
                  {g.rows.map((r) => (
                    <li key={r.id} className="relative flex items-start justify-between gap-3 py-3 pr-4 pl-6">
                      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", r.status === "offer" ? "bg-primary/45" : "bg-violet-300")} />
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-medium">{r.positionName}</div>
                        <div className="text-xs text-muted-foreground">ร้านขอ {formatThaiDate(r.requestDate)}</div>
                        <PersonLine row={r} />
                        <div className="pt-0.5">
                          <StatusCell row={r} onOpen={() => setTarget({ mode: "person", row: r })} />
                        </div>
                        {r.note && <div className="text-xs break-words whitespace-pre-line text-muted-foreground">{r.note}</div>}
                        <div className="text-xs text-muted-foreground">TA: {r.taName || "-"}</div>
                      </div>
                      <RemoveButton row={r} onRemove={() => setConfirm({ kind: "remove", row: r })} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}

      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl p-6 [&::-webkit-scrollbar-track]:my-5 sm:max-w-lg">
          {target?.mode === "slots" && (
            <>
              <DialogHeader>
                <DialogTitle className="font-heading text-xl font-medium">เพิ่มตำแหน่ง (นอกโควต้า)</DialogTitle>
                <DialogDescription>เลือกร้านและตำแหน่งที่ร้านต้องการรับเพิ่ม ตำแหน่งจะขึ้นเป็น “รอ Offer” แล้วค่อยกรอกชื่อเมื่อได้คน</DialogDescription>
              </DialogHeader>
              <SlotForm ctx={ctx} onDone={() => setTarget(null)} />
            </>
          )}
          {target?.mode === "person" && (
            <>
              <DialogHeader>
                <DialogTitle className="font-heading text-xl font-medium">
                  {target.row.status === "waiting" ? "กรอก Offer" : "ข้อมูล Offer"} · {target.row.positionName}
                </DialogTitle>
                <DialogDescription>Offer นอกโควต้า ไม่นับรวมในโควต้า ตำแหน่งว่าง หรือ Dashboard</DialogDescription>
              </DialogHeader>
              <PersonForm key={target.row.id} row={target.row} ctx={ctx} onDone={() => setTarget(null)} onTurndown={() => setConfirm({ kind: "turndown", row: target.row })} />
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.kind === "turndown" ? `Turndown ${confirm.row.name}?` : `ลบตำแหน่ง ${confirm?.row.positionName ?? ""}?`}
        description={
          confirm?.kind === "turndown"
            ? "ชื่อผู้สมัครจะถูกล้างออก และตำแหน่งนี้กลับเป็น “รอ Offer”"
            : confirm
              ? `${confirm.row.positionName} · ${confirm.row.branchName}${confirm.row.name ? ` (${confirm.row.name})` : ""} จะถูกลบออกจากรายการ`
              : undefined
        }
        confirmLabel={confirm?.kind === "turndown" ? "Turndown" : "ลบ"}
        pending={confirmPending}
        onConfirm={runConfirm}
      />
    </div>
  );
}
