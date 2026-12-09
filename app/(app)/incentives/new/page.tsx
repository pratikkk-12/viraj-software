import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { AddIncentiveForm } from "@/components/incentives/incentive-forms";
import { incentiveEmployees } from "@/lib/incentives-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Add points" };

export default function AddPointsPage() {
  return (
    <AreaGate perm="incentives.manage" area="Points">
      <PageHeader title="Add points" description="For something the rules don't cover. The reason shows to the employee." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  return <AddIncentiveForm employees={await incentiveEmployees()} />;
}
