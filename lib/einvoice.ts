/**
 * E-invoices (IRN) by file upload on the free government e-invoice site (einvoice1.gst.gov.in):
 * which bills need one, the upload file built to the official schema (docs/einvoice:
 * EINVOICE_SCHEMA.xlsx, schema.txt), and the reader for the result file the site gives back
 * (docs/einvoice/SampleJson.json). Pure: no database.
 * The file holds sale values only (never purchase rates).
 */
import Decimal from "decimal.js";
import { GSTIN_REGEX, stateByCode } from "./india";
import { cleanVehicleNo, MAX_DISTANCE_KM, PIN_REGEX, TRANSPORT_MODES, transporterIdLooksRight, VEHICLE_PROBLEM, vehicleNoLooksRight, type TransportMode } from "./ewaybill-rules";

/** The schema version of the official files (EINVOICE_SCHEMA.xlsx, "Version (1.01)"). */
export const EINV_VERSION = "1.01";

export const EINV_STATUSES = {
  NEEDED: "Needed",
  FILE_DOWNLOADED: "File downloaded",
  DONE: "Done",
  CANCELLED: "Cancelled on the site",
} as const;
export type EinvStatus = keyof typeof EINV_STATUSES;
/** Still to make (no IRN yet). */
export const EINV_OPEN: EinvStatus[] = ["NEEDED", "FILE_DOWNLOADED"];

export type EinvDocType = "INV" | "CRN" | "DBN";
export const EINV_DOC_LABEL: Record<EinvDocType, string> = { INV: "Invoice", CRN: "Return or price cut (credit note)", DBN: "Extra charge (debit note)" };

/** The site cancels an IRN only within 24 hours of it. */
export const CANCEL_HOURS = 24;
/** Firms with yearly turnover of ₹10 crore or more must report within 30 days; the bill warns from day 20. */
export const REPORT_DAYS = 30;
export const REPORT_WARN_FROM_DAY = 20;

/** Printed next to the demo's sample IRNs and QR codes, so a demo PDF can never pass as a real one. */
export const SAMPLE_LABEL = "SAMPLE, not a real e-invoice";
export const RESULT_READER_UNCHECKED = "Result file reader not yet checked with a real file";

/** An e-invoice is needed for a B2B document of a firm whose switch is on. Farmers without a GSTIN never need one. */
export function einvNeeded(sellerSwitchOn: boolean, buyerGstin: string | null | undefined) {
  return sellerSwitchOn && !!buyerGstin && GSTIN_REGEX.test(buyerGstin.trim().toUpperCase());
}

/** "Report e-invoice within X days" (firms reporting within 30 days), shown from day 20; null otherwise. */
export function reportWithin(billDate: string, today: string, thirtyDayRule: boolean): { daysLeft: number; text: string } | null {
  if (!thirtyDayRule) return null;
  const age = Math.round((Date.parse(today) - Date.parse(billDate)) / 86_400_000);
  if (age < REPORT_WARN_FROM_DAY) return null;
  const daysLeft = REPORT_DAYS - age;
  return { daysLeft, text: daysLeft > 0 ? `Report e-invoice within ${daysLeft} day${daysLeft === 1 ? "" : "s"}` : "The 30 days to report this e-invoice are over: ask the CA" };
}

/** Within 24 hours of the IRN: the only time "Cancelled on the site" is allowed. */
export function canCancelOnSite(ackAt: Date | null, now = new Date()) {
  return !!ackAt && now.getTime() - ackAt.getTime() <= CANCEL_HOURS * 3_600_000;
}

/** IRN: 64 characters, letters a–f and digits (the hash the site makes). */
export const IRN_REGEX = /^[0-9a-f]{64}$/;
export const cleanIrn = (v: string) => v.replace(/\s+/g, "").toLowerCase();
/** Acknowledgement number: digits only (15 on the site's sample). */
export const ACK_REGEX = /^\d{10,20}$/;

// ---- the upload file ----

export interface EinvParty {
  gstin: string | null;
  legalName: string;
  address: string;
  place: string | null;
  pincode: string | null;
  stateCode: string;
  phone?: string | null;
  email?: string | null;
}
export interface EinvLine {
  name: string;
  hsn: string | null;
  gstUnit: string | null;
  qty: string;
  discountPaise: number;
  taxablePaise: number;
  gstPct: string;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}
export interface EinvTransport {
  distanceKm: number | null;
  mode: TransportMode;
  vehicleNo: string | null;
  transporterName: string | null;
  transporterId: string | null;
  transDocNo: string | null;
  transDocDate: string | null;
}
export interface EinvBill {
  docType: EinvDocType;
  docNo: string;
  /** yyyy-mm-dd */
  docDate: string;
  buyerKind: "customer" | "firm";
  seller: EinvParty;
  buyer: EinvParty;
  intraState: boolean;
  lines: EinvLine[];
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  /** The original bill, for credit and debit notes. */
  original?: { no: string; date: string } | null;
  /** Transport details when the bill also needs an e-way bill: one upload makes both. */
  transport?: EinvTransport | null;
}

