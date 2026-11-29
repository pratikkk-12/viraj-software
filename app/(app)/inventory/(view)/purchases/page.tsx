import type { Metadata } from "next";
import { Plus, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Can } from "@/components/auth/permissions-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";
import { listPurchases } from "@/lib/units-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Purchases" };

export default function PurchasesPage() {
  return (
    <div>
      <PageHeader
        title="Purchases"
        description="Supplier purchases and purchases made automatically from interfirm sales."
        actions={
          <Can perm="purchases.manage">
            <Button asChild size="lg">
              <Link href="/inventory/purchases/new">
                <Plus aria-hidden /> New supplier purchase
              </Link>
            </Button>
          </Can>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  const rows = await listPurchases();
  if (!rows.length) return <EmptyState icon={Truck} title="No purchases yet" description="Record what arrives from a supplier, with a serial number for every unit." />;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((p) => (
        <li key={p.id}>
          <Link href={`/inventory/purchases/${p.id}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary sm:flex-row sm:items-center sm:gap-4">
            <span className="min-w-0 flex-1">
              <span className="block font-mono font-semibold">{p.purchaseNo}</span>
              <span className="block text-sm text-muted-foreground">
                {formatDate(p.date)} · {p.from}
                {p.supplierInvoiceNo ? ` · Invoice ${p.supplierInvoiceNo}` : ""}
              </span>
            </span>
            <span className="text-sm text-muted-foreground">{p.units ? `${p.units} serial numbers` : `${p.lines} lines`} · {p.firm}</span>
            <span className="font-semibold sm:w-36 sm:text-right">{p.totalPaise != null ? formatINR(p.totalPaise) : ""}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
