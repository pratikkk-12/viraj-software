import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { InterfirmForm } from "@/components/interfirm/interfirm-form";
import { getInterfirmFormData } from "@/lib/interfirm-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "New interfirm sale" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function NewInterfirmPage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="interfirm.bill" area="interfirm sales">
      <div className="mx-auto max-w-4xl">
        <PageHeader title="New interfirm sale" description="Sell stock to another of your firms. The invoice uses this firm's sales series, marked Interfirm." />
        <Suspense fallback={<FormSkeleton />}>
          <Body searchParams={searchParams} />
        </Suspense>
      </div>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const [data, sp] = await Promise.all([getInterfirmFormData(), searchParams]);
  return <InterfirmForm data={data} startSerial={typeof sp.serial === "string" ? sp.serial : undefined} />;
}
