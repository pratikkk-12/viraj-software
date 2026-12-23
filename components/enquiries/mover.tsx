"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { moveEnquiryAction } from "@/lib/actions/enquiries";
import { newRequestKey } from "@/lib/request-key-client";
import { MoveDialog, type Reason, type Stage } from "./move-dialog";

type Target = { id: string; name: string; stageId: string };

/**
 * One way to move an enquiry, used by the card menu, drag and drop and the panel's stage chips:
 * Lost asks for the reason; Won moves and then offers "Make the sale"; any other stage moves at once.
 */
export function useMover({ stages, reasons, canSell }: { stages: Stage[]; reasons: Reason[]; canSell: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ e: Target; step: "pick" | "lost" | "won" } | null>(null);
  const [pending, start] = useTransition();
  const move = (e: Target, stageId: string) => {
    if (e.stageId === stageId) return;
    const to = stages.find((s) => s.id === stageId);
    if (!to) return;
    if (to.type === "LOST") return setOpen({ e, step: "lost" });
    start(async () => {
      const r = await moveEnquiryAction(e.id, stageId, null, newRequestKey());
      if (!r.ok) return void toast.error(r.message);
      router.refresh();
      if (r.data.toType === "WON") setOpen({ e: { ...e, stageId }, step: "won" });
      else toast.success(`${e.name}: moved to ${to.name}`);
    });
  };
  const won = stages.find((s) => s.type === "WON");
  const lost = stages.find((s) => s.type === "LOST");
  return {
    pending,
    move,
    pick: (e: Target) => setOpen({ e, step: "pick" }),
    markWon: (e: Target) => won && move(e, won.id),
    markLost: (e: Target) => lost && move(e, lost.id),
    dialog: open ? (
      <MoveDialog
        key={`${open.e.id}-${open.step}`}
        enquiry={open.e}
        stages={stages}
        reasons={reasons}
        open
        initialStep={open.step}
        canSell={canSell}
        onOpenChange={(o) => !o && setOpen(null)}
      />
    ) : null,
  };
}
