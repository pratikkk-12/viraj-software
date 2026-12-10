import type { Metadata } from "next";
import { Plus, ShoppingBag, Wallet, Clock } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Can } from "@/components/auth/permissions-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";
import { listSales } from "@/lib/sales-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Sales" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function SalesPage({ searchParams }: { searchParams: Sp }) {
  return (
    <div>
      <PageHeader
        title="Sales"
        description="Customer sales of the firm on screen: GST invoices, delivery, warranty and payments."
        actions={
          <>
          <Can perm={["payments.receive", "money.sale_prices"]}>
            <Button asChild size="lg" variant="outline">
              <Link href="/sales/payments">
                <Wallet aria-hidden /> Payments received
              </Link>
            </Button>
          </Can>
          <Can perm="statements.customer">
            <Button asChild size="lg" variant="outline">
              <Link href="/sales/overdue">
                <Clock aria-hidden /> Overdue
              </Link>
            </Button>
          </Can>
          <Can perm="sales.create">
            <Button asChild size="lg">
              <Link href="/sales/new">
                <Plus aria-hidden /> New sale
              </Link>
            </Button>
          </Can>
          </>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const due = sp.due === "1";
  const rows = await listSales(q, { due });
  return (
    <div className="flex flex-col gap-4">
      <form action="/sales">
        {due ? <input type="hidden" name="due" value="1" /> : null}
        <input name="q" defaultValue={q} placeholder="Search bill number, customer, mobile or serial number" aria-label="Search sales" className="h-11 w-full rounded-xl border bg-card px-3" />
      </form>
      <nav aria-label="Show" className="flex gap-2">
        <Link href={q ? `/sales?q=${encodeURIComponent(q)}` : "/sales"} aria-current={!due ? "page" : undefined} className={`h-10 rounded-full border px-4 text-sm font-medium leading-10 ${!due ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>
          All bills
        </Link>
        <Link href={`/sales?due=1${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={due ? "page" : undefined} className={`h-10 rounded-full border px-4 text-sm font-medium leading-10 ${due ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>
          Balance due
        </Link>
      </nav>
      {!rows.length ? (
        <EmptyState icon={ShoppingBag} title={due ? "No balance due" : q ? "No sale found" : "No sales yet"} description="Scan the unit, pick the customer, then Save and deliver." />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/sales/${r.id}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary sm:flex-row sm:items-center sm:gap-4">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono font-semibold">{r.invoiceNo}</span>
                  <span className="block text-sm text-muted-foreground">
                    {formatDate(r.date)} · {r.customer}
                    {r.village ? ` (${r.village})` : ""}
                    {r.mobile ? ` · ${r.mobile}` : ""}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground">
                  {r.units ? `${r.units} unit${r.units === 1 ? "" : "s"} · ` : ""}
                  {r.paidPaise >= r.totalPaise ? "Fully paid" : `Balance due ${formatINR(r.totalPaise - r.paidPaise)}`} · {r.firm}
                </span>
                <span className="font-semibold sm:w-32 sm:text-right">{formatINR(r.totalPaise)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
