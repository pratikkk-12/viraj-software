import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { VisitForm } from "@/components/service/visit-form";
import { visitFormData } from "@/lib/service-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "New service visit" };

export default function NewVisitPage() {
  return (
    <AreaGate perm="service.manage" area="Service">
      <PageHeader title="New service visit" description="Scan the machine, write the complaint and choose the service man." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await visitFormData();
  if (!d.firm) return <p className="text-muted-foreground">You&apos;re looking at all firms. Choose one firm at the top of the screen first.</p>;
  return <VisitForm firm={d.firm.shortName} serviceMen={d.serviceMen} />;
}
