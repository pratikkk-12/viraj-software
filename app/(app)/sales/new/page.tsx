import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { SaleForm } from "@/components/sales/sale-form";
import { getSaleFormData, getSaleStart } from "@/lib/sales-data";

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
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const start = one("customer") || one("enquiry") || one("subsidy") ? await getSaleStart({ customer: one("customer"), enquiry: one("enquiry"), product: one("product"), subsidy: one("subsidy") }) : undefined;
  return <SaleForm data={data} startSerial={one("serial")} begin={start} />;
}