const money = (paise: number) => new Decimal(paise).div(100).toDecimalPlaces(2).toNumber();
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const clean = (v: string | null | undefined, max: number) =>
  (v ?? "")
    .replace(/[^A-Za-z0-9 @#,&()./:-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
/** Optional text: left out when shorter than the schema's minimum. */
const opt = (v: string, min = 3) => (v.length >= min ? v : undefined);
/** The schema's document number: starts with A–Z or 1–9, then A–Z 0–9 / -, at most 16 characters. */
export const DOC_NO_REGEX = /^[A-Z1-9][A-Z0-9/-]{0,15}$/;
/** SAC codes (services) start with 99. */
const isService = (hsn: string | null) => !!hsn && hsn.startsWith("99");

function addressLines(address: string): [string, string | undefined] {
  const a = clean(address, 300);
  if (a.length <= 100) return [a, undefined];
  const cut = a.lastIndexOf(",", 100);
  const at = cut > 30 ? cut : 100;
  return [a.slice(0, at).trim(), opt(a.slice(at).replace(/^,\s*/, "").trim().slice(0, 100))];
}
/** The place: given, or the last part of the address (the schema needs 3 to 50 characters). */
function placeOf(p: EinvParty) {
  const given = clean(p.place, 50);
  if (given.length >= 3) return given;
  const parts = clean(p.address, 300)
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x.length >= 3);
  return (parts.at(-1) ?? "").slice(0, 50);
}

/** Everything the site would refuse, in plain words (empty when the bill is ready). */
export function einvBillProblems(b: EinvBill): string[] {
  const p: string[] = [];
  const who = b.buyerKind === "customer" ? "Customer" : "Buying firm";
  const sellerName = b.seller.legalName || "The selling firm";
  if (!b.seller.gstin) p.push(`${sellerName} has no GSTIN`);
  else if (!GSTIN_REGEX.test(b.seller.gstin)) p.push(`${sellerName}'s GSTIN looks wrong`);
  if (!b.buyer.gstin) p.push(`${who} GSTIN missing (farmers without a GSTIN don't need an e-invoice)`);
  else if (!GSTIN_REGEX.test(b.buyer.gstin)) p.push(`${b.buyer.legalName || who}'s GSTIN looks wrong`);
  if (clean(b.seller.legalName, 100).length < 3) p.push("Selling firm legal name missing (Settings > Firms)");
  if (clean(b.buyer.legalName, 100).length < 3) p.push(`${who} legal name missing`);
  if (clean(b.seller.address, 300).length < 3) p.push("Selling firm address missing (Settings > Firms)");
  if (clean(b.buyer.address, 300).length < 3) p.push(`${who} address missing`);
  if (placeOf(b.seller).length < 3) p.push("Selling firm town missing in its address (Settings > Firms)");
  if (placeOf(b.buyer).length < 3) p.push(`${who} village or town missing`);
  if (!b.seller.pincode || !PIN_REGEX.test(b.seller.pincode)) p.push("Selling firm PIN code missing (Settings > Firms)");
  if (!b.buyer.pincode || !PIN_REGEX.test(b.buyer.pincode)) p.push(`${who === "Customer" ? "Buyer" : who} PIN code missing`);
  if (!stateByCode(b.buyer.stateCode)) p.push(`${who} state missing`);
  if (!DOC_NO_REGEX.test(b.docNo)) p.push(`The number ${b.docNo} is too long for the e-invoice site (16 characters at most)`);
  if (b.docType !== "INV" && !b.original) p.push("The original bill is missing");
  if (!b.lines.length) p.push("The bill has no lines");
  for (const l of b.lines) if (!l.hsn || !/^\d{4}(\d{2}){0,2}$/.test(l.hsn)) p.push(`${l.name}: HSN code missing`);
  const t = b.transport;
  if (t) {
    if (!t.distanceKm || t.distanceKm < 1) p.push("Distance missing (in km), needed for the e-way bill");
    else if (t.distanceKm > MAX_DISTANCE_KM) p.push(`Distance can't be more than ${MAX_DISTANCE_KM} km`);
    if (t.mode === "ROAD") {
      if (t.vehicleNo && !vehicleNoLooksRight(t.vehicleNo)) p.push(VEHICLE_PROBLEM);
      if (!t.vehicleNo && !t.transporterId) p.push("Vehicle number missing (or enter the transporter ID)");
    } else if (!t.transDocNo || !t.transDocDate) p.push(`${TRANSPORT_MODES[t.mode].label}: transport document number and date missing`);
    if (t.transporterId && !transporterIdLooksRight(t.transporterId)) p.push("Transporter ID looks wrong (a GSTIN or 15-character transporter ID)");
  }
  return [...new Set(p)];
}

const party = (x: EinvParty) => {
  const [Addr1, Addr2] = addressLines(x.address);
  return { Addr1, Addr2, Loc: placeOf(x), Pin: Number(x.pincode), Stcd: x.stateCode, Ph: opt((x.phone ?? "").replace(/\D/g, "").slice(-12), 6), Em: opt((x.email ?? "").trim().slice(0, 100), 6) };
};

/** One e-invoice, field for field as in the official schema. Check einvBillProblems first. */
export function einvEntry(b: EinvBill) {
  const seller = party(b.seller);
  const buyer = party(b.buyer);
  const t = b.transport;
  const road = t?.mode === "ROAD";
  return {
    Version: EINV_VERSION,
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" },
    DocDtls: { Typ: b.docType, No: b.docNo, Dt: ddmmyyyy(b.docDate) },
    SellerDtls: { Gstin: b.seller.gstin ?? "", LglNm: clean(b.seller.legalName, 100), ...seller },
    BuyerDtls: { Gstin: b.buyer.gstin ?? "", LglNm: clean(b.buyer.legalName, 100), Pos: b.buyer.stateCode, ...buyer },
    ItemList: b.lines.map((l, i) => {
      const totAmt = l.taxablePaise + l.discountPaise;
      const qty = new Decimal(l.qty);
      return {
        SlNo: String(i + 1),
        PrdDesc: clean(l.name, 300) || undefined,
        IsServc: isService(l.hsn) ? "Y" : "N",
        HsnCd: l.hsn ?? "",
        Qty: qty.toDecimalPlaces(3).toNumber(),
        Unit: l.gstUnit || undefined,
        UnitPrice: qty.gt(0) ? new Decimal(totAmt).div(100).div(qty).toDecimalPlaces(3).toNumber() : money(totAmt),
        TotAmt: money(totAmt),
        Discount: money(l.discountPaise),
        AssAmt: money(l.taxablePaise),
        GstRt: new Decimal(l.gstPct).toNumber(),
        IgstAmt: money(l.igstPaise),
        CgstAmt: money(l.cgstPaise),
        SgstAmt: money(l.sgstPaise),
        TotItemVal: money(l.taxablePaise + l.cgstPaise + l.sgstPaise + l.igstPaise),
      };
    }),
    ValDtls: {
      AssVal: money(b.taxablePaise),
      CgstVal: money(b.cgstPaise),
      SgstVal: money(b.sgstPaise),
      IgstVal: money(b.igstPaise),
      RndOffAmt: money(b.roundOffPaise),
      TotInvVal: money(b.totalPaise),
    },
    RefDtls: b.original ? { PrecDocDtls: [{ InvNo: b.original.no, InvDt: ddmmyyyy(b.original.date) }] } : undefined,
    EwbDtls: t
      ? {
          TransId: t.transporterId?.trim().toUpperCase() || undefined,
          TransName: clean(t.transporterName, 100) || undefined,
          TransMode: String(TRANSPORT_MODES[t.mode].code),
          Distance: t.distanceKm ?? 0,
          TransDocNo: !road && t.transDocNo ? t.transDocNo.replace(/[^A-Za-z0-9/-]+/g, "").slice(0, 15) : undefined,
          TransDocDt: !road && t.transDocDate ? ddmmyyyy(t.transDocDate) : undefined,
          VehNo: road ? cleanVehicleNo(t.vehicleNo) || undefined : undefined,
          VehType: road && t.vehicleNo ? "R" : undefined,
        }
      : undefined,
  };
}
export type EinvEntry = ReturnType<typeof einvEntry>;

/** The bulk upload file: a list of e-invoices (the format the site's bulk tools make). */
export function einvFile(bills: EinvBill[]) {
  // JSON.stringify leaves out the undefined (optional, empty) fields.
  return bills.map(einvEntry);
}

// ---- the result file ----

export interface EinvResult {
  irn: string;
  ackNo: string;
  /** "yyyy-mm-dd hh:mm:ss" as the site gives it (India time). */
  ackDate: string;
  signedQr: string | null;
  docNo: string | null;
  /** yyyy-mm-dd */
  docDate: string | null;
  sellerGstin: string | null;
  ewbNo: string | null;
  ewbDate: string | null;
  ewbValidTill: string | null;
}

/** The middle part of a signed token (JWT), read without checking the signature. */
export function tokenData(token: string | null | undefined): Record<string, unknown> | null {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
    const outer = JSON.parse(new TextDecoder().decode(bytes)) as { data?: unknown };
    const data = typeof outer.data === "string" ? JSON.parse(outer.data) : outer.data;
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown) => (v == null || v === "" ? null : String(v).trim());
/** dd/mm/yyyy (or yyyy-mm-dd) to yyyy-mm-dd. */
export function isoDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const a = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (a) return `${a[3]}-${a[2]}-${a[1]}`;
  const b = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return b ? `${b[1]}-${b[2]}-${b[3]}` : null;
}
/** "yyyy-mm-dd hh:mm:ss" from the site's date-time (either order). */
function dateTime(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = isoDate(s);
  if (!d) return null;
  const t = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!t) return `${d} 00:00:00`;
  let h = Number(t[1]);
  if (t[4]) h = (h % 12) + (/pm/i.test(t[4]) ? 12 : 0);
  return `${d} ${String(h).padStart(2, "0")}:${t[2]}:${t[3] ?? "00"}`;
}

