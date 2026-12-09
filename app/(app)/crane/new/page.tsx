import type { Metadata } from "next";
import { Construction } from "lucide-react";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { EmptyState } from "@/components/common/empty-state";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { CraneJobForm } from "@/components/crane/crane-forms";
import { blobEnv } from "@/lib/blob";
import { craneJobFormData } from "@/lib/crane-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "New crane job" };

export default function NewCraneJobPage() {
  return (
    <AreaGate perm="crane.manage" area="Crane">
      <PageHeader title="New crane job" description="Hours, days or a fixed amount. Payment can be split, or left due." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await craneJobFormData();
  if (!d.cranes.length) return <EmptyState icon={Construction} title="No crane in use" description="Add your crane in Settings > Cranes, or choose the firm it belongs to at the top." />;
  return <CraneJobForm cranes={d.cranes} operators={d.operators} banks={d.banks} uploadEnv={blobEnv()} />;
}
