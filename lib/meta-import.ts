/** Reading the lead file downloaded from Meta (CSV, often UTF-16 with tabs, or XLSX). Server only (exceljs). */
import "server-only";
import ExcelJS from "exceljs";
import { UserFacingError } from "@/db/quote-writer";
import { decodeCsv, leadsFromTable, parseCsv } from "./meta-leads";

export const MAX_META_FILE = 2 * 1024 * 1024;
export const MAX_META_ROWS = 2000;

function cell(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return String(v.text);
    if ("result" in v) return String(v.result ?? "");
    return "";
  }
  return String(v);
}

export async function readMetaFile(file: File) {
  if (!file || typeof file.arrayBuffer !== "function" || !file.size) throw new UserFacingError("Please choose the file you downloaded from Meta.");
  if (file.size > MAX_META_FILE) throw new UserFacingError("This file is too large (more than 2 MB). Please download a shorter date range from Meta.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let table: string[][];
  if (/\.xlsx$/i.test(file.name)) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    } catch {
      throw new UserFacingError("This Excel file couldn't be read. Please download it from Meta again, as CSV.");
    }
    const ws = wb.worksheets[0];
    table = [];
    ws?.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (c, col) => (cells[col - 1] = cell(c.value)));
      table.push(Array.from(cells, (x) => x ?? ""));
    });
  } else if (/\.(csv|tsv|txt)$/i.test(file.name)) table = parseCsv(decodeCsv(bytes));
  else throw new UserFacingError("Please upload the CSV or XLSX file downloaded from Meta (Leads Center, or Instant forms > Download).");
  if (table.length - 1 > MAX_META_ROWS) throw new UserFacingError(`This file has more than ${MAX_META_ROWS} leads. Please download a shorter date range from Meta.`);
  try {
    return leadsFromTable(table);
  } catch (e) {
    if (e instanceof Error && e.message === "NO_PHONE_COLUMN") throw new UserFacingError("This file has no phone column. Please upload the lead file downloaded from Meta.");
    throw e;
  }
}
