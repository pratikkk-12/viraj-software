import type { Metadata } from "next";
import { FileDown } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { ClaimActions } from "@/components/service/claim-actions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getClaim } from "@/lib/claims-data";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Claim to the maker" };

export default function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const c = await getClaim((await params).id);
  if (!c) notFound();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={c.claimNo}
        description={`${c.statusLabel} · ${formatDate(c.claimDate)} · ${c.firm.shortName} · visit ${c.visitNo}`}
        actions={
          <Button asChild variant="outline">
            <a href={`/api/claims/${c.id}/pdf`} target="_blank" rel="noopener">
              <FileDown aria-hidden /> Claim PDF
            </a>
          </Button>
        }
      />
      <section className="grid gap-3 rounded-2xl border bg-card p-4 text-sm sm:grid-cols-2">
        <p>
          <span className="text-muted-foreground">Maker</span>
          <br />
          <strong>{c.maker?.name ?? "Not known"}</strong>
        </p>
        <p>
          <span className="text-muted-foreground">Unit</span>
          <br />
          <strong>
            {c.item ?? ""} {c.model ? `(${c.model})` : ""} {c.serialNo ?? ""}
          </strong>
        </p>
        <p>
          <span className="text-muted-foreground">Delivered</span>
          <br />
          <strong>{c.deliveryDate ? formatDate(c.deliveryDate) : "—"}</strong>
        </p>
        <p className="sm:col-span-2">
          <span className="text-muted-foreground">Problem</span>
          <br />
          {c.problem}
        </p>
      </section>
      <section className="rounded-2xl border bg-card p-4">
        <h2 className="mb-2 text-lg font-semibold">Parts replaced</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {c.parts.map((p, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>
                {Number(p.qty)} × {p.name}
              </span>
              <span>{formatINR(p.costPaise)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-right font-semibold">Total cost {formatINR(c.totalCostPaise)}</p>
        {c.status === "SETTLED" ? (
          <p className="mt-2 font-semibold text-emerald-800">
            Settled: credit from the maker {formatINR(c.creditPaise ?? 0)}
            {c.makerCreditNoteNo ? ` (credit note ${c.makerCreditNoteNo})` : ""}
          </p>
        ) : null}
      </section>
      <ClaimActions id={c.id} status={c.status} costPaise={c.totalCostPaise} />
    </div>
  );
}