/** One result from an object the site gives (the JSON response, or one row of its Excel). */
function resultFrom(o: Record<string, unknown>): EinvResult | null {
  const pick = (...names: string[]) => {
    for (const n of names) {
      const k = Object.keys(o).find((x) => x.replace(/[^a-z0-9]/gi, "").toLowerCase() === n.toLowerCase());
      if (k && str(o[k])) return o[k];
    }
    return null;
  };
  const irn = str(pick("Irn", "IRN", "IRNNo"));
  if (!irn) return null;
  const signedQr = str(pick("SignedQRCode", "SignedQrCode", "QRCode"));
  const signedInvoice = str(pick("SignedInvoice"));
  const qrData = tokenData(signedQr);
  const invData = tokenData(signedInvoice);
  const docDtls = (invData?.DocDtls ?? {}) as Record<string, unknown>;
  const seller = (invData?.SellerDtls ?? {}) as Record<string, unknown>;
  return {
    irn: cleanIrn(irn),
    ackNo: (str(pick("AckNo", "AckNumber", "AcknowledgementNo", "AcknowledgementNumber")) ?? "").replace(/\D/g, ""),
    ackDate: dateTime(pick("AckDt", "AckDate", "AcknowledgementDate")) ?? "",
    signedQr,
    docNo: str(pick("DocNo", "DocumentNo", "DocumentNumber", "InvoiceNo")) ?? str(qrData?.DocNo) ?? str(docDtls.No),
    docDate: isoDate(pick("DocDt", "DocDate", "DocumentDate", "InvoiceDate")) ?? isoDate(qrData?.DocDt) ?? isoDate(docDtls.Dt),
    sellerGstin: str(pick("SellerGstin", "SupplierGSTIN", "Gstin")) ?? str(qrData?.SellerGstin) ?? str(seller.Gstin),
    ewbNo: (str(pick("EwbNo", "EWBNo", "EwayBillNo")) ?? "").replace(/\D/g, "") || null,
    ewbDate: dateTime(pick("EwbDt", "EWBDate")),
    ewbValidTill: dateTime(pick("EwbValidTill", "EWBValidTill", "ValidTill")),
  };
}

