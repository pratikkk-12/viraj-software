/**
 * Customer sales (GST tax invoices) and retail customers. "Save and deliver" does it all in one
 * transaction: the invoice in the firm's series, the delivery record, units marked Delivered, ONE
 * stock deduction, and the warranty (copied from the product, with its own dates). The invoice
 * can't be changed afterwards (corrections come with "Corrections, returns & credit notes").
 * Kept free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { isIntraState, stateFromGstin } from "../lib/firms";
import { formatDate } from "../lib/format";
import { GSTIN_REGEX, MOBILE_REGEX } from "../lib/india";
import { linesTotal, type PaymentLine } from "../lib/payment-modes";
import { normalizeSerial } from "../lib/serials";
import { tradeTotals } from "../lib/trade/calc";
import { todayInIndia } from "../lib/tickets";
import { partStatus, warrantyFrom } from "../lib/warranty";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { productsFor } from "./purchase-writer";
import { openEinvOnSave } from "./einvoice-writer";
import { openEwbOnSave } from "./ewaybill-writer";
import { PIN_REGEX } from "../lib/ewaybill-rules";
import { stateByCode } from "../lib/india";
import { addSaleIncentives, checkSoldBy } from "./incentive-writer";
import { linkCaseToSale } from "./subsidy-writer";
import { once } from "./request-key";
import { resolveTerms, termsColumns, type TermsChoice } from "./terms-writer";
import { overpaidMessage, postReceipt } from "./receipt-writer";
import { useBookingOnSale } from "./booking-amount-writer";
import { assertOpenMonth } from "./bill-due";
import { UserFacingError } from "./quote-writer";
import { customers, saleLines, sales, saleUnits, serialUnits, warranties } from "./schema";
import { stockOut } from "./stock-writer";
import { markWonWithSale, openEnquiryForCustomer } from "./enquiry-writer";
import { addUnitEvents, lockUnits, unitNotAvailableReason } from "./unit-writer";

export interface SaleLineInput {
  itemId: string;
  serials?: string[];
  qty?: string;
  ratePaise: number;
  discountPaise?: number;
  gstPct?: string | number | null;
}

export interface SaleInput {
  firmId: string;
  customerId: string;
  invoiceDate?: string;
  note?: string | null;
  lines: SaleLineInput[];
  delivery?: { deliveryNo?: string | null; deliveryDate?: string | null; deliveredBy?: string | null };
  /** Terms printed on the invoice (the firm's default when not given). */
  terms?: TermsChoice | null;
  /** Money received now: one or more payment rows (none = the full amount is due). */
  payments?: PaymentLine[] | null;
  /** The employee who sold it (earns the incentives from the rules on the invoice date). */
  soldByEmployeeId?: string | null;
  /** "Use booking amount": this much of the customer's booking balance in the firm counts as received. */
  useBookingPaise?: number | null;
  by?: { userId?: string | null; name?: string | null };
  requestKey?: string | null;
  /** "Make the sale" from an enquiry: the enquiry is marked Won and linked to this bill. */
  enquiryId?: string | null;
  /** "Make the sale" from an Approved subsidy case: the case gets this bill and serial, and moves to Machine billed. */
  subsidyCaseId?: string | null;
}

/** "RT-101 was just sold by Priya (B2/2026-27/0081)" when two people try to sell the same unit. */
async function soldReason(tx: Tx, serial: string, saleId: string | null) {
  const [s] = saleId ? await tx.select({ invoiceNo: sales.invoiceNo, by: sales.createdByName, at: sales.createdAt }).from(sales).where(eq(sales.id, saleId)) : [];
  if (s && Date.now() - s.at.getTime() < 15 * 60_000) return `${serial} was just sold by ${s.by?.split(" ")[0] ?? "someone else"} (${s.invoiceNo}).`;
  return `${serial} is already sold${s?.invoiceNo ? ` (invoice ${s.invoiceNo})` : ""}.`;
}

