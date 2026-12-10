import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { listClaims } from "@/lib/claims-data";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Claims to the maker" };

export default function ClaimsPage() {
  return (
    <>
      <PageHeader title="Claims to the maker" description="Parts replaced free under warranty, claimed back from the maker. Make a claim from a done service visit." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const rows = await listClaims();
  if (!rows.length) return <EmptyState icon={ShieldCheck} title="No claims yet" description="Open a done service visit with Free (warranty) parts and tap Make claim." />;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/warranty/claims/${r.id}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary sm:flex-row sm:items-center sm:gap-4">
            <span className="min-w-0 flex-1">
              <span className="font-mono font-semibold">{r.claimNo}</span>
              <span className="block text-sm text-muted-foreground">
                {formatDate(r.date)} · {r.firm} · {r.maker ?? "Maker not known"} · {r.item ?? ""} {r.serialNo ?? ""}
              </span>
            </span>
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-sm font-semibold">{r.statusLabel}</span>
            <span className="font-semibold sm:w-32 sm:text-right">{formatINR(r.costPaise)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
