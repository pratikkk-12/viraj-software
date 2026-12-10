/** Sales > Overdue as Excel (same filters as the screen). */
import ExcelJS from "exceljs";
import { routeAllow } from "@/lib/auth/guard";
import { APP_NAME } from "@/lib/brand";
import { overduePage } from "@/lib/statements-data";
import { todayInIndia } from "@/lib/tickets";

export async function GET(request: Request) {
  const gate = await routeAllow("statements.customer");
  if (gate.denied) return gate.denied;
  const q = new URL(request.url).searchParams;
  const d = await overduePage({ village: q.get("village"), taluka: q.get("taluka") });
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  const ws = wb.addWorksheet("Overdue");
  ws.columns = [
    { header: "Customer", key: "name", width: 26 },
    { header: "Mobile", key: "mobile", width: 14 },
    { header: "Village", key: "village", width: 16 },
    { header: "Taluka", key: "taluka", width: 14 },
    { header: "Firm", key: "firms", width: 16 },
    { header: "Bills due", key: "bills", width: 10 },
    { header: "Oldest bill", key: "oldest", width: 12 },
    { header: "Days overdue", key: "days", width: 12 },
    { header: "Total due (₹)", key: "due", width: 14, style: { numFmt: "#,##0.00" } },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of d.rows) ws.addRow({ name: r.name, mobile: r.mobile ?? "", village: r.village ?? "", taluka: r.taluka ?? "", firms: r.firms, bills: r.bills, oldest: r.oldest.split("-").reverse().join("/"), days: r.daysOverdue, due: r.duePaise / 100 });
  const bytes = await wb.xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Overdue-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" } });
}
