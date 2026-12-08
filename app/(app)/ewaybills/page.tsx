import type { Metadata } from "next";
import { Truck } from "lucide-react";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { EwbToMakeList } from "@/components/ewaybill/ewb-to-make";
import { Skeleton } from "@/components/ui/skeleton";
import { listEwbToMake } from "@/lib/ewaybill-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "E-way bills to make" };

export default function EwbToMakePage() {
  return (
    <>
      <PageHeader title="E-way bills to make" description="Every bill that needs an e-way bill and has no number yet. Tick several, download one file, upload it on the e-way bill site, then enter each number on its bill." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const rows = await listEwbToMake();
  if (!rows.length) return <EmptyState icon={Truck} title="Nothing to make" description="Every bill that needs an e-way bill has its number." />;
  return <EwbToMakeList rows={rows} />;
}
