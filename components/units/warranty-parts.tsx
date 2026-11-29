import { CheckCircle2, CircleSlash, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Part = { part: string; months: number; covers: string; excludes: string; status: { state: "ACTIVE" | "EXPIRED" | "NOT_COVERED"; text: string } };

/** Each part: Active (until …) / Expired (on …) / Not covered. */
export function WarrantyParts({ parts }: { parts: Part[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {parts.map((p) => {
        const Icon = p.status.state === "ACTIVE" ? CheckCircle2 : p.status.state === "EXPIRED" ? XCircle : CircleSlash;
        return (
          <li key={p.part} className={cn("flex flex-col gap-0.5 rounded-lg border px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between", p.status.state === "ACTIVE" ? "border-emerald-200 bg-emerald-50" : p.status.state === "EXPIRED" ? "border-red-200 bg-red-50" : "bg-secondary")}>
            <span className="flex items-center gap-2 font-medium">
              <Icon className={cn("size-4", p.status.state === "ACTIVE" ? "text-emerald-700" : p.status.state === "EXPIRED" ? "text-red-700" : "text-muted-foreground")} aria-hidden />
              {p.part} <span className="font-normal text-muted-foreground">({p.months} months)</span>
            </span>
            <span className={cn("font-semibold", p.status.state === "ACTIVE" ? "text-emerald-800" : p.status.state === "EXPIRED" ? "text-red-700" : "text-muted-foreground")} data-testid={`part-${p.part}`}>
              {p.status.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
