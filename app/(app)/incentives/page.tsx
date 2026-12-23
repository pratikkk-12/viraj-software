import type { Metadata } from "next";
import { Award, Banknote, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { EmployeeFilter } from "@/components/incentives/incentive-forms";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { pointsText } from "@/lib/incentives";
import { listPoints } from "@/lib/incentives-data";

/** Reads who is signed in (and only their own points unless they see pay), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Points" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function PointsPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

function Big({ label, n, strong }: { label: string; n: number; strong?: boolean }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={`${strong ? "text-4xl font-bold" : "text-2xl font-semibold"} tabular-nums`}>{n.toLocaleString("en-IN")}</dd>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await listPoints({ employee: typeof sp.employee === "string" ? sp.employee : undefined });
  if (!d.linked)
    return (
      <>
        <PageHeader title="My points" />
        <EmptyState icon={Award} title="Not linked to an employee" description="Your sign-in isn't linked to an employee yet. Ask the owner to link it in Settings > Employees." />
      </>
    );
  const p = d.picked;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={d.all ? "Points" : "My points"}
        description={d.all ? "Earned on sales (Sold by), on service visits, and added by the owner. Balance = earned − paid out." : `${d.me?.name}: points you have earned and points paid out.`}
        actions={
          d.manage ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href={p ? `/incentives/pay?employee=${p.id}` : "/incentives/pay"}>
                  <Banknote aria-hidden /> Pay out points
                </Link>
              </Button>
              <Button asChild>
                <Link href="/incentives/new">
                  <Plus aria-hidden /> Add points
                </Link>
              </Button>
            </div>
          ) : null
        }
      />
      {p ? (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-1">
            <Big label={d.all ? `${p.name}: points balance` : "Points balance"} n={p.balance} strong />
          </div>
          <Big label="Earned" n={p.earned} />
          <Big label="Paid out" n={p.paid} />
        </dl>
      ) : null}
      {d.all ? <EmployeeFilter employees={d.employees} value={p?.id ?? ""} /> : null}
      {d.all && !p ? (
        d.employees.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {d.employees.map((e) => (
              <li key={e.id}>
                <Link href={`/incentives?employee=${e.id}`} className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 hover:border-primary">
                  <span>
                    <span className="block font-semibold">{e.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {e.job} · {e.firm} · {pointsText(e.earned)} earned, {pointsText(e.paid)} paid out
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-2xl font-bold tabular-nums [overflow-wrap:anywhere]">{e.balance.toLocaleString("en-IN")}</span>
                    <span className="text-xs text-muted-foreground">balance</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Award} title="No points yet" description="Set points in Settings > Points, or add some by hand." />
        )
      ) : null}
      {p ? (
        d.rows.length ? (
          <ul className="flex flex-col gap-3">
            {d.rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 rounded-2xl border bg-card p-4 text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={`text-base font-semibold tabular-nums ${r.points < 0 ? "text-muted-foreground" : ""}`}>{r.points < 0 ? `−${pointsText(-r.points)}` : `+${pointsText(r.points)}`}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.kind}</span>
                </span>
                <span>{r.text}</span>
                <span className="text-muted-foreground">{formatDate(r.date)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Award} title="No points here yet" description="Points earned on sales and service visits show here." />
        )
      ) : null}
    </div>
  );
}
