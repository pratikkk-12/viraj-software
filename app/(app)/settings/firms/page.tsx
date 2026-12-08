import type { Metadata } from "next";
import { Building2, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Can } from "@/components/auth/permissions-provider";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listFirmsForSettings } from "@/lib/firms-data";
import { stateByCode } from "@/lib/india";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Firms" };

export default function FirmsPage() {
  return (
    <div>
      <PageHeader
        title="Firms"
        description="Each firm has its own GSTIN, stock, sales, purchases and number series. Customers are shared."
        actions={
          <Can perm="settings.edit">
            <Button asChild size="lg">
              <Link href="/settings/firms/new">
                <Plus aria-hidden /> Add firm
              </Link>
            </Button>
          </Can>
        }
      />
      <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  const firms = await listFirmsForSettings();
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {firms.map((f) => (
        <li key={f.id}>
          <Link href={`/settings/firms/${f.id}`} className="flex h-full flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary">
            <span className="flex items-center gap-2">
              <Building2 className="size-5 text-primary" aria-hidden />
              <span className="font-semibold">{f.shortName}</span>
              <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-xs">{f.code}</span>
              {!f.isActive ? <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Inactive</span> : null}
            </span>
            <span className="text-sm">{f.legalName}</span>
            <span className="text-sm text-muted-foreground">
              {f.gstin ? <span className="font-mono">{f.gstin}</span> : "No GSTIN"} · {stateByCode(f.stateCode)?.name ?? f.stateCode}
            </span>
            <span className="text-xs text-muted-foreground">
              Numbers: {f.salesPrefix}/…, {f.purchasePrefix}/…, {f.deliveryPrefix}/…, {f.expensePrefix}/…
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
