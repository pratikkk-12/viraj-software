/** Stock as an Excel workbook (Inventory > Items > Excel): the same rows and money as the list on screen. Server only. */
import ExcelJS from "exceljs";
import { APP_NAME } from "@/lib/brand";

export interface StockSheetRow {
  code: string;
  name: string;
  categoryName: string;
  unit: string;
  qty: string;
  inTransit: string;
  avgCost: string | null;
  valuePaise: number | null;
  isActive: boolean;
}

/** Costs columns only when the loader gave them (people who may see stock costs). */
export function stockWorkbook(rows: StockSheetRow[], firmLabel: string) {
  const costs = rows.some((r) => r.avgCost != null || r.valuePaise != null);
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.company = APP_NAME;
  wb.title = `Stock · ${APP_NAME}`;
  const ws = wb.addWorksheet("Stock");
  ws.columns = [
    { header: "Code", key: "code", width: 14 },
    { header: "Product", key: "name", width: 36 },
    { header: "Category", key: "category", width: 18 },
    { header: "Unit", key: "unit", width: 10 },
    { header: "Shown", key: "shown", width: 8 },
    { header: `Available (${firmLabel})`, key: "qty", width: 16, style: { numFmt: "#,##0.###" } },
    { header: "In transit", key: "transit", width: 12, style: { numFmt: "#,##0.###" } },
    ...(costs
      ? [
          { header: "Average cost (₹)", key: "cost", width: 16, style: { numFmt: "#,##0.00" } },
          { header: "Stock value (₹)", key: "value", width: 16, style: { numFmt: "#,##0.00" } },
        ]
      : []),
  ];
  ws.getRow(1).font = { bold: true };
  let total = 0;
  // Every item (hidden ones too), so the total matches the stock value on the Inventory overview.
  for (const r of rows) {
    total += r.valuePaise ?? 0;
    ws.addRow({ code: r.code, name: r.name, category: r.categoryName, unit: r.unit, shown: r.isActive ? "Yes" : "Hidden", qty: Number(r.qty), transit: Number(r.inTransit), ...(costs ? { cost: r.avgCost == null ? null : Number(r.avgCost), value: r.valuePaise == null ? null : r.valuePaise / 100 } : {}) });
  }
  if (costs) {
    const t = ws.addRow({ name: "Total", value: total / 100 });
    t.font = { bold: true };
  }
  return wb;
}
