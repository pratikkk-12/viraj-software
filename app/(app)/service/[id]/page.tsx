import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { MarkDone } from "@/components/service/mark-done";
import { VisitParts } from "@/components/service/visit-parts";
import { VisitResult } from "@/components/service/visit-result";
import { WarrantyParts } from "@/components/service/warranty-parts";
import { blobEnv } from "@/lib/blob";
import { formatDate } from "@/lib/format";
import { getVisit, markDoneChoices, markDoneParts } from "@/lib/service-data";

/** Reads who is signed in (and only their own visit for a service man), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Service visit" };

export default function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const v = await getVisit((await params).id);
  if (!v) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`${v.visitNo} · ${v.lastOutcome ?? v.statusLabel}`} description={`${v.type} · ${v.firm} · ${v.serviceMan} · planned ${formatDate(v.plannedDate)}`} />
      <section className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4 text-sm">
          <h2 className="mb-1 text-lg font-semibold">Customer</h2>
          <p className="text-base font-semibold">{v.customer.name}</p>
          {v.customer.mobile ? (
            <a href={`tel:${v.customer.mobile}`} className="text-primary underline-offset-2 hover:underline">
              {v.customer.mobile}
            </a>
          ) : null}
          <p className="text-muted-foreground">{[v.customer.village, v.customer.address].filter(Boolean).join(", ")}</p>
        </div>
        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4 text-sm">
          <h2 className="mb-1 text-lg font-semibold">Machine</h2>
          <p className="text-base font-semibold">{v.product ?? "Not given"}</p>
          {v.serialNo ? <p>Serial {v.serialNo}</p> : null}
          {v.deliveryDate ? (
            <p className="text-muted-foreground">
              Delivered {formatDate(v.deliveryDate)}
              {v.invoiceNo ? ` (${v.invoiceNo})` : ""}
            </p>
          ) : null}
        </div>
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4 text-sm">
        <h2 className="text-lg font-semibold">Complaint</h2>
        <p>{v.complaint}</p>
      </section>
      <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
        <h2 className="text-lg font-semibold">Warranty</h2>
        <WarrantyParts parts={v.warranty} />
      </section>
      {v.status === "DONE" ? <VisitParts visitId={v.id} p={v.parts} /> : null}
      {v.canMarkDone ? <MarkDone id={v.id} uploadEnv={blobEnv()} choices={await markDoneChoices()} parts={await markDoneParts(v.id)} /> : null}
      {v.attempts.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{v.status === "DONE" ? `Done on ${v.doneOn ? formatDate(v.doneOn) : ""}` : "Attempts"}</h2>
          {v.attempts.map((a) => (
            <div key={a.id} className={a.outcome === "DONE" ? "rounded-2xl border border-emerald-200 bg-emerald-50 p-4" : "rounded-2xl border bg-card p-4"}>
              <VisitResult outcome={a.outcome} workTiles={a.workTiles} photoFileId={a.photoFileId} voiceFileId={a.voiceFileId} notes={a.notes} at={a.at} by={a.by} />
            </div>
          ))}
        </section>
      ) : v.status === "DONE" ? (
        <section className="flex flex-col gap-1 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
          <h2 className="text-lg font-semibold">Done on {v.doneOn ? formatDate(v.doneOn) : ""}</h2>
          <p>{v.workDone}</p>
          {v.notes ? <p className="text-muted-foreground">{v.notes}</p> : null}
          {v.doneBy ? <p className="text-muted-foreground">Marked done by {v.doneBy}</p> : null}
        </section>
      ) : null}
    </div>
  );
}
