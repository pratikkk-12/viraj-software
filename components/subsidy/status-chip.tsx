import { Landmark } from "lucide-react";
import Link from "next/link";
import { STATUS_SHORT, STATUS_TONE, type SubsidyStatus } from "@/lib/subsidy";
import { cn } from "@/lib/utils";

export function SubsidyStatusChip({ status, label, className }: { status: SubsidyStatus; label?: string; className?: string }) {
  return <span className={cn("inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap", STATUS_TONE[status], className)}>{label ?? STATUS_SHORT[status]}</span>;
}

/**
 * "Subsidy case" chips on a customer, a bill or a unit: number and status for everyone who sees the
 * page; a link only for people who may open the case.
 */
export function SubsidyChips({ chips }: { chips: { id: string; caseNo: string; status: SubsidyStatus; statusLabel: string; href: string | null }[] }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="subsidy-chips">
      {chips.map((c) => {
        const body = (
          <>
            <Landmark className="size-4 text-primary" aria-hidden />
            <span className="font-medium">Subsidy case</span>
            <span className="font-mono text-xs">{c.caseNo}</span>
            <SubsidyStatusChip status={c.status} label={c.statusLabel} />
          </>
        );
        return c.href ? (
          <Link key={c.id} href={c.href} className="inline-flex min-h-11 flex-wrap items-center gap-2 rounded-2xl border bg-card px-3 py-1.5 text-sm hover:border-primary/40">
            {body}
          </Link>
        ) : (
          <span key={c.id} className="inline-flex min-h-11 flex-wrap items-center gap-2 rounded-2xl border bg-card px-3 py-1.5 text-sm">
            {body}
          </span>
        );
      })}
    </div>
  );
}
