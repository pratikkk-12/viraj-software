import type { Metadata } from "next";
import { Award, Banknote, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ChipGroup } from "@/components/common/filter-bar";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { EmployeeFilter } from "@/components/incentives/incentive-forms";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { listIncentives } from "@/lib/incentives-data";
import { formatINRShort } from "@/lib/pricing";

/** Reads who is signed in (and only their own incentives unless they manage them), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Incentives" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function IncentivesPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const d = await listIncentives({ employee: one("employee"), status: one("status") });
  if (!d.linked)
    return (
      <>
        <PageHeader title="My incentives" />
        <EmptyState icon={Award} title="Not linked to an employee" description="Your sign-in isn't linked to an employee yet. Ask the owner to link it in Settings > Employees." />
      </>
    );
  const picked = d.employees.find((e) => e.id === d.filter.employee);
  const unpaidHere = d.rows.some((r) => r.status === "EARNED");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={d.manage ? "Incentives" : "My incentives"}
        description={d.manage ? "Earned on sales (Sold by), on service visits, and added by you. Paid with the salary or with Pay now." : `${d.me?.name}: what you have earned, and what is paid.`}
        actions={
          d.manage ? (
            <div className="flex flex-wrap gap-2">
              {picked && unpaidHere ? (
                <Button asChild variant="outline">
                  <Link href={`/incentives/pay?employee=${picked.id}`}>
                    <Banknote aria-hidden /> Pay now
                  </Link>
                </Button>
              ) : null}
              <Button asChild>
                <Link href="/incentives/new">
                  <Plus aria-hidden /> Add incentive
                </Link>
              </Button>
            </div>
          ) : null
        }
      />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4">
          <dt className="text-sm text-muted-foreground">Earned, not paid yet</dt>
          <dd className="text-2xl font-semibold tabular-nums">{formatINRShort(d.earnedPaise)}</dd>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <dt className="text-sm text-muted-foreground">Paid</dt>
          <dd className="text-2xl font-semibold tabular-nums">{formatINRShort(d.paidPaise)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-4">
        {d.manage ? <EmployeeFilter employees={d.employees} value={d.filter.employee} /> : null}
        <ChipGroup
          label="Show"
          name="status"
          options={[
            { value: "EARNED", label: "Not paid yet" },
            { value: "PAID", label: "Paid" },
          ]}
        />
      </div>
      {d.manage && !picked && unpaidHere ? <p className="text-sm text-muted-foreground">To pay incentives now, choose the employee first.</p> : null}
      {d.rows.length ? (
        <ul className="flex flex-col gap-3">
          {d.rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 rounded-2xl border bg-card p-4 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold tabular-nums">{formatINRShort(r.amountPaise)}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.kind}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.status === "PAID" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>{r.statusLabel}</span>
                {d.manage ? <span className="font-medium">{r.employee}</span> : null}
              </span>
              <span>{r.reason}</span>
              <span className="text-muted-foreground">
                Earned {formatDate(r.earnedOn)}
                {r.paidOn ? ` · paid ${formatDate(r.paidOn)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Award} title="No incentives here" description={d.manage ? "Set incentive rules in Settings > Incentives, or add one by hand." : "Incentives you earn on sales and service visits show here."} />
      )}
    </div>
  );
}
