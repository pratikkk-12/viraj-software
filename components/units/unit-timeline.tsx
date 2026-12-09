import { ArrowLeftRight, PackageCheck, PackagePlus, ShieldCheck, ShoppingBag, Truck, Wrench, type LucideIcon } from "lucide-react";
import { VisitResult } from "@/components/service/visit-result";
import Link from "next/link";
import { formatINR } from "@/lib/pricing";
import type { UnitView } from "@/lib/units-data";

const ICONS: Record<string, LucideIcon> = {
  PURCHASED: PackagePlus,
  INTERFIRM_SOLD: ArrowLeftRight,
  DISPATCHED: Truck,
  RECEIVED: PackageCheck,
  SOLD: ShoppingBag,
  DELIVERED: Truck,
  WARRANTY: ShieldCheck,
  SERVICE: Wrench,
};

const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

const LINKS: Record<string, (id: string) => string> = {
  purchase: (id) => `/inventory/purchases/${id}`,
  sale: (id) => `/sales/${id}`,
  interfirm: (id) => `/interfirm/${id}`,
};

/** Supplier purchase → interfirm sale → dispatch → received → customer sale and delivery → warranty. */
export function UnitTimeline({ events }: { events: UnitView["timeline"] }) {
  if (!events.length) return <p className="text-muted-foreground">No history yet.</p>;
  return (
    <ol className="relative flex flex-col gap-4 border-l-2 border-border pl-6" aria-label="History">
      {events.map((e) => {
        const Icon = ICONS[e.kind] ?? PackagePlus;
        const r = e.restricted;
        const href = e.visit ? (e.visit.visitId ? `/service/${e.visit.visitId}` : null) : e.refId && e.refType ? LINKS[e.refType]?.(e.refId) : null;
        return (
          <li key={e.id} className="relative">
            <span className="absolute -left-[2.15rem] grid size-8 place-items-center rounded-full border-2 bg-card text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
            <p className="font-medium">{e.summary}</p>
            <p className="text-sm text-muted-foreground">
              {when(e.at)}
              {e.byName ? ` · ${e.byName}` : ""}
              {e.refNo ? (
                <>
                  {" · "}
                  {href ? (
                    <Link href={href} className="font-mono text-primary underline">
                      {e.refNo}
                    </Link>
                  ) : (
                    <span className="font-mono">{e.refNo}</span>
                  )}
                </>
              ) : null}
            </p>
            {e.visit ? (
              <div className="mt-2 rounded-lg bg-secondary px-3 py-2">
                <VisitResult compact outcome={e.visit.outcome} workTiles={e.visit.workTiles} photoFileId={e.visit.photoFileId} voiceFileId={e.visit.voiceFileId} />
              </div>
            ) : null}
            {r ? (
              <p className="mt-1 rounded-lg bg-secondary px-2.5 py-1.5 text-sm">
                {r.supplier ? <span>Supplier: {String(r.supplier)}. </span> : null}
                {r.supplierInvoice ? <span>Supplier invoice {String(r.supplierInvoice)}. </span> : null}
                {r.ratePaise != null ? <span>Rate {formatINR(Number(r.ratePaise))} before GST.</span> : null}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
