import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { SalaryForm } from "@/components/payroll/payroll-forms";
import { payrollFormData } from "@/lib/payroll-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Pay salary" };

export default function Page() {
  return (
    <AreaGate perm="payroll.manage" area="payroll">
      <PageHeader title="Pay salary" description="Salary minus advance taken back plus rupees for points paid out, paid with one or more payment modes. Saved as approved." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await payrollFormData();
  if (!d.employees.length) return <p className="rounded-2xl border bg-amber-50 p-4 text-amber-900">No active employees in the firm on screen. Add them in Settings &gt; Employees.</p>;
  return <SalaryForm employees={d.employees} banks={d.banks} points={d.points} />;
}
