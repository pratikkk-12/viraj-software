/** A credit or debit note PDF, in the same layout as the invoice. Same access as the bill. */
import { renderToBuffer } from "@react-pdf/renderer";
import { routeAllow } from "@/lib/auth/guard";
import { getNoteView } from "@/lib/corrections-data";
import { InvoicePdf } from "@/lib/pdf/invoice-pdf";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await routeAllow(["sales.create", "interfirm.bill", "money.sale_prices"]);
  if (gate.denied) return gate.denied;
  const { id } = await ctx.params;
  const v = await getNoteView(id, gate.me);
  if (!v) return new Response("This note could not be found.", { status: 404 });
  const pdf = await renderToBuffer(<InvoicePdf v={v} />);
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(new Blob([new Uint8Array(pdf) as BlobPart], { type: "application/pdf" }), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${v.title === "DEBIT NOTE" ? "Debit-note" : "Credit-note"}-${v.invoiceNo.replaceAll("/", "-")}.pdf"`, "Cache-Control": "no-store" },
  });
}
