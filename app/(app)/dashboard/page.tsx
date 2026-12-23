import type { Metadata } from "next";
import { ArrowLeftRight, Boxes, Construction, HandCoins, Hourglass, IndianRupee, PackageCheck, ReceiptIndianRupee, ShoppingBag, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { SalesChart, StockChart } from "@/components/dealer/dashboard-charts";
import { Skeleton } from "@/components/ui/skeleton";
import { dashboardFilters, getDashboard } from "@/lib/dealer-data";
import { dashboardEnquiries } from "@/lib/enquiries-data";
import { STATUS_SHORT, SUBSIDY_STATUSES } from "@/lib/subsidy";
import { subsidyDashboard } from "@/lib/subsidy-data";
import { formatDate } from "@/lib/format";
import { SALARIES_NOT_INCLUDED } from "@/lib/payroll";
import { formatINR, formatQty } from "@/lib/pricing";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Firm dashboard" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function DashboardPage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="dashboard.view" area="the Firm dashboard">
      <Suspense fallback={<Skeleton className="h-[40rem] rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

function Card({ icon: Icon, label, value, note }: { icon: typeof ShoppingBag; label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="size-4 text-primary" aria-hidden /> {label}
      </span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
    </div>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const f = await dashboardFilters(await searchParams);
  const [d, enq, sub] = await Promise.all([getDashboard(f), dashboardEnquiries(), subsidyDashboard()]);
  const c = d.cards;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Firm dashboard" description={`${d.firmName} · ${formatDate(f.from)} to ${formatDate(f.to)}. Change the firm at the top of the screen.`} />
      <form className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-3" action="/dashboard">
        <label className="flex flex-col gap-1 text-sm font-medium">
          From
          <input type="date" name="from" defaultValue={f.from} className="h-10 rounded-lg border bg-card px-2" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          To
          <input type="date" name="to" defaultValue={f.to} className="h-10 rounded-lg border bg-card px-2" />
        </label>
        <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">
          Show
        </button>
      </form>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Summary">
        <Card icon={ShoppingBag} label="Retail sales" value={formatINR(c.retailPaise)} note="Customer sales, with GST" />
        <Card icon={Wallet} label="Received" value={formatINR(c.receivedCashPaise + c.receivedUpiPaise + c.receivedBankPaise)} note={`Cash ${formatINR(c.receivedCashPaise)} · UPI ${formatINR(c.receivedUpiPaise)} · Bank ${formatINR(c.receivedBankPaise)}`} />
        <Card icon={Hourglass} label="Balance due from customers" value={formatINR(c.balanceDuePaise)} note={c.balanceDueBills ? `On ${c.balanceDueBills} bill${c.balanceDueBills === 1 ? "" : "s"} (all dates)` : "Every bill is fully paid"} />
        {c.interfirmPaise != null ? <Card icon={ArrowLeftRight} label="Interfirm sales" value={formatINR(c.interfirmPaise)} note="Between your firms, shown separately" /> : null}
        <Card icon={PackageCheck} label="Units sold" value={String(c.unitsSold)} note="Units with serial numbers, to customers" />
        <Card icon={Boxes} label="Stock available" value={`${c.unitsAvailable} units`} note={c.stockValuePaise != null ? `Worth ${formatINR(c.stockValuePaise)} at cost` : "Units with serial numbers"} />
        <Card icon={Truck} label="Stock in transit" value={`${c.unitsInTransit} units`} note="Sent between firms, not yet received" />
        {c.interfirmOwedPaise != null ? <Card icon={IndianRupee} label="Interfirm balances" value={formatINR(c.interfirmOwedPaise)} note="Owed between firms (from finalised interfirm invoices)" /> : null}
        <Card
          icon={ReceiptIndianRupee}
          label="Expenses this month"
          value={formatINR(c.expensesMonthPaise)}
          note={`${c.expensesPendingCount ? `${c.expensesPendingCount} waiting for approval (${formatINR(c.expensesPendingPaise)})` : "None waiting for approval"}${c.salariesHidden ? `. ${SALARIES_NOT_INCLUDED}` : ""}`}
        />
        {c.crane && (c.crane.jobs || c.crane.incomePaise) ? <Card icon={Construction} label="Crane income" value={formatINR(c.crane.incomePaise)} note={`${c.crane.jobs} job${c.crane.jobs === 1 ? "" : "s"} in these dates, not part of sales${c.crane.duePaise ? `. Balance due ${formatINR(c.crane.duePaise)}` : ""}`} /> : null}
        {c.advancesMonthPaise != null ? <Card icon={HandCoins} label="Advances given this month" value={formatINR(c.advancesMonthPaise)} note="Not an expense: employees pay them back from salary" /> : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="mb-1 text-lg font-semibold">Sales by month</h2>
          <p className="mb-3 text-sm text-muted-foreground">{d.interfirm ? "Retail and interfirm, invoice totals with GST." : "Customer sales, invoice totals with GST."}</p>
          <SalesChart rows={d.byMonth.map((m) => ({ label: m.month, retail: m.retail, interfirm: m.interfirm }))} by="month" interfirm={d.interfirm} />
        </section>
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="mb-1 text-lg font-semibold">{d.group ? "Sales by firm" : "Stock"}</h2>
          {d.group ? (
            <>
              <p className="mb-3 text-sm text-muted-foreground">{d.interfirm ? "Retail and interfirm, in this period." : "Customer sales, in this period."}</p>
              <SalesChart rows={d.byFirm.map((x) => ({ label: x.firm, retail: x.retail, interfirm: x.interfirm }))} by="firm" interfirm={d.interfirm} />
            </>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted-foreground">Units with serial numbers: available and in transit.</p>
              <StockChart rows={d.stockByFirm} />
            </>
          )}
        </section>
        {d.group ? (
          <section className="rounded-2xl border bg-card p-4">
            <h2 className="mb-1 text-lg font-semibold">Stock by firm</h2>
            <p className="mb-3 text-sm text-muted-foreground">Units with serial numbers: available and in transit.</p>
            <StockChart rows={d.stockByFirm} />
          </section>
        ) : null}
        {sub && sub.total ? (
          <section className="rounded-2xl border bg-card p-4" aria-label="Subsidy cases">
            <h2 className="mb-1 text-lg font-semibold">
              <Link href="/subsidy" className="underline-offset-4 hover:underline">
                Subsidy cases
              </Link>
            </h2>
            <p className="mb-3 text-sm text-muted-foreground">All cases of the firms on screen, by where they stand now.</p>
            {sub.approvedNotBilled ? (
              <Link href="/subsidy?status=APPROVED" className="mb-3 flex min-h-11 items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                Approved but not billed <span className="text-lg tabular-nums">{sub.approvedNotBilled}</span>
              </Link>
            ) : null}
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {SUBSIDY_STATUSES.map((st) => (
                <li key={st}>
                  <Link href={`/subsidy?status=${st}`} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 text-sm hover:border-primary/40">
                    <span>{STATUS_SHORT[st]}</span>
                    <span className="font-semibold tabular-nums">{sub.counts[st]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {enq ? (
          <section className="rounded-2xl border bg-card p-4">
            <h2 className="mb-1 text-lg font-semibold">Enquiries this month</h2>
            <p className="mb-3 text-sm text-muted-foreground">
              {enq.created} new · {enq.won} won · {enq.lost} lost. Won % = won out of won and lost.
            </p>
            {enq.bySource.length ? (
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="pb-2 font-medium">Source</th>
                    <th className="pb-2 text-right font-medium">New</th>
                    <th className="pb-2 text-right font-medium">Won</th>
                    <th className="pb-2 text-right font-medium">Won %</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {enq.bySource.map((s) => (
                    <tr key={s.source}>
                      <td className="py-2">{s.source}</td>
                      <td className="py-2 text-right tabular-nums">{s.created}</td>
                      <td className="py-2 text-right tabular-nums">{s.won}</td>
                      <td className="py-2 text-right tabular-nums">{s.wonPct == null ? "—" : `${s.wonPct}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-muted-foreground">No enquiries this month yet.</p>
            )}
          </section>
        ) : null}
        {d.interfirm ? (
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="mb-3 text-lg font-semibold">Interfirm balances</h2>
          {d.owed.length ? (
            <ul className="flex flex-col gap-2">
              {d.owed.map((o) => (
                <li key={`${o.debtor}-${o.creditor}`} className="flex justify-between gap-3 rounded-xl border px-3 py-2">
                  <span>
                    <strong>{o.debtor}</strong> owes <strong>{o.creditor}</strong>
                  </span>
                  <span className="font-semibold tabular-nums">{formatINR(o.paise)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing owed between firms.</p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">From finalised interfirm invoices. Settlement comes with Firm accounts &amp; ledgers (coming soon).</p>
        </section>
        ) : null}
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="mb-3 text-lg font-semibold">Top products</h2>
          {d.top.length ? (
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">Product</th>
                  <th className="pb-2 text-right font-medium">Sold</th>
                  <th className="pb-2 text-right font-medium">Before GST</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {d.top.map((t) => (
                  <tr key={`${t.item}-${t.model}`}>
                    <td className="py-2">
                      {t.item}
                      {t.model ? <span className="text-muted-foreground"> · {t.model}</span> : null}
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatQty(t.qty)}</td>
                    <td className="py-2 text-right tabular-nums">{formatINR(t.taxablePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted-foreground">No customer sales in this period.</p>
          )}
        </section>
      </div>
      <details className="rounded-2xl border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-medium">Chart figures as a table</summary>
        <table className="mt-3 w-full">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="pb-2 font-medium">Month</th>
              <th className="pb-2 text-right font-medium">Retail</th>
              {d.interfirm ? <th className="pb-2 text-right font-medium">Interfirm</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y">
            {d.byMonth.map((m) => (
              <tr key={m.month}>
                <td className="py-1.5">{m.month}</td>
                <td className="py-1.5 text-right tabular-nums">{formatINR(m.retail)}</td>
                {d.interfirm ? <td className="py-1.5 text-right tabular-nums">{formatINR(m.interfirm)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
