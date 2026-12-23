"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { doneFollowUpAction, planFollowUpAction } from "@/lib/actions/enquiries";
import { CALL_OUTCOMES, FOLLOW_UP_TYPES, type CallOutcome, type FollowUpType } from "@/lib/enquiries";
import { newRequestKey } from "@/lib/request-key-client";
import { addDays } from "@/lib/tickets";
import { cn } from "@/lib/utils";

const choice = (on: boolean) => cn("min-h-12 rounded-xl border px-2 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card");

/** Plan a follow-up: type, day (quick choices or a date), optional time, who (if they may assign), note. */
export function PlanFollowUpDialog({
  enquiry,
  today,
  team,
  canAssign,
  assignedTo,
  open,
  onOpenChange,
  initialType = "CALL",
}: {
  enquiry: { id: string; name: string };
  today: string;
  team: { teamMemberId: string; name: string }[];
  canAssign: boolean;
  assignedTo: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialType?: FollowUpType;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [type, setType] = useState<FollowUpType>(initialType);
  const [date, setDate] = useState(addDays(today, 1));
  const [time, setTime] = useState("");
  const [who, setWho] = useState(assignedTo ?? "");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const days = [
    ["Today", today],
    ["Tomorrow", addDays(today, 1)],
    ["In 3 days", addDays(today, 3)],
    ["Next week", addDays(today, 7)],
  ] as const;
  const save = () =>
    start(async () => {
      const r = await planFollowUpAction(enquiry.id, { type, date, time: time || null, assignedTo: canAssign ? who || null : undefined, note: note.trim() || null }, key);
      if (!r.ok) return void toast.error(r.message);
      toast.success(`${FOLLOW_UP_TYPES[type]} planned`);
      setKey(newRequestKey());
      onOpenChange(false);
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Plan a follow-up</DialogTitle>
          <DialogDescription>{enquiry.name}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="sr-only">Type</legend>
            {(Object.keys(FOLLOW_UP_TYPES) as FollowUpType[]).map((t) => (
              <button key={t} type="button" aria-pressed={type === t} className={choice(type === t)} onClick={() => setType(t)}>
                {FOLLOW_UP_TYPES[t]}
              </button>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">When</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {days.map(([label, d]) => (
                <button key={label} type="button" aria-pressed={date === d} className={choice(date === d)} onClick={() => setDate(d)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="h-11" aria-label="Date" />
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-11" aria-label="Time (optional)" />
            </div>
          </fieldset>
          {canAssign ? (
            <label className="flex flex-col gap-1 text-sm font-medium">
              Who
              <select className="h-11 rounded-md border bg-card px-2 font-normal" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">Nobody yet</option>
                {team.map((t) => (
                  <option key={t.teamMemberId} value={t.teamMemberId}>{t.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional), e.g. bring the 7 ft brochure" aria-label="Note" maxLength={500} />
          <Button size="lg" className="h-12 text-base" disabled={pending || !date || date < today} onClick={save}>
            {pending ? "Saving…" : "Plan it"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Mark a follow-up done: Answered, No answer or Call later, a note, then offer to plan the next one. */
export function DoneFollowUpDialog({ followUp, open, onOpenChange, onPlanNext }: { followUp: { id: string; label: string }; open: boolean; onOpenChange: (o: boolean) => void; onPlanNext: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<CallOutcome | null>(null);
  const [note, setNote] = useState("");
  const [key] = useState(newRequestKey);
  const [saved, setSaved] = useState(false);
  const save = () =>
    start(async () => {
      if (!result) return;
      const r = await doneFollowUpAction(followUp.id, { result, note: note.trim() || null }, key);
      if (!r.ok) return void toast.error(r.message);
      setSaved(true);
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{saved ? "Saved. Plan the next one?" : `${followUp.label}: how did it go?`}</DialogTitle>
          <DialogDescription>{saved ? "A next follow-up keeps this enquiry moving." : "Choose one, and add a note if you like."}</DialogDescription>
        </DialogHeader>
        {saved ? (
          <div className="grid gap-2">
            <Button size="lg" className="h-12 text-base" onClick={onPlanNext}>Plan the next follow-up</Button>
            <Button size="lg" variant="outline" className="h-12 text-base" onClick={() => onOpenChange(false)}>Not now</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-2">
              {CALL_OUTCOMES.map((o) => (
                <button key={o} type="button" aria-pressed={result === o} className={choice(result === o)} onClick={() => setResult(o)}>
                  {o}
                </button>
              ))}
            </div>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did they say? (optional)" aria-label="Note" maxLength={500} />
            <Button size="lg" className="h-12 text-base" disabled={pending || !result} onClick={save}>
              {pending ? "Saving…" : "Mark done"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
