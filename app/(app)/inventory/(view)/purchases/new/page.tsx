import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { PurchaseForm } from "@/components/purchases/purchase-form";
import { blobEnv } from "@/lib/blob";
import { getPurchaseFormData } from "@/lib/units-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "New supplier purchase" };

export default function NewPurchasePage() {
  return (
    <AreaGate perm="purchases.manage" area="recording purchases">
      <div className="mx-auto max-w-4xl">
        <PageHeader title="New supplier purchase" description="What arrived from the supplier. Products with serial numbers need one serial number per unit: scan, type, paste or generate them." />
        <Suspense fallback={<FormSkeleton />}>
          <Body />
        </Suspense>
      </div>
    </AreaGate>
  );
}

async function Body() {
  const data = await getPurchaseFormData();
  return <PurchaseForm data={data} uploadEnv={blobEnv()} />;
}
