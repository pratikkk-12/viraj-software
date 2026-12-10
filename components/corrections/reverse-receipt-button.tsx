"use client";

import { Loader2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reverseReceiptAction } from "@/lib/actions/corrections";
import { newRequestKey } from "@/lib/request-key-client";

/** "Reverse receipt": a wrong receipt stops counting, with a reason. Then enter it again correctly. */
export function ReverseReceiptButton({ receiptId, receiptNo }: { receiptId: string; receiptNo: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <Button variant="outline" size="sm" className="self-start" onClick={() => setOpen(true)}>
        <Undo2 aria-hidden /> Reverse receipt
      </Button>
    );
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-2">
      <Field label={`Why is ${receiptNo} wrong?`} required>
        {(p) => <Textarea {...p} value={reason} maxLength={300} placeholder="Entered twice" onChange={(e) => setReason(e.target.value)} />}
      </Field>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          variant="destructive"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await reverseReceiptAction(receiptId, reason, key);
              if (!r.ok) return setError(r.message);
              setKey(newRequestKey());
              toast.success(`Receipt ${r.data.receiptNo} reversed. Enter it again correctly.`);
              setOpen(false);
              router.refresh();
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />} Reverse it
        </Button>
        <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Back
        </Button>
      </div>
    </div>
  );
}
