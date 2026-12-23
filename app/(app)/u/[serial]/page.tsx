import type { Metadata } from "next";
import { ArrowLeftRight, PackageCheck, Printer, ShieldCheck, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { SubsidyChips } from "@/components/subsidy/status-chip";
import { subsidyChips } from "@/lib/subsidy-data";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UnitStatusChip } from "@/components/units/unit-bits";
import { UnitTimeline } from "@/components/units/unit-timeline";
import { formatINR } from "@/lib/pricing";
import { getUnitPage, UNIT_VIEWERS } from "@/lib/units-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ serial: string }> }): Promise<Metadata> {
  return { title: decodeURIComponent((await params).serial).toUpperCase() };
}

/** The unit page: what a QR label opens. Product, serial number, where it is, and its full history. */
export default function UnitPage({ params }: { params: Promise<{ serial: string }> }) {
  return (
    <AreaGate perm={[...UNIT_VIEWERS]} area="this unit">
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body params={params} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ params }: { params: Promise<{ serial: string }> }) {
  const { serial, units } = await getUnitPage((await params).serial);
  if (!units.length) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title={serial} description="No unit has this serial number. Check the label, or type the serial number again." />
        <Button asChild>
          <Link href="/scan">Scan again</Link>
        </Button>
      </div>
    );
  }
  const chips = await subsidyChips({ unitIds: units.map((u) => u.id) });
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      {units.map((u) => (
        <section key={u.id} className="flex flex-col gap-5">
          <header className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              {u.itemName}
              {u.model ? ` · ${u.model}` : ""}
            </p>
            <h1 className="font-mono text-3xl font-semibold text-primary md:text-4xl">{u.serialNo}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <UnitStatusChip tone={u.statusLabel.tone} text={u.statusLabel.text} />
              <span className="text-sm text-muted-foreground">Firm: {u.firm}</span>
              {u.costPaise != null ? <span className="text-sm text-muted-foreground">· Purchase rate {formatINR(u.costPaise)}</span> : null}
            </div>
            <SubsidyChips chips={chips.filter((c) => c.unitId === u.id)} />
          </header>
          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            {u.actions.receive ? (
              <Button asChild size="lg">
                <Link href={`/interfirm/receive?serial=${encodeURIComponent(u.serialNo)}`}>
                  <PackageCheck aria-hidden /> Receive
                </Link>
              </Button>
            ) : null}
            {u.actions.sell ? (
              <Button asChild size="lg">
                <Link href={`/sales/new?serial=${encodeURIComponent(u.serialNo)}`}>
                  <ShoppingBag aria-hidden /> Sell
                </Link>
              </Button>
            ) : null}
            {u.actions.interfirm ? (
              <Button asChild size="lg" variant="outline">
                <Link href={`/interfirm/new?serial=${encodeURIComponent(u.serialNo)}`}>
                  <ArrowLeftRight aria-hidden /> Add to interfirm sale
                </Link>
              </Button>
            ) : null}
            {u.actions.label ? (
              <Button asChild size="lg" variant="outline">
                <a href={`/api/labels/units?${new URLSearchParams({ ids: u.id, size: "thermal" })}`} target="_blank" rel="noopener">
                  <Printer aria-hidden /> Print label
                </a>
              </Button>
            ) : null}
            {u.actions.warranty ? (
              <Button asChild size="lg" variant="outline">
                <Link href={`/warranty?q=${encodeURIComponent(u.serialNo)}`}>
                  <ShieldCheck aria-hidden /> Warranty and history
                </Link>
              </Button>
            ) : null}
          </div>
          <UnitTimeline events={u.timeline} />
        </section>
      ))}
    </div>
  );
}
