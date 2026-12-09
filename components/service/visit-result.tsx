import { Check } from "lucide-react";
import type { WorkTile } from "@/db/schema";
import { OUTCOMES, type Outcome } from "@/lib/service";
import { cn } from "@/lib/utils";
import { OUTCOME_ICONS } from "./outcome-icons";
import { AudioButton } from "./voice-note";

const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** What happened on a visit: the result, the work tiles, the photo and the voice note (visit page and unit history). */
export function VisitResult({
  outcome,
  workTiles,
  photoFileId,
  voiceFileId,
  notes,
  at,
  by,
  compact,
}: {
  outcome: Outcome;
  workTiles: WorkTile[];
  photoFileId: string | null;
  voiceFileId: string | null;
  notes?: string | null;
  at?: string | null;
  by?: string | null;
  compact?: boolean;
}) {
  const Icon = OUTCOME_ICONS[outcome];
  return (
    <div className={cn("flex flex-col gap-3", compact ? "text-sm" : "text-base")}>
      <p className="flex items-center gap-2 font-semibold">
        <Icon className={cn(compact ? "size-5" : "size-6", outcome === "DONE" ? "text-emerald-700" : "text-amber-700")} aria-hidden />
        <span>
          {OUTCOMES[outcome].en} <span className="font-normal text-muted-foreground">({OUTCOMES[outcome].mr})</span>
        </span>
      </p>
      {at || by ? <p className="text-muted-foreground">{[at ? when(at) : null, by].filter(Boolean).join(" · ")}</p> : null}
      {workTiles.length ? (
        <ul className="flex flex-wrap gap-2" aria-label="Work done">
          {workTiles.map((t) => (
            <li key={t.id} className="flex items-center gap-1.5 rounded-full border-2 border-primary/50 bg-primary/5 px-3 py-1">
              <Check className="size-4 text-primary" strokeWidth={3} aria-hidden />
              {t.en} <span className="text-muted-foreground">({t.mr})</span>
            </li>
          ))}
        </ul>
      ) : null}
      {notes ? <p className="text-muted-foreground">{notes}</p> : null}
      {photoFileId || voiceFileId ? (
        <div className="flex flex-wrap items-center gap-3">
          {photoFileId ? (
            <a href={`/api/files/${photoFileId}`} target="_blank" rel="noreferrer" aria-label="Open the photo">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private file served by our own route */}
              <img src={`/api/files/${photoFileId}`} alt="Photo from the visit" loading="lazy" className={cn("rounded-xl border object-cover", compact ? "size-20" : "size-28")} />
            </a>
          ) : null}
          {voiceFileId ? (
            <div className="min-w-56">
              <AudioButton src={`/api/files/${voiceFileId}`} label="Voice note from the visit" fetchFirst />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
