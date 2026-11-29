import type { Metadata } from "next";
import { FileDown, Printer, Undo2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { PaymentPanel } from "@/components/sales/payment-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WarrantyParts } from "@/components/units/warranty-parts";
import { formatDate } from "@/lib/format";
import { formatINR, formatQty } from "@/lib/pricing";
import { getSale } from "@/lib/sales-data";
import { unitPath } from "@/lib/serials";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Sale" };

const MODES: Record<string, string> = { CASH: "Cash", UPI: "UPI", BANK: "Bank transfer", CHEQUE: "Cheque" };

export default function SalePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const s = await getSale((await params).id);
  if (!s) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.invoiceNo}
        description={`Tax invoice · ${formatDate(s.invoiceDate)} · ${s.firm.shortName}`}
        actions={
          <>
            <Button asChild>
              <a href={`/api/sales/${s.id}/pdf`} target="_blank" rel="noopener">
                <Printer aria-hidden /> Print invoice
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`/api/sales/${s.id}/pdf?download=1`}>
                <FileDown aria-hidden /> Download
              </a>
            </Button>
            <Button variant="outline" disabled title="Coming soon: Corrections, returns & credit notes">
              <Undo2 aria-hidden /> Correct / return (coming soon)
            </Button>
          </>
        }
      />
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">Customer</p>
          {s.customerId ? (
            <Link href={`/customers/${s.customerId}`} className="font-semibold text-primary hover:underline">
              {s.buyer?.name}
            </Link>
          ) : (
            <p className="font-semibold">{s.buyer?.name}</p>
          )}
          <p className="text-sm">{[s.buyer?.mobile, s.buyer?.village].filter(Boolean).join(" · ")}</p>
          {s.buyer?.gstin ? <p className="font-mono text-sm">{s.buyer.gstin}</p> : null}
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">Delivered</p>
          <p className="font-semibold">{s.delivery.date ? formatDate(s.delivery.date) : "—"}</p>
          <p className="text-sm">
            {s.delivery.no ? `Delivery note ${s.delivery.no}` : ""}
            {s.delivery.by ? ` · by ${s.delivery.by}` : ""}
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">Payment</p>
          <p className="font-semibold">{s.leftPaise <= 0 ? "Paid in full" : s.paidPaise ? `${formatINR(s.leftPaise)} left` : "Not paid yet"}</p>
          <p className="text-sm">Sold by {s.createdByName ?? "—"}</p>
        </div>
      </section>

      <ul className="flex flex-col gap-3">
        {s.lines.map((l) => (
          <li key={l.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">
                  {l.description}
                  {l.model ? <span className="font-normal text-muted-foreground"> · {l.model}</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatQty(l.qty)} {l.unit} × {formatINR(l.ratePaise)}
                  {l.discountPaise ? ` − ${formatINR(l.discountPaise)} discount` : ""} · GST {Number(l.gstPct)}%{l.hsn ? ` · HSN ${l.hsn}` : ""}
                </p>
              </div>
              <p className="font-semibold">{formatINR(l.totalPaise)}</p>
            </div>
            {l.warranty.map((w) => (
              <div key={w.serialNo ?? "line"} className="flex flex-col gap-2">
                {w.serialNo ? (
                  <p className="text-sm">
                    Serial no.{" "}
                    <Link href={unitPath(w.serialNo)} className="font-mono font-semibold text-primary underline">
                      {w.serialNo}
                    </Link>{" "}
                    · warranty from {formatDate(w.startDate)} · <strong>{w.summary.text}</strong>
                    {w.summary.state === "PARTLY" ? <span className="text-muted-foreground"> (confirm with owner)</span> : null}
                  </p>
                ) : null}
                <WarrantyParts parts={w.parts} />
              </div>
            ))}
            {!l.warranty.length && l.serials.length ? <p className="font-mono text-sm">{l.serials.join(", ")}</p> : null}
          </li>
        ))}
      </ul>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border bg-card p-4 text-sm">
          <h2 className="mb-2 text-lg font-semibold">Payments</h2>
          {s.payments.length ? (
            <ul className="flex flex-col gap-1.5">
              {s.payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-3">
                  <span>
                    {formatDate(p.receivedOn)} · {MODES[p.mode] ?? p.mode}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                  <span className="font-medium">{formatINR(p.amountPaise)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No payment recorded yet.</p>
          )}
        </section>
        <section className="rounded-2xl border bg-card p-4 text-sm">
          <Row label="Taxable value" value={formatINR(s.totals.taxable)} />
          {s.intraState ? (
            <>
              <Row label="CGST" value={formatINR(s.totals.cgst)} />
              <Row label="SGST" value={formatINR(s.totals.sgst)} />
            </>
          ) : (
            <Row label="IGST" value={formatINR(s.totals.igst)} />
          )}
          {s.totals.roundOff ? <Row label="Round off" value={formatINR(s.totals.roundOff)} /> : null}
          <Row label="Invoice total" value={formatINR(s.totals.total)} strong />
        </section>
      </div>
      {s.canPay && s.leftPaise > 0 ? <PaymentPanel saleId={s.id} leftPaise={s.leftPaise} /> : null}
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
