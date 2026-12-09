import { CircleCheckBig, CircleX, PackageSearch, UserX, type LucideIcon } from "lucide-react";
import type { Outcome } from "@/lib/service";

/** One picture per result, used on the Mark done buttons, the confirm screen, the visit page and the unit history. */
export const OUTCOME_ICONS: Record<Outcome, LucideIcon> = { DONE: CircleCheckBig, PART_NEEDED: PackageSearch, NOT_THERE: UserX, NOT_FIXED: CircleX };
