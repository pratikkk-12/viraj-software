/** Sales > Payments received as Excel (same filters as the page; bank accounts as "SBI Current ••4417"). */
import { routeAllow } from "@/lib/auth/guard";
import { paymentsWorkbook } from "@/lib/payments-excel";
import { listPaymentsReceived, paymentFilters } from "@/lib/receipts-data";
import { todayInIndia } from "@/lib/tickets";

export async function GET(request: Request) {
  const gate = await routeAllow(["payments.receive", "money.sale_prices"]);
  if (gate.denied) return gate.denied;
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const d = await listPaymentsReceived(await paymentFilters(sp));
  const bytes = await paymentsWorkbook(d).xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Payments-received-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
