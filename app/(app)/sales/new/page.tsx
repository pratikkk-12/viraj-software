import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { SaleForm } from "@/components/sales/sale-form";
import { getSaleFormData } from "@/lib/sales-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "New sale" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function NewSalePage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="sales.create" area="making sales">
      <div className="mx-auto max-w-4xl">
        <PageHeader title="New sale" description="A GST tax invoice in this firm's series. Save and deliver also records the delivery and the warranty." />
        <Suspense fallback={<FormSkeleton />}>
          <Body searchParams={searchParams} />
        </Suspense>
      </div>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const [data, sp] = await Promise.all([getSaleFormData(), searchParams]);
  return <SaleForm data={data} startSerial={typeof sp.serial === "string" ? sp.serial : undefined} />;
}
