/** Expenses of the firms on screen, as Excel. */
import ExcelJS from "exceljs";
import { routeAllow } from "@/lib/auth/guard";
import { listExpenses } from "@/lib/dealer-data";
import { todayInIndia } from "@/lib/tickets";

const STATUS: Record<string, string> = { PENDING: "Waiting for approval", APPROVED: "Approved", REJECTED: "Rejected" };

export async function GET() {
  const gate = await routeAllow(["expenses.create", "expenses.approve"]);
  if (gate.denied) return gate.denied;
  const { rows } = await listExpenses();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Expenses");
  ws.columns = [
    { header: "Number", key: "no", width: 22 },
    { header: "Date", key: "date", width: 12 },
    { header: "Firm", key: "firm", width: 16 },
    { header: "Category", key: "category", width: 12 },
    { header: "Amount (₹)", key: "amount", width: 14, style: { numFmt: "#,##0.00" } },
    { header: "Note", key: "note", width: 40 },
    { header: "Added by", key: "by", width: 18 },
    { header: "Status", key: "status", width: 20 },
    { header: "Decided by", key: "decided", width: 18 },
    { header: "Reason", key: "reason", width: 30 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow({ no: r.expenseNo, date: r.date.split("-").reverse().join("/"), firm: r.firm, category: r.category, amount: r.amountPaise / 100, note: r.note ?? "", by: r.by ?? "", status: STATUS[r.status], decided: r.decidedBy ?? "", reason: r.rejectReason ?? "" });
  const bytes = await wb.xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Expenses-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
