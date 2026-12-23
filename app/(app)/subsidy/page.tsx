import type { Metadata } from "next";
import { Download, Landmark, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { SubsidyFilters } from "@/components/subsidy/subsidy-filters";
import { SubsidyStatusChip } from "@/components/subsidy/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";
import { STATUS_SHORT, SUBSIDY_STATUSES } from "@/lib/subsidy";
import { listSubsidyCases, subsidyFilters } from "@/lib/subsidy-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Subsidy" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function SubsidyPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

const money = (p: number | null) => (p == null ? "—" : formatINRShort(p));

async function Body({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const f = await subsidyFilters(sp);
  const d = await listSubsidyCases(f);
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && v ? [[k, v]] : []))).toString();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Subsidy"
        description={`${d.firmName}: every subsidy case, from the farmer's application to the subsidy received. Each case points to the real bill and serial.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {d.total ? (
              <Button asChild variant="outline">
                <a href={`/api/subsidy/export${qs ? `?${qs}` : ""}`}>
                  <Download aria-hidden /> Excel
                </a>
              </Button>
            ) : null}
            {d.canManage ? (
              <Button asChild>
                <Link href="/subsidy/new">
                  <Plus aria-hidden /> New case
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />
      {d.total ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {SUBSIDY_STATUSES.map((s) => (
            <Link key={s} href={`/subsidy?status=${s}`} className="rounded-2xl border bg-card p-3 hover:border-primary/40">
              <dt className="text-xs text-muted-foreground">{STATUS_SHORT[s]}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{d.counts[s]}</dd>
            </Link>
          ))}
        </dl>
      ) : null}
      {d.approvedNotBilled ? (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
          {d.approvedNotBilled} case{d.approvedNotBilled === 1 ? " is" : "s are"} Approved but not billed yet.{" "}
          <Link href="/subsidy?status=APPROVED" className="font-medium underline underline-offset-2">
            Show {d.approvedNotBilled === 1 ? "it" : "them"}
          </Link>
        </p>
      ) : null}
      {d.total ? <SubsidyFilters schemes={d.schemes} firms={d.firms} counts={d.counts} waiting={d.waiting} /> : null}
      {!d.total ? (
        <EmptyState icon={Landmark} title="No subsidy cases yet" description={d.canManage ? "Add a case when a farmer applies, or start one from a bill already made." : "Cases added by the Owner or Accounts show here."} />
      ) : !d.cases.length ? (
        <p className="text-muted-foreground">No cases match these filters.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {d.cases.map((c) => (
              <li key={c.id}>
                <Link href={`/subsidy/${c.id}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary/40">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{c.farmer}</span>
                    <SubsidyStatusChip status={c.status} />
                  </span>
                  <span className="text-sm text-muted-foreground">{[c.village, c.machine, c.serialNo].filter(Boolean).join(" · ")}</span>
                  <span className="text-sm text-muted-foreground">
                    {c.caseNo} · {c.daysInStatus} day{c.daysInStatus === 1 ? "" : "s"} in this status
                    {d.prices && c.approvedPaise != null ? ` · Approved ${money(c.approvedPaise)}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-2xl border bg-card md:block">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="p-3 font-medium">Farmer</th>
                  <th className="p-3 font-medium">Village</th>
                  <th className="p-3 font-medium">Machine</th>
                  <th className="p-3 font-medium">Serial</th>
                  <th className="p-3 font-medium">Status</th>
                  <th className="p-3 text-right font-medium">Days</th>
                  {d.prices ? (
                    <>
                      <th className="p-3 text-right font-medium">Machine price</th>
                      <th className="p-3 text-right font-medium">Approved</th>
                      <th className="p-3 text-right font-medium">Farmer received</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {d.cases.map((c) => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="p-3">
                      <Link href={`/subsidy/${c.id}`} className="font-medium text-primary underline-offset-2 hover:underline">
                        {c.farmer}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {c.caseNo} · {c.scheme} · applied {formatDate(c.appliedOn)}
                      </span>
                    </td>
                    <td className="p-3">{c.village ?? "—"}</td>
                    <td className="p-3">{c.machine}</td>
                    <td className="p-3 font-mono text-xs">{c.serialNo ?? "—"}</td>
                    <td className="p-3">
                      <SubsidyStatusChip status={c.status} />
                    </td>
                    <td className="p-3 text-right tabular-nums">{c.daysInStatus}</td>
                    {d.prices ? (
                      <>
                        <td className="p-3 text-right tabular-nums">{money(c.machinePricePaise)}</td>
                        <td className="p-3 text-right tabular-nums">{money(c.approvedPaise)}</td>
                        <td className="p-3 text-right tabular-nums">{money(c.farmerReceivedPaise)}</td>
                      </>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
