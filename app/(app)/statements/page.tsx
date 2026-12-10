import type { Metadata } from "next";
import { FileDown, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";
import { statementPage } from "@/lib/statements-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Statements" };

type Sp = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const sel = "h-11 rounded-md border bg-background px-3";

export default function StatementsPage({ searchParams }: { searchParams: Sp }) {
  return (
    <>
      <PageHeader title="Statements" description="A customer's account, or the account between two firms: every bill, payment and note with a running balance." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const q = await searchParams;
  const query = { customer: one(q.customer) || null, a: one(q.a) || null, b: one(q.b) || null, from: one(q.from) || null, to: one(q.to) || null };
  const d = await statementPage(query);
  if (d.kind === "choose" || d.kind === "none") {
    const firms = "firms" in d ? d.firms : [];
    return (
      <div className="flex flex-col gap-4">
        {"canCustomer" in d && d.canCustomer ? (
          <section className="rounded-2xl border bg-card p-4">
            <h2 className="text-lg font-semibold">Customer statement</h2>
            <p className="text-sm text-muted-foreground">
              Open a customer and tap <strong>Statement</strong>, or start from{" "}
              <Link href="/sales/overdue" className="text-primary underline">
                Overdue
              </Link>
              .
            </p>
          </section>
        ) : null}
        {"canFirms" in d && d.canFirms ? (
          <form method="get" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <h2 className="text-lg font-semibold">Between two firms</h2>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Firm
                <select name="a" className={sel} defaultValue={d.mine[0] ?? firms[0]?.id}>
                  {firms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.shortName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                and
                <select name="b" className={sel} defaultValue={firms.find((f) => f.id !== (d.mine[0] ?? firms[0]?.id))?.id}>
                  {firms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.shortName}
                    </option>
                  ))}
                </select>
              </label>
              <Dates from={d.from} to={d.to} />
              <Button type="submit">Show</Button>
            </div>
          </form>
        ) : null}
        {d.kind === "none" ? <p className="text-muted-foreground">Nothing to show for that choice.</p> : null}
      </div>
    );
  }
  const params = new URLSearchParams(Object.entries({ ...query, from: d.from, to: d.to }).filter(([, v]) => v) as [string, string][]);
  const title = d.kind === "customer" ? d.customer.name : `${d.a.shortName} and ${d.b.shortName}`;
  return (
    <div className="flex flex-col gap-4">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4">
        {d.kind === "customer" ? <input type="hidden" name="customer" value={d.customer.id} /> : null}
        {d.kind === "firms" ? (
          <>
            <input type="hidden" name="a" value={d.a.id} />
            <input type="hidden" name="b" value={d.b.id} />
          </>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">{d.kind === "customer" ? [d.customer.mobile, d.customer.village, d.customer.taluka].filter(Boolean).join(" · ") : `Positive balance: ${d.b.shortName} owes ${d.a.shortName}`}</p>
        </div>
        <Dates from={d.from} to={d.to} />
        <Button type="submit" variant="outline">
          Show
        </Button>
        <Button asChild variant="outline">
          <a href={`/api/statements?${params}&format=pdf`} target="_blank" rel="noopener">
            <FileDown aria-hidden /> PDF
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href={`/api/statements?${params}&format=xlsx`}>
            <FileSpreadsheet aria-hidden /> Excel
          </a>
        </Button>
      </form>
      {d.sections.length ? null : <p className="text-muted-foreground">No bills or payments with your firms.</p>}
      {d.sections.map((sec) => (
        <section key={sec.firm.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
          <h2 className="text-lg font-semibold">{d.kind === "customer" ? sec.firm.shortName : `${d.a.shortName} ↔ ${d.b.shortName}`}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Date</th>
                  <th className="py-2 pr-2 font-medium">What</th>
                  <th className="py-2 pr-2 font-medium">Number</th>
                  <th className="py-2 pr-2 font-medium">Details</th>
                  <th className="py-2 pr-2 text-right font-medium">Adds</th>
                  <th className="py-2 pr-2 text-right font-medium">Takes off</th>
                  <th className="py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b font-semibold">
                  <td className="py-2" colSpan={6}>
                    Opening balance
                  </td>
                  <td className="py-2 text-right">{formatINR(sec.st.openingPaise)}</td>
                </tr>
                {sec.st.rows.map((r, i) => (
                  <tr key={i} className="border-b">
                    <td className="py-2 pr-2 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td className="py-2 pr-2">{r.what}</td>
                    <td className="py-2 pr-2 font-mono">{r.no}</td>
                    <td className="py-2 pr-2">{r.detail}</td>
                    <td className="py-2 pr-2 text-right">{r.debitPaise ? formatINR(r.debitPaise) : ""}</td>
                    <td className="py-2 pr-2 text-right">{r.creditPaise ? formatINR(r.creditPaise) : ""}</td>
                    <td className="py-2 text-right">{formatINR(r.balancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-lg font-semibold">Closing: {sec.closingText}</p>
        </section>
      ))}
    </div>
  );
}

function Dates({ from, to }: { from: string; to: string }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-sm font-medium">
        From
        <Input type="date" name="from" defaultValue={from} className="w-40" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        To
        <Input type="date" name="to" defaultValue={to} className="w-40" />
      </label>
    </>
  );
}