/**
 * Reads the site's result: one response object, a list of them, or either wrapped in a "data" field.
 * (Excel rows go through readResultRows.) Results without an IRN (refused on the site) are left out.
 */
export function readResultJson(text: string): EinvResult[] {
  let v: unknown;
  try {
    v = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new Error("This isn't a result file from the e-invoice site.");
  }
  return readResultRows(v);
}
export function readResultRows(v: unknown): EinvResult[] {
  const out: EinvResult[] = [];
  const walk = (x: unknown, depth: number) => {
    if (depth > 4 || x == null) return;
    if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
    if (typeof x === "string" && depth > 0 && x.trim().startsWith("{")) {
      try {
        return walk(JSON.parse(x), depth + 1);
      } catch {
        return;
      }
    }
    if (typeof x !== "object") return;
    const r = resultFrom(x as Record<string, unknown>);
    if (r) return void out.push(r);
    for (const k of Object.keys(x)) if (/^(data|result|results|irnlist|list|items)$/i.test(k)) walk((x as Record<string, unknown>)[k], depth + 1);
  };
  walk(v, 0);
  return out;
}

/** Plain problems with one result (empty when it can be saved). */
export function resultProblems(r: EinvResult): string[] {
  const p: string[] = [];
  if (!IRN_REGEX.test(r.irn)) p.push("the IRN should be 64 characters");
  if (!ACK_REGEX.test(r.ackNo)) p.push("the acknowledgement number is missing");
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.ackDate)) p.push("the acknowledgement date is missing");
  if (!r.docNo || !r.docDate) p.push("the bill number and date are missing");
  return p;
}

/** The acknowledgement time as a Date (the site gives India time). */
export const ackAt = (ackDate: string) => new Date(`${ackDate.replace(" ", "T")}+05:30`);
