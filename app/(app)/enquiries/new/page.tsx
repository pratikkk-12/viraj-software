import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { EnquiryForm } from "@/components/enquiries/enquiry-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getEnquiryFormData } from "@/lib/enquiries-data";

export const instant = false;
export const metadata: Metadata = { title: "Add enquiry" };

export default function NewEnquiryPage() {
  return (
    <AreaGate perm="crm.edit" area="adding enquiries">
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const data = await getEnquiryFormData();
  if (!data.firm)
    return (
      <>
        <PageHeader title="Add enquiry" />
        <p className="rounded-xl border bg-card p-4">
          Please pick a firm at the top first, then add the enquiry. <Link href="/enquiries" className="underline">Back to Enquiries</Link>
        </p>
      </>
    );
  return (
    <>
      <PageHeader title="Add enquiry" description={`For ${data.firm.shortName}`} />
      <EnquiryForm data={data} />
    </>
  );
}
