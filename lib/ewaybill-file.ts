/**
 * The e-way bill file to upload on the government site (Bulk generation), built to the official
 * "E-waybill JSON Format" (docs/ewaybill: sample.json, schema.json). Pure: no database.
 * Holds sale values only (never purchase rates).
 */
import Decimal from "decimal.js";
import { stateByCode } from "./india";
import { cleanVehicleNo, MAX_DISTANCE_KM, PIN_REGEX, TRANSPORT_MODES, transporterIdLooksRight, VEHICLE_PROBLEM, vehicleNoLooksRight, isGstUnit, type TransportMode } from "./ewaybill-rules";

/** The version written by the official sample file. */
export const EWB_FILE_VERSION = "1.0.1118";

export interface EwbParty {
  /** Null for a customer without a GSTIN ("URP" in the file). */
  gstin: string | null;
  name: string;
  address: string;
  place: string | null;
  pincode: string | null;
  stateCode: string;
}
export interface EwbLine {
  name: string;
  description: string | null;
  hsn: string | null;
  gstUnit: string | null;
  qty: string;
  taxablePaise: number;
  gstPct: string;
}
export interface EwbTransport {
  distanceKm: number | null;
  mode: TransportMode;
  vehicleNo: string | null;
  transporterName: string | null;
  transporterId: string | null;
  transDocNo: string | null;
  /** yyyy-mm-dd */
  transDocDate: string | null;
}
export interface EwbBill {
  invoiceNo: string;
  /** yyyy-mm-dd */
  invoiceDate: string;
  /** Customer or the buying firm, for the messages. */
  buyerKind: "customer" | "firm";
  from: EwbParty;
  to: EwbParty;
  intraState: boolean;
  lines: EwbLine[];
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  transport: EwbTransport;
}

