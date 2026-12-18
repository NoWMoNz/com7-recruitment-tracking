"use client";

import { useId, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Dropdown, type DropdownOption } from "@/components/ui/dropdown";
import { MAX_NOTE } from "@/lib/domain/extra-offer";
import type { LocalDate } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { Field, FIELD, FormError, useSubmit } from "../form-bits";
import { addExtraOffer } from "./actions";
import { PersonFields, type PersonValues } from "./person-fields";

export interface OverQuotaContext {
  today: LocalDate;
  /** Earliest pickable offer date; undefined for super_admin. */
  minDate?: LocalDate;
  backdateDays: number;
  channels: string[];
  /** Shops the viewer may add for (open, in scope). */
  branches: DropdownOption[];
  positions: DropdownOption[];
}

const SUBMIT = "h-10 rounded-full bg-ink-chip px-6 text-sm font-medium text-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60";

function OverQuotaForm({ ctx, initialBranch, onDone }: { ctx: OverQuotaContext; initialBranch: string; onDone: () => void }) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const [branchCode, setBranchCode] = useState(initialBranch);
  const [positionCode, setPositionCode] = useState("");
  const [note, setNote] = useState("");
  const [person, setPerson] = useState<PersonValues>({ title: "", firstName: "", lastName: "", phone: "", offerDate: ctx.today, channel: "", startDate: "" });
  const { pending, errors, run, clear } = useSubmit(onDone);

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addExtraOffer({ branchCode, positionCode, note, ...person }), "บันทึก Offer เกิน Quota แล้ว ดูได้ที่แท็บ Offer เพิ่ม (นอกโควต้า)");
      }}
    >
      <FormError message={errors.form} />
      <Field id={id("branch")} label="สาขา" error={errors.branchCode}>
        <Dropdown
          id={id("branch")}
          value={branchCode}
          onChange={(v) => (setBranchCode(v), clear("branchCode"))}
          options={ctx.branches}
          placeholder="เลือกสาขา"
          searchable
          searchPlaceholder="พิมพ์ชื่อหรือรหัสสาขา…"
          invalid={Boolean(errors.branchCode)}
        />
      </Field>
      <Field id={id("position")} label="ตำแหน่ง" error={errors.positionCode}>
        <Dropdown id={id("position")} value={positionCode} onChange={(v) => (setPositionCode(v), clear("positionCode"))} options={ctx.positions} placeholder="เลือกตำแหน่ง" invalid={Boolean(errors.positionCode)} />
      </Field>
      <PersonFields
        id={id}
        value={person}
        onChange={(k, v) => (setPerson((p) => ({ ...p, [k]: v })), clear(k))}
        errors={errors}
        today={ctx.today}
        minDate={ctx.minDate}
        backdateDays={ctx.backdateDays}
        channels={ctx.channels}
      />
      <Field id={id("note")} label="หมายเหตุ (ไม่บังคับ)" error={errors.note} hint="เช่น เหตุผลที่ร้านรับเกินโควต้า หรือผู้อนุมัติ">
        <textarea
          id={id("note")}
          value={note}
          maxLength={MAX_NOTE}
          rows={2}
          onChange={(e) => (setNote(e.target.value), clear("note"))}
          className={cn(FIELD, "h-auto min-h-16 py-2")}
          aria-invalid={Boolean(errors.note) || undefined}
        />
      </Field>
      <DialogFooter>
        <button type="submit" disabled={pending} className={SUBMIT}>
          {pending ? "กำลังบันทึก…" : "บันทึก Offer"}
        </button>
      </DialogFooter>
    </form>
  );
}

/**
 * Offer at a shop with no seat open for it (เกิน Quota), from the tracking page: shop, position and the person in one
 * form, like an Offer on a Vacancy. Saved to Offer เพิ่ม; the shop's next Vacancy of that position takes the person.
 */
export function OverQuotaDialog({
  open,
  onOpenChange,
  ctx,
  initialBranch,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ctx: OverQuotaContext;
  /** Shop picked in advance (the one searched for), "" for none. */
  initialBranch: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl p-6 [&::-webkit-scrollbar-track]:my-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-medium">Offer เกิน Quota</DialogTitle>
        </DialogHeader>
        {open && <OverQuotaForm key={initialBranch} ctx={ctx} initialBranch={initialBranch} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
