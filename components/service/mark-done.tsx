"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { FileField } from "@/components/orders/file-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { markVisitDoneAction } from "@/lib/actions/service";
import type { BlobEnv, UploadedFile } from "@/lib/files";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";

/** Mark done: work done, notes, optional photo. Once only (a second tap or another phone gets "already done"). */
export function MarkDone({ id, uploadEnv }: { id: string; uploadEnv: BlobEnv }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [work, setWork] = useState("");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<UploadedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      if (work.trim().length < 3) return setError("Please write the work done.");
      const r = await markVisitDoneAction(id, { workDone: work, notes: notes || null, photoFileId: photo?.id ?? null }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`${r.data.visitNo} done${r.data.incentivePaise ? `: ${formatINRShort(r.data.incentivePaise)} incentive earned` : ""}`);
      router.refresh();
    });
  return (
    <FormSection title="Mark done" icon={<CheckCircle2 className="size-5" />}>
      <div className="flex flex-col gap-4">
        <Field label="Work done" required helper="Example: Changed gearbox oil seal, tested">
          {(p) => <Input {...p} value={work} maxLength={1000} disabled={pending} onChange={(e) => setWork(e.target.value)} />}
        </Field>
        <Field label="Notes" optional>
          {(p) => <Input {...p} value={notes} maxLength={1000} disabled={pending} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
        <Field label="Photo" optional>
          {(p) => <FileField id={p.id} kind="VISIT" env={uploadEnv} value={photo} onChange={setPhoto} onBusyChange={setBusy} />}
        </Field>
        {error ? (
          <p className="font-medium text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <Button size="lg" className="self-start" disabled={pending || busy} onClick={save}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />}
          {pending ? "Saving…" : "Mark done"}
        </Button>
      </div>
    </FormSection>
  );
}
