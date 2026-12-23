"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createEnquiryAction } from "@/lib/actions/enquiries";
import { cleanIndianMobile } from "@/lib/enquiries";
import { newRequestKey } from "@/lib/request-key-client";
import { cn } from "@/lib/utils";

type Data = {
  firm: { id: string; shortName: string } | null;
  products: { id: string; name: string; model: string | null }[];
  sources: { id: string; name: string }[];
  team: { teamMemberId: string; name: string }[];
  canAssign: boolean;
  me: { teamMemberId: string; name: string };
};

/** Add an enquiry: name and mobile first (the mobile is checked for repeats), the rest optional. */
/** The new-enquiry form. With stageId (from a column's "+") it starts in that stage, otherwise in the first one. */
export function EnquiryForm({ data, stageId }: { data: Data; stageId?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key] = useState(newRequestKey);
  const [products, setProducts] = useState<string[]>([]);
  const [source, setSource] = useState(data.sources[0]?.name ?? "Walk-in");
  const [error, setError] = useState<string | null>(null);
  const [dup, setDup] = useState<{ id: string; leadNo: string; name: string } | null>(null);

  const submit = (fd: FormData) => {
    setError(null);
    setDup(null);
    const name = String(fd.get("name") ?? "").trim();
    const mobile = String(fd.get("mobile") ?? "");
    if (!name) return setError("Please type the farmer's name.");
    if (!cleanIndianMobile(mobile).valid) return setError("Please type a 10-digit mobile number (starting 6, 7, 8 or 9).");
    const t = (k: string) => String(fd.get(k) ?? "").trim() || null;
    start(async () => {
      const r = await createEnquiryAction({
        name,
        mobile,
        village: t("village"),
        taluka: t("taluka"),
        district: t("district"),
        productIds: products,
        interestedText: t("interestedText"),
        source,
        assignedTo: data.canAssign ? t("assignedTo") : data.me.teamMemberId,
        nextFollowUp: t("nextFollowUp"),
        notes: t("notes"),
        stageId: stageId ?? null,
        requestKey: key,
      });
      if (!r.ok) {
        setError(r.message);
        if (r.duplicate) setDup(r.duplicate);
        return;
      }
      toast.success(`Enquiry ${r.data.leadNo} added`);
      router.push(`/enquiries?enquiry=${r.data.id}`);
    });
  };

  return (
    <form action={submit} className="flex max-w-2xl flex-col gap-5">
      <Field label="Farmer's name" name="name" required autoComplete="off" />
      <Field label="Mobile" name="mobile" required inputMode="tel" autoComplete="off" hint="10 digits. We check it against customers and open enquiries." />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Village" name="village" />
        <Field label="Taluka" name="taluka" />
        <Field label="District" name="district" />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Interested in</legend>
        <div className="flex flex-wrap gap-2">
          {data.products.map((p) => {
            const on = products.includes(p.id);
            return (
              <button key={p.id} type="button" aria-pressed={on} onClick={() => setProducts((x) => (on ? x.filter((i) => i !== p.id) : [...x, p.id]))} className={cn("min-h-11 rounded-full border px-3 text-sm", on ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                {p.name}
              </button>
            );
          })}
        </div>
        <Input name="interestedText" placeholder="Anything else (e.g. 7 ft rotavator, on loan)" className="h-11" aria-label="Interested in, in your words" />
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Where did they hear about us?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {data.sources.map((s) => (
            <button key={s.id} type="button" aria-pressed={source === s.name} onClick={() => setSource(s.name)} className={cn("min-h-12 rounded-xl border px-2 text-sm font-medium", source === s.name ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              {s.name}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {data.canAssign ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="assignedTo">Assigned to</Label>
            <select id="assignedTo" name="assignedTo" className="h-11 rounded-md border bg-card px-2" defaultValue="">
              <option value="">Nobody yet</option>
              {data.team.map((t) => (
                <option key={t.teamMemberId} value={t.teamMemberId}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p className="self-end text-sm text-muted-foreground">Assigned to you ({data.me.name}).</p>
        )}
        <Field label="Next follow-up" name="nextFollowUp" type="date" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" name="notes" rows={3} />
      </div>
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}{" "}
          {dup ? (
            <Link href={`/enquiries/${dup.id}`} className="font-semibold underline">
              Open {dup.leadNo} ({dup.name})
            </Link>
          ) : null}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" className="h-12 flex-1 text-base sm:flex-none" disabled={pending}>
          {pending ? "Saving…" : "Save enquiry"}
        </Button>
        <Button asChild type="button" variant="outline" size="lg" className="h-12 text-base">
          <Link href="/enquiries">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}

function Field({ label, name, hint, ...rest }: { label: string; name: string; hint?: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} className="h-11" {...rest} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
