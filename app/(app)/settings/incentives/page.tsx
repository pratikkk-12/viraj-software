import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { IncentiveRules } from "@/components/incentives/incentive-forms";
import { incentiveRulesData } from "@/lib/incentives-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Incentives" };

export default function IncentiveSettingsPage() {
  return (
    <AreaGate perm="incentives.manage" area="Incentives">
      <PageHeader title="Incentives" description="Per product: a fixed amount per unit sold, or a % of the price before GST. Changing a rule never changes incentives already earned." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await incentiveRulesData();
  return <IncentiveRules items={d.items} visitPaise={d.visitPaise} today={d.today} />;
}
