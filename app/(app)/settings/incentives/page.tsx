import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { IncentiveRules } from "@/components/incentives/incentive-forms";
import { pointSettingsData } from "@/lib/incentives-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Points" };

export default function IncentiveSettingsPage() {
  return (
    <AreaGate perm="incentives.manage" area="Points">
      <PageHeader title="Points" description="Only the owner sets how many points anything earns. Changing a number never changes points already earned." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await pointSettingsData();
  return <IncentiveRules items={d.items} visitPoints={d.visitPoints} pointValuePaise={d.pointValuePaise} today={d.today} />;
}
