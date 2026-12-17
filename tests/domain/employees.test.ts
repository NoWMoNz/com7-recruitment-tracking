import { describe, expect, it } from "vitest";
import { buildEmployeeRows, filterEmployees } from "@/lib/domain/employees";
import type { Branch, Employee, User } from "@/lib/domain/types";

const branch = (p: Partial<Branch>): Branch => ({ branch_code: "103", branch_name: "Studio 7 Paradise Park", brand: "Studio7", bu: "Apple", province: "กรุงเทพมหานคร", region: "กรุงเทพมหานคร", status: "Open", open_date: null, close_date: null, am: "", rm: "", full_name: "", ta: "", company: "Com7", new_store: false, ...p });
const emp = (p: Partial<Employee>): Employee => ({ employee_id: "100", title: "นาย", first_name: "สมชาย", last_name: "ใจดี", branch_code: "103", position_name: "PIA", c_level: "C9", status: "", status_date: null, report_date: "2026-12-10", ...p });
const user = (p: Partial<User>): User => ({ email: "a@x.com", name: "A", role: "super_admin", scope: "", active: true, ...p });

describe("employee list", () => {
  const branches = [branch({}), branch({ branch_code: "105", branch_name: "Studio 7 Khonkaen", region: "ภาคตะวันออกเฉียงเหนือ" })];
  const employees = [emp({}), emp({ employee_id: "200", first_name: "สมหญิง", last_name: "รักดี", title: "นางสาว", branch_code: "105", position_name: "MSC", status: "ลาออก", status_date: "2026-12-21" }), emp({ employee_id: "300", branch_code: "9999", status: "เริ่มงาน" })];

  it("finds a person by id, name with or without spaces, branch or position", () => {
    const rows = buildEmployeeRows({ employees, branches }, user({}));
    expect(rows).toHaveLength(3);
    expect(filterEmployees(rows, { q: "200" }).map((r) => r.employeeId)).toEqual(["200"]);
    expect(filterEmployees(rows, { q: "สมชาย ใจดี" }).map((r) => r.employeeId)).toEqual(["100", "300"]);
    expect(filterEmployees(rows, { q: "สมชายใจดี" })).toHaveLength(2);
    expect(filterEmployees(rows, { q: "khonkaen" }).map((r) => r.employeeId)).toEqual(["200"]);
    expect(filterEmployees(rows, { q: "msc" }).map((r) => r.employeeId)).toEqual(["200"]);
    expect(filterEmployees(rows, { q: "ไม่มีคนนี้" })).toEqual([]);
  });

  it("filters by status and region", () => {
    const rows = buildEmployeeRows({ employees, branches }, user({}));
    expect(filterEmployees(rows, { status: "resign" }).map((r) => r.employeeId)).toEqual(["200"]);
    expect(filterEmployees(rows, { status: "start" }).map((r) => r.employeeId)).toEqual(["300"]);
    expect(filterEmployees(rows, { status: "working" }).map((r) => r.employeeId)).toEqual(["100"]);
    expect(filterEmployees(rows, { region: "ภาคตะวันออกเฉียงเหนือ" }).map((r) => r.employeeId)).toEqual(["200"]);
  });

  it("shows a user only the people of the regions in their scope", () => {
    const rows = buildEmployeeRows({ employees, branches }, user({ role: "ta", scope: "ภาคตะวันออกเฉียงเหนือ" }));
    expect(rows.map((r) => r.employeeId)).toEqual(["200"]);
  });
});
