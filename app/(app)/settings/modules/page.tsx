import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { ModulesForm } from "@/components/firms/modules-form";
import { getModulesOn } from "@/lib/firms-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Modules" };

export default function ModulesPage() {
  return (
    <AreaGate perm="settings.edit" area="Modules">
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Modules" description="Switch on only what your business uses." />
        <Suspense fallback={<FormSkeleton />}>
          <Body />
        </Suspense>
      </div>
    </AreaGate>
  );
}

async function Body() {
  const { on } = await getModulesOn();
  return <ModulesForm on={on} />;
}
