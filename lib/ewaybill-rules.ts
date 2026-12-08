/**
 * E-way bill rules (pure: no database). Limits come from Settings > E-way bill, never from screens.
 * Based on the government's e-way bill rules and file format (docs/ewaybill).
 */
import { stateByCode } from "./india";
import { formatINRShort } from "./pricing";

export interface EwbLimits {
  /** Between two states: needed above this goods value (paise). */
  interStatePaise: number;
  /** Within one state: that state's own limit (paise), by GST state code. Others use interStatePaise. */
  stateLimits: Record<string, number>;
}
export const DEFAULT_EWB_LIMITS: EwbLimits = { interStatePaise: 50_000_00, stateLimits: { "27": 1_00_000_00 } };

export const EWB_STATUSES = {
  NEEDED: "Needed",
  FILE_DOWNLOADED: "File downloaded",
  MADE: "Made",
  CANCELLED: "Cancelled",
  NOT_NEEDED: "Not needed",
} as const;
export type EwbStatus = keyof typeof EWB_STATUSES;
/** Waiting for an e-way bill number. */
export const OPEN_STATUSES: EwbStatus[] = ["NEEDED", "FILE_DOWNLOADED", "CANCELLED"];

/** Transport modes, with the codes the e-way bill file uses. */
export const TRANSPORT_MODES = {
  ROAD: { label: "Road", code: 1 },
  RAIL: { label: "Rail", code: 2 },
  AIR: { label: "Air", code: 3 },
  SHIP: { label: "Ship", code: 4 },
} as const;
export type TransportMode = keyof typeof TRANSPORT_MODES;
export const isTransportMode = (v: unknown): v is TransportMode => typeof v === "string" && v in TRANSPORT_MODES;

/** The GST unit codes ("UQC") the e-way bill site accepts. */
export const GST_UNITS: Record<string, string> = {
  BAG: "Bags",
  BAL: "Bale",
  BDL: "Bundles",
  BKL: "Buckles",
  BOU: "Billion of units",
  BOX: "Box",
  BTL: "Bottles",
  BUN: "Bunches",
  CAN: "Cans",
  CBM: "Cubic metres",
  CCM: "Cubic centimetres",
  CMS: "Centimetres",
  CTN: "Cartons",
  DOZ: "Dozens",
  DRM: "Drums",
  GGK: "Great gross",
  GMS: "Grammes",
  GRS: "Gross",
  GYD: "Gross yards",
  KGS: "Kilograms",
  KLR: "Kilolitre",
  KME: "Kilometre",
  LTR: "Litres",
  MLT: "Millilitre",
  MTR: "Metres",
  MTS: "Metric ton",
  NOS: "Numbers",
  OTH: "Others",
  PAC: "Packs",
  PCS: "Pieces",
  PRS: "Pairs",
  QTL: "Quintal",
  ROL: "Rolls",
  SET: "Sets",
  SQF: "Square feet",
  SQM: "Square metres",
  SQY: "Square yards",
  TBS: "Tablets",
  TGM: "Ten gross",
  THD: "Thousands",
  TON: "Tonnes",
  TUB: "Tubes",
  UGS: "US gallons",
  UNT: "Units",
  YDS: "Yards",
};
export const isGstUnit = (v: unknown): v is string => typeof v === "string" && v in GST_UNITS;

const stateName = (code: string) => stateByCode(code)?.name ?? `state ${code}`;
/** "₹1,00,000" without paise when whole rupees. */
const rupees = formatINRShort;

/** The bill's goods value for the e-way bill rule: taxable value + GST (no round off). */
export function goodsValuePaise(b: { taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }) {
  return b.taxablePaise + b.cgstPaise + b.sgstPaise + b.igstPaise;
}

/** The limit for a move from one state to another. */
export function limitFor(limits: EwbLimits, fromState: string, toState: string) {
  if (fromState !== toState) return limits.interStatePaise;
  return limits.stateLimits[fromState] ?? limits.interStatePaise;
}

/**
 * Is an e-way bill needed? Above the limit (strictly more than it). The reason is in plain words:
 * "E-way bill needed (goods value ₹1,30,000 going to Karnataka)", "Not needed (under ₹1,00,000 within Maharashtra)".
 */
export function ewbNeed(a: { fromState: string; toState: string; goodsValuePaise: number; limits: EwbLimits }): { needed: boolean; limitPaise: number; reason: string } {
  const limitPaise = limitFor(a.limits, a.fromState, a.toState);
  const between = a.fromState !== a.toState;
  const needed = a.goodsValuePaise > limitPaise;
  const reason = needed
    ? `E-way bill needed (goods value ${rupees(a.goodsValuePaise)} ${between ? `going to ${stateName(a.toState)}` : `within ${stateName(a.fromState)}`})`
    : `Not needed (under ${rupees(limitPaise)} ${between ? `between ${stateName(a.fromState)} and ${stateName(a.toState)}` : `within ${stateName(a.fromState)}`})`;
  return { needed, limitPaise, reason };
}

const dayMs = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs);
export const MAX_BILL_AGE_DAYS = 180;
/** The e-way bill site refuses bills dated more than 180 days ago. Null when fine. */
export function tooOldProblem(invoiceDate: string, today: string): string | null {
  return daysBetween(invoiceDate, today) > MAX_BILL_AGE_DAYS ? `This bill is more than ${MAX_BILL_AGE_DAYS} days old, so the e-way bill site won't accept it. Talk to your CA.` : null;
}

/** Validity: 1 day for every 200 km or part of it. Information only: the real "Valid till" comes from the site. */
export function validityDays(km: number) {
  return Math.max(1, Math.ceil(km / 200));
}
export const MAX_DISTANCE_KM = 4000;

/** "MH 12 AB 1234" → "MH12AB1234". */
export const cleanVehicleNo = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** The vehicle number formats the e-way bill site accepts (e.g. MH12AB1234, MH12A1234, temporary TR/BP/DF/NP/TM numbers). */
export function vehicleNoLooksRight(v: string) {
  const n = cleanVehicleNo(v);
  return /^[A-Z]{2}[0-9]{1,3}[A-Z]{0,3}[0-9]{4}$/.test(n) || /^[A-Z]{3}[0-9]{4}$/.test(n) || /^(TR|TM|BP|DF|NP)[0-9A-Z]{6,13}$/.test(n);
}
export const VEHICLE_PROBLEM = "Vehicle number looks wrong (example: MH12AB1234)";

/** E-way bill numbers have 12 digits. */
export const cleanEwbNo = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
export const ewbNoLooksRight = (v: string) => /^\d{12}$/.test(cleanEwbNo(v)) && cleanEwbNo(v).length === v.replace(/[\s-]/g, "").length;
/** "181234567890" → "1812 3456 7890". */
export const formatEwbNo = (v: string) => cleanEwbNo(v).replace(/(\d{4})(?=\d)/g, "$1 ");

/** A transporter ID is a GSTIN or a 15-character transporter ID. */
export const transporterIdLooksRight = (v: string) => /^[0-9]{2}[0-9A-Z]{13}$/.test(v.trim().toUpperCase());

export const PIN_REGEX = /^[1-9][0-9]{5}$/;
