import { irnOfPurchase } from "@/lib/einvoice-data";
import { SAMPLE_LABEL } from "@/lib/einvoice";
import type { Metadata } from "next";
import { ArrowLeftRight, FileText, Printer } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { formatINR, formatQty } from "@/lib/pricing";
import { getPurchase } from "@/lib/units-data";
import { unitPath } from "@/lib/serials";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Purchase" };

export default function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const p = await getPurchase((await params).id);
  if (!p) notFound();
  const units = p.lines.reduce((a, l) => a + l.serials.length, 0);
  const labels = (size: string) => `/api/labels/units?${new URLSearchParams({ purchase: p.id, size })}`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.purchaseNo}
        description={`${p.supplier ? `From ${p.supplier.name}` : p.sellerFirm ? `Interfirm purchase from ${p.sellerFirm.shortName}` : ""} · ${formatDate(p.date)} · ${p.firm.shortName}`}
        actions={
          units ? (
            <>
              <Button asChild>
                <a href={labels("thermal")} target="_blank" rel="noopener">
                  <Printer aria-hidden /> Labels 50 × 25 mm
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={labels("a4")} target="_blank" rel="noopener">
                  <Printer aria-hidden /> Labels A4
                </a>
              </Button>
            </>
          ) : null
        }
      />
      {p.source ? (
        <p className="flex flex-wrap items-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sky-900">
          <ArrowLeftRight className="size-5" aria-hidden />
          Created from {p.source.canOpen ? <Link className="font-semibold underline" href={`/interfirm/${p.source.id}`}>{p.source.invoiceNo}</Link> : <strong>{p.source.invoiceNo}</strong>} dated {formatDate(p.source.invoiceDate)}
        </p>
      ) : null}
      {p.source ? <SourceIrn purchaseId={p.id} /> : null}
      <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <div>
          <p className="text-sm text-muted-foreground">Supplier&apos;s invoice</p>
          <p className="font-medium">
            {p.supplierInvoiceNo ?? "—"} {p.supplierInvoiceDate ? `dated ${formatDate(p.supplierInvoiceDate)}` : ""}
          </p>
          {p.fileId ? (
            <a href={`/api/files/${p.fileId}`} target="_blank" rel="noopener" className="mt-1 inline-flex items-center gap-1.5 text-sm text-primary underline">
              <FileText className="size-4" aria-hidden /> View bill
            </a>
          ) : null}
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Bought by</p>
          <p className="font-medium">{p.firm.legalName}</p>
          <p className="text-sm text-muted-foreground">{p.firm.gstin ?? "No GSTIN"}</p>
        </div>
      </section>
      <ul className="flex flex-col gap-3">
        {p.lines.map((l) => (
          <li key={l.lineNo} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">
                  {l.description}
                  {l.model ? <span className="font-normal text-muted-foreground"> · {l.model}</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatQty(l.qty)} {l.unit}
                  {l.ratePaise != null ? ` × ${formatINR(l.ratePaise)}` : ""}
                  {l.discountPaise ? ` − ${formatINR(l.discountPaise)} discount` : ""} · GST {Number(l.gstPct)}%{l.hsn ? ` · HSN ${l.hsn}` : ""}
                </p>
              </div>
              {l.totalPaise != null ? <p className="font-semibold">{formatINR(l.totalPaise)}</p> : null}
            </div>
            {l.serials.length ? (
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {l.serials.map((s) => (
                  <li key={s}>
                    <Link href={unitPath(s)} className="inline-block rounded-full border bg-secondary px-2.5 py-0.5 font-mono text-sm hover:border-primary">
                      {s}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      {p.totals.total != null ? (
        <section className="ml-auto w-full max-w-sm rounded-2xl border bg-card p-4 text-sm">
          <Row label="Taxable value" value={formatINR(p.totals.taxable)} />
          {p.intraState ? (
            <>
              <Row label="CGST" value={formatINR(p.totals.cgst)} />
              <Row label="SGST" value={formatINR(p.totals.sgst)} />
            </>
          ) : (
            <Row label="IGST" value={formatINR(p.totals.igst)} />
          )}
          {p.totals.roundOff ? <Row label="Round off" value={formatINR(p.totals.roundOff)} /> : null}
          <Row label="Total" value={formatINR(p.totals.total)} strong />
        </section>
      ) : null}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className={`flex justify-between gap-4 py-1 ${strong ? "border-t pt-2 text-base font-semibold" : ""}`}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span>{value}</span>
    </p>
  );
}

/** The e-invoice of the interfirm sale this purchase was created from (the same IRN in both firms). */
async function SourceIrn({ purchaseId }: { purchaseId: string }) {
  const e = await irnOfPurchase(purchaseId);
  if (!e?.irn) return null;
  return (
    <p className="break-all rounded-2xl border bg-card p-4 text-sm">
      {e.sample ? <span className="mr-2 font-semibold text-red-700">{SAMPLE_LABEL}.</span> : null}
      E-invoice number (IRN): <span className="font-mono text-xs">{e.irn}</span>
      {e.ackNo ? ` · Acknowledgement number ${e.ackNo}` : ""}
    </p>
  );
}
