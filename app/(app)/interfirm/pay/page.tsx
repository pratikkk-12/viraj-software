import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { PayFirmForm } from "@/components/money/pay-firm-form";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { interfirmPayForm } from "@/lib/money-data";
import { modeLabel } from "@/lib/payment-modes";
import { formatINR } from "@/lib/pricing";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Pay another firm" };

export default function Page() {
  return (
    <>
      <PageHeader title="Pay another firm" description="The money goes against that firm's open interfirm bills, oldest first. Both firms are updated together." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const d = await interfirmPayForm();
  if (!d.payer) return <p className="rounded-2xl border bg-card p-4">Choose one firm at the top (not All firms): the firm that is paying.</p>;
  return (
    <div className="flex flex-col gap-6">
      <PayFirmForm payer={d.payer} firms={d.firms} />
      {d.payments.length ? (
        <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
          <h2 className="text-lg font-semibold">Recent interfirm payments</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {d.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 last:border-b-0">
                <span>
                  <span className="font-mono font-semibold">{p.paymentNo}</span> · {formatDate(p.paidOn)} · {p.from} → {p.to} · {modeLabel(p.mode)}
                  {p.reference ? ` · ${p.reference}` : ""}
                  <span className="block text-muted-foreground">For {p.bills.join(", ")}{p.by ? ` · by ${p.by}` : ""}</span>
                </span>
                <span className="font-semibold">{formatINR(p.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
