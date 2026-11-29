import { cn } from "@/lib/utils";

const TONES = {
  green: "border-emerald-200 bg-emerald-50 text-emerald-800",
  amber: "border-amber-200 bg-amber-50 text-amber-900",
  blue: "border-sky-200 bg-sky-50 text-sky-800",
  slate: "border-slate-200 bg-slate-100 text-slate-700",
} as const;

/** Available / Reserved / In transit to Branch 2 / Sold to Customer A. */
export function UnitStatusChip({ tone, text, className }: { tone: keyof typeof TONES; text: string; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-medium", TONES[tone], className)}>{text}</span>;
}

export const STATUS_WORDS: Record<string, { tone: keyof typeof TONES; text: string }> = {
  AVAILABLE: { tone: "green", text: "Available" },
  RESERVED: { tone: "amber", text: "Reserved" },
  IN_TRANSIT: { tone: "blue", text: "In transit" },
  SOLD: { tone: "slate", text: "Sold" },
};
