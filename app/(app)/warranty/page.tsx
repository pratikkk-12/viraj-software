import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { WarrantySearch } from "@/components/dealer/warranty-search";
import { Skeleton } from "@/components/ui/skeleton";
import { WarrantyParts } from "@/components/units/warranty-parts";
import { searchWarranty } from "@/lib/dealer-data";
import { claimTiles } from "@/lib/claims-data";
import { formatINR } from "@/lib/pricing";
import { formatDate } from "@/lib/format";
import { unitPath } from "@/lib/serials";
import { cn } from "@/lib/utils";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Warranty" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function WarrantyPage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="warranty.view" area="Warranty">
      <div className="mx-auto max-w-4xl">
        <PageHeader title="Warranty" description="Look up any unit's warranty by customer name, mobile, bill number or serial number." />
        <Suspense fallback={null}>
          <ClaimTiles />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
          <Body searchParams={searchParams} />
        </Suspense>
      </div>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const { results } = await searchWarranty(q);
  return (
    <div className="flex flex-col gap-5">
      <WarrantySearch q={q} />
      {q.trim().length >= 2 && !results.length ? <EmptyState icon={ShieldCheck} title="No warranty found" description={`Nothing matches “${q}”. Try the mobile number or the serial number.`} /> : null}
      <ul className="flex flex-col gap-4">
        {results.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">
                  {r.item}
                  {r.model ? <span className="font-normal text-muted-foreground"> · {r.model}</span> : null}
                  {r.serialNo ? (
                    <>
                      {" · "}
                      <Link href={unitPath(r.serialNo)} className="font-mono text-primary underline">
                        {r.serialNo}
                      </Link>
                    </>
                  ) : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {r.customer}
                  {r.village ? ` (${r.village})` : ""}
                  {r.mobile ? ` · ${r.mobile}` : ""}
                </p>
                <p className="text-sm text-muted-foreground">
                  Sold {formatDate(r.invoiceDate)} by {r.firm} · invoice{" "}
                  {r.saleId ? (
                    <Link href={`/sales/${r.saleId}`} className="font-mono text-primary underline">
                      {r.invoiceNo}
                    </Link>
                  ) : (
                    <span className="font-mono">{r.invoiceNo}</span>
                  )}
                  {r.deliveryDate ? ` · delivered ${formatDate(r.deliveryDate)}` : ""}
                </p>
              </div>
              <span className={cn("rounded-full border px-2.5 py-0.5 text-sm font-medium", r.summary.state === "COVERED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : r.summary.state === "EXPIRED" ? "border-red-200 bg-red-50 text-red-700" : "border-amber-200 bg-amber-50 text-amber-900")}>
                {r.summary.text}
                {r.summary.state === "PARTLY" ? " (confirm with owner)" : ""}
              </span>
            </div>
            <WarrantyParts parts={r.parts} />
            <p className="text-xs text-muted-foreground">Warranty from the delivery date, {formatDate(r.startDate)} (confirm with owner).</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Claims open and claimed this year, for Owner and Accounts (warranty.claims). */
async function ClaimTiles() {
  const t = await claimTiles();
  if (!t) return null;
  return (
    <Link href="/warranty/claims" className="mb-5 grid gap-3 sm:grid-cols-2">
      <span className="rounded-2xl border bg-card p-4 hover:border-primary">
        <span className="block text-sm text-muted-foreground">Claims open</span>
        <span className="text-2xl font-semibold">{t.open}</span>
      </span>
      <span className="rounded-2xl border bg-card p-4 hover:border-primary">
        <span className="block text-sm text-muted-foreground">Claimed this year</span>
        <span className="text-2xl font-semibold">{formatINR(t.yearPaise)}</span>
      </span>
    </Link>
  );
}