const money = (paise: number) => new Decimal(paise).div(100).toDecimalPlaces(2).toNumber();
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** Names allow letters, numbers, space, - / . only. */
const cleanName = (v: string, max: number) => v.replace(/[^A-Za-z0-9 ./-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** Addresses also allow @ # , &. */
const cleanAddr = (v: string) => v.replace(/[^A-Za-z0-9 @#,&./-]+/g, " ").replace(/\s+/g, " ").trim();
const cleanDocNo = (v: string) => v.replace(/[^A-Za-z0-9./-]+/g, "").slice(0, 16);
/** Two address lines of up to 120 characters, split at a comma where possible. */
function addressLines(address: string): [string, string] {
  const a = cleanAddr(address);
  if (a.length <= 120) return [a, ""];
  const cut = a.lastIndexOf(",", 120);
  const at = cut > 40 ? cut : 120;
  return [a.slice(0, at).trim(), a.slice(at).replace(/^,\s*/, "").trim().slice(0, 120)];
}
const halfRate = (pct: string) => new Decimal(pct).div(2).toDecimalPlaces(3).toNumber();

/** Everything the site would refuse, in plain words (empty when the bill is ready). */
export function ewbBillProblems(b: EwbBill): string[] {
  const p: string[] = [];
  const who = b.buyerKind === "customer" ? "Customer" : "Buying firm";
  if (!b.from.gstin) p.push("The selling firm has no GSTIN");
  if (!b.from.pincode || !PIN_REGEX.test(b.from.pincode)) p.push("Selling firm PIN code missing (Settings > Firms)");
  if (!b.to.pincode || !PIN_REGEX.test(b.to.pincode)) p.push(`${who} PIN code missing`);
  if (!stateByCode(b.to.stateCode)) p.push(`${who} state missing`);
  const t = b.transport;
  if (!t.distanceKm || t.distanceKm < 1) p.push("Distance missing (in km)");
  else if (t.distanceKm > MAX_DISTANCE_KM) p.push(`Distance can't be more than ${MAX_DISTANCE_KM} km`);
  if (t.mode === "ROAD") {
    if (t.vehicleNo && !vehicleNoLooksRight(t.vehicleNo)) p.push(VEHICLE_PROBLEM);
    if (!t.vehicleNo && !t.transporterId) p.push("Vehicle number missing (or enter the transporter ID)");
  } else if (!t.transDocNo || !t.transDocDate) p.push(`${TRANSPORT_MODES[t.mode].label}: transport document number and date missing`);
  if (t.transporterId && !transporterIdLooksRight(t.transporterId)) p.push("Transporter ID looks wrong (a GSTIN or 15-character transporter ID)");
  if (t.transDocDate && t.transDocDate < b.invoiceDate) p.push("The transport document date can't be before the bill date");
  for (const l of b.lines) {
    if (!l.hsn || !/^\d{4}(\d{2}){0,2}$/.test(l.hsn)) p.push(`${l.name}: HSN code missing`);
    if (!isGstUnit(l.gstUnit)) p.push(`${l.name}: GST unit missing (Inventory > product)`);
  }
  return [...new Set(p)];
}

/** One "billLists" entry, field for field as in the official sample. */
export function ewbEntry(b: EwbBill) {
  const [fromAddr1, fromAddr2] = addressLines(b.from.address);
  const [toAddr1, toAddr2] = addressLines(b.to.address);
  const t = b.transport;
  const main = [...b.lines].sort((x, y) => y.taxablePaise - x.taxablePaise)[0];
  const road = t.mode === "ROAD";
  return {
    userGstin: b.from.gstin ?? "",
    supplyType: "O",
    subSupplyType: 1,
    subSupplyDesc: "",
    docType: "INV",
    docNo: cleanDocNo(b.invoiceNo),
    docDate: ddmmyyyy(b.invoiceDate),
    transType: 1,
    fromGstin: b.from.gstin ?? "",
    fromTrdName: cleanName(b.from.name, 100),
    fromAddr1,
    fromAddr2,
    fromPlace: cleanName(b.from.place ?? "", 50),
    fromPincode: Number(b.from.pincode),
    fromStateCode: Number(b.from.stateCode),
    actualFromStateCode: Number(b.from.stateCode),
    toGstin: b.to.gstin ?? "URP",
    toTrdName: cleanName(b.to.name, 100),
    toAddr1,
    toAddr2,
    toPlace: cleanName(b.to.place ?? "", 50),
    toPincode: Number(b.to.pincode),
    toStateCode: Number(b.to.stateCode),
    actualToStateCode: Number(b.to.stateCode),
    totalValue: money(b.taxablePaise),
    cgstValue: money(b.cgstPaise),
    sgstValue: money(b.sgstPaise),
    igstValue: money(b.igstPaise),
    cessValue: 0,
    TotNonAdvolVal: 0,
    OthValue: money(b.roundOffPaise),
    totInvValue: money(b.totalPaise),
    transMode: TRANSPORT_MODES[t.mode].code,
    transDistance: t.distanceKm ?? 0,
    transporterName: cleanName(t.transporterName ?? "", 25),
    transporterId: (t.transporterId ?? "").trim().toUpperCase(),
    transDocNo: road ? "" : cleanDocNo(t.transDocNo ?? ""),
    transDocDate: !road && t.transDocDate ? ddmmyyyy(t.transDocDate) : "",
    vehicleNo: road ? cleanVehicleNo(t.vehicleNo) : "",
    vehicleType: "R",
    mainHsnCode: main?.hsn ?? "",
    itemList: b.lines.map((l, i) => ({
      itemNo: i + 1,
      productName: cleanName(l.name, 100),
      productDesc: cleanName(l.description || l.name, 100),
      hsnCode: l.hsn ?? "",
      quantity: new Decimal(l.qty).toDecimalPlaces(3).toNumber(),
      qtyUnit: l.gstUnit ?? "",
      taxableAmount: money(l.taxablePaise),
      sgstRate: b.intraState ? halfRate(l.gstPct) : 0,
      cgstRate: b.intraState ? halfRate(l.gstPct) : 0,
      igstRate: b.intraState ? 0 : new Decimal(l.gstPct).toNumber(),
      cessRate: 0,
      cessNonAdvol: 0,
    })),
  };
}
export type EwbEntry = ReturnType<typeof ewbEntry>;

/** The whole file: one entry per bill. Check ewbBillProblems first. */
export function ewbFile(bills: EwbBill[]) {
  return { version: EWB_FILE_VERSION, billLists: bills.map(ewbEntry) };
}
