/** Expenses as an Excel workbook (the download on Expenses). Server only (uses exceljs). */
import ExcelJS from "exceljs";
import { APP_NAME } from "@/lib/brand";

const STATUS: Record<string, string> = { PENDING: "Waiting for approval", APPROVED: "Approved", REJECTED: "Rejected" };

export interface ExpenseSheetRow {
  expenseNo: string;
  date: string;
  firm: string;
  category: string;
  amountPaise: number;
  note: string | null;
  by: string | null;
  status: string;
  decidedBy: string | null;
  rejectReason: string | null;
}

export function expensesWorkbook(rows: ExpenseSheetRow[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.company = APP_NAME;
  wb.title = `Expenses · ${APP_NAME}`;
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
  for (const r of rows) ws.addRow({ no: r.expenseNo, date: r.date.split("-").reverse().join("/"), firm: r.firm, category: r.category, amount: r.amountPaise / 100, note: r.note ?? "", by: r.by ?? "", status: STATUS[r.status] ?? r.status, decided: r.decidedBy ?? "", reason: r.rejectReason ?? "" });
  return wb;
}
