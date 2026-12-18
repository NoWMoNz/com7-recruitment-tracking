"use client";

import { DatePicker } from "@/components/ui/date-picker";
import { Dropdown } from "@/components/ui/dropdown";
import type { ExtraPersonInput } from "@/lib/domain/extra-offer";
import { TITLES } from "@/lib/domain/offer";
import type { LocalDate } from "@/lib/domain/types";
import { Field, FIELD } from "../form-bits";

export type PersonValues = ExtraPersonInput;

/** The person on an Offer เพิ่ม: name, offer date, channel, start date and phone, as on a tracking Offer. */
export function PersonFields({
  id,
  value,
  onChange,
  errors,
  today,
  minDate,
  backdateDays,
  channels,
}: {
  /** Prefix for the inputs' ids. */
  id: (k: string) => string;
  value: PersonValues;
  /** Sets one field (and the caller drops its error). */
  onChange: (key: keyof PersonValues, v: string) => void;
  errors: Record<string, string>;
  today: LocalDate;
  /** Earliest pickable offer date; undefined for super_admin. */
  minDate?: LocalDate;
  backdateDays: number;
  channels: string[];
}) {
  return (
    <>
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Field id={id("title")} label="คำนำหน้า" error={errors.title}>
          <Dropdown id={id("title")} value={value.title} onChange={(v) => onChange("title", v)} options={TITLES.map((t) => ({ value: t, label: t }))} placeholder="เลือก" invalid={Boolean(errors.title)} />
        </Field>
        <Field id={id("first")} label="ชื่อ" error={errors.firstName}>
          <input id={id("first")} value={value.firstName} onChange={(e) => onChange("firstName", e.target.value)} className={FIELD} required autoComplete="off" aria-invalid={Boolean(errors.firstName) || undefined} />
        </Field>
      </div>
      <Field id={id("last")} label="นามสกุล" error={errors.lastName}>
        <input id={id("last")} value={value.lastName} onChange={(e) => onChange("lastName", e.target.value)} className={FIELD} required autoComplete="off" aria-invalid={Boolean(errors.lastName) || undefined} />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={id("date")} label="วันที่ Offer" error={errors.offerDate} hint={minDate ? `ย้อนหลังได้ไม่เกิน ${backdateDays} วัน` : "ผู้ดูแลระบบย้อนหลังได้ไม่จำกัด"}>
          <DatePicker id={id("date")} value={value.offerDate} min={minDate} max={today} onChange={(v) => onChange("offerDate", v)} invalid={Boolean(errors.offerDate)} />
        </Field>
        <Field id={id("channel")} label="Sourcing Channel" error={errors.channel}>
          <Dropdown
            id={id("channel")}
            value={value.channel}
            onChange={(v) => onChange("channel", v)}
            options={channels.map((c) => ({ value: c, label: c }))}
            placeholder="เลือก Sourcing Channel"
            searchable
            searchPlaceholder="พิมพ์เพื่อค้นหา…"
            invalid={Boolean(errors.channel)}
          />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={id("start")} label="วันเริ่มงาน (ไม่บังคับ)" error={errors.startDate}>
          <DatePicker id={id("start")} value={value.startDate} min={value.offerDate || undefined} clearable onChange={(v) => onChange("startDate", v)} invalid={Boolean(errors.startDate)} />
        </Field>
        <Field id={id("phone")} label="เบอร์โทร (ไม่บังคับ)" error={errors.phone}>
          <input id={id("phone")} type="tel" inputMode="tel" value={value.phone} onChange={(e) => onChange("phone", e.target.value)} className={FIELD} autoComplete="off" aria-invalid={Boolean(errors.phone) || undefined} />
        </Field>
      </div>
    </>
  );
}
