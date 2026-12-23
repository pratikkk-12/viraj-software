import type { Metadata } from "next";
import { ArrowLeft, Download, Eye, FileText, Phone, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { BookingPanel } from "@/components/money/booking-panel";
import { AddDocument, AddNote, EditCase, LinkPayment, StatusChips, UnlinkPayment } from "@/components/subsidy/case-actions";
import { SubsidyStatusChip } from "@/components/subsidy/status-chip";
import { Button } from "@/components/ui/button";
import { blobEnv } from "@/lib/blob";
import { formatFileSize } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";
import { unitPath } from "@/lib/serials";
import { getSubsidyCase } from "@/lib/subsidy-data";

/** Reads who is signed in (and only cases of their firms), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Subsidy case" };

export default function SubsidyCasePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <Body params={params} />
    </Suspense>
  );
}

const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const money = (p: number | null | undefined) => (p == null ? "—" : formatINRShort(p));

function Box({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-b py-1.5 last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const c = await getSubsidyCase((await params).id);
  if (!c) notFound();
  const dates: [string, string | null][] = [
    ["Applied on", c.appliedOn],
    ["Approved on", c.dates.approvedOn],
    ["Billed on", c.dates.billedOn],
    ["Documents submitted on", c.dates.docsSubmittedOn],
    ["Subsidy received on", c.dates.receivedOn],
    ["Closed on", c.dates.closedOn],
    ["Rejected on", c.dates.rejectedOn],
  ];
  return (
    <div className="flex flex-col gap-6">
      <Link href="/subsidy" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> All subsidy cases
      </Link>
      <PageHeader title={`${c.customer.name} · ${c.machine}`} description={`${c.caseNo} · ${c.firm} · ${c.scheme}${c.applicationNo ? ` · application ${c.applicationNo}` : ""}${c.fromOldBill ? " · started from an old bill" : ""}`} />

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <SubsidyStatusChip status={c.status} label={c.statusLabel} className="h-8 text-sm" />
          <span className="text-muted-foreground">
            {c.daysInStatus} day{c.daysInStatus === 1 ? "" : "s"} in this status
          </span>
        </div>
        {c.canManage ? <StatusChips caseId={c.id} status={c.status} billed={!!c.bill} /> : null}
        {c.status === "REJECTED" && c.rejectReason ? <p className="text-sm">Rejected: {c.rejectReason}</p> : null}
        <div className="flex flex-wrap gap-2">
          {c.canMakeSale && !c.otherFirm ? (
            <Button asChild size="lg">
              <Link href={`/sales/new?subsidy=${c.id}`}>
                <ShoppingCart aria-hidden /> Make the sale
              </Link>
            </Button>
          ) : null}
          {c.canManage ? <EditCase caseId={c.id} prices={c.prices} initial={{ scheme: c.scheme, applicationNo: c.applicationNo, appliedOn: c.appliedOn, approvedPaise: c.amounts?.approvedPaise ?? null, farmerReceivedPaise: c.amounts?.farmerReceivedPaise ?? null }} /> : null}
        </div>
        {c.canMakeSale && c.otherFirm ? <p className="text-sm text-amber-800 dark:text-amber-200">To make the sale, choose {c.firm} at the top of the screen first: the bill is made in the case&apos;s firm.</p> : null}
        {c.status === "APPROVED" && !c.bill ? <p className="text-sm text-muted-foreground">Make the sale opens Save and deliver with the farmer and machine filled in, and uses the booking amount. Saving moves the case to Machine billed.</p> : null}
        {c.status === "APPLIED" ? <p className="text-sm text-muted-foreground">Take the booking amount in the Booking amount box below, then Link payment ties it to this case.</p> : null}
        {c.status === "REJECTED" && c.booking?.firms[0]?.balancePaise ? <p className="text-sm text-amber-800 dark:text-amber-200">This farmer still has {formatINRShort(c.booking.firms[0].balancePaise)} of booking amount in {c.firm}. Refund it below, then Link payment ties the refund to this case.</p> : null}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Box title="Farmer">
          <p className="text-base font-semibold">
            <Link href={`/customers/${c.customer.id}`} className="text-primary underline-offset-2 hover:underline">
              {c.customer.name}
            </Link>
          </p>
          <p className="text-muted-foreground">{[c.customer.village, c.customer.taluka, c.customer.district].filter(Boolean).join(", ") || "Village not given"}</p>
          {c.customer.mobile ? (
            <Button asChild variant="outline" className="self-start">
              <a href={`tel:${c.customer.mobile}`}>
                <Phone aria-hidden /> {c.customer.mobile}
              </a>
            </Button>
          ) : null}
        </Box>
        <Box title="Machine and bill">
          <dl>
            <Row label="Machine">{c.machine}</Row>
            <Row label="Serial">
              {c.serialNo ? (
                <Link href={unitPath(c.serialNo)} className="font-mono text-primary underline-offset-2 hover:underline">
                  {c.serialNo}
                </Link>
              ) : (
                "Once billed"
              )}
            </Row>
            <Row label="Bill">
              {c.bill ? (
                <Link href={`/sales/${c.bill.id}`} className="text-primary underline-offset-2 hover:underline">
                  {c.bill.invoiceNo} · {formatDate(c.bill.date)}
                  {c.bill.cancelled ? " (cancelled)" : ""}
                </Link>
              ) : (
                "Not billed yet"
              )}
            </Row>
            {c.amounts ? (
              <>
                <Row label="Machine price (from the bill)">{money(c.amounts.machinePricePaise)}</Row>
                <Row label="Subsidy approved">{money(c.amounts.approvedPaise)}</Row>
                <Row label="Farmer says he received">{money(c.amounts.farmerReceivedPaise)}</Row>
              </>
            ) : null}
          </dl>
        </Box>
      </div>

      {c.box ? (
        <Box title="Money for this case" actions={c.canManage ? <LinkPayment caseId={c.id} /> : null}>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["Billed", c.box.billedPaise],
                ["Received (all modes)", c.box.receivedPaise],
                ["Refunded", c.box.refundedPaise],
                ["Balance", c.box.balancePaise],
              ] as const
            ).map(([label, p]) => (
              <div key={label} className={`rounded-xl border p-3 ${label === "Balance" ? "bg-secondary" : ""}`}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">{formatINRShort(p)}</dd>
              </div>
            ))}
          </dl>
          {c.money.length ? (
            <ul className="flex flex-col divide-y">
              {c.money.map((m) => (
                <li key={m.linkId} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <span className="flex min-w-0 flex-col">
                    <Link href={m.href} className="font-medium text-primary underline-offset-2 hover:underline">
                      {m.kind === "BOOKING" ? "Booking amount" : m.kind === "REFUND" ? "Refund" : "Receipt"} {m.no}
                    </Link>
                    <span className="text-muted-foreground">
                      {formatDate(m.date)} · {m.lines.map((l) => `${l.mode} ${formatINRShort(l.amountPaise)}${l.reference ? ` (${l.reference})` : ""}`).join(" + ")}
                      {m.reversed ? " · reversed, not counted" : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className={`font-semibold tabular-nums ${m.reversed ? "line-through opacity-60" : ""}`}>
                      {m.kind === "REFUND" ? "−" : ""}
                      {formatINRShort(m.amountPaise)}
                    </span>
                    {c.canManage ? <UnlinkPayment caseId={c.id} linkId={m.linkId} label={`${m.kind === "REFUND" ? "refund" : "receipt"} ${m.no}`} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No payments linked yet. Booking amounts, receipts and refunds are made in the usual screens; Link payment ties them to this case.</p>
          )}
        </Box>
      ) : null}

      {c.booking ? <BookingPanel customerId={c.customer.id} {...c.booking} /> : null}

      <Box title="Documents">
        {c.docs.length ? (
          <ul className="flex flex-col divide-y">
            {c.docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex min-w-0 items-start gap-2">
                  <FileText className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium">{d.label}</span>
                    <span className="break-all text-muted-foreground">
                      {d.fileName} · {formatFileSize(d.size)} · {d.by ?? "—"}, {when(d.at)}
                    </span>
                  </span>
                </span>
                <span className="flex gap-1">
                  <Button asChild variant="outline" size="sm">
                    <a href={`/api/files/${d.fileId}`} target="_blank" rel="noreferrer">
                      <Eye aria-hidden /> View
                    </a>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={`/api/files/${d.fileId}?download=1`}>
                      <Download aria-hidden /> Download
                    </a>
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No documents yet: approval letter, bill copy, the farmer&apos;s bank proof, photos.</p>
        )}
        {c.canManage ? <AddDocument caseId={c.id} uploadEnv={blobEnv()} /> : null}
      </Box>

      <div className="grid gap-4 md:grid-cols-2">
        <Box title="Dates">
          <dl>
            {dates
              .filter(([, d]) => d)
              .map(([label, d]) => (
                <Row key={label} label={label}>
                  {formatDate(d)}
                </Row>
              ))}
          </dl>
        </Box>
        <Box title="Notes">
          {c.canManage ? <AddNote caseId={c.id} /> : null}
          {c.notes.length ? (
            <ul className="flex flex-col divide-y">
              {c.notes.map((n) => (
                <li key={n.id} className="py-2">
                  <p className="whitespace-pre-wrap">{n.text}</p>
                  <p className="text-xs text-muted-foreground">
                    {n.by ?? "—"}, {when(n.at)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No notes yet.</p>
          )}
        </Box>
      </div>

      <Box title="History">
        <ul className="flex flex-col divide-y">
          {c.history.map((h) => (
            <li key={h.id} className="py-2">
              <p>{h.text}</p>
              <p className="text-xs text-muted-foreground">
                {h.by ?? "—"}, {when(h.at)}
              </p>
            </li>
          ))}
        </ul>
      </Box>
    </div>
  );
}
