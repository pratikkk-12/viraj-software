import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { EnquiryForm } from "@/components/enquiries/enquiry-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getEnquiryFormData } from "@/lib/enquiries-data";

export const instant = false;
export const metadata: Metadata = { title: "New enquiry" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function NewEnquiryPage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="crm.edit" area="adding enquiries">
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const data = await getEnquiryFormData();
  const want = typeof sp.stage === "string" ? sp.stage : null;
  const stage = data.stages.find((s) => s.id === want) ?? null;
  if (!data.firm)
    return (
      <>
        <PageHeader title="New enquiry" />
        <p className="rounded-xl border bg-card p-4">
          Please pick a firm at the top first, then add the enquiry. <Link href="/enquiries" className="underline">Back to Enquiries</Link>
        </p>
      </>
    );
  return (
    <>
      <PageHeader title="New enquiry" description={`For ${data.firm.shortName}${stage ? `, into “${stage.name}”` : ""}`} />
      <EnquiryForm data={data} stageId={stage?.id} />
    </>
  );
}
