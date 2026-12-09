import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { PaymentPanel } from "@/components/sales/payment-panel";
import { getCraneJob } from "@/lib/crane-data";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";

/** Reads who is signed in (and only firms they may use), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Crane job" };

export default function CraneJobPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const j = await getCraneJob((await params).id);
  if (!j) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`${j.jobNo} · ${formatINRShort(j.amountPaise)}`} description={`${j.crane}${j.vehicleNo ? ` (${j.vehicleNo})` : ""} · ${j.firm} · ${formatDate(j.date)} · not a GST bill`} />
      <section className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4 text-sm">
          <h2 className="mb-1 text-lg font-semibold">Party</h2>
          <p className="text-base font-semibold">{j.party}</p>
          {j.mobile ? (
            <a href={`tel:${j.mobile}`} className="text-primary underline-offset-2 hover:underline">
              {j.mobile}
            </a>
          ) : null}
          {j.place ? <p className="text-muted-foreground">{j.place}</p> : null}
        </div>
        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4 text-sm">
          <h2 className="mb-1 text-lg font-semibold">Work</h2>
          <p>{j.workDone}</p>
          <p className="text-muted-foreground">{j.isFixed ? `Fixed ${formatINRShort(j.ratePaise)}` : `${j.qty} × ${formatINRShort(j.ratePaise)} = ${formatINRShort(j.amountPaise)}`}</p>
          {j.operator ? <p className="text-muted-foreground">Operator: {j.operator}</p> : null}
          {j.notes ? <p className="text-muted-foreground">{j.notes}</p> : null}
          {j.photoFileId ? (
            <a href={`/api/files/${j.photoFileId}`} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">
              See the photo
            </a>
          ) : null}
        </div>
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4 text-sm">
        <h2 className="text-lg font-semibold">Payments</h2>
        <p>
          Received {formatINRShort(j.paidPaise)} · {j.duePaise > 0 ? <span className="font-medium text-amber-700">Balance due {formatINRShort(j.duePaise)}</span> : <span className="font-medium text-emerald-700">Fully paid</span>}
        </p>
        {j.receipts.length ? (
          <ul className="flex flex-col divide-y">
            {j.receipts.map((r) => (
              <li key={r.id} className="py-2">
                <span className="font-medium">
                  {r.receiptNo} · {formatDate(r.receivedOn)} · {formatINRShort(r.totalPaise)}
                </span>
                <span className="block text-muted-foreground">{r.lines.map((l) => `${l.modeLabel} ${formatINRShort(l.amountPaise)}${l.bank ? ` (${l.bank})` : ""}${l.reference ? ` ${l.reference}` : ""}`).join(" + ")}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      {j.canReceive && j.duePaise > 0 ? <PaymentPanel craneJobId={j.id} leftPaise={j.duePaise} bankOptions={j.bankOptions} /> : null}
    </div>
  );
}
