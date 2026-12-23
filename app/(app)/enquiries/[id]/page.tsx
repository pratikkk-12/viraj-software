import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { EnquiryDetailView } from "@/components/enquiries/enquiry-detail";
import { Skeleton } from "@/components/ui/skeleton";
import { getEnquiry } from "@/lib/enquiries-data";
import { todayInIndia } from "@/lib/tickets";

export const instant = false;
export const metadata: Metadata = { title: "Enquiry" };

export default function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = await getEnquiry(id);
  if (!e) notFound();
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/enquiries" className="text-muted-foreground underline">← Enquiries</Link>
      </p>
      <PageHeader title={e.name} description={e.leadNo} />
      <EnquiryDetailView e={e} today={todayInIndia()} />
    </>
  );
}
