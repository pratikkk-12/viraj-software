/** The Subsidy list with the filters on screen, as Excel (subsidy.view). */
import ExcelJS from "exceljs";
import { APP_NAME } from "@/lib/brand";
import { routeAllow } from "@/lib/auth/guard";
import { listSubsidyCases, subsidyFilters } from "@/lib/subsidy-data";
import { todayInIndia } from "@/lib/tickets";

export async function GET(req: Request) {
  const gate = await routeAllow(["subsidy.view", "subsidy.manage"]);
  if (gate.denied) return gate.denied;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const d = await listSubsidyCases(await subsidyFilters(sp));
  const rs = (p: number | null) => (p == null ? null : p / 100);
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.company = APP_NAME;
  const ws = wb.addWorksheet("Subsidy cases");
  ws.columns = [
    { header: "Case no.", key: "no", width: 20 },
    { header: "Firm", key: "firm", width: 12 },
    { header: "Farmer", key: "farmer", width: 24 },
    { header: "Mobile", key: "mobile", width: 13 },
    { header: "Village", key: "village", width: 16 },
    { header: "Taluka", key: "taluka", width: 14 },
    { header: "Machine", key: "machine", width: 22 },
    { header: "Serial", key: "serial", width: 12 },
    { header: "Bill no.", key: "bill", width: 20 },
    { header: "Scheme", key: "scheme", width: 26 },
    { header: "Application no.", key: "app", width: 18 },
    { header: "Applied on", key: "applied", width: 12 },
    { header: "Status", key: "status", width: 26 },
    { header: "Days in this status", key: "days", width: 10 },
    ...(d.prices
      ? [
          { header: "Machine price (₹)", key: "price", width: 15 },
          { header: "Subsidy approved (₹)", key: "approved", width: 16 },
          { header: "Farmer says received (₹)", key: "received", width: 18 },
        ]
      : []),
  ];
  for (const c of d.cases)
    ws.addRow({ no: c.caseNo, firm: c.firm, farmer: c.farmer, mobile: c.mobile, village: c.village, taluka: c.taluka, machine: c.machine, serial: c.serialNo, bill: c.invoiceNo, scheme: c.scheme, app: c.applicationNo, applied: c.appliedOn, status: c.statusLabel, days: c.daysInStatus, price: rs(c.machinePricePaise), approved: rs(c.approvedPaise), received: rs(c.farmerReceivedPaise) });
  ws.getRow(1).font = { bold: true };
  const bytes = await wb.xlsx.writeBuffer();
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Subsidy-cases-${todayInIndia()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
