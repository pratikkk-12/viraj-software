import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { AdvanceForm } from "@/components/payroll/payroll-forms";
import { payrollFormData } from "@/lib/payroll-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Give advance" };

export default function Page() {
  return (
    <AreaGate perm="payroll.manage" area="payroll">
      <PageHeader title="Give advance" description="Money the employee pays back from salary. Not an expense. Saved as approved." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await payrollFormData();
  if (!d.employees.length) return <p className="rounded-2xl border bg-amber-50 p-4 text-amber-900">No active employees in the firm on screen. Add them in Settings &gt; Employees.</p>;
  return <AdvanceForm employees={d.employees} banks={d.banks} />;
}
