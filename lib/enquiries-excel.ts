/** Enquiries as an Excel workbook (the download on Enquiries). Server only (uses exceljs). */
import ExcelJS from "exceljs";
import { APP_NAME } from "@/lib/brand";

export interface EnquirySheetRow {
  lead_no: string;
  created: string;
  name: string;
  mobile: string | null;
  village: string | null;
  taluka: string | null;
  district: string | null;
  interested: string | null;
  products: string | null;
  source: string;
  stage: string;
  firm: string;
  assigned: string | null;
  next_follow_up: string | null;
  lost: string | null;
  invoice_no: string | null;
}

const dmy = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

export function enquiriesWorkbook(rows: EnquirySheetRow[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.company = APP_NAME;
  wb.title = `Enquiries · ${APP_NAME}`;
  const ws = wb.addWorksheet("Enquiries");
  ws.columns = [
    { header: "Number", key: "no", width: 14 },
    { header: "Added", key: "created", width: 12 },
    { header: "Name", key: "name", width: 24 },
    { header: "Mobile", key: "mobile", width: 13 },
    { header: "Village", key: "village", width: 16 },
    { header: "Taluka", key: "taluka", width: 14 },
    { header: "District", key: "district", width: 14 },
    { header: "Interested in", key: "interested", width: 36 },
    { header: "Source", key: "source", width: 16 },
    { header: "Stage", key: "stage", width: 14 },
    { header: "Firm", key: "firm", width: 14 },
    { header: "Assigned to", key: "assigned", width: 18 },
    { header: "Next follow-up", key: "next", width: 14 },
    { header: "Lost because", key: "lost", width: 26 },
    { header: "Bill", key: "bill", width: 20 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows)
    ws.addRow({
      no: r.lead_no,
      created: dmy(r.created),
      name: r.name,
      mobile: r.mobile ?? "",
      village: r.village ?? "",
      taluka: r.taluka ?? "",
      district: r.district ?? "",
      interested: [r.products, r.interested].filter(Boolean).join(", "),
      source: r.source,
      stage: r.stage,
      firm: r.firm,
      assigned: r.assigned ?? "",
      next: dmy(r.next_follow_up),
      lost: r.lost ?? "",
      bill: r.invoice_no ?? "",
    });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return wb;
}
