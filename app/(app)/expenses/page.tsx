import type { Metadata } from "next";
import { Banknote, Download, HandCoins, ReceiptIndianRupee } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { Can } from "@/components/auth/permissions-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { AddExpense, ExpenseList } from "@/components/dealer/expenses";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { blobEnv } from "@/lib/blob";
import { listExpenses } from "@/lib/dealer-data";
import { ADVANCE, SALARIES_NOT_INCLUDED } from "@/lib/payroll";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Expenses" };

type Sp = Promise<Record<string, string | string[] | undefined>>;
const TABS = [
  ["", "All"],
  ["PENDING", "Waiting for approval"],
  ["APPROVED", "Approved"],
  ["REJECTED", "Rejected"],
];

export default function ExpensesPage({ searchParams }: { searchParams: Sp }) {
  return (
    <AreaGate perm={["expenses.create", "expenses.approve", "expenses.view"]} area="Expenses">
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AreaGate>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  const d = await listExpenses(status);
  // An advance is not an expense (the employee pays it back).
  const total = d.rows.filter((r) => r.status !== "REJECTED" && r.category !== ADVANCE).reduce((a, r) => a + r.amountPaise, 0);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Expenses"
        description={d.canApprove ? "Expenses of the firms on screen. Approve or reject the ones waiting." : d.seesAll ? "Expenses of the firms on screen." : "Your expenses for the firm on screen."}
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/api/expenses/export">
                <Download aria-hidden /> Excel
              </a>
            </Button>
            {d.canPay ? (
              <>
                <Button asChild variant="outline">
                  <Link href="/expenses/advance">
                    <HandCoins aria-hidden /> Give advance
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/expenses/salary">
                    <Banknote aria-hidden /> Pay salary
                  </Link>
                </Button>
              </>
            ) : null}
            <Can perm="expenses.create">
              <AddExpense firm={d.firm?.shortName ?? null} uploadEnv={blobEnv()} cranes={d.cranes} />
            </Can>
          </>
        }
      />
      <nav aria-label="Show" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-1 rounded-xl bg-secondary p-1">
          {TABS.map(([k, label]) => (
            <li key={k}>
              <Link href={k ? `/expenses?status=${k}` : "/expenses"} aria-current={status === k ? "page" : undefined} className={cn("flex h-9 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap", status === k ? "bg-card text-primary shadow-sm" : "text-muted-foreground")}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {d.rows.length ? (
        <>
          <p className="text-sm text-muted-foreground">
            {d.rows.length} expense{d.rows.length === 1 ? "" : "s"} · {formatINR(total)} (not counting rejected{d.payrollHidden ? "" : " or advances"}){d.payrollHidden ? ` · ${SALARIES_NOT_INCLUDED}` : ""}
          </p>
          <ExpenseList rows={d.rows} canApprove={d.canApprove} />
        </>
      ) : (
        <EmptyState icon={ReceiptIndianRupee} title="No expenses here" description="Fuel, travel, repairs, office and other costs, with a photo of the bill." />
      )}
    </div>
  );
}
