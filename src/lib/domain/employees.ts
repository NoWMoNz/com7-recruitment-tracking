import { branchLabel } from "./people";
import { inScope } from "./permissions";
import { buOf, type Branch, type Employee, type LocalDate, type User } from "./types";

export interface EmployeeRow {
  employeeId: string;
  name: string;
  branchCode: string;
  branchName: string;
  bu: string;
  region: string;
  positionName: string;
  cLevel: string;
  /** "ลาออก" / "เริ่มงาน" as HR marked it; "" = working as normal. */
  status: string;
  statusDate: LocalDate | null;
}

export interface EmployeeFilter {
  bu?: string;
  region?: string;
  position?: string;
  status?: "" | "working" | "resign" | "start";
  q?: string;
}

const UNKNOWN_REGION = "ไม่ระบุ";
/** Lower-cased and without spaces, so "สมชาย ใจดี" and "สมชายใจดี" find the same person. */
const squash = (s: string) => s.normalize("NFC").replace(/\s+/g, "").toLowerCase();
const textOf = (r: EmployeeRow) => squash(`${r.employeeId} ${r.name} ${r.branchCode} ${r.branchName} ${r.positionName}`);
/** What the search looks in, built once per list (it is not sent to the browser with every row). */
const searchText = new WeakMap<EmployeeRow, string>();
const haystackOf = (r: EmployeeRow) => searchText.get(r) ?? (searchText.set(r, textOf(r)), searchText.get(r)!);

/** The people the viewer may see (by their branch's region / code), sorted by branch then name. */
export function buildEmployeeRows(d: { employees: Employee[]; branches: Branch[] }, viewer: User): EmployeeRow[] {
  const branches = new Map(d.branches.map((b) => [b.branch_code, b]));
  const rows: EmployeeRow[] = [];
  for (const e of d.employees) {
    if (!e.employee_id.trim()) continue;
    const b = branches.get(e.branch_code);
    if (!inScope(viewer, b ?? { region: UNKNOWN_REGION, branch_code: e.branch_code })) continue;
    const name = `${e.title}${e.first_name} ${e.last_name}`.trim();
    const branchName = branchLabel(e.branch_code, b);
    rows.push({
      employeeId: e.employee_id.trim(),
      name,
      branchCode: e.branch_code,
      branchName,
      bu: buOf(b),
      region: b?.region || UNKNOWN_REGION,
      positionName: e.position_name,
      cLevel: e.c_level,
      status: e.status.trim(),
      statusDate: e.status_date,
    });
  }
  return rows.sort((a, b) => a.branchName.localeCompare(b.branchName, "th") || a.name.localeCompare(b.name, "th"));
}

export function filterEmployees(rows: EmployeeRow[], f: EmployeeFilter): EmployeeRow[] {
  const q = f.q ? squash(f.q) : "";
  return rows.filter(
    (r) =>
      (!f.bu || r.bu === f.bu) &&
      (!f.region || r.region === f.region) &&
      (!f.position || r.positionName === f.position) &&
      (!f.status || (f.status === "working" ? r.status === "" : f.status === "resign" ? r.status === "ลาออก" : r.status === "เริ่มงาน")) &&
      (!q || haystackOf(r).includes(q)),
  );
}
