/** Expenses of the firms on screen, as Excel. */
import { routeAllow } from "@/lib/auth/guard";
import { listExpenses } from "@/lib/dealer-data";
import { expensesWorkbook } from "@/lib/expenses-excel";
import { todayInIndia } from "@/lib/tickets";

export async function GET() {
  const gate = await routeAllow(["expenses.create", "expenses.approve", "expenses.view"]);
  if (gate.denied) return gate.denied;
  const { rows } = await listExpenses();
  const bytes = await expensesWorkbook(rows).xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Expenses-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
