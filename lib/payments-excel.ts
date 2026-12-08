/** Payments received as an Excel workbook. Server only (uses exceljs). Never full bank account numbers. */
import ExcelJS from "exceljs";
import { APP_NAME } from "@/lib/brand";
import type { PaymentsReceived } from "@/lib/receipts-data";

export function paymentsWorkbook(d: Pick<PaymentsReceived, "rows" | "byMode" | "totalPaise">) {
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.company = APP_NAME;
  wb.title = `Payments received · ${APP_NAME}`;
  const ws = wb.addWorksheet("Payments received");
  ws.columns = [
    { header: "Receipt", key: "no", width: 22 },
    { header: "Date", key: "date", width: 12 },
    { header: "Firm", key: "firm", width: 16 },
    { header: "Bill", key: "bill", width: 20 },
    { header: "Customer", key: "customer", width: 26 },
    { header: "Payment mode", key: "mode", width: 22 },
    { header: "Bank account", key: "bank", width: 22 },
    { header: "Reference", key: "ref", width: 22 },
    { header: "Amount (₹)", key: "amount", width: 14, style: { numFmt: "#,##0.00" } },
    { header: "Received by", key: "by", width: 18 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of d.rows) ws.addRow({ no: r.receiptNo, date: r.date.split("-").reverse().join("/"), firm: r.firm, bill: r.billNo ?? "", customer: r.customer ?? "", mode: r.modeLabel, bank: r.bank ?? "", ref: r.reference ?? "", amount: r.amountPaise / 100, by: r.by ?? "" });
  const t = wb.addWorksheet("Totals per mode");
  t.columns = [
    { header: "Payment mode", key: "mode", width: 26 },
    { header: "Amount (₹)", key: "amount", width: 16, style: { numFmt: "#,##0.00" } },
  ];
  t.getRow(1).font = { bold: true };
  for (const m of d.byMode) t.addRow({ mode: m.label, amount: m.paise / 100 });
  t.addRow({ mode: "Total", amount: d.totalPaise / 100 }).font = { bold: true };
  return wb;
}
