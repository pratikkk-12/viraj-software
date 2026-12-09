import type { Metadata } from "next";
import { Download } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { EmployeeForm } from "@/components/payroll/employee-form";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { pointsText } from "@/lib/incentives";
import { getEmployee, getEmployeeForm } from "@/lib/payroll-data";
import { monthLabel } from "@/lib/payroll";
import { formatINRShort } from "@/lib/pricing";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Employee" };

export default function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AreaGate perm={["employees.manage", "payroll.view"]} area="Employees">
      <Suspense fallback={<FormSkeleton />}>
        <Body params={params} />
      </Suspense>
    </AreaGate>
  );
}

const paidText = (paid: { mode: string; amountPaise: number; bank: string | null; reference: string | null }[]) => paid.map((p) => `${p.mode} ${formatINRShort(p.amountPaise)}${p.bank ? ` (${p.bank})` : ""}`).join(" + ") || "Nothing paid";

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = await getEmployee(id);
  if (!e) notFound();
  const form = e.canEdit ? await getEmployeeForm(id) : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={e.name}
        description={`${e.job} · ${e.firm}${e.mobile ? ` · ${e.mobile}` : ""}${e.joinedOn ? ` · joined ${formatDate(e.joinedOn)}` : ""}${e.isActive ? "" : " · has left"}`}
        actions={
          e.pay ? (
            <Button asChild variant="outline">
              <a href={`/api/employees/${e.id}/export`}>
                <Download aria-hidden /> Excel
              </a>
            </Button>
          ) : null
        }
      />
      {e.pay ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border bg-card p-4">
              <dt className="text-sm text-muted-foreground">Monthly salary</dt>
              <dd className="text-2xl font-semibold tabular-nums">{formatINRShort(e.pay.salaryPaise)}</dd>
            </div>
            <div className="rounded-2xl border bg-card p-4">
              <dt className="text-sm text-muted-foreground">Advance to take back</dt>
              <dd className="text-2xl font-semibold tabular-nums">{formatINRShort(e.pay.advanceBalancePaise)}</dd>
            </div>
            <div className="rounded-2xl border bg-card p-4">
              <dt className="text-sm text-muted-foreground">Points balance</dt>
              <dd className="text-3xl font-bold tabular-nums">{e.pay.points.balance.toLocaleString("en-IN")}</dd>
              <dd className="text-sm text-muted-foreground">
                {pointsText(e.pay.points.earned)} earned, {pointsText(e.pay.points.paid)} paid out ·{" "}
                <Link href={`/incentives?employee=${e.id}`} className="text-primary underline-offset-2 hover:underline">
                  See points
                </Link>
              </dd>
            </div>
          </dl>
          <section className="rounded-2xl border bg-card p-4 text-sm">
            <h2 className="mb-2 text-lg font-semibold">Salary history</h2>
            {e.pay.salaries.length ? (
              <ul className="flex flex-col divide-y">
                {e.pay.salaries.map((x) => (
                  <li key={x.id} className="flex flex-col gap-0.5 py-2">
                    <span className="font-medium">
                      {monthLabel(x.month)} · net {formatINRShort(x.netPaidPaise)}
                    </span>
                    <span className="text-muted-foreground">
                      Salary {formatINRShort(x.salaryPaise)}
                      {x.advanceBackPaise ? ` − advance ${formatINRShort(x.advanceBackPaise)}` : ""}
                      {x.pointsPaidOut ? ` + ${formatINRShort(x.incentivesPaise)} for ${pointsText(x.pointsPaidOut)}` : ""} · paid {formatDate(x.date)} · {paidText(x.paid)} · {x.expenseNo}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No salary saved yet.</p>
            )}
          </section>
          <section className="rounded-2xl border bg-card p-4 text-sm">
            <h2 className="mb-2 text-lg font-semibold">Advances</h2>
            {e.pay.advances.length ? (
              <ul className="flex flex-col divide-y">
                {e.pay.advances.map((x) => (
                  <li key={x.id} className="flex flex-col gap-0.5 py-2">
                    <span className="font-medium">
                      {formatINRShort(x.amountPaise)} on {formatDate(x.date)}
                    </span>
                    <span className="text-muted-foreground">
                      {x.reason} · {paidText(x.paid)} · {x.expenseNo}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No advances.</p>
            )}
          </section>
        </>
      ) : null}
      {form ? <EmployeeForm id={e.id} initial={form.initial} firms={form.firms} users={form.users} canPay={form.canPay} /> : null}
    </div>
  );
}
