import type { Metadata } from "next";
import { Award } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { PayOutForm } from "@/components/incentives/incentive-forms";
import { pointsText } from "@/lib/incentives";
import { payOutData } from "@/lib/incentives-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Pay out points" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function PayOutPage({ searchParams }: { searchParams: SP }) {
  return (
    <AreaGate perm="incentives.manage" area="Points">
      <PageHeader title="Pay out points" description="Choose how many points to pay out. The rupees are suggested from the value of 1 point and can be changed. Saved as an approved points payout." />
      <Suspense fallback={<FormSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await payOutData(typeof sp.employee === "string" ? sp.employee : "");
  if (d.employee && d.employee.balance > 0) return <PayOutForm employee={d.employee} valuePaise={d.valuePaise!} banks={d.banks!} />;
  if (!d.withPoints.length) return <EmptyState icon={Award} title="Nothing to pay out" description="Nobody has points waiting to be paid out." />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{d.employee ? `${d.employee.name} has no points to pay out. ` : ""}Choose who to pay out:</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {d.withPoints.map((e) => (
          <li key={e.id}>
            <Link href={`/incentives/pay?employee=${e.id}`} className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 hover:border-primary">
              <span className="font-semibold">
                {e.name} <span className="font-normal text-muted-foreground">({e.firm})</span>
              </span>
              <span className="font-semibold tabular-nums">{pointsText(e.balance)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
