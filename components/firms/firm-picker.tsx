"use client";

import { Building2, Check, ChevronDown, Layers, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { chooseFirmAction } from "@/lib/actions/firms";
import { GROUP_VIEW, groupViewLabel } from "@/lib/firms";
import { cn } from "@/lib/utils";

export interface FirmPickerProps {
  firms: { id: string; shortName: string; code: string }[];
  currentId: string | null;
  canGroup: boolean;
}

/**
 * "Firm: Branch 2 ▾" next to the logo. Lists only the person's firms; "All firms (group view)"
 * only with the group view permission. Someone with one firm sees its name, without a menu.
 */
export function FirmPicker({ firms, currentId, canGroup }: FirmPickerProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const current = firms.find((f) => f.id === currentId);
  const label = current ? current.shortName : "All firms";
  const choose = (id: string) =>
    start(async () => {
      const r = await chooseFirmAction(id);
      if (!r.ok) return void toast.error(r.message);
      router.refresh();
    });

  const chip = (
    <>
      {current ? <Building2 className="size-4 shrink-0 text-primary" aria-hidden /> : <Layers className="size-4 shrink-0 text-primary" aria-hidden />}
      <span className="hidden text-muted-foreground sm:inline">Firm:</span>
      {/* Phones: the firm's short code (MB, B2) so the header fits on one line. */}
      <span className="font-semibold text-foreground sm:hidden">{current ? current.code : "All"}</span>
      <span className="hidden max-w-[12rem] truncate font-semibold text-foreground sm:inline">{label}</span>
    </>
  );

  if (firms.length <= 1 && !canGroup) {
    return <div className="flex h-10 min-w-0 items-center gap-1.5 rounded-xl border bg-card px-2.5 text-sm" data-testid="firm-name">{chip}</div>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-10 min-w-0 items-center gap-1.5 rounded-xl border bg-card px-2.5 text-sm hover:bg-secondary"
        aria-label={`Firm: ${label}. Change firm`}
        data-testid="firm-picker"
      >
        {pending ? <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> : chip}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Show records of</DropdownMenuLabel>
        {firms.map((f) => (
          <DropdownMenuItem key={f.id} className="h-11 text-base" onSelect={() => choose(f.id)}>
            <Building2 aria-hidden />
            <span className="flex-1 truncate">{f.shortName}</span>
            <Check className={cn("size-4", f.id === currentId ? "opacity-100" : "opacity-0")} aria-hidden />
          </DropdownMenuItem>
        ))}
        {canGroup ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="h-11 text-base" onSelect={() => choose(GROUP_VIEW)}>
              <Layers aria-hidden />
              <span className="flex-1">{groupViewLabel}</span>
              <Check className={cn("size-4", !currentId ? "opacity-100" : "opacity-0")} aria-hidden />
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
