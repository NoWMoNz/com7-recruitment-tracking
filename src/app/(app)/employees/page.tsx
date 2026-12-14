import { Suspense } from "react";
import { getSessionUser } from "@/lib/auth/session-user";
import { buildEmployeeRows } from "@/lib/domain/employees";
import { getRepo } from "@/lib/repo";
import { EmployeesView } from "./employees-view";

async function EmployeesContent() {
  const user = await getSessionUser();
  const repo = getRepo();
  const [employees, branches] = await Promise.all([repo.list("Employees"), repo.list("Branches")]);
  const rows = buildEmployeeRows({ employees, branches }, user);
  // The date of HR's list, so people know how old it is.
  const reportDate = employees.map((e) => e.report_date).filter(Boolean).sort().at(-1) ?? null;
  return <EmployeesView rows={rows} reportDate={reportDate} />;
}

export default function EmployeesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4" aria-busy>
          <div className="h-16 w-72 animate-pulse rounded-2xl bg-muted" />
          <div className="h-16 animate-pulse rounded-3xl bg-muted" />
          <div className="h-64 animate-pulse rounded-3xl bg-muted/70" />
        </div>
      }
    >
      <EmployeesContent />
    </Suspense>
  );
}
