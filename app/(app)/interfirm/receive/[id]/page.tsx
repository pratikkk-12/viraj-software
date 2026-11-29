import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { ReceiveScreen } from "@/components/interfirm/receive-screen";
import { Skeleton } from "@/components/ui/skeleton";
import { getShipmentForReceive } from "@/lib/interfirm-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Receive stock" };

/** No costs and no vendor details on this screen. */
export default function ReceiveShipmentPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AreaGate perm="stock.receive" area="receiving stock">
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body params={params} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const s = await getShipmentForReceive((await params).id);
  if (!s) notFound();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <PageHeader title="Receive stock" description={`From ${s.from} to ${s.to}`} className="mb-2 md:mb-4" />
      <ReceiveScreen s={s} />
    </div>
  );
}
