import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { EmployeeForm } from "@/components/payroll/employee-form";
import { getEmployeeForm } from "@/lib/payroll-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Add employee" };

export default function NewEmployeePage() {
  return (
    <AreaGate perm="employees.manage" area="Employees">
      <PageHeader title="Add employee" />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = (await getEmployeeForm(null))!;
  return <EmployeeForm id={null} initial={d.initial} firms={d.firms} users={d.users} canPay={d.canPay} />;
}
