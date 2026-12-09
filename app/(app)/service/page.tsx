import type { Metadata } from "next";
import { Plus, Wrench } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { monthLabel } from "@/lib/payroll";
import { listVisits } from "@/lib/service-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Service visits" };

export default function ServicePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body />
    </Suspense>
  );
}

type Row = Awaited<ReturnType<typeof listVisits>>["open"][number];

function VisitRow({ v, own }: { v: Row; own: boolean }) {
  return (
    <li>
      <Link href={`/service/${v.id}`} className="flex flex-col gap-0.5 rounded-2xl border bg-card p-4 text-sm hover:border-primary">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold text-primary">{v.customer}</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{v.type}</span>
          {v.late ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">Late</span> : null}
          {v.lastOutcome ? <span className="rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-900">{v.lastOutcome}</span> : null}
        </span>
        <span>
          {[v.village, v.mobile].filter(Boolean).join(" · ")}
          {v.product ? ` · ${v.product}` : ""}
          {v.serialNo ? ` (${v.serialNo})` : ""}
        </span>
        <span className="text-muted-foreground">
          {v.complaint} · {v.doneOn ? `done ${formatDate(v.doneOn)}` : `planned ${formatDate(v.plannedDate)}`}
          {own ? "" : ` · ${v.serviceMan}`} · {v.visitNo}
        </span>
      </Link>
    </li>
  );
}

async function Body() {
  const d = await listVisits();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={d.own ? "My visits" : "Service visits"}
        description={d.own ? "Visits given to you. Open one to see the warranty and mark it done." : "Open visits, and visits done this month by each service man."}
        actions={
          d.canAdd ? (
            <Button asChild>
              <Link href="/service/new">
                <Plus aria-hidden /> New visit
              </Link>
            </Button>
          ) : null
        }
      />
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Open ({d.open.length})</h2>
        {d.open.length ? (
          <ul className="flex flex-col gap-3">
            {d.open.map((v) => (
              <VisitRow key={v.id} v={v} own={d.own} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={Wrench} title="No open visits" description={d.own ? "Nothing to do right now." : "Every visit is done."} />
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">
          Done in {monthLabel(d.month, false)} ({d.done.length})
        </h2>
        {!d.own && d.perMan.length ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {d.perMan.map((m) => (
              <div key={m.name} className="rounded-2xl border bg-card p-4">
                <dt className="text-sm text-muted-foreground">{m.name}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{m.count}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {d.done.length ? (
          <ul className="flex flex-col gap-3">
            {d.done.map((v) => (
              <VisitRow key={v.id} v={v} own={d.own} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None yet this month.</p>
        )}
      </section>
    </div>
  );
}
