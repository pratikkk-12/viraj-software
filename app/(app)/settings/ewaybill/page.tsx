import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { EwbLimitsForm } from "@/components/ewaybill/ewb-limits-form";
import { getEwbLimitsForSettings } from "@/lib/ewaybill-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "E-way bill" };

export default function EwbSettingsPage() {
  return (
    <AreaGate perm="settings.edit" area="E-way bill settings">
      <PageHeader title="E-way bill" description="When a bill needs an e-way bill. A bill keeps the decision made when it was saved: changing these never changes saved bills." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const l = await getEwbLimitsForSettings();
  return <EwbLimitsForm interStateRupees={Math.round(l.interStatePaise / 100)} states={Object.entries(l.stateLimits).map(([stateCode, p]) => ({ stateCode, rupees: Math.round(p / 100) }))} />;
}