export async function saveAndDeliverSale(db: DB | Tx, input: SaleInput, opts: { today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  return db.transaction(async (tx) =>
    once(tx, input.requestKey, "sale-deliver", async () => {
      const firm = await resolveFirm(tx, input.firmId);
      const [cust] = await tx.select().from(customers).where(and(eq(customers.id, input.customerId), isNull(customers.deletedAt)));
      if (!cust) throw new UserFacingError("Please choose the customer.");
      if (!input.lines.length) throw new UserFacingError("Please add at least one product.");
      const soldBy = await checkSoldBy(tx, firm.id, input.soldByEmployeeId);
      const invoiceDate = input.invoiceDate ?? today;
      if (invoiceDate > today) throw new UserFacingError("The invoice date can't be in the future.");
      const deliveryDate = input.delivery?.deliveryDate || invoiceDate;
      if (deliveryDate < invoiceDate) throw new UserFacingError("The delivery date can't be before the invoice date.");
      if (deliveryDate > today) throw new UserFacingError("The delivery date can't be in the future.");
      const { items, defaultGst } = await productsFor(tx, input.lines.map((l) => l.itemId));

      // The units being sold: locked, so two people can never sell the same unit.
      const wanted: { line: number; serial: string; itemId: string }[] = [];
      for (const [n, l] of input.lines.entries()) {
        const it = items.get(l.itemId);
        if (!it) throw new UserFacingError(`Line ${n + 1}: that product could not be found.`);
        if (it.hasSerials) {
          const list = [...new Set((l.serials ?? []).map(normalizeSerial).filter(Boolean))];
          if (!list.length) throw new UserFacingError(`Line ${n + 1} (${it.name}): scan the unit being sold.`);
          wanted.push(...list.map((serial) => ({ line: n, serial, itemId: it.id })));
        } else if (!l.qty || !(Number(l.qty) > 0)) throw new UserFacingError(`Line ${n + 1} (${it.name}): please enter the quantity.`);
      }
      const rows = wanted.length
        ? await tx.select().from(serialUnits).where(sql`(${serialUnits.itemId}, ${serialUnits.serialNo}) in (${sql.join(wanted.map((w) => sql`(${w.itemId}::uuid, ${w.serial})`), sql`, `)})`)
        : [];
      const locked = await lockUnits(tx, rows.map((u) => u.id));
      const unitOf = (w: (typeof wanted)[number]) => locked.find((u) => u.itemId === w.itemId && u.serialNo === w.serial)!;
      for (const w of wanted) {
        const u = locked.find((x) => x.itemId === w.itemId && x.serialNo === w.serial);
        if (!u) throw new UserFacingError(`${w.serial} is not a serial number of ${items.get(w.itemId)!.name}.`);
        if (u.status === "SOLD") throw new UserFacingError(await soldReason(tx, u.serialNo, u.saleId));
        const why = await unitNotAvailableReason(tx, u, firm.id);
        if (why) throw new UserFacingError(why);
      }

      const buyerState = stateFromGstin(cust.gstin) ?? cust.stateCode;
      const intraState = isIntraState(firm.stateCode, buyerState);
      let totals;
      try {
        totals = tradeTotals(
          input.lines.map((l) => {
            const it = items.get(l.itemId)!;
            const qty = it.hasSerials ? String(wanted.filter((w) => w.line === input.lines.indexOf(l)).length) : l.qty!;
            return { qty, ratePaise: l.ratePaise, discountPaise: l.discountPaise ?? 0, gstPct: l.gstPct ?? it.gstPct ?? defaultGst };
          }),
          intraState,
        );
      } catch (e) {
        throw new UserFacingError(e instanceof Error ? e.message : "Please check the lines.");
      }
      const bookingPaise = Math.max(0, input.useBookingPaise ?? 0);
      if (bookingPaise > totals.totalPaise) throw new UserFacingError(`The booking amount used can be at most the bill total (${overpaidMessage(totals.totalPaise).replace(/^Only /, "").replace(/ is due on this bill\.$/, "")}).`);
      if (input.payments?.length && linesTotal(input.payments) > totals.totalPaise - bookingPaise) throw new UserFacingError(overpaidMessage(totals.totalPaise - bookingPaise));

      await assertOpenMonth(tx, firm.id, invoiceDate, "This bill");
      const num = await nextFirmNumber(tx, firm, "SALE", invoiceDate);
      const deliveryNo = input.delivery?.deliveryNo?.trim() || (await nextFirmNumber(tx, firm, "DN", deliveryDate)).no;
      const out = await stockOut(tx, firm, { docDate: deliveryDate, note: `Customer sale ${num.no} to ${cust.companyName}`, lines: totals.lines.map((t, n) => ({ itemId: input.lines[n].itemId, qty: t.qty })) });
      const [sale] = await tx
        .insert(sales)
        .values({
          ...termsColumns(await resolveTerms(tx, firm.id, "TAX_INVOICE", input.terms)),
          firmId: firm.id,
          kind: "RETAIL",
          status: "FINAL",
          invoiceNo: num.no,
          invoiceDate,
          customerId: cust.id,
          buyer: { name: cust.companyName, mobile: cust.mobile ?? cust.pocPhone, village: cust.village, address: [cust.addressLine1, cust.taluka, cust.district].filter(Boolean).join(", "), gstin: cust.gstin, stateCode: cust.stateCode },
          intraState,
          taxablePaise: totals.taxablePaise,
          discountPaise: totals.discountPaise,
          cgstPaise: totals.cgstPaise,
          sgstPaise: totals.sgstPaise,
          igstPaise: totals.igstPaise,
          roundOffPaise: totals.roundOffPaise,
          totalPaise: totals.totalPaise,
          note: input.note?.trim() || null,
          deliveryNo,
          deliveryDate,
          deliveredBy: input.delivery?.deliveredBy?.trim() || input.by?.name || null,
          stockDocId: out.id,
          soldByEmployeeId: soldBy?.id ?? null,
          createdBy: input.by?.userId ?? null,
          createdByName: input.by?.name ?? null,
          finalisedAt: at,
          createdAt: at,
        })
        .returning();
      // The e-way bill, when this bill needs one (made later on the government site; the sale is never blocked).
      const ewb = await openEwbOnSave(tx, sale, { from: firm.stateCode, to: buyerState || firm.stateCode });
      // The e-invoice, when the firm needs them and the customer has a GSTIN.
      await openEinvOnSave(tx, sale, cust.gstin);

      let warrantyCount = 0;
      const savedLines: (typeof saleLines.$inferSelect)[] = [];
      for (const [n, t] of totals.lines.entries()) {
        const l = input.lines[n];
        const it = items.get(l.itemId)!;
        const lineUnits = wanted.filter((w) => w.line === n).map(unitOf);
        const [line] = await tx
          .insert(saleLines)
          .values({ saleId: sale.id, lineNo: n + 1, itemId: it.id, description: it.name, model: it.model, hsn: it.hsnCode, qty: t.qty, unit: it.unit, ratePaise: t.ratePaise, discountPaise: t.discountPaise, taxablePaise: t.taxablePaise, gstPct: t.gstPct, cgstPaise: t.cgstPaise, sgstPaise: t.sgstPaise, igstPaise: t.igstPaise, totalPaise: t.totalPaise, serials: lineUnits.map((u) => u.serialNo) })
          .returning();
        savedLines.push(line);
        // The warranty: the product's parts today, with dates from the delivery. Later template changes never touch it.
        const parts = warrantyFrom(it.warrantyTemplate, deliveryDate);
        if (lineUnits.length) {
          // A unit can be on one customer sale only, ever (a database rule).
          await tx.insert(saleUnits).values(lineUnits.map((u) => ({ saleLineId: line.id, saleId: sale.id, unitId: u.id, kind: "RETAIL" as const })));
          await tx.update(serialUnits).set({ status: "SOLD", saleId: sale.id, toFirmId: null }).where(sql`${serialUnits.id} = any(${sql.param(lineUnits.map((u) => u.id))}::uuid[])`);
          const ids = lineUnits.map((u) => u.id);
          await addUnitEvents(tx, ids, { kind: "SOLD", firmId: firm.id, summary: `Sold to ${cust.companyName}${cust.village ? ` (${cust.village})` : ""}`, refType: "sale", refId: sale.id, refNo: num.no, byName: input.by?.name ?? null, at });
          await addUnitEvents(tx, ids, { kind: "DELIVERED", firmId: firm.id, summary: `Delivered on ${formatDate(deliveryDate)}`, refType: "sale", refId: sale.id, refNo: deliveryNo, byName: input.delivery?.deliveredBy?.trim() || input.by?.name || null, at });
          if (parts.length) {
            await tx.insert(warranties).values(lineUnits.map((u) => ({ saleId: sale.id, saleLineId: line.id, unitId: u.id, itemId: it.id, firmId: firm.id, customerId: cust.id, startRule: it.warrantyStart, startDate: deliveryDate, parts })));
            warrantyCount += lineUnits.length;
            await addUnitEvents(tx, ids, { kind: "WARRANTY", firmId: firm.id, summary: `Warranty from ${formatDate(deliveryDate)}: ${parts.map((p) => `${p.part} ${partStatus(p, deliveryDate).text.replace("Active ", "")}`).join(", ")}`, refType: "sale", refId: sale.id, refNo: num.no, at });
          }
        } else if (parts.length) {
          await tx.insert(warranties).values({ saleId: sale.id, saleLineId: line.id, unitId: null, itemId: it.id, firmId: firm.id, customerId: cust.id, startRule: it.warrantyStart, startDate: deliveryDate, parts });
          warrantyCount += 1;
        }
      }
      const earned = soldBy ? await addSaleIncentives(tx, { id: sale.id, firmId: firm.id, invoiceNo: num.no, invoiceDate }, soldBy, savedLines, input.by) : [];
      // The new bill is already ours alone (inserted in this transaction), so nothing else can pay it meanwhile.
      const usedBooking = bookingPaise ? await useBookingOnSale(tx, { firmId: firm.id, customerId: cust.id, saleId: sale.id, invoiceNo: num.no, amountPaise: bookingPaise, date: invoiceDate, by: input.by }) : 0;
      const receipt = input.payments?.length ? await postReceipt(tx, { firm, saleId: sale.id, duePaise: totals.totalPaise - usedBooking, label: num.no }, { lines: input.payments, receivedOn: invoiceDate }, { by: input.by, today, at }) : null;
      await reportActivity(tx, { area: "Sales", action: "sold", summary: `Sale ${num.no} to ${cust.companyName} (${firm.shortName}), delivered ${deliveryNo}`, entityType: "sale", entityId: sale.id });
      // Enquiries: "Make the sale" links its enquiry (Won); otherwise an open enquiry for this
      // customer's mobile is offered ("Mark the enquiry for <name> as Won?").
      let openEnquiry: { id: string; leadNo: string; name: string } | null = null;
      if (input.enquiryId) await markWonWithSale(tx, input.enquiryId, sale.id, { name: input.by?.name ?? null });
      if (input.subsidyCaseId) await linkCaseToSale(tx, input.subsidyCaseId, sale.id, { by: { name: input.by?.name ?? null }, at });
      else openEnquiry = await openEnquiryForCustomer(tx, cust.id);
      return { id: sale.id, invoiceNo: num.no, deliveryNo, totalPaise: totals.totalPaise, warranties: warrantyCount, receiptId: receipt?.id ?? null, receiptNo: receipt?.receiptNo ?? null, bookingUsedPaise: usedBooking, ewayBillNeeded: ewb.needed, incentives: earned.length, enquiryWon: !!input.enquiryId, openEnquiry };
    }),
  );
}

// ---- Retail customers (shared by all firms) ----------------------------------------------------------

export interface RetailCustomerInput {
  name: string;
  mobile: string;
  village?: string | null;
  taluka?: string | null;
  district?: string | null;
  address?: string | null;
  gstin?: string | null;
  /** GST state code (from the GSTIN when there is one). Default Maharashtra. */
  stateCode?: string | null;
  /** Needed only when a bill to this customer needs an e-way bill. */
  pincode?: string | null;
  type: "FARMER" | "BUSINESS";
}

export function cleanMobile(v: string) {
  return v.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
}

/** The customer already saved with this mobile (the main search key), if any. */
export async function customerByMobile(db: DB | Tx, mobile: string) {
  const m = cleanMobile(mobile);
  const [c] = await db.select().from(customers).where(and(eq(customers.mobile, m), isNull(customers.deletedAt)));
  return c ?? null;
}

function checkRetail(v: RetailCustomerInput) {
  const name = v.name.trim().replace(/\s+/g, " ");
  if (name.length < 2) throw new UserFacingError("Please enter the customer's name.");
  const mobile = cleanMobile(v.mobile);
  if (!MOBILE_REGEX.test(mobile)) throw new UserFacingError("The mobile number should have 10 digits, starting with 6, 7, 8 or 9.");
  const gstin = v.gstin?.trim().toUpperCase() || null;
  if (gstin && !GSTIN_REGEX.test(gstin)) throw new UserFacingError("This GST number doesn't look right. Please check it, e.g. 27AABCU9603R1ZM.");
  if (v.type !== "FARMER" && v.type !== "BUSINESS") throw new UserFacingError("Please choose Farmer or Business.");
  const pincode = (v.pincode ?? "").replace(/\s/g, "");
  if (pincode && !PIN_REGEX.test(pincode)) throw new UserFacingError("The PIN code has 6 digits, e.g. 413102.");
  const stateCode = stateFromGstin(gstin) ?? (stateByCode(v.stateCode) ? v.stateCode! : "27");
  return { name, mobile, gstin, pincode, stateCode, state: stateByCode(stateCode)?.name ?? "Maharashtra" };
}

/** Adds a retail customer. A customer with the same mobile is offered instead ("Link repeat purchases to a verified customer record"). */
export async function createRetailCustomer(db: DB | Tx, v: RetailCustomerInput) {
  const { name, mobile, gstin, pincode, stateCode, state } = checkRetail(v);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(4242301)`);
    const dup = await customerByMobile(tx, mobile);
    if (dup) throw new UserFacingError(`${dup.companyName}${dup.village ? ` (${dup.village})` : ""} already has the mobile ${mobile}. Use that customer to link repeat purchases.`);
    const village = v.village?.trim() || null;
    const [row] = await tx
      .insert(customers)
      .values({
        companyName: name,
        customerType: v.type,
        mobile,
        village,
        taluka: v.taluka?.trim() || null,
        district: v.district?.trim() || null,
        category: "MSME",
        addressLine1: v.address?.trim() || (village ? `At post ${village}` : ""),
        city: village ?? "",
        state,
        stateCode,
        pincode,
        gstRegistered: !!gstin,
        gstin,
        pan: gstin ? gstin.slice(2, 12) : "",
        pocName: name,
        pocPhone: mobile,
        pocEmail: "",
        status: "ACTIVE",
        creditDays: 0,
      })
      .returning();
    return row;
  });
}

export async function updateRetailCustomer(db: DB | Tx, id: string, v: RetailCustomerInput) {
  const { name, mobile, gstin, pincode, stateCode, state } = checkRetail(v);
  return db.transaction(async (tx) => {
    const dup = await customerByMobile(tx, mobile);
    if (dup && dup.id !== id) throw new UserFacingError(`${dup.companyName}${dup.village ? ` (${dup.village})` : ""} already has the mobile ${mobile}.`);
    const [row] = await tx
      .update(customers)
      .set({ companyName: name, customerType: v.type, mobile, village: v.village?.trim() || null, taluka: v.taluka?.trim() || null, district: v.district?.trim() || null, addressLine1: v.address?.trim() || "", gstin, gstRegistered: !!gstin, state, stateCode, pincode, pocName: name, pocPhone: mobile })
      .where(and(eq(customers.id, id), isNull(customers.deletedAt)))
      .returning();
    if (!row) throw new UserFacingError("This customer could not be found.");
    return row;
  });
}
