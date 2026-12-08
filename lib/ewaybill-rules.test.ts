import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ewbBillProblems, ewbFile, type EwbBill } from "./ewaybill-file";
import { DEFAULT_EWB_LIMITS, ewbNeed, ewbNoLooksRight, formatEwbNo, goodsValuePaise, tooOldProblem, validityDays, vehicleNoLooksRight } from "./ewaybill-rules";

const L = DEFAULT_EWB_LIMITS;

describe("when an e-way bill is needed", () => {
  it("within Maharashtra: ₹1,00,000 is not needed, ₹1,00,001 is", () => {
    expect(ewbNeed({ fromState: "27", toState: "27", goodsValuePaise: 1_00_000_00, limits: L })).toMatchObject({ needed: false, reason: "Not needed (under ₹1,00,000 within Maharashtra)" });
    expect(ewbNeed({ fromState: "27", toState: "27", goodsValuePaise: 1_00_001_00, limits: L })).toMatchObject({ needed: true, reason: "E-way bill needed (goods value ₹1,00,001 within Maharashtra)" });
  });
  it("between states: ₹50,000 is not needed, ₹50,001 is", () => {
    expect(ewbNeed({ fromState: "27", toState: "29", goodsValuePaise: 50_000_00, limits: L }).needed).toBe(false);
    expect(ewbNeed({ fromState: "27", toState: "29", goodsValuePaise: 1_30_000_00, limits: L })).toMatchObject({ needed: true, reason: "E-way bill needed (goods value ₹1,30,000 going to Karnataka)" });
    expect(ewbNeed({ fromState: "27", toState: "29", goodsValuePaise: 50_001_00, limits: L }).needed).toBe(true);
  });
  it("another state with no limit of its own uses ₹50,000 within it", () => {
    expect(ewbNeed({ fromState: "29", toState: "29", goodsValuePaise: 50_001_00, limits: L }).needed).toBe(true);
    expect(ewbNeed({ fromState: "29", toState: "29", goodsValuePaise: 50_001_00, limits: { ...L, stateLimits: { "29": 1_00_000_00 } } }).needed).toBe(false);
  });
  it("goods value is taxable value plus GST", () => {
    expect(goodsValuePaise({ taxablePaise: 100, cgstPaise: 9, sgstPaise: 9, igstPaise: 0 })).toBe(118);
  });
  it("bills older than 180 days are refused in plain words; validity is a day per 200 km or part", () => {
    expect(tooOldProblem("2026-06-11", "2026-12-08")).toBeNull();
    expect(tooOldProblem("2026-06-10", "2026-12-08")).toMatch(/more than 180 days old/);
    expect([1, 200, 201, 400, 401].map(validityDays)).toEqual([1, 1, 2, 2, 3]);
  });
  it("vehicle and e-way bill numbers", () => {
    for (const v of ["MH12AB1234", "mh 12 ab 1234", "MH12A1234", "KA123456", "KAR1234", "TR0123456789"]) expect(vehicleNoLooksRight(v), v).toBe(true);
    for (const v of ["MH12", "1234MH12", "MH12AB12345", ""]) expect(vehicleNoLooksRight(v), v).toBe(false);
    expect(ewbNoLooksRight("1812 3456 7890")).toBe(true);
    expect(ewbNoLooksRight("18123456789")).toBe(false);
    expect(ewbNoLooksRight("1812345678901")).toBe(false);
    expect(ewbNoLooksRight("1812345678AB")).toBe(false);
    expect(formatEwbNo("181234567890")).toBe("1812 3456 7890");
  });
});

