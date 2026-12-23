/**
 * Viraj demo: 12 subsidy cases across every status, made only with the real writers.
 * - 6 new cases in the clean order: booking amount when the farmer applies (linked), Approved, then
 *   one billed with Make the sale (Save and deliver using the booking amount), one Rejected with the
 *   booking amount refunded (linked as money out).
 * - 6 cases started from old bills (Machine billed or later), with the bill's receipts linked.
 * - Sample documents (approval letter, bill copy, bank proof), marked SAMPLE.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { DB, Tx } from "../db/client";
import { refundBooking, takeBooking } from "../db/booking-amount-writer";
import { registerFile } from "../db/po-writer";
import { receiveSalePayment } from "../db/receipt-writer";
import { saveAndDeliverSale } from "../db/sale-writer";
import * as s from "../db/schema";
import { addSubsidyDocument, addSubsidyNote, createSubsidyCase, linkSubsidyMoney, moveSubsidyCase, startCaseFromBill, updateSubsidyCase } from "../db/subsidy-writer";
import type { BlobEnv } from "../lib/files";
import type { SubsidyDocType, SubsidyStatus } from "../lib/subsidy";
import { addDays } from "../lib/tickets";
import { samplePdf } from "./demo-orders";
import { stageDemoFile } from "./demo-files";
import type { VirajContext } from "./demo-viraj";

const SCHEME = "MahaDBT farm machinery";
const SCHEME_2 = "SMAM (central farm machinery scheme)";
const OWNER = "Anil Pawar";

export async function virajSubsidyCases(conn: DB | Tx, x: VirajContext, opts: { blobFolder: BlobEnv }) {
  const db = conn as DB; // the writers open their own (nested) transactions
  const by = { name: "Sneha Kulkarni" };
  const day = (n: number) => addDays(x.today, n);
  const at = (n: number, h = 11) => new Date(`${day(n)}T${String(h).padStart(2, "0")}:15:00+05:30`);
  let app = 4100;
  const appNo = () => `MDBT/2026/${app++}`;

  async function doc(caseId: string, type: SubsidyDocType, title: string, rows: [string, string][], n: number) {
    const bytes = await samplePdf(title, rows);
    const fileName = `${title.replace(/[^A-Za-z0-9]+/g, "-")}.pdf`;
    const path = stageDemoFile(opts.blobFolder, "SUBSIDY", fileName, bytes);
    const fileId = await registerFile(db, { kind: "SUBSIDY", blobPath: path, fileName, size: bytes.length, mime: "application/pdf" });
    await addSubsidyDocument(db, caseId, { fileId, docType: type }, { by, at: at(n, 15) });
  }
  const move = (id: string, status: SubsidyStatus, n: number, reason?: string) => moveSubsidyCase(db, id, { status, date: day(n), reason }, { by, today: day(n), at: at(n) });

  // Farmers (not businesses) who have no bill yet in Main Branch, for the new cases.
  const farmers = await db
    .select()
    .from(s.customers)
    .where(and(isNull(s.customers.gstin), isNull(s.customers.deletedAt), sql`${s.customers.mobile} is not null`))
    .orderBy(s.customers.companyName);
  const free = (firmId: string, itemId: string) =>
    db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, firmId), eq(s.serialUnits.itemId, itemId), eq(s.serialUnits.status, "AVAILABLE"))).orderBy(s.serialUnits.serialNo);
  const machines = [x.products.RT5, x.products.RT7, x.products.RT6, x.products.CV9, x.products.RT5, x.products.RT7];
  const firmFor = [x.firms.MB, x.firms.MB, x.firms.B2, x.firms.MB, x.firms.B3, x.firms.MB];
  const bank = (code: string) => x.banks[code]?.[0] ?? null;

  /** A new case with its booking amount, taken and linked on the day the farmer applied. */
  async function applied(i: number, applyDay: number, bookingRupees: number, approvedRupees: number | null, itemId = machines[i].id) {
    const firm = firmFor[i];
    const farmer = farmers[(i * 3 + 2) % farmers.length];
    const c = await createSubsidyCase(db, { firmId: firm.id, customerId: farmer.id, itemId, scheme: i === 3 ? SCHEME_2 : SCHEME, applicationNo: appNo(), appliedOn: day(applyDay), approvedPaise: approvedRupees ? approvedRupees * 100 : null }, { by, today: day(applyDay), at: at(applyDay, 10) });
    const b = await takeBooking(db, { firmId: firm.id, customerId: farmer.id, forWhat: `${machines[i].name}, subsidy case ${c.caseNo}`, lines: [{ mode: i % 2 ? "CASH" : "UPI", amountPaise: bookingRupees * 100, bankAccountId: i % 2 ? null : bank(firm.code), reference: i % 2 ? null : `UPI ${720450 + i}` }], date: day(applyDay) }, { by, today: day(applyDay) });
    await linkSubsidyMoney(db, c.id, { receiptId: b.id }, { by, at: at(applyDay, 12) });
    return { ...c, farmer, firm, bookingPaise: bookingRupees * 100 };
  }

  // 1-2. Applied: one recent, one waiting more than 30 days.
  await applied(0, -6, 10_000, null);
  const waiting = await applied(1, -41, 15_000, null);
  await addSubsidyNote(db, waiting.id, "Agriculture office says the lottery list comes out next week.", { by, at: at(-12) });

  // 3-4. Approved but not billed yet.
  const ap1 = await applied(2, -35, 10_000, 40_000);
  await move(ap1.id, "APPROVED", -9);
  await doc(ap1.id, "APPROVAL", "Approval letter (sample)", [["Farmer", ap1.farmer.companyName], ["Scheme", SCHEME], ["Case", ap1.caseNo], ["Approved subsidy", "Rs. 40,000"]], -9);
  const ap2 = await applied(3, -28, 5_000, 12_000);
  await move(ap2.id, "APPROVED", -4);

  // 5. The clean order end to end: Approved, Make the sale with the booking amount, rest received, documents submitted.
  // A machine that firm really has in stock now.
  let unit: s.SerialUnit | undefined;
  for (const m of [machines[4], x.products.RT6, x.products.RT7, x.products.CV9]) if (!unit) unit = (await free(firmFor[4].id, m.id))[0];
  const sold = await applied(4, -52, 20_000, 45_000, unit?.itemId);
  await move(sold.id, "APPROVED", -30);
  await doc(sold.id, "APPROVAL", "Approval letter (sample)", [["Farmer", sold.farmer.companyName], ["Scheme", SCHEME], ["Case", sold.caseNo], ["Approved subsidy", "Rs. 45,000"]], -30);
  if (unit) {
    const p = Object.values(x.products).find((v) => v.id === unit.itemId)!;
    const sale = await saveAndDeliverSale(
      db,
      { firmId: sold.firm.id, customerId: sold.farmer.id, invoiceDate: day(-20), lines: [{ itemId: unit.itemId, serials: [unit.serialNo], ratePaise: Number(p.sellingPricePaise) }], delivery: { deliveryDate: day(-20), deliveredBy: "Ganesh Jadhav" }, useBookingPaise: sold.bookingPaise, subsidyCaseId: sold.id, by: { name: "Ganesh Jadhav" } },
      { today: day(-20), at: at(-20, 12) },
    );
    const r = await receiveSalePayment(db, sale.id, { lines: [{ mode: "NEFT", amountPaise: sale.totalPaise - sold.bookingPaise, bankAccountId: bank(sold.firm.code), reference: "UTR 88120044" }], receivedOn: day(-18) }, { by: { name: "Ganesh Jadhav" }, today: day(-18), at: at(-18, 13) });
    await linkSubsidyMoney(db, sold.id, { receiptId: r.id }, { by, at: at(-18, 14) });
    await doc(sold.id, "BILL", "Bill copy (sample)", [["Bill", sale.invoiceNo], ["Serial", unit.serialNo], ["Farmer", sold.farmer.companyName]], -19);
    await doc(sold.id, "BANK", "Farmer's bank proof (sample)", [["Farmer", sold.farmer.companyName], ["Bank", "Sample cancelled cheque"]], -12);
    await move(sold.id, "DOCS_SUBMITTED", -11);
  }

  // 6. Rejected: the booking amount is refunded and the refund linked as money out.
  const rej = await applied(5, -45, 10_000, null);
  await move(rej.id, "REJECTED", -21, "Land record (7/12) name didn't match the application");
  const f = await refundBooking(db, { firmId: rej.firm.id, customerId: rej.farmer.id, reason: `Subsidy case ${rej.caseNo} rejected`, lines: [{ mode: "CASH", amountPaise: rej.bookingPaise }], date: day(-19) }, { by: { name: OWNER }, today: day(-19) });
  await linkSubsidyMoney(db, rej.id, { refundId: f.id }, { by, at: at(-19, 15) });

  // 7-12. Started from old bills: machines already sold to farmers, at different stages.
  const old = await db.execute<{ sale_id: string; unit_id: string; invoice_date: string; invoice_no: string; farmer: string; total: string }>(sql`
    select distinct on (s.customer_id) s.id as sale_id, su.unit_id, s.invoice_date, s.invoice_no, c.company_name as farmer, s.total_paise as total
    from sales s join customers c on c.id = s.customer_id and c.gstin is null
    join sale_units su on su.sale_id = s.id and su.kind = 'RETAIL' and not su.returned
    where s.kind = 'RETAIL' and s.status = 'FINAL' and s.cancelled_at is null and s.firm_id <> ${x.firms.B4.id}
      and s.invoice_date between ${day(-175)} and ${day(-21)}
      and not exists (select 1 from subsidy_cases sc where sc.unit_id = su.unit_id)
    order by s.customer_id, s.invoice_date`);
  const picks = old.rows.sort((a, b) => a.invoice_date.localeCompare(b.invoice_date)).slice(0, 6);
  const plan: { status: SubsidyStatus; received?: boolean }[] = [{ status: "CLOSED", received: true }, { status: "RECEIVED", received: true }, { status: "DOCS_SUBMITTED" }, { status: "DOCS_SUBMITTED" }, { status: "BILLED" }, { status: "BILLED" }];
  for (const [i, b] of picks.entries()) {
    const p = plan[i];
    const appliedOn = addDays(b.invoice_date, -24);
    const c = await startCaseFromBill(db, { saleId: b.sale_id, unitId: b.unit_id, scheme: i === 4 ? SCHEME_2 : SCHEME, applicationNo: appNo(), appliedOn, approvedOn: addDays(b.invoice_date, -6), approvedPaise: 40_000_00 + (i % 3) * 5_000_00, status: "BILLED" }, { by, today: addDays(b.invoice_date, 3), at: new Date(`${addDays(b.invoice_date, 3)}T10:00:00+05:30`) });
    // The bill's own receipts belong to the case.
    const rs = await db.select({ id: s.receipts.id }).from(s.receipts).where(and(eq(s.receipts.saleId, b.sale_id), isNull(s.receipts.reversedAt))).orderBy(desc(s.receipts.receivedOn));
    for (const r of rs) await linkSubsidyMoney(db, c.id, { receiptId: r.id }, { by });
    await doc(c.id, "BILL", "Bill copy (sample)", [["Bill", b.invoice_no], ["Farmer", b.farmer]], 0);
    if (p.status !== "BILLED") {
      const docsDay = Math.min(-3, -Math.floor((Date.parse(x.today) - Date.parse(b.invoice_date)) / 86_400_000) + 12);
      await doc(c.id, "BANK", "Farmer's bank proof (sample)", [["Farmer", b.farmer], ["Bank", "Sample passbook page"]], docsDay);
      await move(c.id, "DOCS_SUBMITTED", docsDay);
      if (p.received) {
        await move(c.id, "RECEIVED", Math.min(-2, docsDay + 20));
        const got = 40_000_00 + (i % 3) * 5_000_00;
        await updateSubsidyCase(db, c.id, { farmerReceivedPaise: got }, { by });
        if (p.status === "CLOSED") await move(c.id, "CLOSED", -1);
      }
    }
  }
  x.log(`  ${6 + picks.length} subsidy cases (${picks.length} from old bills), with booking amounts, a refund and sample documents.`);
}
