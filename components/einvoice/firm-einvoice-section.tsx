"use client";

import { FileCheck2, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { saveFirmEinvoiceAction } from "@/lib/actions/einvoice";

/** Settings > Firms: "E-invoice needed" and "Report within 30 days" (Owner, Accounts). */
export function FirmEinvoiceSection({ firmId, initial }: { firmId: string; initial: { einvoiceNeeded: boolean; einvoiceReport30: boolean } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [needed, setNeeded] = useState(initial.einvoiceNeeded);
  const [r30, setR30] = useState(initial.einvoiceReport30);
  const save = () =>
    start(async () => {
      const r = await saveFirmEinvoiceAction(firmId, { einvoiceNeeded: needed, einvoiceReport30: needed && r30 });
      if (!r.ok) return void toast.error(r.message);
      toast.success("Saved. New bills follow this; bills already saved don't change.");
      router.refresh();
    });
  return (
    <FormSection title="E-invoice" icon={<FileCheck2 className="size-5" />} description="Depends on the firm's yearly turnover: the CA confirms. B2B bills (buyers with a GSTIN) then need an e-invoice; farmers without a GSTIN never do.">
      <div className="flex flex-col gap-4">
        <label className="flex min-h-11 items-center gap-3">
          <Switch checked={needed} onCheckedChange={setNeeded} aria-label="E-invoice needed" />
          <span className="text-base font-medium">E-invoice needed</span>
          <span className="text-sm text-muted-foreground">Turnover above ₹5 crore in any year since 2017-18</span>
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <Switch checked={needed && r30} disabled={!needed} onCheckedChange={setR30} aria-label="Report within 30 days" />
          <span className="text-base font-medium">Report within 30 days</span>
          <span className="text-sm text-muted-foreground">Yearly turnover of ₹10 crore or more</span>
        </label>
        <div>
          <Button type="button" className="h-11" disabled={pending} onClick={save}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save
          </Button>
        </div>
      </div>
    </FormSection>
  );
}
