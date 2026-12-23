import { FileText, Lock, Pencil, Plus, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Can } from "@/components/auth/permissions-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";
import { getRetailCustomer, searchRetailCustomers } from "@/lib/sales-data";
import { unitPath } from "@/lib/serials";
import { RetailCustomerForm } from "./retail-form";
import { BookingPanel } from "@/components/money/booking-panel";
import { bookingBalances } from "@/lib/money-data";
import { SubsidyChips } from "@/components/subsidy/status-chip";
import { subsidyChips } from "@/lib/subsidy-data";

/** Customers of a dealer: farmers and businesses, found by name, mobile, bill number or serial number. */
export async function RetailCustomersList({ q }: { q: string }) {
  const rows = await searchRetailCustomers(q, 200);
  return (
    <>
      <PageHeader
        title="Customers"
        description="Shared by all firms. Search by name, mobile, village, bill number or serial number."
        actions={
          <Can perm="customers.edit">
            <Button asChild size="lg">
              <Link href="/customers/new">
                <Plus aria-hidden /> New customer
              </Link>
            </Button>
          </Can>
        }
      />
      <form action="/customers" className="mb-4">
        <input name="q" defaultValue={q} placeholder="Name, mobile, village, bill number or serial number" aria-label="Search customers" className="h-11 w-full rounded-xl border bg-card px-3" />
      </form>
      {!rows.length ? (
        <EmptyState icon={Users} title={q ? "No customer found" : "No customers yet"} description="Customers are added when you make a sale, or here." />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/customers/${c.id}`} className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 hover:border-primary">
                <span className="min-w-0">
                  <span className="block font-semibold">{c.name}</span>
                  <span className="block text-sm text-muted-foreground">{[c.mobile, c.village, c.taluka].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-muted-foreground">
                  {c.type === "BUSINESS" ? "Business" : "Farmer"}
                  <br />
                  {c.purchases} purchase{c.purchases === 1 ? "" : "s"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export async function RetailCustomerPage({ id }: { id: string }) {
  const d = await getRetailCustomer(id);
  if (!d) notFound();
  const c = d.customer;
  const [bookings, chips] = await Promise.all([bookingBalances(c.id), subsidyChips({ customerId: c.id })]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={c.name}
        description={[c.type === "BUSINESS" ? "Business" : "Farmer", c.mobile, c.village, c.taluka, c.district].filter(Boolean).join(" · ")}
        actions={
          <>
            <Can perm="statements.customer">
              <Button asChild variant="outline">
                <Link href={`/statements?customer=${c.id}`}>
                  <FileText aria-hidden /> Statement
                </Link>
              </Button>
            </Can>
            <Can perm="customers.edit">
              <Button asChild variant="outline">
                <Link href={`/customers/${c.id}/edit`}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      {c.gstin ? <p className="font-mono text-sm">GSTIN {c.gstin}</p> : null}
      <SubsidyChips chips={chips} />
      <BookingPanel customerId={c.id} {...bookings} />
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Purchases</h2>
        {d.purchases.length ? (
          <ul className="flex flex-col gap-2">
            {d.purchases.map((p) => (
              <li key={p.id} className="rounded-2xl border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {p.canOpen ? (
                    <Link href={`/sales/${p.id}`} className="font-mono font-semibold text-primary hover:underline">
                      {p.invoiceNo}
                    </Link>
                  ) : (
                    <span className="font-mono font-semibold">{p.invoiceNo}</span>
                  )}
                  <span className="text-sm text-muted-foreground">
                    {formatDate(p.date)} · {p.firm}
                    {p.total != null ? ` · ${formatINR(p.total)}` : ""}
                  </span>
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5 text-sm">
                  {p.items.map((it, i) => (
                    <li key={i} className="rounded-full border bg-secondary px-2.5 py-0.5">
                      {it.description}
                      {it.serials.map((s) => (
                        <Link key={s} href={unitPath(s)} className="ml-1 font-mono text-primary underline">
                          {s}
                        </Link>
                      ))}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No purchases in your firms yet.</p>
        )}
        {d.hiddenElsewhere ? (
          <p className="flex items-center gap-2 rounded-xl border bg-secondary p-3 text-sm text-muted-foreground">
            <Lock className="size-4" aria-hidden /> {d.hiddenElsewhere} more purchase{d.hiddenElsewhere === 1 ? "" : "s"} in other firms. Cross-branch purchases require explicit access.
          </p>
        ) : null}
      </section>
    </div>
  );
}

export async function RetailCustomerEdit({ id }: { id: string }) {
  const d = await getRetailCustomer(id);
  if (!d) notFound();
  const c = d.customer;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${c.name}`} />
      <RetailCustomerForm id={c.id} initial={{ name: c.name, mobile: c.mobile ?? "", village: c.village ?? "", taluka: c.taluka ?? "", district: c.district ?? "", address: c.address ?? "", gstin: c.gstin ?? "", stateCode: c.stateCode || "27", pincode: c.pincode ?? "", type: c.type === "BUSINESS" ? "BUSINESS" : "FARMER" }} />
    </div>
  );
}

export function RetailCustomerNew() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New customer" description="A farmer or a business. Shared by all firms." />
      <RetailCustomerForm id={null} initial={{ name: "", mobile: "", village: "", taluka: "", district: "", address: "", gstin: "", stateCode: "27", pincode: "", type: "FARMER" }} />
    </div>
  );
}
