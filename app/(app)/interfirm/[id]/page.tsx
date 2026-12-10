import { EinvoicePanel } from "@/components/einvoice/einvoice-panel";
import { CorrectionsPanel } from "@/components/corrections/corrections-panel";
import { EwbPanel } from "@/components/ewaybill/ewaybill-panel";
import { SavedTerms } from "@/components/terms/saved-terms";
import type { Metadata } from "next";
import { ArrowLeftRight, FileDown, PackageCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { DispatchPanel, PayChip, LinkChip, ReceivedChip } from "@/components/interfirm/interfirm-actions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { STATUS_WORDS, UnitStatusChip } from "@/components/units/unit-bits";
import { formatDate } from "@/lib/format";
import { getInterfirmSale } from "@/lib/interfirm-data";
import { formatINR, formatQty } from "@/lib/pricing";
import { unitPath } from "@/lib/serials";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Interfirm sale" };

export default function InterfirmSalePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const s = await getInterfirmSale((await params).id);
  if (!s) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.invoiceNo ?? "Interfirm sale"}
        description={`Interfirm sale · ${formatDate(s.invoiceDate)} · ${s.seller.shortName} → ${s.buyer.shortName}${s.cancelled ? ` · Cancelled${s.cancelled.by ? ` by ${s.cancelled.by}` : ""}: ${s.cancelled.reason}` : ""}`}
        actions={
          <>
            <Button asChild variant="outline">
              <a href={`/api/sales/${s.id}/pdf`} target="_blank" rel="noopener">
                <FileDown aria-hidden /> Invoice PDF
              </a>
            </Button>
            {s.canReceive && s.dispatch ? (
              <Button asChild>
                <Link href={`/interfirm/receive/${s.id}`}>
                  <PackageCheck aria-hidden /> Receive stock
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-sm font-medium">Interfirm</span>
          <LinkChip saleId={s.id} status={s.link.status} error={s.link.error} canRetry={s.canAct} />
          {s.dispatch ? <ReceivedChip got={s.progress.got} sent={s.progress.sent} /> : <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-sm font-medium text-amber-900">Not dispatched yet</span>}
          {s.pay ? <PayChip status={s.pay.status} /> : null}
          {s.pay && s.pay.status !== "Paid" ? <span className="text-sm text-muted-foreground">Still due {formatINR(s.pay.duePaise)}</span> : null}
        </div>
        {s.link.purchase ? (
          <p className="flex flex-wrap items-center gap-2">
            <ArrowLeftRight className="size-4 text-primary" aria-hidden />
            Linked purchase{" "}
            {s.link.purchase.canOpen ? (
              <Link href={`/inventory/purchases/${s.link.purchase.id}`} className="font-mono font-semibold text-primary underline">
                {s.link.purchase.purchaseNo}
              </Link>
            ) : (
              <span className="font-mono font-semibold">{s.link.purchase.purchaseNo}</span>
            )}{" "}
            in {s.buyer.shortName}
          </p>
        ) : null}
        {s.dispatch ? (
          <p className="text-sm text-muted-foreground">
            Dispatched {formatDate(s.dispatch.at.slice(0, 10))}
            {s.dispatch.deliveryNo ? ` · Delivery note ${s.dispatch.deliveryNo}` : ""}
            {s.dispatch.vehicleNo ? ` · Vehicle ${s.dispatch.vehicleNo}` : ""}
            {s.dispatch.driverName ? ` · Driver ${s.dispatch.driverName}` : ""}
          </p>
        ) : null}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {[
          ["Seller", s.seller],
          ["Buyer", s.buyer],
        ].map(([k, f]) => {
          const firm = f as typeof s.seller;
          return (
            <div key={k as string} className="rounded-2xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">{k as string}</p>
              <p className="font-semibold">{firm.legalName}</p>
              <p className="text-sm">{firm.address}</p>
              <p className="font-mono text-sm">{firm.gstin ?? "No GSTIN"}</p>
            </div>
          );
        })}
      </section>

      <ul className="flex flex-col gap-3">
        {s.lines.map((l) => (
          <li key={l.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">
                  {l.description}
                  {l.model ? <span className="font-normal text-muted-foreground"> · {l.model}</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatQty(l.qty)} {l.unit} × {formatINR(l.ratePaise)}
                  {l.discountPaise ? ` − ${formatINR(l.discountPaise)}` : ""} · GST {Number(l.gstPct)}%{l.hsn ? ` · HSN ${l.hsn}` : ""} · {l.received} of {Number(l.qty)} received
                </p>
              </div>
              <p className="font-semibold">{formatINR(l.totalPaise)}</p>
            </div>
            {l.units.length ? (
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {l.units.map((u) => (
                  <li key={u.serialNo}>
                    <Link href={unitPath(u.serialNo)} className="inline-flex items-center gap-2 rounded-full border bg-secondary py-0.5 pr-1 pl-2.5 font-mono text-sm hover:border-primary">
                      {u.serialNo}
                      <UnitStatusChip tone={u.received ? "green" : STATUS_WORDS[u.status].tone} text={u.received ? "Received" : STATUS_WORDS[u.status].text} className="text-xs" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>

      <section className="ml-auto w-full max-w-sm rounded-2xl border bg-card p-4 text-sm">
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

      {s.einv ? <EinvoicePanel data={s.einv} /> : null}
      <EwbPanel saleId={s.id} data={s.ewb} />
      <SavedTerms terms={s.terms} />
      <CorrectionsPanel saleId={s.id} invoiceNo={s.invoiceNo ?? ""} c={s.corrections} bankOptions={[]} />

      {s.canAct && !s.dispatch && !s.cancelled ? (
        s.einv && s.einv.status !== "DONE" ? (
          <p className="rounded-2xl border border-amber-300 bg-amber-50 p-4 font-medium text-amber-900">Make the e-invoice before dispatch.</p>
        ) : s.ewb.needed && s.ewb.blocksDispatch ? (
          <p className="rounded-2xl border border-amber-300 bg-amber-50 p-4 font-medium text-amber-900">Add the e-way bill number before dispatch.</p>
        ) : (
          <DispatchPanel saleId={s.id} buyer={s.buyer.shortName} />
        )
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
