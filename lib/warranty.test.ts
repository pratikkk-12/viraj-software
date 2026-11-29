import { describe, expect, it } from "vitest";
import { addMonths, partStatus, productStatus, warrantyFrom, warrantyLine } from "./warranty";

const TEMPLATE = [
  { part: "Gearbox", months: 24, covers: "Gears and bearings", excludes: "Stones" },
  { part: "Frame", months: 12, covers: "", excludes: "" },
  { part: "Blades", months: 6, covers: "", excludes: "Normal wear" },
];

describe("warranty by part (India dates)", () => {
  it("their worked example: delivered 10 Jan 2026, today 29 Nov 2026: gearbox Active, blades Expired, partly covered", () => {
    const parts = warrantyFrom(TEMPLATE, "2026-01-10");
    expect(parts.map((p) => p.endDate)).toEqual(["2028-01-10", "2027-01-10", "2026-07-10"]);
    expect(partStatus(parts[0], "2026-11-29").text).toBe("Active (until 10 Jan 2028)");
    expect(partStatus(parts[2], "2026-11-29").text).toBe("Expired (on 10 Jul 2026)");
    expect(productStatus(parts, "2026-11-29")).toEqual({ state: "PARTLY", text: "Partly covered" });
  });
  it("the last covered day is still Active; the day after is Expired", () => {
    const [blades] = warrantyFrom([TEMPLATE[2]], "2026-01-10");
    expect(partStatus(blades, "2026-07-10").state).toBe("ACTIVE");
    expect(partStatus(blades, "2026-07-11").state).toBe("EXPIRED");
  });
  it("month ends and 0 months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2027-11-30", 3)).toBe("2028-02-29");
    expect(partStatus({ months: 0, endDate: "2026-01-10" }, "2026-01-10").text).toBe("Not covered");
    expect(productStatus([], "2026-01-10").text).toBe("No warranty");
  });
  it("prints one plain line per part", () => {
    expect(warrantyLine(warrantyFrom([TEMPLATE[0]], "2026-01-10")[0])).toBe("Gearbox 24 months (until 10 Jan 2028): Gears and bearings. Not covered: Stones.");
  });
});
