import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { CaExportForm } from "@/components/ca/ca-export-form";
import { GstLockSection } from "@/components/corrections/gst-lock-section";
import { Skeleton } from "@/components/ui/skeleton";
import { caExportPage } from "@/lib/corrections-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "CA exports" };

export default function CaExportsPage() {
  return (
    <>
      <PageHeader title="CA exports" description="Excel registers for the CA: sales, credit and debit notes, purchases, expenses, receipts, stock summary and HSN summary, per firm and period." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const d = await caExportPage();
  return (
    <div className="flex flex-col gap-6">
      <CaExportForm firms={d.firms} current={d.current} />
      {d.locks.map((f) => (
        <div key={f.id} className="flex flex-col gap-2">
          <p className="font-semibold">{f.shortName}</p>
          <GstLockSection firmId={f.id} current={f.month} canUnlock={d.canUnlock} />
        </div>
      ))}
    </div>
  );
}
