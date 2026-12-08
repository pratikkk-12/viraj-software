"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, Hash, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes";
import { saveFirmAction } from "@/lib/actions/firms";
import { firmFormSchema, stateFromGstin, suggestedPrefixes, type FirmFormInput } from "@/lib/firms";
import { INDIAN_STATES, stateByCode } from "@/lib/india";

export function FirmForm({ firmId, initial }: { firmId: string | null; initial: FirmFormInput }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const form = useForm<FirmFormInput>({ resolver: zodResolver(firmFormSchema) as never, defaultValues: initial, mode: "onTouched" });
  const { register, control, handleSubmit, formState, setValue, getValues } = form;
  const e = formState.errors;
  useUnsavedChangesWarning(formState.isDirty);
  const gstin = useWatch({ control, name: "gstin" });
  const fromGst = stateFromGstin(gstin);

  const onSubmit = handleSubmit(
    () =>
      start(async () => {
        const v = getValues();
        const r = await saveFirmAction(firmId, v);
        if (!r.ok) return void toast.error(r.message);
        form.reset(v);
        toast.success(firmId ? "Firm saved" : `Firm “${r.data.shortName}” added`);
        router.push("/settings/firms");
        router.refresh();
      }),
    () => toast.error("Some details need a second look. Please check the fields marked in red."),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <FormSection title="Firm" icon={<Building2 className="size-5" />} description="Prints on this firm's invoices, purchases, delivery notes, PDFs and Excel files.">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field label="Short name" required error={e.shortName?.message} helper="Shown in the firm picker, e.g. Branch 2">
            {(p) => <Input {...p} {...register("shortName")} maxLength={60} />}
          </Field>
          <Field label="Short code" required error={e.code?.message} helper="Up to 6 letters, e.g. B2">
            {(p) => (
              <Input
                {...p}
                className="font-mono uppercase"
                maxLength={6}
                {...register("code", {
                  onChange: (ev) => {
                    const code = String(ev.target.value).toUpperCase();
                    setValue("code", code);
                    // A new firm: suggest its number prefixes from the code.
                    if (!firmId) for (const [k, v] of Object.entries(suggestedPrefixes(code))) setValue(k as keyof FirmFormInput, v as never);
                  },
                })}
              />
            )}
          </Field>
          <Field label="Legal name" required error={e.legalName?.message} helper="Exactly as registered for GST" className="md:col-span-2">
            {(p) => <Input {...p} {...register("legalName")} maxLength={200} />}
          </Field>
          <Field label="Owner name" optional error={e.ownerName?.message}>
            {(p) => <Input {...p} {...register("ownerName")} maxLength={120} />}
          </Field>
          <Field
            label="GST number (GSTIN)"
            optional
            error={e.gstin?.message}
            helper={fromGst ? `State: ${stateByCode(fromGst)?.name ?? fromGst}` : "15 characters, e.g. 27AABCU9603R1ZM. The state comes from it."}
          >
            {(p) => <Input {...p} className="font-mono uppercase" maxLength={15} {...register("gstin", { onChange: (ev) => setValue("gstin", String(ev.target.value).toUpperCase()) })} />}
          </Field>
          {!fromGst ? (
            <Field label="State" required error={e.stateCode?.message} helper="Used for GST when the firm has no GSTIN">
              {(p) => (
                <select {...p} {...register("stateCode")} className="h-11 rounded-xl border bg-card px-3 text-base">
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          <Field label="Billing address" required error={e.address?.message} className="md:col-span-2">
            {(p) => <Textarea {...p} rows={2} {...register("address")} maxLength={400} />}
          </Field>
          <Field label="PIN code" optional error={e.pincode?.message} helper="Needed for e-way bills">
            {(p) => <Input {...p} inputMode="numeric" {...register("pincode")} maxLength={7} />}
          </Field>
          <Field label="Phone" optional error={e.phone?.message}>
            {(p) => <Input {...p} type="tel" {...register("phone")} maxLength={20} />}
          </Field>
          <Field label="Email" optional error={e.email?.message}>
            {(p) => <Input {...p} type="email" {...register("email")} maxLength={200} />}
          </Field>
        </div>
      </FormSection>

      <FormSection title="Number prefixes" icon={<Hash className="size-5" />} description="Each firm has its own series, restarting every financial year (April to March).">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field label="Sales invoice" required error={e.salesPrefix?.message} helper="e.g. B2 gives B2/2026-27/0081">
            {(p) => <Input {...p} className="font-mono uppercase" {...register("salesPrefix")} maxLength={20} />}
          </Field>
          <Field label="Purchase record" required error={e.purchasePrefix?.message} helper="e.g. B2/PUR gives B2/PUR/2026-27/0007">
            {(p) => <Input {...p} className="font-mono uppercase" {...register("purchasePrefix")} maxLength={20} />}
          </Field>
          <Field label="Delivery note" required error={e.deliveryPrefix?.message} helper="e.g. B2/DN">
            {(p) => <Input {...p} className="font-mono uppercase" {...register("deliveryPrefix")} maxLength={20} />}
          </Field>
          <Field label="Expense" required error={e.expensePrefix?.message} helper="e.g. B2/EXP">
            {(p) => <Input {...p} className="font-mono uppercase" {...register("expensePrefix")} maxLength={20} />}
          </Field>
          <label className="flex min-h-11 items-center gap-3">
            <Controller control={control} name="isActive" render={({ field }) => <Switch checked={field.value ?? true} onCheckedChange={field.onChange} aria-label="Active" />} />
            <span className="text-base font-medium">Active</span>
            <span className="text-sm text-muted-foreground">Inactive firms leave the picker; their records stay.</span>
          </label>
        </div>
      </FormSection>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          {pending ? "Saving…" : firmId ? "Save firm" : "Add firm"}
        </Button>
      </div>
    </form>
  );
}
