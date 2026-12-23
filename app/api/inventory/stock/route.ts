/** Inventory > Items > Excel: the stock of the firms on screen, from the same loader as the list (so it matches the screen). */
import { routeAllow } from "@/lib/auth/guard";
import { getFirmContext } from "@/lib/firm-context";
import { listInvItems } from "@/lib/inventory-data";
import { stockWorkbook } from "@/lib/inventory/stock-excel";
import { todayInIndia } from "@/lib/tickets";

export async function GET() {
  const gate = await routeAllow("inventory.view");
  if (gate.denied) return gate.denied;
  const [items, ctx] = await Promise.all([listInvItems(), getFirmContext()]);
  const bytes = await stockWorkbook(items, ctx.current?.shortName ?? "all firms").xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Stock-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
