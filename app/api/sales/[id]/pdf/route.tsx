/**
 * The GST tax invoice PDF (customer and interfirm sales). Always the original number and date.
 * Every print after the first is logged ("Reprinted by ..."). Printing never changes stock,
 * warranty or counts.
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activityLog } from "@/db/schema";
import { logActivity } from "@/lib/activity";
import { routeAllow } from "@/lib/auth/guard";
import { InvoicePdf } from "@/lib/pdf/invoice-pdf";
import { getInvoiceView } from "@/lib/sales-data";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await routeAllow(["sales.create", "interfirm.bill", "money.sale_prices"]);
  if (gate.denied) return gate.denied;
  const { id } = await ctx.params;
  const v = await getInvoiceView(id);
  if (!v) return new Response("This invoice could not be found.", { status: 404 });
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(activityLog).where(and(eq(activityLog.entityType, "sale"), eq(activityLog.entityId, id), eq(activityLog.action, "printed")));
  const reprint = Number(n) > 0;
  await logActivity({ area: v.kind === "INTERFIRM" ? "Interfirm" : "Sales", action: "printed", summary: `${reprint ? "Reprinted" : "Printed"} invoice ${v.invoiceNo} by ${gate.me.name}`, entityType: "sale", entityId: id });
  const pdf = await renderToBuffer(<InvoicePdf v={v} copyLabel={reprint ? "Reprint (original number and date)" : undefined} />);
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(new Blob([new Uint8Array(pdf) as BlobPart], { type: "application/pdf" }), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="Invoice-${v.invoiceNo.replaceAll("/", "-")}.pdf"`, "Cache-Control": "no-store" },
  });
}
