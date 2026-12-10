import type { Metadata } from "next";
import { FileCheck2 } from "lucide-react";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { EinvToMakeList } from "@/components/einvoice/einv-to-make";
import { Skeleton } from "@/components/ui/skeleton";
import { listEinvToMake } from "@/lib/einvoice-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "E-invoices to make" };

export default function EinvToMakePage() {
  return (
    <>
      <PageHeader title="E-invoices to make" description="Every B2B bill that needs an e-invoice and has no IRN yet. Tick several, download one file, upload it on the e-invoice site, then upload the result file here." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const rows = await listEinvToMake();
  if (!rows.length) return <EmptyState icon={FileCheck2} title="Nothing to make" description="Every bill that needs an e-invoice has its IRN." />;
  return <EinvToMakeList rows={rows} />;
}