export const sampleBill = (o: Partial<EwbBill> = {}): EwbBill => ({
  invoiceNo: "MB/2026-27/0081",
  invoiceDate: "2026-12-01",
  buyerKind: "firm",
  from: { gstin: "27AAKFV1001A1Z5", name: "Viraj Agro Products, Main Branch", address: "Market Yard Road, Baramati", place: "Baramati", pincode: "413102", stateCode: "27" },
  to: { gstin: "29AAKFV4004D1Z1", name: "Viraj Agro Products, Branch 4", address: "NH 48, Belagavi", place: "Belagavi", pincode: "590016", stateCode: "29" },
  intraState: false,
  lines: [
    { name: "Rotavator 6 ft", description: "RT-6", hsn: "8432", gstUnit: "NOS", qty: "1", taxablePaise: 1_10_000_00, gstPct: "12" },
    { name: "Gearbox oil 5 L", description: "EP 90", hsn: "2710", gstUnit: "LTR", qty: "2.5", taxablePaise: 3_625_00, gstPct: "18" },
  ],
  taxablePaise: 1_13_625_00,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 13_852_50,
  roundOffPaise: 50,
  totalPaise: 1_27_478_00,
  transport: { distanceKm: 420, mode: "ROAD", vehicleNo: "MH 42 AB 1234", transporterName: null, transporterId: null, transDocNo: null, transDocDate: null },
  ...o,
});

describe("the e-way bill file", () => {
  const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "../docs/ewaybill/sample.json"), "utf8"));
  const typeTree = (v: unknown): unknown => (Array.isArray(v) ? [typeTree(v[0])] : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeTree(x)]).sort(([a], [b]) => String(a).localeCompare(String(b)))) : typeof v);

  it("has exactly the official sample's fields, with the same value types", () => {
    const f = ewbFile([sampleBill()]);
    expect(typeTree({ ...f, billLists: [f.billLists[0]] })).toEqual(typeTree({ ...sample, billLists: [sample.billLists[0]] }));
  });

  it("writes the bill as the site wants it: dates, URP, IGST between states, CGST + SGST within one, rupees with paise", () => {
    const [e] = ewbFile([sampleBill()]).billLists;
    expect(e).toMatchObject({ docNo: "MB/2026-27/0081", docDate: "01/12/2026", fromTrdName: "Viraj Agro Products Main Branch", fromStateCode: 27, toStateCode: 29, toPincode: 590016, totalValue: 113625, igstValue: 13852.5, OthValue: 0.5, totInvValue: 127478, vehicleNo: "MH42AB1234", transMode: 1, transDistance: 420, mainHsnCode: "8432" });
    expect(e.itemList[1]).toMatchObject({ quantity: 2.5, qtyUnit: "LTR", igstRate: 18, cgstRate: 0, sgstRate: 0, taxableAmount: 3625 });
    const [c] = ewbFile([sampleBill({ intraState: true, buyerKind: "customer", to: { gstin: null, name: "Vitthal Jagtap", address: "At post Malegaon", place: "Malegaon", pincode: "413115", stateCode: "27" } })]).billLists;
    expect(c).toMatchObject({ toGstin: "URP", toStateCode: 27 });
    expect(c.itemList[0]).toMatchObject({ cgstRate: 6, sgstRate: 6, igstRate: 0 });
  });

  it("checks everything first, in plain words", () => {
    expect(ewbBillProblems(sampleBill())).toEqual([]);
    const bad = sampleBill({ buyerKind: "customer", to: { ...sampleBill().to, pincode: "" }, transport: { ...sampleBill().transport, vehicleNo: "MH12" } });
    expect(ewbBillProblems(bad)).toEqual(expect.arrayContaining(["Customer PIN code missing", "Vehicle number looks wrong (example: MH12AB1234)"]));
    expect(ewbBillProblems(sampleBill({ transport: { ...sampleBill().transport, distanceKm: null } }))).toContain("Distance missing (in km)");
    expect(ewbBillProblems(sampleBill({ lines: [{ ...sampleBill().lines[0], gstUnit: null }] }))).toContain("Rotavator 6 ft: GST unit missing (Inventory > product)");
    expect(ewbBillProblems(sampleBill({ transport: { ...sampleBill().transport, mode: "RAIL", vehicleNo: null } }))).toContain("Rail: transport document number and date missing");
  });
});
