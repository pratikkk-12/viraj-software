import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { MetaImport } from "@/components/enquiries/meta-import";
import { Skeleton } from "@/components/ui/skeleton";
import { getFirmContext } from "@/lib/firm-context";
import { isDemoMode } from "@/lib/auth/demo-mode";

export const instant = false;
export const metadata: Metadata = { title: "Import from Meta" };

export default function MetaImportPage() {
  return (
    <AreaGate
      perm={["crm.import", "crm.meta_settings"]}
      area="importing enquiries"
    >
      <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const ctx = await getFirmContext();
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/enquiries" className="text-muted-foreground underline">
          ← Enquiries
        </Link>
      </p>
      <PageHeader
        title="Import from Meta"
        description="Leads from your Facebook and Instagram ads, from the file Meta lets you download."
      />
      <MetaImport firmName={ctx.current?.shortName ?? null} sample={isDemoMode()} />
    </>
  );
}
