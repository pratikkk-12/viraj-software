/**
 * A payment receipt PDF. Always the original number and date; every print after the first is
 * logged ("Reprinted by ..."). Only for people who may see the bill, in their own firms.
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activityLog } from "@/db/schema";
import { logActivity } from "@/lib/activity";
import { routeAllow } from "@/lib/auth/guard";
import { ReceiptPdf } from "@/lib/pdf/receipt-pdf";
import { getReceiptView } from "@/lib/receipts-data";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await routeAllow(["payments.receive", "sales.create", "money.sale_prices"]);
  if (gate.denied) return gate.denied;
  const { id } = await ctx.params;
  const v = await getReceiptView(id);
  if (!v) return new Response("This receipt could not be found.", { status: 404 });
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(activityLog).where(and(eq(activityLog.entityType, "receipt"), eq(activityLog.entityId, id), eq(activityLog.action, "printed")));
  const reprint = Number(n) > 0;
  await logActivity({ area: "Sales", action: "printed", summary: `${reprint ? "Reprinted" : "Printed"} receipt ${v.receiptNo} by ${gate.me.name}`, entityType: "receipt", entityId: id });
  const pdf = await renderToBuffer(<ReceiptPdf v={v} copyLabel={reprint ? "Reprint (original number and date)" : undefined} />);
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(new Blob([new Uint8Array(pdf) as BlobPart], { type: "application/pdf" }), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="Receipt-${v.receiptNo.replaceAll("/", "-")}.pdf"`, "Cache-Control": "no-store" },
  });
}
