import type { Metadata } from "next";
import { PackageCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { ReceivedChip } from "@/components/interfirm/interfirm-actions";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { listIncomingShipments, shipmentForSerial } from "@/lib/interfirm-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Receive stock" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function ReceivePage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="stock.receive" area="receiving stock">
      <PageHeader title="Receive stock" description="Stock sent to this firm by your other firms. Scan what arrived: it becomes Available." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  // From a unit's page or a scan: straight to the shipment it is on.
  if (typeof sp.serial === "string") {
    const id = await shipmentForSerial(sp.serial);
    if (id) redirect(`/interfirm/receive/${id}`);
  }
  const rows = await listIncomingShipments();
  const open = rows.filter((r) => !r.complete);
  const done = rows.filter((r) => r.complete);
  if (!rows.length) return <EmptyState icon={PackageCheck} title="Nothing on the way" description="When another firm dispatches stock to this firm, it shows here." />;
  return (
    <div className="flex flex-col gap-6">
      {[
        ["In transit", open],
        ["Received", done],
      ].map(([title, list]) =>
        (list as typeof rows).length ? (
          <section key={title as string} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{title as string}</h2>
            <ul className="flex flex-col gap-2">
              {(list as typeof rows).map((r) => (
                <li key={r.id}>
                  <Link href={`/interfirm/receive/${r.id}`} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 hover:border-primary sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      <span className="block font-semibold">
                        From {r.from} to {r.to}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {r.deliveryNo ? `Delivery note ${r.deliveryNo} · ` : ""}Dispatched for {r.invoiceNo} · {formatDate(r.date)}
                      </span>
                    </span>
                    <ReceivedChip got={r.got} sent={r.sent} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
