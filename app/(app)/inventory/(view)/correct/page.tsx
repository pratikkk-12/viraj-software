import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { StockCorrectionForm } from "@/components/corrections/stock-correction-form";
import { Skeleton } from "@/components/ui/skeleton";
import { stockCorrectionForm } from "@/lib/corrections-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Stock correction" };

export default function Page({ searchParams }: PageProps<"/inventory/correct">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/inventory/correct">["searchParams"] }) {
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const d = await stockCorrectionForm(one(q.firm));
  if (!d) return <p>No firm to correct stock in.</p>;
  const serials = one(q.serials)
    .split(",")
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
  const reason = one(q.reason);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Stock correction" description={`${d.firm.shortName} · units Lost or Found, or a quantity up or down, with a reason`} />
      <StockCorrectionForm data={d} initial={{ serials, reason: ["Damaged", "Lost", "Found", "Count difference"].includes(reason) ? (reason as "Lost") : null }} />
    </div>
  );
}
