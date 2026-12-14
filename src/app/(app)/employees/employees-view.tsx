"use client";

import { useMemo, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { formatThaiDate } from "@/lib/domain/dates";
import { filterEmployees, type EmployeeFilter, type EmployeeRow } from "@/lib/domain/employees";
import type { LocalDate } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

const CARD = "rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_30px_rgba(0,0,0,0.05)] ring-1 ring-black/5";
const PAGE = 100;
const STATUS_OPTIONS = [
  { value: "working", label: "ทำงานอยู่" },
  { value: "resign", label: "ลาออก" },
  { value: "start", label: "เริ่มงาน" },
];
const STATUS_CHIP: Record<string, string> = {
  ลาออก: "bg-amber-100 text-amber-900",
  เริ่มงาน: "bg-sky-100 text-sky-900",
};

export function EmployeesView({ rows, reportDate }: { rows: EmployeeRow[]; reportDate: LocalDate | null }) {
  const [q, setQ] = useState("");
  const [bu, setBu] = useState("");
  const [region, setRegion] = useState("");
  const [position, setPosition] = useState("");
  const [status, setStatus] = useState<EmployeeFilter["status"]>("");
  const [limit, setLimit] = useState(PAGE);

  const distinct = (pick: (r: EmployeeRow) => string) => [...new Set(rows.map(pick))].filter(Boolean).sort((a, b) => a.localeCompare(b, "th")).map((v) => ({ value: v, label: v }));
  const bus = useMemo(() => distinct((r) => r.bu), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const regions = useMemo(() => distinct((r) => r.region), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const positions = useMemo(() => distinct((r) => r.positionName), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => filterEmployees(rows, { q, bu, region, position, status }), [rows, q, bu, region, position, status]);
  const hasFilter = q !== "" || bu !== "" || region !== "" || position !== "" || status !== "";
  // Any change of filter starts from the first page again.
  const change = <T,>(set: (v: T) => void) => (v: T) => (set(v), setLimit(PAGE));

  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-heading text-3xl font-light">พนักงานปัจจุบัน</h1>
        <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
          <b className="font-medium text-foreground">{shown.length.toLocaleString("th-TH")}</b> คน
          {hasFilter && <> จาก {rows.length.toLocaleString("th-TH")} คน</>}
          {reportDate && (
            <>
              <span aria-hidden> · </span>รายชื่อออกไอดีของ HR ณ {formatThaiDate(reportDate)}
            </>
          )}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">รายชื่อไว้ค้นหาอ้างอิงเท่านั้น ไม่เกี่ยวกับตำแหน่งว่าง · ค้นหาด้วยชื่อ รหัสพนักงาน สาขา หรือตำแหน่งได้</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => change(setQ)(e.target.value)}
            placeholder="ค้นหาชื่อ หรือรหัสพนักงาน"
            aria-label="ค้นหาพนักงาน"
            autoComplete="off"
            className="h-10 w-full rounded-full border border-input bg-white pr-3.5 pl-10 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
        <label className="sr-only" htmlFor="emp-bu">
          BU
        </label>
        <Dropdown id="emp-bu" variant="pill" value={bu} onChange={change(setBu)} emptyLabel="ทุก BU" options={bus} className="w-36" />
        <label className="sr-only" htmlFor="emp-region">
          ภาค
        </label>
        <Dropdown id="emp-region" variant="pill" value={region} onChange={change(setRegion)} emptyLabel="ทุกภาค" options={regions} className="w-40" />
        <label className="sr-only" htmlFor="emp-position">
          ตำแหน่ง
        </label>
        <Dropdown id="emp-position" variant="pill" value={position} onChange={change(setPosition)} emptyLabel="ทุกตำแหน่ง" options={positions} searchable className="w-48" />
        <label className="sr-only" htmlFor="emp-status">
          สถานะ
        </label>
        <Dropdown id="emp-status" variant="pill" value={status ?? ""} onChange={(v) => change(setStatus)(v as EmployeeFilter["status"])} emptyLabel="ทุกสถานะ" options={STATUS_OPTIONS} className="w-40" />
        {hasFilter && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setBu("");
              setRegion("");
              setPosition("");
              setStatus("");
              setLimit(PAGE);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground hover:bg-muted"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            ล้างตัวกรอง
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-3xl bg-muted/60 px-6 py-14 text-center">
          <p className="font-heading text-lg">ยังไม่มีรายชื่อพนักงาน</p>
          <p className="mt-1 text-sm text-muted-foreground">นำรายชื่อออกไอดีของ HR เข้าแท็บ Employees ใน Google Sheet</p>
        </div>
      ) : shown.length === 0 ? (
        <p className={cn(CARD, "py-12 text-center text-sm text-muted-foreground")}>ไม่พบพนักงานตามที่ค้นหา</p>
      ) : (
        <section className={cn(CARD, "overflow-hidden")} aria-label="รายชื่อพนักงานปัจจุบัน">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-black/[0.06] bg-black/[0.025]">
                  {["พนักงาน", "สาขา", "ตำแหน่ง", "C Level", "สถานะ"].map((h) => (
                    <th key={h} className="px-4 py-2.5 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="[&_tr]:border-b [&_tr]:border-black/[0.05] [&_tr:last-child]:border-0">
                {shown.slice(0, limit).map((r) => (
                  <tr key={r.employeeId}>
                    <td className="px-4 py-3">
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">รหัส {r.employeeId}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="block">{r.branchName}</span>
                      <span className="block text-xs text-muted-foreground">
                        {r.bu} · {r.region}
                      </span>
                    </td>
                    <td className="px-4 py-3">{r.positionName}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{r.cLevel || "-"}</td>
                    <td className="px-4 py-3">
                      {r.status ? (
                        <>
                          <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", STATUS_CHIP[r.status] ?? "bg-black/[0.06]")}>{r.status}</span>
                          {r.statusDate && <span className="mt-1 block text-xs whitespace-nowrap text-muted-foreground tabular-nums">{formatThaiDate(r.statusDate)}</span>}
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">ทำงานอยู่</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length > limit && (
            <div className="flex items-center justify-between gap-3 border-t border-black/[0.06] px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                แสดง {limit.toLocaleString("th-TH")} จาก {shown.length.toLocaleString("th-TH")} คน
              </span>
              <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="h-9 rounded-full bg-white px-4 font-medium ring-1 ring-black/[0.1] outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                แสดงเพิ่ม {PAGE} คน
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
