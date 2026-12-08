import type { Metadata } from "next";
import { Award } from "lucide-react";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { PayNowForm } from "@/components/incentives/incentive-forms";
import { payNowData } from "@/lib/incentives-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Pay incentives now" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function PayNowPage({ searchParams }: { searchParams: SP }) {
  return (
    <AreaGate perm="incentives.manage" area="Incentives">
      <PageHeader title="Pay incentives now" description="Pay earned incentives without waiting for the salary. Saved as an approved incentive payment." />
      <Suspense fallback={<FormSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await payNowData(typeof sp.employee === "string" ? sp.employee : "");
  if (!d) return <EmptyState icon={Award} title="Choose the employee" description="Open Incentives, choose the employee, then Pay now." />;
  if (!d.incentives.length) return <EmptyState icon={Award} title="Nothing to pay" description={`${d.employee.name} has no incentives waiting to be paid.`} />;
  return <PayNowForm employee={d.employee} incentives={d.incentives} banks={d.banks} />;
}
