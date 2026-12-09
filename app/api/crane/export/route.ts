/** Crane jobs and totals for the dates on screen, as Excel (crane.view). */
import ExcelJS from "exceljs";
import { routeAllow } from "@/lib/auth/guard";
import { craneFilters, craneReport } from "@/lib/crane-data";
import { todayInIndia } from "@/lib/tickets";

export async function GET(req: Request) {
  const gate = await routeAllow(["crane.view", "crane.manage"]);
  if (gate.denied) return gate.denied;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const f = await craneFilters(sp);
  const d = await craneReport(f);
  const rs = (p: number) => p / 100;
  const wb = new ExcelJS.Workbook();
  const sum = wb.addWorksheet("Summary");
  sum.columns = [
    { header: "Crane", key: "crane", width: 22 },
    { header: "Firm", key: "firm", width: 14 },
    { header: "Jobs", key: "jobs", width: 8 },
    { header: "Income (₹)", key: "income", width: 14 },
    { header: "Received (₹)", key: "received", width: 14 },
    { header: "Balance due (₹)", key: "due", width: 15 },
    { header: "Expenses (₹)", key: "exp", width: 14 },
    { header: "Net (₹)", key: "net", width: 14 },
  ];
  for (const c of d.per) sum.addRow({ crane: c.name, firm: c.firm, jobs: c.jobs.length, income: rs(c.incomePaise), received: rs(c.receivedPaise), due: rs(c.duePaise), exp: rs(c.expensesPaise), net: rs(c.netPaise) });
  sum.addRow({ crane: "Total", income: rs(d.totals.incomePaise), received: rs(d.totals.receivedPaise), due: rs(d.totals.duePaise), exp: rs(d.totals.expensesPaise), net: rs(d.totals.netPaise) });
  sum.addRow({});
  sum.addRow({ crane: `From ${f.from} to ${f.to}. Income tracking, not GST bills.` });
  const jobs = wb.addWorksheet("Jobs");
  jobs.columns = [
    { header: "Date", key: "date", width: 12 },
    { header: "Job no.", key: "no", width: 20 },
    { header: "Crane", key: "crane", width: 16 },
    { header: "Party", key: "party", width: 24 },
    { header: "Mobile", key: "mobile", width: 13 },
    { header: "Place", key: "place", width: 16 },
    { header: "Work done", key: "work", width: 30 },
    { header: "Charged by", key: "by", width: 12 },
    { header: "Quantity", key: "qty", width: 12 },
    { header: "Rate (₹)", key: "rate", width: 12 },
    { header: "Amount (₹)", key: "amount", width: 12 },
    { header: "Received (₹)", key: "paid", width: 12 },
    { header: "Due (₹)", key: "due", width: 12 },
    { header: "Operator", key: "op", width: 18 },
  ];
  for (const c of d.per)
    for (const j of c.jobs)
      jobs.addRow({ date: j.date, no: j.jobNo, crane: c.name, party: j.party, mobile: j.mobile, place: j.place, work: j.workDone, by: j.chargeBy, qty: j.qty, rate: rs(j.ratePaise), amount: rs(j.amountPaise), paid: rs(j.paidPaise), due: rs(j.amountPaise - j.paidPaise), op: j.operator });
  for (const ws of [sum, jobs]) ws.getRow(1).font = { bold: true };
  const bytes = await wb.xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Crane-${f.from}-to-${f.to}-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
