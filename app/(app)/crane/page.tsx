import type { Metadata } from "next";
import { Construction, Download, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { CraneFilterBar } from "@/components/crane/crane-filter-bar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { craneFilters, craneReport } from "@/lib/crane-data";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Crane" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function CranePage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

function Card({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${strong ? "bg-secondary" : "bg-card"}`}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{formatINRShort(paise)}</dd>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const f = await craneFilters(await searchParams);
  const d = await craneReport(f);
  const qs = new URLSearchParams({ from: f.from, to: f.to, ...(f.crane ? { crane: f.crane } : {}) }).toString();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Crane"
        description={`${d.firmName}: crane hire income, money received, balance due and the costs tagged to each crane. Not part of sales.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {d.per.length ? (
              <Button asChild variant="outline">
                <a href={`/api/crane/export?${qs}`}>
                  <Download aria-hidden /> Excel
                </a>
              </Button>
            ) : null}
            {d.canAdd ? (
              <Button asChild>
                <Link href="/crane/new">
                  <Plus aria-hidden /> New crane job
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />
      <CraneFilterBar from={f.from} to={f.to} crane={f.crane} cranes={d.cranes} />
      {!d.cranes.length ? (
        <EmptyState icon={Construction} title="No crane yet" description="Add your crane in Settings > Cranes." />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Card label="Income" paise={d.totals.incomePaise} />
            <Card label="Received" paise={d.totals.receivedPaise} />
            <Card label="Balance due" paise={d.totals.duePaise} />
            <Card label="Crane expenses" paise={d.totals.expensesPaise} />
            <Card label="Net" paise={d.totals.netPaise} strong />
          </dl>
          {d.per.map((c) => (
            <section key={c.id} className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">
                {c.name}
                {c.vehicleNo ? ` · ${c.vehicleNo}` : ""} · {c.firm}
                {c.isActive ? "" : " · not in use"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {c.jobs.length} job{c.jobs.length === 1 ? "" : "s"} · income {formatINRShort(c.incomePaise)} · due {formatINRShort(c.duePaise)} · expenses {formatINRShort(c.expensesPaise)}
                {c.expensesByCategory.length ? ` (${c.expensesByCategory.map((e) => `${e.category} ${formatINRShort(e.paise)}`).join(", ")})` : ""} · net {formatINRShort(c.netPaise)}
              </p>
              {c.jobs.length ? (
                <ul className="flex flex-col gap-2">
                  {c.jobs.map((j) => (
                    <li key={j.id}>
                      <Link href={`/crane/${j.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card p-3 text-sm hover:border-primary">
                        <span className="min-w-0">
                          <span className="block font-semibold">
                            {j.party}
                            {j.place ? ` · ${j.place}` : ""}
                          </span>
                          <span className="block text-muted-foreground">
                            {formatDate(j.date)} · {j.workDone} · {j.qty} · {j.jobNo}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="block font-semibold tabular-nums">{formatINRShort(j.amountPaise)}</span>
                          <span className={`block text-xs ${j.paidPaise >= j.amountPaise ? "text-emerald-700" : "text-amber-700"}`}>{j.paidPaise >= j.amountPaise ? "Fully paid" : `Due ${formatINRShort(j.amountPaise - j.paidPaise)}`}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No jobs in these dates.</p>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
