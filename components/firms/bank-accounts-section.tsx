"use client";

import { Landmark, Loader2, Pencil, Plus, Power } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveBankAccountAction, setBankAccountActiveAction } from "@/lib/actions/receipts";

export interface BankAccountRow {
  id: string;
  nickname: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  branch: string;
  upiId: string;
  printOnInvoice: boolean;
  isActive: boolean;
  label: string;
  payments: number;
}

const EMPTY = { nickname: "", bankName: "", accountNo: "", ifsc: "", branch: "", upiId: "", printOnInvoice: false };

/**
 * Settings > Firms > Bank accounts. Only people who manage bank accounts reach this. Everyone else
 * sees "SBI Current ••4417". An account with payments can be switched off, never deleted.
 */
export function BankAccountsSection({ firmId, firmName, accounts }: { firmId: string; firmName: string; accounts: BankAccountRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...p }));

  const open = (a: BankAccountRow | null) => {
    setError(null);
    setEditing(a ? a.id : "new");
    setForm(a ? { nickname: a.nickname, bankName: a.bankName, accountNo: a.accountNo, ifsc: a.ifsc, branch: a.branch, upiId: a.upiId, printOnInvoice: a.printOnInvoice } : { ...EMPTY, printOnInvoice: !accounts.some((x) => x.printOnInvoice) });
  };
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveBankAccountAction(firmId, editing === "new" ? null : editing, form);
      if (!r.ok) return setError(r.message);
      toast.success("Bank account saved");
      setEditing(null);
      router.refresh();
    });
  const toggle = (a: BankAccountRow) =>
    start(async () => {
      const r = await setBankAccountActiveAction(a.id, !a.isActive);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      toast.success(a.isActive ? `${a.nickname} switched off` : `${a.nickname} switched on`);
      router.refresh();
    });

  return (
    <div className="mt-8">
      <FormSection title="Bank accounts" description={`${firmName}'s accounts for UPI, RTGS and NEFT money. The one marked "Print on invoice" appears in the bank details on invoices.`} icon={<Landmark className="size-5" />}>
        <div className="flex flex-col gap-3">
          {accounts.length ? (
            <ul className="flex flex-col gap-2">
              {accounts.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-semibold">
                      {a.nickname}
                      {a.printOnInvoice ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Print on invoice</span> : null}
                      {!a.isActive ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Switched off</span> : null}
                    </span>
                    <span className="block text-sm break-words text-muted-foreground">
                      {a.bankName}
                      {a.branch ? `, ${a.branch}` : ""} · A/c <span className="font-mono">{a.accountNo}</span> · IFSC <span className="font-mono">{a.ifsc}</span>
                      {a.upiId ? ` · UPI ${a.upiId}` : ""}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Others see it as “{a.label}” · {a.payments ? `${a.payments} payment${a.payments === 1 ? "" : "s"}` : "No payments yet"}
                    </span>
                  </span>
                  <span className="flex gap-2">
                    <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => open(a)}>
                      <Pencil aria-hidden /> Change
                    </Button>
                    <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => toggle(a)}>
                      <Power aria-hidden /> {a.isActive ? "Switch off" : "Switch on"}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No bank accounts yet. Add one so UPI, RTGS and NEFT payments can say which account got the money.</p>
          )}

          {editing ? (
            <div className="flex flex-col gap-3 rounded-xl border bg-secondary/40 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Short name" required helper="Example: SBI Current">
                  {(p) => <Input {...p} value={form.nickname} onChange={(e) => set({ nickname: e.target.value })} maxLength={40} />}
                </Field>
                <Field label="Bank name" required>
                  {(p) => <Input {...p} value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} maxLength={80} />}
                </Field>
                <Field label="Account number" required>
                  {(p) => <Input {...p} inputMode="numeric" value={form.accountNo} onChange={(e) => set({ accountNo: e.target.value })} maxLength={30} />}
                </Field>
                <Field label="IFSC" required helper="Example: SBIN0001234">
                  {(p) => <Input {...p} value={form.ifsc} onChange={(e) => set({ ifsc: e.target.value.toUpperCase() })} maxLength={11} />}
                </Field>
                <Field label="Branch" optional>
                  {(p) => <Input {...p} value={form.branch} onChange={(e) => set({ branch: e.target.value })} maxLength={80} />}
                </Field>
                <Field label="UPI ID" optional helper="Example: viraj@sbi">
                  {(p) => <Input {...p} value={form.upiId} onChange={(e) => set({ upiId: e.target.value })} maxLength={80} />}
                </Field>
              </div>
              <label className="flex min-h-11 items-center gap-3 text-base">
                <input type="checkbox" className="size-5" checked={form.printOnInvoice} onChange={(e) => set({ printOnInvoice: e.target.checked })} />
                Print on invoice (only one account per firm)
              </label>
              {error ? (
                <p className="font-medium text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="flex gap-2">
                <Button type="button" size="lg" disabled={pending} onClick={save}>
                  {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                  {pending ? "Saving…" : "Save bank account"}
                </Button>
                <Button type="button" size="lg" variant="ghost" disabled={pending} onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" className="h-11 self-start" onClick={() => open(null)}>
              <Plus aria-hidden /> Add bank account
            </Button>
          )}
        </div>
      </FormSection>
    </div>
  );
}
