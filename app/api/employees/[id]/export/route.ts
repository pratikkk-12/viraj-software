/** One employee's salaries and advances, as Excel (payroll.view only). */
import ExcelJS from "exceljs";
import { routeAllow } from "@/lib/auth/guard";
import { getEmployee } from "@/lib/payroll-data";
import { monthLabel } from "@/lib/payroll";
import { todayInIndia } from "@/lib/tickets";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await routeAllow(["payroll.view"]);
  if (gate.denied) return gate.denied;
  const e = await getEmployee((await ctx.params).id);
  if (!e?.pay) return new Response("This employee could not be found.", { status: 404 });
  const wb = new ExcelJS.Workbook();
  const rs = (p: number) => p / 100;
  const how = (paid: { mode: string; amountPaise: number; bank: string | null }[]) => paid.map((p) => `${p.mode} ${rs(p.amountPaise)}${p.bank ? ` (${p.bank})` : ""}`).join(" + ");
  const s = wb.addWorksheet("Salaries");
  s.columns = [
    { header: "Month", key: "month", width: 16 },
    { header: "Paid on", key: "date", width: 12 },
    { header: "Salary (₹)", key: "salary", width: 12 },
    { header: "Advance taken back (₹)", key: "back", width: 20 },
    { header: "Incentives (₹)", key: "inc", width: 14 },
    { header: "Net paid (₹)", key: "net", width: 14 },
    { header: "Paid by", key: "how", width: 40 },
    { header: "Number", key: "no", width: 20 },
  ];
  for (const x of e.pay.salaries) s.addRow({ month: monthLabel(x.month), date: x.date, salary: rs(x.salaryPaise), back: rs(x.advanceBackPaise), inc: rs(x.incentivesPaise), net: rs(x.netPaidPaise), how: how(x.paid), no: x.expenseNo });
  const a = wb.addWorksheet("Advances");
  a.columns = [
    { header: "Date", key: "date", width: 12 },
    { header: "Amount (₹)", key: "amount", width: 12 },
    { header: "Reason", key: "reason", width: 30 },
    { header: "Paid by", key: "how", width: 40 },
    { header: "Number", key: "no", width: 20 },
  ];
  for (const x of e.pay.advances) a.addRow({ date: x.date, amount: rs(x.amountPaise), reason: x.reason, how: how(x.paid), no: x.expenseNo });
  a.addRow({});
  a.addRow({ date: "Still to take back", amount: rs(e.pay.advanceBalancePaise) });
  for (const ws of [s, a]) ws.getRow(1).font = { bold: true };
  const bytes = await wb.xlsx.writeBuffer();
  const name = e.name.replace(/[^A-Za-z0-9]+/g, "-");
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Pay-${name}-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
