import type { Metadata } from "next";
import { Plus, UsersRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listEmployees } from "@/lib/payroll-data";
import { formatINRShort } from "@/lib/pricing";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Employees" };

export default function EmployeesPage() {
  return (
    <AreaGate perm={["employees.manage", "payroll.view"]} area="Employees">
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await listEmployees();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Employees"
        description={d.canPay ? "The people of each firm, their monthly salary and the advance still to take back." : "The people of each firm. Pay is shown only to people with Payroll."}
        actions={
          d.canEdit ? (
            <Button asChild>
              <Link href="/settings/employees/new">
                <Plus aria-hidden /> Add employee
              </Link>
            </Button>
          ) : null
        }
      />
      {d.rows.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {d.rows.map((e) => (
            <li key={e.id}>
              <Link href={`/settings/employees/${e.id}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {e.name}
                  {!e.isActive ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">Left</span> : null}
                  {e.signsIn ? <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-normal">Signs in</span> : null}
                </span>
                <span className="text-sm text-muted-foreground">
                  {e.job} · {e.firm}
                  {e.mobile ? ` · ${e.mobile}` : ""}
                </span>
                {e.salaryPaise != null ? (
                  <span className="text-sm">
                    Salary {formatINRShort(e.salaryPaise)} a month{e.advancePaise ? ` · Advance to take back ${formatINRShort(e.advancePaise)}` : ""}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={UsersRound} title="No employees yet" description="Add the people of each firm: salespeople, service men, drivers and others." />
      )}
    </div>
  );
}
