import type { Metadata } from "next";
import { FileSpreadsheet, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { NEW_MODES, OLD_MODES, PAYMENT_MODES } from "@/lib/payment-modes";
import { formatINR } from "@/lib/pricing";
import { listPaymentsReceived, paymentFilters } from "@/lib/receipts-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Payments received" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function PaymentsReceivedPage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm={["payments.receive", "money.sale_prices"]} area="payments received">
      <PageHeader title="Payments received" description="Every receipt line of the firm on screen, by payment mode and bank account." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const f = await paymentFilters(await searchParams);
  const d = await listPaymentsReceived(f);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="flex flex-col gap-4">
      <form action="/sales/payments" className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-4 md:grid-cols-5">
        <label className="flex flex-col gap-1 text-sm font-medium">
          From
          <input type="date" name="from" defaultValue={f.from} className="h-11 rounded-xl border bg-card px-3 text-base" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          To
          <input type="date" name="to" defaultValue={f.to} className="h-11 rounded-xl border bg-card px-3 text-base" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Payment mode
          <select name="mode" defaultValue={f.mode} className="h-11 min-w-0 rounded-xl border bg-card px-3 text-base">
            <option value="">All modes</option>
            {NEW_MODES.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_MODES[m].label}
              </option>
            ))}
            {Object.entries(OLD_MODES).map(([m, v]) => (
              <option key={m} value={m}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Bank account
          <select name="bank" defaultValue={f.bank} className="h-11 min-w-0 rounded-xl border bg-card px-3 text-base">
            <option value="">All accounts</option>
            {d.banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <div className="col-span-2 flex items-end gap-2 md:col-span-1">
          <Button type="submit" className="h-11 flex-1">
            Show
          </Button>
          <Button asChild variant="outline" className="h-11">
            <a href={`/api/sales/payments/export?${qs}`}>
              <FileSpreadsheet aria-hidden /> Excel
            </a>
          </Button>
        </div>
      </form>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">Received · {d.firmName}</p>
          <p className="text-xl font-semibold">{formatINR(d.totalPaise)}</p>
        </div>
        {d.byGroup.map((g) => (
          <div key={g.group} className="rounded-2xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{g.group === "Bank" ? "Bank (RTGS + NEFT)" : g.group}</p>
            <p className="text-xl font-semibold">{formatINR(g.paise)}</p>
          </div>
        ))}
      </section>
      {d.byMode.length ? (
        <p className="text-sm text-muted-foreground">
          By mode: {d.byMode.map((m) => `${m.label} ${formatINR(m.paise)}`).join(" · ")}
        </p>
      ) : null}

      {!d.rows.length ? (
        <EmptyState icon={Wallet} title="No payments in these dates" description="Try a wider date range, or another mode or bank account." />
      ) : (
        <ul className="flex flex-col gap-2">
          {d.rows.map((r, i) => (
            <li key={`${r.receiptId}-${i}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:gap-4">
              <span className="min-w-0 flex-1">
                <a href={`/api/receipts/${r.receiptId}/pdf`} target="_blank" rel="noopener" className="font-mono font-semibold text-primary underline">
                  {r.receiptNo}
                </a>
                <span className="block text-sm text-muted-foreground">
                  {formatDate(r.date)} · {r.customer ?? "—"}
                  {r.billNo ? (
                    <>
                      {r.saleId ? " · bill " : " · "}
                      {d.canOpenBills && r.saleId ? (
                        <Link href={`/sales/${r.saleId}`} className="underline">
                          {r.billNo}
                        </Link>
                      ) : d.canOpenCrane && r.craneJobId ? (
                        <Link href={`/crane/${r.craneJobId}`} className="underline">
                          {r.billNo}
                        </Link>
                      ) : (
                        r.billNo
                      )}
                    </>
                  ) : null}
                </span>
              </span>
              <span className="text-sm">
                {r.modeLabel}
                {r.bank ? ` · ${r.bank}` : ""}
                {r.reference ? ` · ${r.reference}` : ""} · {r.firm}
              </span>
              <span className="font-semibold sm:w-32 sm:text-right">{formatINR(r.amountPaise)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
