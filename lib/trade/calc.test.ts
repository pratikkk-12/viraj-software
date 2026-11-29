import { describe, expect, it } from "vitest";
import { duplicateSerials, generateSerials, normalizeSerial, parseSerialList, serialFromScan, serialProblem, unitPath } from "../serials";
import { rupeesToPaise, tradeLine, tradeTotals } from "./calc";

describe("trade maths (integer paise)", () => {
  it("their worked example: 2 rotavators at ₹65,000, 12% GST, same state = CGST 6% + SGST 6%", () => {
    const t = tradeTotals([{ qty: 2, ratePaise: 65_000_00, gstPct: 12 }], true);
    expect(t).toMatchObject({ taxablePaise: 130_000_00, cgstPaise: 7_800_00, sgstPaise: 7_800_00, igstPaise: 0, totalPaise: 145_600_00, roundOffPaise: 0 });
    expect(t.amountInWords).toBe("Rupees One Lakh Forty-Five Thousand Six Hundred Only");
  });
  it("different states: IGST", () => {
    const l = tradeLine({ qty: 1, ratePaise: 78_000_00, gstPct: 12 }, false);
    expect(l).toMatchObject({ taxablePaise: 78_000_00, cgstPaise: 0, sgstPaise: 0, igstPaise: 9_360_00, totalPaise: 87_360_00 });
  });
  it("discount comes off before GST; each line keeps its own rate; round off to the rupee", () => {
    const t = tradeTotals(
      [
        { qty: 1, ratePaise: 78_000_00, discountPaise: 1_500_00, gstPct: 12 },
        { qty: "3", ratePaise: 333_33, gstPct: 18 },
      ],
      true,
    );
    expect(t.lines[0]).toMatchObject({ taxablePaise: 76_500_00, cgstPaise: 4_590_00, sgstPaise: 4_590_00 });
    expect(t.lines[1]).toMatchObject({ grossPaise: 999_99, cgstPaise: 90_00, sgstPaise: 90_00, totalPaise: 1_179_99 });
    expect(t.totalBeforeRoundPaise).toBe(85_680_00 + 1_179_99);
    expect(t.roundOffPaise).toBe(1);
    expect(t.totalPaise % 100).toBe(0);
  });
  it("refuses impossible lines", () => {
    expect(() => tradeLine({ qty: 0, ratePaise: 100, gstPct: 12 }, true)).toThrow(/more than 0/);
    expect(() => tradeLine({ qty: 1, ratePaise: 100, discountPaise: 200, gstPct: 12 }, true)).toThrow(/discount/);
    expect(() => tradeLine({ qty: 1, ratePaise: 100, gstPct: 40 }, true)).toThrow(/GST/);
  });
  it("reads rupees as people type them", () => {
    expect(rupeesToPaise("78,000")).toBe(78_000_00);
    expect(rupeesToPaise("₹ 65000.5")).toBe(65_000_50);
    expect(rupeesToPaise("12.345")).toBeNull();
    expect(rupeesToPaise("")).toBeNull();
  });
});

describe("serial numbers", () => {
  it("are upper case without spaces, and checked with plain messages", () => {
    expect(normalizeSerial(" rt-101 ")).toBe("RT-101");
    expect(serialProblem("RT 101#")).toMatch(/doesn't look like a serial number/);
    expect(serialProblem("")).toMatch(/enter the serial/);
  });
  it("Generate serials: RT-101 to RT-110, keeping leading zeros", () => {
    expect(generateSerials("RT-101", "RT-110")).toEqual({ serials: ["RT-101", "RT-102", "RT-103", "RT-104", "RT-105", "RT-106", "RT-107", "RT-108", "RT-109", "RT-110"] });
    expect(generateSerials("vc-0098", "VC-0101")).toEqual({ serials: ["VC-0098", "VC-0099", "VC-0100", "VC-0101"] });
    expect(generateSerials("RT-110", "RT-101")).toMatchObject({ error: expect.stringMatching(/come after/) });
    expect(generateSerials("RT-1", "CV-9")).toMatchObject({ error: expect.stringMatching(/start the same way/) });
  });
  it("a scan of a QR label (the unit's link) or a barcode gives the serial", () => {
    expect(serialFromScan("https://viraj-software.vercel.app/u/RT-102")).toBe("RT-102");
    expect(serialFromScan("rt-102\n")).toBe("RT-102");
    expect(unitPath("rt-102")).toBe("/u/RT-102");
  });
  it("a pasted list, and duplicates in it", () => {
    expect(parseSerialList("RT-101\nRT-102, rt-103\tRT-104")).toEqual(["RT-101", "RT-102", "RT-103", "RT-104"]);
    expect(duplicateSerials(["RT-101", "rt-101", "RT-102"])).toEqual(["RT-101"]);
  });
});
