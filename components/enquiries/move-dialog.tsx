"use client";

import { ArrowRight, Loader2, ShoppingBag, Trophy, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { makeSaleFromEnquiryAction, moveEnquiryAction } from "@/lib/actions/enquiries";
import { stageColor } from "@/lib/crm/stages";
import { newRequestKey } from "@/lib/request-key-client";
import { cn } from "@/lib/utils";

export type Stage = { id: string; name: string; type: string; color: string };
export type Reason = { id: string; name: string };

/**
 * "Move to…": the stages as big buttons. Lost asks for a reason (big buttons; "Other" needs a note).
 * Won offers "Make the sale" (opens Save and deliver with the customer and product filled in).
 */
export function MoveDialog({
  enquiry,
  stages,
  reasons,
  open,
  onOpenChange,
  canSell,
  initialStep = "pick",
}: {
  enquiry: { id: string; name: string; stageId: string };
  stages: Stage[];
  reasons: Reason[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  canSell: boolean;
  /** Open straight at a step (a drop on Lost asks for the reason; a drop on Won offers the sale). */
  initialStep?: "pick" | "lost" | "won";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [step, setStep] = useState<"pick" | "lost" | "won">(initialStep);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const lostStage = stages.find((s) => s.type === "LOST");
  const otherId = reasons.find((r) => r.name === "Other")?.id;

  const go = (stageId: string, lost?: { reasonId: string; note: string }) =>
    start(async () => {
      setError(null);
      const r = await moveEnquiryAction(enquiry.id, stageId, lost ?? null, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      router.refresh();
      if (r.data.toType === "WON") return setStep("won");
      toast.success(`${enquiry.name}: moved`);
      close();
    });
  const close = () => {
    onOpenChange(false);
    setStep("pick");
    setReason(null);
    setNote("");
    setError(null);
  };
  const makeSale = () =>
    start(async () => {
      const r = await makeSaleFromEnquiryAction(enquiry.id);
      if (!r.ok) return setError(r.message);
      router.push(r.data.href);
    });

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{step === "lost" ? "Why was it lost?" : step === "won" ? `${enquiry.name}: Won` : `Move ${enquiry.name} to…`}</DialogTitle>
          <DialogDescription>{step === "lost" ? "Choose the reason. “Other” needs a short note." : step === "won" ? "Make the sale now? It finds or adds the customer and opens Save and deliver." : "Choose the stage."}</DialogDescription>
        </DialogHeader>
        {step === "pick" ? (
          <div className="grid gap-2">
            {stages.map((s) => (
              <Button
                key={s.id}
                type="button"
                variant="outline"
                size="lg"
                className={cn("h-14 justify-start text-base", s.id === enquiry.stageId && "border-primary bg-secondary")}
                disabled={pending || s.id === enquiry.stageId}
                onClick={() => (s.type === "LOST" ? setStep("lost") : go(s.id))}
                data-testid={`move-${s.name}`}
              >
                <span className={cn("size-3 rounded-full", stageColor(s.color).dot)} aria-hidden />
                {s.name}
                {s.type === "WON" ? <Trophy className="ml-auto size-5 text-emerald-600" aria-hidden /> : s.type === "LOST" ? <XCircle className="ml-auto size-5 text-red-600" aria-hidden /> : <ArrowRight className="ml-auto size-5 text-muted-foreground" aria-hidden />}
              </Button>
            ))}
          </div>
        ) : step === "lost" ? (
          <div className="flex flex-col gap-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {reasons.map((r) => (
                <Button key={r.id} type="button" variant={reason === r.id ? "default" : "outline"} size="lg" className="h-14 text-base" onClick={() => setReason(r.id)}>
                  {r.name}
                </Button>
              ))}
            </div>
            {reason ? <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={reason === otherId ? "Please write what happened" : "Note (optional)"} aria-label="Note" maxLength={500} /> : null}
            <Button size="lg" variant="destructive" disabled={pending || !reason || !lostStage || (reason === otherId && note.trim().length < 3)} onClick={() => reason && lostStage && go(lostStage.id, { reasonId: reason, note })}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <XCircle aria-hidden />} {error ? "Retry" : "Mark as Lost"}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {canSell ? (
              <Button size="lg" className="h-14 text-base" disabled={pending} onClick={makeSale} data-testid="make-sale">
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : <ShoppingBag aria-hidden />} Make the sale
              </Button>
            ) : null}
            <Button size="lg" variant="outline" className="h-14 text-base" onClick={close}>
              Not now
            </Button>
          </div>
        )}
        {error ? (
          <p className="text-sm font-medium text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
