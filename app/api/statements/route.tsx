/**
 * A statement as PDF or Excel: ?customer=<id> (statements.customer) or ?a=<firm>&b=<firm>
 * (statements.interfirm), &from&to, &format=pdf|xlsx. Same numbers as the screen.
 */
import { renderToBuffer } from "@react-pdf/renderer";
import ExcelJS from "exceljs";
import { routeAllow } from "@/lib/auth/guard";
import { APP_NAME } from "@/lib/brand";
import { StatementPdf } from "@/lib/pdf/statement-pdf";
import { firmHead, statementPage } from "@/lib/statements-data";

export async function GET(request: Request) {
  const q = Object.fromEntries(new URL(request.url).searchParams);
  const gate = await routeAllow(q.customer ? "statements.customer" : "statements.interfirm");
  if (gate.denied) return gate.denied;
  const d = await statementPage(q);
  if (d.kind !== "customer" && d.kind !== "firms") return new Response("Nothing to show.", { status: 404 });
  const party = d.kind === "customer" ? [d.customer.name, [d.customer.mobile, d.customer.village, d.customer.taluka].filter(Boolean).join(" · ")] : [`${d.a.legalName} and ${d.b.legalName}`, `Positive balance: ${d.b.shortName} owes ${d.a.shortName}`];
  const name = (d.kind === "customer" ? d.customer.name : `${d.a.shortName}-${d.b.shortName}`).replace(/[^A-Za-z0-9]+/g, "-");
  if (q.format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    wb.creator = APP_NAME;
    for (const sec of d.sections) {
      const ws = wb.addWorksheet(sec.firm.shortName.slice(0, 31));
      ws.addRow([sec.firm.legalName, `GSTIN ${sec.firm.gstin ?? "Not registered"}`]).font = { bold: true };
      for (const p of party) ws.addRow([p]);
      ws.addRow([`${d.from} to ${d.to}`]);
      ws.addRow([]);
      const head = ws.addRow(["Date", "What", "Number", "Details", "Adds", "Takes off", "Balance"]);
      head.font = { bold: true };
      ws.addRow(["", "Opening balance", "", "", "", "", sec.st.openingPaise / 100]);
      for (const r of sec.st.rows) ws.addRow([r.date.split("-").reverse().join("/"), r.what, r.no, r.detail, r.debitPaise ? r.debitPaise / 100 : null, r.creditPaise ? r.creditPaise / 100 : null, r.balancePaise / 100]);
      ws.addRow(["", `Closing: ${sec.closingText}`, "", "", "", "", sec.st.closingPaise / 100]).font = { bold: true };
      ws.columns.forEach((c, i) => {
        c.width = [12, 22, 20, 36, 14, 14, 14][i];
        if (i >= 4) c.numFmt = "#,##0.00";
      });
    }
    const bytes = await wb.xlsx.writeBuffer();
    return new Response(new Blob([bytes as BlobPart]), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="Statement-${name}-${d.from}-to-${d.to}.xlsx"`, "Cache-Control": "no-store" } });
  }
  const pdf = await renderToBuffer(<StatementPdf title={`Statement ${name}`} party={party} from={d.from} to={d.to} sections={d.sections.map((sec) => ({ firm: firmHead(sec.firm), heading: d.kind === "customer" ? `Account with ${sec.firm.shortName}` : `Account between ${d.a.shortName} and ${d.b.shortName}`, st: sec.st, closingText: sec.closingText }))} />);
  return new Response(new Blob([new Uint8Array(pdf) as BlobPart], { type: "application/pdf" }), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Statement-${name}.pdf"`, "Cache-Control": "no-store" } });
}
