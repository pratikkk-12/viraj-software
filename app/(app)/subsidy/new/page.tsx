import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { NewSubsidyCase } from "@/components/subsidy/new-case-forms";
import { subsidyFormData } from "@/lib/subsidy-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "New subsidy case" };

type Sp = Promise<Record<string, string | string[] | undefined>>;

export default function NewSubsidyCasePage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm="subsidy.manage" area="adding subsidy cases">
      <div className="mx-auto max-w-3xl">
        <PageHeader title="New subsidy case" description="When a farmer applies for a subsidy, or for a machine already sold." />
        <Suspense fallback={<FormSkeleton />}>
          <Body searchParams={searchParams} />
        </Suspense>
      </div>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const [data, sp] = await Promise.all([subsidyFormData(), searchParams]);
  return <NewSubsidyCase data={data} startTab={sp.from === "bill" ? "bill" : "new"} />;
}
