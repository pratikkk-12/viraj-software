"use client";

import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Priority stars (0 to 3). With onChange: tap a star to set it, tap the same one again to clear. */
export function Stars({ value, onChange, size = "sm", disabled }: { value: number; onChange?: (n: number) => void; size?: "sm" | "lg"; disabled?: boolean }) {
  const icon = size === "lg" ? "size-6" : "size-3.5";
  if (!onChange)
    return value ? (
      <span className="inline-flex items-center" aria-label={`Priority: ${value} of 3`}>
        {[1, 2, 3].map((n) => (
          <Star key={n} className={cn(icon, n <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30")} aria-hidden />
        ))}
      </span>
    ) : null;
  return (
    <span className="inline-flex items-center" role="group" aria-label="Priority">
      {[1, 2, 3].map((n) => (
        <button key={n} type="button" disabled={disabled} onClick={() => onChange(value === n ? 0 : n)} aria-label={`${n} star${n === 1 ? "" : "s"}`} aria-pressed={n <= value} className="grid size-11 place-items-center rounded-full hover:bg-secondary disabled:opacity-50">
          <Star className={cn(icon, n <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/50")} aria-hidden />
        </button>
      ))}
    </span>
  );
}
