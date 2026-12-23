/** Enquiries of the firms on screen (in the person's scope), as Excel. */
import { routeAllow } from "@/lib/auth/guard";
import { enquiriesWorkbook } from "@/lib/enquiries-excel";
import { getEnquiryExport } from "@/lib/enquiries-data";
import { todayInIndia } from "@/lib/tickets";

export async function GET() {
  const gate = await routeAllow(["crm.view_firm", "crm.view_all"]);
  if (gate.denied) return gate.denied;
  const rows = await getEnquiryExport();
  const bytes = await enquiriesWorkbook(rows).xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Enquiries-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
