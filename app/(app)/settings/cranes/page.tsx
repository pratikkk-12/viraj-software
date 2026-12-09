import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { CraneEditor } from "@/components/crane/crane-forms";
import { listCranes } from "@/lib/crane-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Cranes" };

export default function CranesSettingsPage() {
  return (
    <AreaGate perm="crane.manage" area="Cranes">
      <PageHeader title="Cranes" description="Each crane, its vehicle number and the firm it belongs to. Its jobs are numbered in that firm (e.g. MB/CRN/2026-27/0001)." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const d = await listCranes();
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      {d.rows.map((c) => (
        <CraneEditor key={c.id} firms={d.firms} initial={{ id: c.id, name: c.name, vehicleNo: c.vehicleNo ?? "", firmId: c.firmId, isActive: c.isActive }} />
      ))}
      <h2 className="mt-2 text-lg font-semibold">Add a crane</h2>
      <CraneEditor firms={d.firms} initial={{ id: null, name: "", vehicleNo: "", firmId: d.current, isActive: true }} />
    </div>
  );
}
