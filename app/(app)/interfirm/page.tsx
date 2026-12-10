import type { Metadata } from "next";
import { ArrowLeftRight, PackageCheck, Plus, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Can } from "@/components/auth/permissions-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { PayChip, ReceivedChip } from "@/components/interfirm/interfirm-actions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { listInterfirm } from "@/lib/interfirm-data";
import { formatINR } from "@/lib/pricing";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Interfirm" };

export default function InterfirmPage() {
  return (
    <div>
      <PageHeader
        title="Interfirm sales"
        description="Sales between your firms. Finalising makes the matching purchase in the buyer firm automatically."
        actions={
          <>
            <Can perm="stock.receive">
              <Button asChild size="lg" variant="outline">
                <Link href="/interfirm/receive">
                  <PackageCheck aria-hidden /> Receive stock
                </Link>
              </Button>
            </Can>
            <Can perm="interfirm.pay">
              <Button asChild size="lg" variant="outline">
                <Link href="/interfirm/pay">
                  <Wallet aria-hidden /> Pay another firm
                </Link>
              </Button>
            </Can>
            <Can perm="interfirm.bill">
              <Button asChild size="lg">
                <Link href="/interfirm/new">
                  <Plus aria-hidden /> New interfirm sale
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  const rows = await listInterfirm();
  if (!rows.length) return <EmptyState icon={ArrowLeftRight} title="No interfirm sales yet" description="Sell stock to another of your firms: the buyer firm's purchase is created for you." />;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={r.outgoing ? `/interfirm/${r.id}` : r.dispatched ? `/interfirm/receive/${r.id}` : `/interfirm/${r.id}`} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 hover:border-primary sm:flex-row sm:items-center sm:gap-4">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold">{r.invoiceNo}</span>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">Interfirm</span>
                {r.linkFailed ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Linking failed</span> : null}
              </span>
              <span className="block text-sm text-muted-foreground">
                {formatDate(r.date)} · {r.seller} → {r.buyer}
              </span>
            </span>
            {r.cancelled ? <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-sm font-semibold text-red-900">Cancelled</span> : r.dispatched ? <ReceivedChip got={r.got} sent={r.sent} /> : <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-sm font-medium text-amber-900">Not dispatched</span>}
            {r.pay && !r.cancelled ? <PayChip status={r.pay} /> : null}
            <span className="font-semibold sm:w-36 sm:text-right">{r.totalPaise != null ? formatINR(r.totalPaise) : ""}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
